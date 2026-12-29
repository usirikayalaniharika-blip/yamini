import type {
  ApiErrorResponse,
  GeminiTestResult,
  HealthStatus,
  StudentProfile,
  StudentProfileInput,
} from '../../shared/types.ts';

export class ApiClientError extends Error {
  status: number;
  code: string;
  details?: Record<string, string>;

  constructor(status: number, code: string, message: string, details?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function requestJson<T>(
  url: string,
  options: RequestInit & { accessToken?: string } = {},
): Promise<T> {
  const { accessToken, headers, ...rest } = options;
  const response = await fetch(url, {
    ...rest,
    headers: {
      Accept: 'application/json',
      ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...headers,
    },
  });

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const errPayload = payload as ApiErrorResponse | null;
    throw new ApiClientError(
      response.status,
      errPayload?.error?.code ?? 'REQUEST_FAILED',
      errPayload?.error?.message ?? 'Request failed. Please try again.',
      errPayload?.error?.details,
    );
  }

  return payload as T;
}

export async function fetchHealthStatus(): Promise<HealthStatus> {
  return requestJson<HealthStatus>('/api/health');
}

export async function fetchStudentProfile(accessToken: string): Promise<StudentProfile> {
  const res = await requestJson<{ profile: StudentProfile }>('/api/student/profile', {
    method: 'GET',
    accessToken,
  });
  return res.profile;
}

export async function createStudentProfile(
  accessToken: string,
  input: StudentProfileInput,
): Promise<StudentProfile> {
  const res = await requestJson<{ profile: StudentProfile }>('/api/student/profile', {
    method: 'POST',
    accessToken,
    body: JSON.stringify(input),
  });
  return res.profile;
}

export async function updateStudentProfile(
  accessToken: string,
  input: StudentProfileInput,
): Promise<StudentProfile> {
  const res = await requestJson<{ profile: StudentProfile }>('/api/student/profile', {
    method: 'PUT',
    accessToken,
    body: JSON.stringify(input),
  });
  return res.profile;
}

export interface DiagnosticsResponse {
  timestamp: string;
  supabase: {
    configured: boolean;
    reachable: boolean;
    profileFound: boolean;
    latencyMs: number;
    errorCode: string | null;
  };
  gemini: {
    configured: boolean;
    model: string;
  };
}

export async function fetchDiagnosticsStatus(accessToken: string): Promise<DiagnosticsResponse> {
  return requestJson<DiagnosticsResponse>('/api/diagnostics/status', {
    method: 'GET',
    accessToken,
  });
}

export async function runGeminiConnectivityTest(
  accessToken: string,
  prompt?: string,
): Promise<GeminiTestResult> {
  return requestJson<GeminiTestResult>('/api/gemini/test', {
    method: 'POST',
    accessToken,
    body: JSON.stringify(prompt ? { prompt } : {}),
  });
}
