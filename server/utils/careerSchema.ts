import { z } from 'zod';
import {
  ASSESSMENT_SKILL_IDS,
  CAREER_DOMAINS,
  type CareerDevelopmentPriority,
  type CareerEvidenceSnapshot,
} from '../../shared/types.ts';
import type { DeterministicRoleScore } from './careerScoring.ts';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ROLE_SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const VALID_DOMAIN_SET = new Set<string>(CAREER_DOMAINS);
const VALID_ASSESSMENT_SKILL_SET = new Set<string>(ASSESSMENT_SKILL_IDS);

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

function dedupeTrimmed(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim().replace(/\s+/g, ' ');
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

export const updateCareerPreferencesSchema = z
  .object({
    career_interests: z
      .array(z.string().trim().min(2, 'Each interest must be at least 2 characters.').max(60))
      .max(8, 'Select up to 8 career interests.')
      .transform(dedupeTrimmed),
    preferred_domains: z
      .array(z.string().trim().min(2).max(80))
      .max(6, 'Select up to 6 preferred domains.')
      .transform(dedupeTrimmed)
      .refine((domains) => domains.every((d) => VALID_DOMAIN_SET.has(d)), {
        message: 'One or more preferred domains are not recognized.',
      }),
    target_role_ids: z
      .array(
        z
          .string()
          .trim()
          .min(3)
          .max(64)
          .regex(ROLE_SLUG_REGEX, 'Invalid role identifier.'),
      )
      .max(5, 'Select up to 5 target roles.')
      .transform(dedupeTrimmed),
  })
  .strict();

export const generateCareerRecommendationsSchema = z
  .object({
    max_recommendations: z.number().int().min(1).max(10).optional(),
  })
  .strict();

/**
 * Qualitative-only JSON schema sent to Gemini Interactions API.
 * Intentionally omits ALL numerical scores, probabilities, and ranking fields
 * so the model cannot invent suitability scores or employment probabilities.
 */
export const GEMINI_CAREER_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['recommendations'],
  properties: {
    recommendations: {
      type: 'array',
      minItems: 1,
      maxItems: 10,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['role_id', 'rationale', 'development_priorities', 'recommended_next_steps'],
        properties: {
          role_id: {
            type: 'string',
            description: 'Exact role_id from the trusted selected_roles list.',
          },
          rationale: {
            type: 'string',
            description:
              'Concise evidence-linked explanation (2-3 sentences) referencing actual matching, claimed, missing, or unassessed skills. Do NOT invent scores, salaries, hiring odds, or employment probabilities.',
          },
          development_priorities: {
            type: 'array',
            minItems: 1,
            maxItems: 4,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['priority', 'title', 'action', 'linked_skill_id'],
              properties: {
                priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                title: { type: 'string' },
                action: { type: 'string' },
                linked_skill_id: {
                  type: ['string', 'null'],
                  description:
                    'Optional internal assessment skill ID from the approved five skills, or null.',
                },
              },
            },
          },
          recommended_next_steps: {
            type: 'array',
            minItems: 2,
            maxItems: 4,
            items: { type: 'string' },
          },
        },
      },
    },
  },
};

const geminiDevelopmentPrioritySchema = z
  .object({
    priority: z.enum(['high', 'medium', 'low']),
    title: z.string().trim().min(3).max(120),
    action: z.string().trim().min(8).max(400),
    linked_skill_id: z.string().trim().min(2).max(64).nullable(),
  })
  .strict();

const geminiRecommendationNarrativeSchema = z
  .object({
    role_id: z.string().trim().min(3).max(64),
    rationale: z.string().trim().min(15).max(1200),
    development_priorities: z.array(geminiDevelopmentPrioritySchema).min(1).max(4),
    recommended_next_steps: z.array(z.string().trim().min(6).max(260)).min(1).max(4),
  })
  .strict();

const geminiCareerPayloadSchema = z
  .object({
    recommendations: z.array(geminiRecommendationNarrativeSchema).min(1).max(10),
  })
  .strict();

export interface ValidatedCareerNarrative {
  role_id: string;
  rationale: string;
  development_priorities: CareerDevelopmentPriority[];
  recommended_next_steps: string[];
}

const PROHIBITED_PROBABILITY_CLAIM_PATTERNS: RegExp[] = [
  /\b\d{1,3}\s*%\s*(chance|probability|likelihood)\b/i,
  /\bguaranteed?\s+(job|hire|hiring|placement|employment|offer)\b/i,
  /\bhiring\s+probability\b/i,
  /\bemployment\s+probability\b/i,
  /\bselection\s+probability\b/i,
];

function containsFabricatedProbabilityClaim(text: string): boolean {
  return PROHIBITED_PROBABILITY_CLAIM_PATTERNS.some((pattern) => pattern.test(text));
}

function sanitizeBriefText(raw: string | null | undefined, maxLen: number): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

/**
 * Splits trusted backend-only deterministic scoring context (system instruction)
 * from ALL student-supplied and resume-derived text (fenced inside
 * <untrusted_student_input> by buildGuardedPrompt).
 */
export function buildCareerRecommendationPromptParts(
  selectedScores: readonly DeterministicRoleScore[],
  snapshot: CareerEvidenceSnapshot,
  resumeProjectTechs: readonly string[] = [],
): { taskInstruction: string; userInput: string } {
  const trustedRoleSummaries = selectedScores.map((entry) => ({
    role_id: entry.role.id,
    deterministic_scores_read_only: {
      suitability_score: entry.suitability_score,
      evidence_score: entry.evidence_score,
      interest_alignment_score: entry.interest_alignment_score,
      confidence_level: entry.confidence_level,
    },
    demonstrated_skills_count: entry.matching_skills.filter(
      (s) => s.evidence_status === 'demonstrated',
    ).length,
    claimed_skills_count: entry.matching_skills.filter(
      (s) => s.evidence_status === 'claimed',
    ).length,
    missing_skills_count: entry.missing_skills.length,
    not_yet_assessed_skill_ids: entry.not_yet_assessed_skills
      .map((s) => s.mapped_assessment_skill_id)
      .filter((id): id is string => Boolean(id)),
  }));

  const trustedAssessmentSummary = snapshot.completed_assessments.map((item) => ({
    skill_id: item.skill_id,
    total_score: item.total_score,
    proficiency_band: item.proficiency_band,
  }));

  const taskInstruction = [
    'You are the VidyaGuide AI Career Recommendation narrative engine.',
    'Generate grounded, honest qualitative explanations ONLY for the exact selected_roles listed below.',
    'Rules:',
    '1. Return JSON matching the exact schema. Do NOT add extra fields, scores, percentages, salaries, or rankings.',
    '2. NEVER invent missing academic records, skills, internships, or completed assessments.',
    '3. Clearly distinguish demonstrated skills, claimed-only skills, and skills that have not yet been assessed.',
    '4. NEVER promise hiring outcomes, job offers, or selection/employment probabilities.',
    '5. When linked_skill_id is set on a development priority, ONLY use one of: sql-databases, data-structures-algorithms, rest-apis-backend, javascript-typescript, git-software-engineering (or null).',
    '6. Include exactly one entry per role_id in selected_roles, with no duplicates and no omitted roles.',
    '',
    'Trusted backend evidence context (read-only IDs, counts, scores, and enums):',
    JSON.stringify({
      academic_year: snapshot.academic_year,
      has_completed_resume_analysis: Boolean(snapshot.resume_analysis),
      completed_assessments: trustedAssessmentSummary,
      missing_evidence: snapshot.missing_evidence,
      selected_roles: trustedRoleSummaries,
    }),
  ].join('\n');

  const untrustedPayload = {
    branch: sanitizeBriefText(snapshot.branch, 160),
    stated_primary_interest: sanitizeBriefText(snapshot.primary_career_interest, 200),
    stated_career_interests: snapshot.preferences.career_interests
      .map((item) => sanitizeBriefText(item, 80))
      .filter((item): item is string => Boolean(item)),
    preferred_domains: snapshot.preferences.preferred_domains,
    target_role_ids: snapshot.preferences.target_role_ids,
    latest_resume_target_role: sanitizeBriefText(snapshot.resume_analysis?.career_role, 100),
    resume_demonstrated_skills: (snapshot.resume_analysis?.demonstrated_skills ?? [])
      .map((item) => sanitizeBriefText(item, 100))
      .filter((item): item is string => Boolean(item)),
    resume_claimed_skills: (snapshot.resume_analysis?.claimed_skills ?? [])
      .map((item) => sanitizeBriefText(item, 100))
      .filter((item): item is string => Boolean(item)),
    resume_project_technologies: resumeProjectTechs
      .map((item) => sanitizeBriefText(item, 100))
      .filter((item): item is string => Boolean(item)),
    role_skill_details: selectedScores.map((entry) => ({
      role_id: entry.role.id,
      demonstrated_skills: entry.matching_skills
        .filter((s) => s.evidence_status === 'demonstrated')
        .map((s) => ({ skill: sanitizeBriefText(s.skill, 100), source: s.source })),
      claimed_skills_unverified: entry.matching_skills
        .filter((s) => s.evidence_status === 'claimed')
        .map((s) => sanitizeBriefText(s.skill, 100))
        .filter((item): item is string => Boolean(item)),
      missing_skills: entry.missing_skills.map((s) => ({
        skill: sanitizeBriefText(s.skill, 100),
        importance: s.importance,
      })),
    })),
  };

  return {
    taskInstruction,
    userInput: JSON.stringify(untrustedPayload),
  };
}

/**
 * Parses and strictly validates Gemini's qualitative JSON payload against the
 * exact deterministic selected role IDs. Rejects unknown keys, numeric score smuggling,
 * duplicate/missing/unexpected role IDs, invalid skill IDs, and probability guarantees.
 */
export function parseAndValidateCareerGeminiOutput(
  rawText: string,
  expectedRoleIds: readonly string[],
): Map<string, ValidatedCareerNarrative> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch {
    throw new Error('INVALID_GEMINI_JSON');
  }

  const validated = geminiCareerPayloadSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error('INVALID_GEMINI_SCHEMA');
  }

  const expectedSet = new Set(expectedRoleIds);
  const byRoleId = new Map<string, ValidatedCareerNarrative>();

  for (const item of validated.data.recommendations) {
    if (!expectedSet.has(item.role_id)) {
      throw new Error('UNEXPECTED_ROLE_ID');
    }
    if (byRoleId.has(item.role_id)) {
      throw new Error('DUPLICATE_ROLE_ID');
    }

    if (containsFabricatedProbabilityClaim(item.rationale)) {
      throw new Error('PROHIBITED_PROBABILITY_CLAIM');
    }

    const sanitizedPriorities: CareerDevelopmentPriority[] = item.development_priorities.map(
      (priority) => {
        if (
          containsFabricatedProbabilityClaim(priority.title) ||
          containsFabricatedProbabilityClaim(priority.action)
        ) {
          throw new Error('PROHIBITED_PROBABILITY_CLAIM');
        }
        const safeSkillId =
          priority.linked_skill_id && VALID_ASSESSMENT_SKILL_SET.has(priority.linked_skill_id)
            ? priority.linked_skill_id
            : null;
        return {
          priority: priority.priority,
          title: priority.title,
          action: priority.action,
          linked_skill_id: safeSkillId,
        };
      },
    );

    for (const step of item.recommended_next_steps) {
      if (containsFabricatedProbabilityClaim(step)) {
        throw new Error('PROHIBITED_PROBABILITY_CLAIM');
      }
    }

    byRoleId.set(item.role_id, {
      role_id: item.role_id,
      rationale: item.rationale,
      development_priorities: sanitizedPriorities,
      recommended_next_steps: item.recommended_next_steps,
    });
  }

  if (byRoleId.size !== expectedSet.size) {
    throw new Error('MISSING_ROLE_RECOMMENDATIONS');
  }

  return byRoleId;
}
