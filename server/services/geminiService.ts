import { GoogleGenAI } from '@google/genai';
import type { ServerEnvConfig } from '../config/env.ts';
import { buildGuardedPrompt } from '../utils/promptGuard.ts';

export type GeminiErrorCode =
  | 'GEMINI_NOT_CONFIGURED'
  | 'GEMINI_INVALID_KEY'
  | 'GEMINI_RATE_LIMITED'
  | 'GEMINI_TIMEOUT'
  | 'GEMINI_MODEL_NOT_FOUND'
  | 'GEMINI_BAD_REQUEST'
  | 'GEMINI_UPSTREAM_ERROR';

export class GeminiServiceError extends Error {
  code: GeminiErrorCode;
  httpStatus: number;
  retryable: boolean;

  constructor(code: GeminiErrorCode, httpStatus: number, message: string, retryable = false) {
    super(message);
    this.name = 'GeminiServiceError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryable = retryable;
  }
}

export interface GeminiGenerateOptions {
  taskInstruction: string;
  userInput: string;
  inputLabel?: string;
  model?: string;
  timeoutMs?: number;
  maxAttempts?: number;
}

export interface GeminiGenerateOutput {
  text: string;
  model: string;
  latencyMs: number;
  attempts: number;
  injectionFlagged: boolean;
}

export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface GeminiStructuredOptions {
  taskInstruction: string;
  userInput: string;
  inputLabel?: string;
  responseSchema: Record<string, unknown>;
  thinkingLevel?: GeminiThinkingLevel;
  model?: string;
  timeoutMs?: number;
  maxAttempts?: number;
}

/**
 * Classifies SDK/HTTP errors into safe, actionable errors without leaking secrets.
 */
export function classifyGeminiError(error: unknown): GeminiServiceError {
  if (error instanceof GeminiServiceError) {
    return error;
  }

  const message = error instanceof Error ? error.message : String(error ?? '');
  const lower = message.toLowerCase();
  const status =
    error && typeof error === 'object' && 'status' in error && typeof (error as { status?: unknown }).status === 'number'
      ? (error as { status: number }).status
      : undefined;

  if (lower.includes('timeout') || lower.includes('aborted') || lower.includes('etimedout')) {
    return new GeminiServiceError(
      'GEMINI_TIMEOUT',
      504,
      'The Gemini request timed out. Please try again in a moment.',
      true,
    );
  }

  if (
    status === 401 ||
    status === 403 ||
    lower.includes('permission_denied') ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key')
  ) {
    return new GeminiServiceError(
      'GEMINI_INVALID_KEY',
      502,
      'The server Gemini API key was rejected or lacks permission. Please verify GEMINI_API_KEY in Settings > Secrets.',
      false,
    );
  }

  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('rate limit') || lower.includes('quota')) {
    return new GeminiServiceError(
      'GEMINI_RATE_LIMITED',
      429,
      'Gemini API rate limit or quota was reached. Please wait briefly or verify billing quota.',
      true,
    );
  }

  if (status === 404 || lower.includes('not_found')) {
    return new GeminiServiceError(
      'GEMINI_MODEL_NOT_FOUND',
      502,
      'The configured Gemini model could not be found. Check GEMINI_MODEL in server settings.',
      false,
    );
  }

  if (status === 400 || lower.includes('invalid_argument')) {
    return new GeminiServiceError(
      'GEMINI_BAD_REQUEST',
      400,
      'The request could not be processed by Gemini due to invalid input.',
      false,
    );
  }

  const isTransient =
    (status !== undefined && status >= 500) ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed') ||
    lower.includes('unavailable') ||
    lower.includes('internal');

  return new GeminiServiceError(
    'GEMINI_UPSTREAM_ERROR',
    502,
    'Unable to reach the Gemini service right now. Please try again later.',
    isTransient,
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Gemini request timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export class GeminiService {
  private readonly env: ServerEnvConfig;
  private client: GoogleGenAI | null = null;
  private readonly inFlight = new Map<string, Promise<GeminiGenerateOutput>>();

  constructor(env: ServerEnvConfig) {
    this.env = env;
  }

  private getClient(): GoogleGenAI {
    if (!this.env.geminiApiKey) {
      throw new GeminiServiceError(
        'GEMINI_NOT_CONFIGURED',
        503,
        'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
        false,
      );
    }

    if (!this.client) {
      this.client = new GoogleGenAI({
        apiKey: this.env.geminiApiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
    }

    return this.client;
  }

  async generateText(
    options: GeminiGenerateOptions,
    executeOverride?: (params: {
      model: string;
      input: string;
      systemInstruction: string;
      attempt: number;
    }) => Promise<string>,
  ): Promise<GeminiGenerateOutput> {
    const model = options.model ?? this.env.geminiModel;
    const timeoutMs = options.timeoutMs ?? this.env.geminiTimeoutMs;
    const maxAttempts = Math.min(Math.max(options.maxAttempts ?? 3, 1), 4);

    const guarded = buildGuardedPrompt(
      options.taskInstruction,
      options.userInput,
      options.inputLabel ?? 'student_input',
    );

    // Deduplicate identical concurrent calls to avoid redundant Gemini API usage
    const dedupeKey = `${model}:${options.inputLabel ?? 'default'}:${guarded.userPrompt}`;
    if (!executeOverride) {
      const existing = this.inFlight.get(dedupeKey);
      if (existing) return existing;
    }

    const runner = async (): Promise<GeminiGenerateOutput> => {
      const startedAt = Date.now();
      let lastError: GeminiServiceError | null = null;

      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          const text = executeOverride
            ? await withTimeout(
                executeOverride({
                  model,
                  input: guarded.userPrompt,
                  systemInstruction: guarded.systemInstruction,
                  attempt,
                }),
                timeoutMs,
              )
            : await withTimeout(
                this.invokeInteractionsApi(model, guarded.userPrompt, guarded.systemInstruction),
                timeoutMs,
              );

          const trimmed = text.trim();
          if (!trimmed) {
            throw new GeminiServiceError(
              'GEMINI_UPSTREAM_ERROR',
              502,
              'Gemini returned an empty response. Please try again.',
              false,
            );
          }

          return {
            text: trimmed,
            model,
            latencyMs: Date.now() - startedAt,
            attempts: attempt,
            injectionFlagged: guarded.injectionDetected,
          };
        } catch (err) {
          const classified = classifyGeminiError(err);
          lastError = classified;

          // Never retry non-retryable errors (bad key, invalid input, missing model, missing key)
          if (!classified.retryable || attempt >= maxAttempts) {
            throw classified;
          }

          // Exponential backoff with bounded jitter
          const baseDelayMs = 450 * Math.pow(2, attempt - 1);
          const jitterMs = Math.floor(Math.random() * 200);
          await sleep(baseDelayMs + jitterMs);
        }
      }

      throw (
        lastError ??
        new GeminiServiceError(
          'GEMINI_UPSTREAM_ERROR',
          502,
          'Unable to complete the Gemini request.',
          false,
        )
      );
    };

    const promise = runner();
    if (!executeOverride) {
      this.inFlight.set(dedupeKey, promise);
      const cleanup = () => {
        this.inFlight.delete(dedupeKey);
      };
      promise.then(cleanup, cleanup);
    }
    return promise;
  }

  /**
   * Executes a structured JSON Gemini request via Interactions API (store: false).
   * Never uses deprecated sampling params (temperature, top_p, top_k, thinking_budget).
   */
  async generateStructured(
    options: GeminiStructuredOptions,
    executeOverride?: (params: {
      model: string;
      input: string;
      systemInstruction: string;
      responseSchema: Record<string, unknown>;
      thinkingLevel?: GeminiThinkingLevel;
      attempt: number;
    }) => Promise<string>,
  ): Promise<GeminiGenerateOutput> {
    const model = options.model ?? this.env.geminiModel;
    const timeoutMs = options.timeoutMs ?? Math.max(this.env.geminiTimeoutMs, 45_000);
    const maxAttempts = Math.min(Math.max(options.maxAttempts ?? 2, 1), 3);

    const guarded = buildGuardedPrompt(
      options.taskInstruction,
      options.userInput,
      options.inputLabel ?? 'resume_document',
    );

    const startedAt = Date.now();
    let lastError: GeminiServiceError | null = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const text = executeOverride
          ? await withTimeout(
              executeOverride({
                model,
                input: guarded.userPrompt,
                systemInstruction: guarded.systemInstruction,
                responseSchema: options.responseSchema,
                thinkingLevel: options.thinkingLevel,
                attempt,
              }),
              timeoutMs,
            )
          : await withTimeout(
              this.invokeStructuredInteractionsApi(
                model,
                guarded.userPrompt,
                guarded.systemInstruction,
                options.responseSchema,
                options.thinkingLevel,
              ),
              timeoutMs,
            );

        const trimmed = text.trim();
        if (!trimmed) {
          throw new GeminiServiceError(
            'GEMINI_UPSTREAM_ERROR',
            502,
            'Gemini returned an empty response. Please try again.',
            false,
          );
        }

        return {
          text: trimmed,
          model,
          latencyMs: Date.now() - startedAt,
          attempts: attempt,
          injectionFlagged: guarded.injectionDetected,
        };
      } catch (err) {
        const classified = classifyGeminiError(err);
        lastError = classified;

        // Avoid long retries on quota exhaustion (429) or timeout during user-triggered analysis
        if (
          !classified.retryable ||
          attempt >= maxAttempts ||
          classified.code === 'GEMINI_TIMEOUT'
        ) {
          throw classified;
        }

        const baseDelayMs = 600 * Math.pow(2, attempt - 1);
        const jitterMs = Math.floor(Math.random() * 250);
        await sleep(baseDelayMs + jitterMs);
      }
    }

    throw (
      lastError ??
      new GeminiServiceError(
        'GEMINI_UPSTREAM_ERROR',
        502,
        'Unable to complete the Gemini request.',
        false,
      )
    );
  }

  private async invokeStructuredInteractionsApi(
    model: string,
    input: string,
    systemInstruction: string,
    responseSchema: Record<string, unknown>,
    thinkingLevel?: GeminiThinkingLevel,
  ): Promise<string> {
    const ai = this.getClient();
    const interaction = await ai.interactions.create({
      model,
      input,
      system_instruction: systemInstruction,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: responseSchema,
      },
      ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
      store: false,
    });

    return interaction.output_text ?? '';
  }

  private async invokeInteractionsApi(
    model: string,
    input: string,
    systemInstruction: string,
  ): Promise<string> {
    const ai = this.getClient();
    const interaction = await ai.interactions.create({
      model,
      input,
      system_instruction: systemInstruction,
      store: false,
    });

    return interaction.output_text ?? '';
  }

  /**
   * Lightweight connectivity check for the protected verification endpoint.
   * Never exposes the API key and never fabricates a reply if Gemini fails.
   */
  async testConnectivity(prompt: string): Promise<GeminiGenerateOutput> {
    return this.generateText({
      taskInstruction:
        'You are running a connectivity verification check for VidyaGuide AI, a student career guidance platform. Respond concisely in one plain sentence confirming you are reachable. Do not invent student scores, jobs, or company data.',
      userInput: prompt,
      inputLabel: 'connectivity_check',
      maxAttempts: 2,
    });
  }
}
