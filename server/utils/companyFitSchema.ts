import { z } from 'zod';
import {
  ASSESSMENT_SKILL_IDS,
  CAREER_DOMAINS,
  COMPANY_DATA_SOURCES,
  COMPANY_EXPERIENCE_LEVELS,
  type CompanyFitEvidenceSnapshot,
  type CompanyFitImprovementArea,
} from '../../shared/types.ts';
import type { DeterministicCompanyFitScore } from './companyFitScoring.ts';

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VALID_DOMAIN_SET = new Set<string>(CAREER_DOMAINS);
const VALID_ASSESSMENT_SKILL_SET = new Set<string>(ASSESSMENT_SKILL_IDS);

export const companyCatalogQuerySchema = z
  .object({
    domain: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .refine((v) => VALID_DOMAIN_SET.has(v), 'Unknown career domain.')
      .optional(),
    company_id: z.string().trim().min(2).max(80).regex(SLUG_REGEX, 'Invalid company ID.').optional(),
    role_id: z.string().trim().min(2).max(80).regex(SLUG_REGEX, 'Invalid role ID.').optional(),
    skill: z.string().trim().min(1).max(60).optional(),
    experience_level: z.enum(COMPANY_EXPERIENCE_LEVELS).optional(),
    data_source: z.enum(COMPANY_DATA_SOURCES).optional(),
    search: z.string().trim().min(1).max(80).optional(),
  })
  .strict();

export const generateCompanyFitSchema = z
  .object({
    domain: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .refine((v) => VALID_DOMAIN_SET.has(v), 'Unknown career domain.')
      .nullable()
      .optional(),
    experience_level: z.enum(COMPANY_EXPERIENCE_LEVELS).nullable().optional(),
    company_id: z
      .string()
      .trim()
      .min(2)
      .max(80)
      .regex(SLUG_REGEX, 'Invalid company ID.')
      .nullable()
      .optional(),
    data_source: z.enum(COMPANY_DATA_SOURCES).nullable().optional(),
    max_matches: z.number().int().min(1).max(12).optional(),
  })
  .strict();

/**
 * Qualitative-only JSON schema sent to Gemini.
 * Intentionally omits ALL scores, ranks, percentages, URLs, hiring status,
 * eligibility determinations, and compensation fields.
 */
export const GEMINI_COMPANY_FIT_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  required: ['matches'],
  properties: {
    matches: {
      type: 'array',
      minItems: 1,
      maxItems: 12,
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'company_role_id',
          'qualitative_explanation',
          'improvement_areas',
          'suggested_next_steps',
        ],
        properties: {
          company_role_id: {
            type: 'string',
            description: 'Exact company_role_id from trusted_roles.',
          },
          qualitative_explanation: {
            type: 'string',
            description:
              'Honest 2-3 sentence qualitative explanation referencing demonstrated skills, claimed-only skills, missing skills, and resume artifact counts. Do NOT state scores, percentages, hiring odds, active openings, salaries, or eligibility guarantees.',
          },
          improvement_areas: {
            type: 'array',
            minItems: 1,
            maxItems: 5,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['priority', 'area', 'suggestion', 'linked_assessment_skill_id'],
              properties: {
                priority: { type: 'string', enum: ['high', 'medium', 'low'] },
                area: { type: 'string' },
                suggestion: { type: 'string' },
                linked_assessment_skill_id: {
                  type: ['string', 'null'],
                  description:
                    'Optional internal diagnostic skill ID from the approved five skills, or null.',
                },
              },
            },
          },
          suggested_next_steps: {
            type: 'array',
            minItems: 1,
            maxItems: 4,
            items: { type: 'string' },
          },
        },
      },
    },
  },
};

const geminiImprovementSchema = z
  .object({
    priority: z.enum(['high', 'medium', 'low']),
    area: z.string().trim().min(3).max(120),
    suggestion: z.string().trim().min(8).max(400),
    linked_assessment_skill_id: z.string().trim().min(2).max(64).nullable(),
  })
  .strict();

const geminiMatchNarrativeSchema = z
  .object({
    company_role_id: z.string().trim().min(2).max(80),
    qualitative_explanation: z.string().trim().min(15).max(1400),
    improvement_areas: z.array(geminiImprovementSchema).min(1).max(5),
    suggested_next_steps: z.array(z.string().trim().min(6).max(260)).min(1).max(4),
  })
  .strict();

const geminiCompanyFitPayloadSchema = z
  .object({
    matches: z.array(geminiMatchNarrativeSchema).min(1).max(12),
  })
  .strict();

export interface ValidatedCompanyFitNarrative {
  company_role_id: string;
  qualitative_explanation: string;
  improvement_areas: CompanyFitImprovementArea[];
  suggested_next_steps: string[];
}

const UNSAFE_URL_PATTERN =
  /\b(?:https?:\/\/|ftp:\/\/|www\.|javascript:|data:|mailto:)[^\s]+/i;
const BARE_COMMERCIAL_DOMAIN_PATTERN =
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|dev|edu|gov|co|ai|app|xyz|jobs|careers)(?:\/\S*)?\b/i;

const PROHIBITED_FABRICATION_PATTERNS: RegExp[] = [
  /\b\d{1,3}\s*%\s*(?:chance|probability|likelihood|fit\s+guarantee)\b/i,
  /\b(?:guaranteed?|certain)\s+(?:job|hire|hiring|interview|offer|selection|placement|eligibility)\b/i,
  /\b(?:actively|currently|now)\s+hiring\b/i,
  /\b(?:open\s+vacancy|live\s+opening|apply\s+now|open\s+position\s+available)\b/i,
  /\b(?:estimated\s+salary|salary\s+range|compensation\s+package|ctc\s+of)\b/i,
  /\b(?:you\s+are\s+eligible\s+to\s+be\s+hired|confirmed\s+eligible)\b/i,
];

function containsUnsafeLink(text: string): boolean {
  return UNSAFE_URL_PATTERN.test(text) || BARE_COMMERCIAL_DOMAIN_PATTERN.test(text);
}

function containsProhibitedFabrication(text: string): boolean {
  return PROHIBITED_FABRICATION_PATTERNS.some((pattern) => pattern.test(text));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function assertNoClaimedSkillPromoted(
  text: string,
  claimedSkillNames: readonly string[],
): void {
  for (const rawSkill of claimedSkillNames) {
    const skill = rawSkill.trim();
    if (skill.length < 2) continue;
    const esc = escapeRegExp(skill);
    const promoted = new RegExp(
      `\\b(?:verified|demonstrated|proven|assessment[- ]verified)\\s+(?:proficiency|mastery|skill|experience)?\\s*(?:in|with)?\\s*${esc}\\b`,
      'i',
    );
    const promotedReverse = new RegExp(
      `\\b${esc}\\s+(?:is|has\\s+been)\\s+(?:verified|demonstrated|proven|assessment[- ]verified)\\b`,
      'i',
    );
    if (promoted.test(text) || promotedReverse.test(text)) {
      throw new Error('CLAIMED_SKILL_PROMOTED');
    }
  }
}

function sanitizeBriefText(raw: string | null | undefined, maxLen: number): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

export function buildCompanyFitPromptParts(
  scoredMatches: readonly DeterministicCompanyFitScore[],
  snapshot: CompanyFitEvidenceSnapshot,
): { taskInstruction: string; userInput: string } {
  const trustedRoles = scoredMatches.map((entry) => ({
    company_role_id: entry.role.id,
    data_source: entry.role.data_source,
    experience_level: entry.role.experience_level,
    deterministic_read_only: {
      fit_band: entry.fit_band,
      confidence_level: entry.confidence_level,
      demonstrated_skills_count: entry.matching_skills.length,
      claimed_only_skills_count: entry.claimed_skills.length,
      missing_skills_count: entry.missing_skills.length,
      project_count: entry.experience_evidence.project_count,
      internship_count: entry.experience_evidence.internship_count,
      experience_count: entry.experience_evidence.experience_count,
    },
  }));

  const taskInstruction = [
    'You are the VidyaGuide AI Company Fit qualitative explanation engine.',
    'Write concise, grounded qualitative explanations and improvement suggestions ONLY for the exact company_role_id values in trusted_roles.',
    'Strict Rules:',
    '1. Return strict JSON matching the schema. Do NOT add scores, rankings, percentages, salaries, URLs, or extra fields.',
    '2. NEVER claim a company is actively hiring, has live vacancies, guarantees interviews/offers, or confirms eligibility.',
    '3. NEVER output external links, websites, or application URLs.',
    '4. NEVER describe claimed-only skills as verified, demonstrated, or proven.',
    '5. When setting linked_assessment_skill_id, ONLY use one of: sql-databases, data-structures-algorithms, rest-apis-backend, javascript-typescript, git-software-engineering (or null).',
    '6. Include exactly one entry for each company_role_id in trusted_roles.',
    '',
    'Trusted backend summary (read-only):',
    JSON.stringify({
      academic_year: snapshot.academic_year,
      has_completed_resume: Boolean(snapshot.resume_analysis),
      completed_assessments_count: snapshot.completed_assessments.length,
      missing_evidence: snapshot.missing_evidence,
      trusted_roles: trustedRoles,
    }),
  ].join('\n');

  const untrustedPayload = {
    branch: sanitizeBriefText(snapshot.branch, 120),
    stated_interest: sanitizeBriefText(snapshot.primary_career_interest, 180),
    role_evidence_details: scoredMatches.map((entry) => ({
      company_role_id: entry.role.id,
      company_label: sanitizeBriefText(entry.company?.name ?? entry.role.company_id, 120),
      role_title: sanitizeBriefText(entry.role.title, 120),
      demonstrated_skills: entry.matching_skills.map((s) => ({
        skill: sanitizeBriefText(s.skill, 80),
        source: s.source,
      })),
      claimed_only_skills: entry.claimed_skills.map((s) => sanitizeBriefText(s.skill, 80)),
      missing_skills: entry.missing_skills.map((s) => ({
        skill: sanitizeBriefText(s.skill, 80),
        importance: s.importance,
      })),
    })),
  };

  return {
    taskInstruction,
    userInput: JSON.stringify(untrustedPayload),
  };
}

export function parseAndValidateCompanyFitGeminiOutput(
  rawText: string,
  expectedRoleIds: readonly string[],
  claimedSkillsByRoleId?: ReadonlyMap<string, readonly string[]>,
): Map<string, ValidatedCompanyFitNarrative> {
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

  const validated = geminiCompanyFitPayloadSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error('INVALID_GEMINI_SCHEMA');
  }

  const expectedSet = new Set(expectedRoleIds);
  const byRoleId = new Map<string, ValidatedCompanyFitNarrative>();

  for (const item of validated.data.matches) {
    if (!expectedSet.has(item.company_role_id)) {
      throw new Error('UNEXPECTED_COMPANY_ROLE_ID');
    }
    if (byRoleId.has(item.company_role_id)) {
      throw new Error('DUPLICATE_COMPANY_ROLE_ID');
    }

    const claimedForRole = claimedSkillsByRoleId?.get(item.company_role_id) ?? [];

    const checkText = (text: string) => {
      if (containsUnsafeLink(text)) throw new Error('UNSAFE_EXTERNAL_URL_REJECTED');
      if (containsProhibitedFabrication(text)) throw new Error('PROHIBITED_FABRICATION_CLAIM');
      assertNoClaimedSkillPromoted(text, claimedForRole);
    };

    checkText(item.qualitative_explanation);

    const improvementAreas: CompanyFitImprovementArea[] = item.improvement_areas.map((area) => {
      checkText(area.area);
      checkText(area.suggestion);
      const safeSkillId =
        area.linked_assessment_skill_id &&
        VALID_ASSESSMENT_SKILL_SET.has(area.linked_assessment_skill_id)
          ? area.linked_assessment_skill_id
          : null;
      return {
        priority: area.priority,
        area: area.area,
        suggestion: area.suggestion,
        linked_assessment_skill_id: safeSkillId,
      };
    });

    for (const step of item.suggested_next_steps) {
      checkText(step);
    }

    byRoleId.set(item.company_role_id, {
      company_role_id: item.company_role_id,
      qualitative_explanation: item.qualitative_explanation,
      improvement_areas: improvementAreas,
      suggested_next_steps: item.suggested_next_steps,
    });
  }

  if (byRoleId.size !== expectedSet.size) {
    throw new Error('MISSING_COMPANY_ROLE_MATCHES');
  }

  return byRoleId;
}
