import type {
  CareerProfileResponse,
  CareerRecommendationRunDetail,
  CareerRecommendationRunSummary,
  CareerRoleRecord,
  GenerateCareerRecommendationsRequest,
  StudentCareerPreferences,
  UpdateCareerPreferencesRequest,
} from '../../shared/types.ts';
import { requestJson } from './api.ts';

/**
 * Lists all active career roles from the backend catalog.
 */
export async function listCareerRoles(
  accessToken: string,
  options?: { signal?: AbortSignal },
): Promise<CareerRoleRecord[]> {
  const data = await requestJson<{ roles: CareerRoleRecord[] }>('/api/careers/roles', {
    method: 'GET',
    accessToken,
    cache: 'no-store',
    signal: options?.signal,
  });
  return data.roles;
}

/**
 * Fetches the authenticated student's career profile, structured preferences,
 * and strictly completed-only evidence snapshot (resume + assessments).
 */
export async function getCareerProfile(
  accessToken: string,
  options?: { signal?: AbortSignal },
): Promise<CareerProfileResponse> {
  return requestJson<CareerProfileResponse>('/api/careers/profile', {
    method: 'GET',
    accessToken,
    cache: 'no-store',
    signal: options?.signal,
  });
}

/**
 * Saves the authenticated student's career interests, preferred domains, and target role IDs.
 */
export async function updateCareerPreferences(
  accessToken: string,
  input: UpdateCareerPreferencesRequest,
): Promise<StudentCareerPreferences> {
  const data = await requestJson<{ preferences: StudentCareerPreferences }>(
    '/api/careers/preferences',
    {
      method: 'PUT',
      accessToken,
      body: JSON.stringify(input),
      cache: 'no-store',
    },
  );
  return data.preferences;
}

/**
 * Triggers a new personalized career recommendation run.
 */
export async function generateCareerRecommendations(
  accessToken: string,
  input: GenerateCareerRecommendationsRequest = {},
): Promise<CareerRecommendationRunDetail> {
  const data = await requestJson<{ run: CareerRecommendationRunDetail }>(
    '/api/careers/recommendations/generate',
    {
      method: 'POST',
      accessToken,
      body: JSON.stringify(input),
      cache: 'no-store',
    },
  );
  return data.run;
}

/**
 * Lists the authenticated student's recommendation run history (newest first).
 */
export async function listCareerRecommendationRuns(
  accessToken: string,
  options?: { signal?: AbortSignal },
): Promise<CareerRecommendationRunSummary[]> {
  const data = await requestJson<{ runs: CareerRecommendationRunSummary[] }>(
    '/api/careers/recommendations',
    {
      method: 'GET',
      accessToken,
      cache: 'no-store',
      signal: options?.signal,
    },
  );
  return data.runs;
}

/**
 * Fetches one owned recommendation run along with its ranked recommendations.
 */
export async function getCareerRecommendationRunDetail(
  accessToken: string,
  runId: string,
  options?: { signal?: AbortSignal },
): Promise<CareerRecommendationRunDetail> {
  const data = await requestJson<{ run: CareerRecommendationRunDetail }>(
    `/api/careers/recommendations/${encodeURIComponent(runId)}`,
    {
      method: 'GET',
      accessToken,
      cache: 'no-store',
      signal: options?.signal,
    },
  );
  return data.run;
}
