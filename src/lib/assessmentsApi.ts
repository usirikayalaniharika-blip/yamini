import type {
  AssessmentSkillId,
  AssessmentSkillRecord,
  CreateAssessmentRequest,
  SkillAssessmentDetail,
  SkillAssessmentSummary,
  SubmitAssessmentAnswerInput,
  SubmitAssessmentRequest,
} from '../../shared/types.ts';
import { requestJson } from './api.ts';

/**
 * Lists the five active diagnostic assessment skills along with the
 * authenticated student's attempt summary.
 */
export async function listAssessmentSkills(
  accessToken: string,
): Promise<AssessmentSkillRecord[]> {
  const data = await requestJson<{ skills: AssessmentSkillRecord[] }>(
    '/api/assessments/skills',
    {
      method: 'GET',
      accessToken,
      cache: 'no-store',
    },
  );
  return data.skills;
}

/**
 * Lists the authenticated student's assessment history (newest first).
 */
export async function listAssessments(
  accessToken: string,
  skillId?: AssessmentSkillId,
): Promise<SkillAssessmentSummary[]> {
  const query = skillId ? `?skill_id=${encodeURIComponent(skillId)}` : '';
  const data = await requestJson<{ assessments: SkillAssessmentSummary[] }>(
    `/api/assessments${query}`,
    {
      method: 'GET',
      accessToken,
      cache: 'no-store',
    },
  );
  return data.assessments;
}

/**
 * Creates a new 10-question diagnostic assessment attempt in `in_progress`.
 */
export async function createAssessment(
  accessToken: string,
  skillId: AssessmentSkillId,
): Promise<SkillAssessmentDetail> {
  const body: CreateAssessmentRequest = { skill_id: skillId };
  const data = await requestJson<{ assessment: SkillAssessmentDetail }>(
    '/api/assessments',
    {
      method: 'POST',
      accessToken,
      body: JSON.stringify(body),
      cache: 'no-store',
    },
  );
  return data.assessment;
}

/**
 * Loads one owned assessment attempt. Correct answers and reference answers are
 * returned by the backend only after status reaches `completed`.
 */
export async function getAssessmentDetail(
  accessToken: string,
  assessmentId: string,
  options?: { signal?: AbortSignal },
): Promise<SkillAssessmentDetail> {
  const data = await requestJson<{ assessment: SkillAssessmentDetail }>(
    `/api/assessments/${encodeURIComponent(assessmentId)}`,
    {
      method: 'GET',
      accessToken,
      cache: 'no-store',
      signal: options?.signal,
    },
  );
  return data.assessment;
}

/**
 * Submits all 10 student answers for backend grading.
 */
export async function submitAssessment(
  accessToken: string,
  assessmentId: string,
  answers: SubmitAssessmentAnswerInput[],
): Promise<SkillAssessmentDetail> {
  const body: SubmitAssessmentRequest = { answers };
  const data = await requestJson<{ assessment: SkillAssessmentDetail }>(
    `/api/assessments/${encodeURIComponent(assessmentId)}/submit`,
    {
      method: 'POST',
      accessToken,
      body: JSON.stringify(body),
      cache: 'no-store',
    },
  );
  return data.assessment;
}

/**
 * Retries evaluation on the SAME assessment ID using preserved submitted answers.
 * Never creates a new assessment attempt.
 */
export async function retryAssessmentEvaluation(
  accessToken: string,
  assessmentId: string,
): Promise<SkillAssessmentDetail> {
  const data = await requestJson<{ assessment: SkillAssessmentDetail }>(
    `/api/assessments/${encodeURIComponent(assessmentId)}/retry`,
    {
      method: 'POST',
      accessToken,
      cache: 'no-store',
    },
  );
  return data.assessment;
}
