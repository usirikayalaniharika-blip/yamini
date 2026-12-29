import type {
  CompanyCatalogFiltersResponse,
  CompanyDataSource,
  CompanyExperienceLevel,
  CompanyFitContextResponse,
  CompanyFitRunDetail,
  CompanyFitRunSummary,
  GenerateCompanyFitRequest,
} from '../../shared/types.ts';
import { requestJson } from './api.ts';

export interface CompanyRoleFilterQuery {
  domain?: string;
  company_id?: string;
  role_id?: string;
  skill?: string;
  experience_level?: CompanyExperienceLevel;
  data_source?: CompanyDataSource;
  search?: string;
}

function toQueryString(filters?: CompanyRoleFilterQuery): string {
  if (!filters) return '';
  const params = new URLSearchParams();
  if (filters.domain) params.set('domain', filters.domain);
  if (filters.company_id) params.set('company_id', filters.company_id);
  if (filters.role_id) params.set('role_id', filters.role_id);
  if (filters.skill) params.set('skill', filters.skill);
  if (filters.experience_level) params.set('experience_level', filters.experience_level);
  if (filters.data_source) params.set('data_source', filters.data_source);
  if (filters.search) params.set('search', filters.search);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function fetchCompanyFitContext(
  accessToken: string,
  signal?: AbortSignal,
): Promise<CompanyFitContextResponse> {
  return requestJson<CompanyFitContextResponse>('/api/company-fit/context', {
    method: 'GET',
    accessToken,
    cache: 'no-store',
    signal,
  });
}

export async function fetchCompanyRoleCatalog(
  accessToken: string,
  filters?: CompanyRoleFilterQuery,
  signal?: AbortSignal,
): Promise<CompanyCatalogFiltersResponse> {
  return requestJson<CompanyCatalogFiltersResponse>(
    `/api/company-fit/roles${toQueryString(filters)}`,
    {
      method: 'GET',
      accessToken,
      cache: 'no-store',
      signal,
    },
  );
}

export async function generateCompanyFitMatches(
  accessToken: string,
  input: GenerateCompanyFitRequest = {},
): Promise<CompanyFitRunDetail> {
  const data = await requestJson<{ run: CompanyFitRunDetail }>(
    '/api/company-fit/matches/generate',
    {
      method: 'POST',
      accessToken,
      body: JSON.stringify(input),
      cache: 'no-store',
    },
  );
  return data.run;
}

export async function listCompanyFitRuns(
  accessToken: string,
  signal?: AbortSignal,
): Promise<CompanyFitRunSummary[]> {
  const data = await requestJson<{ runs: CompanyFitRunSummary[] }>('/api/company-fit/matches', {
    method: 'GET',
    accessToken,
    cache: 'no-store',
    signal,
  });
  return data.runs;
}

export async function fetchCompanyFitRunDetail(
  accessToken: string,
  runId: string,
  signal?: AbortSignal,
): Promise<CompanyFitRunDetail> {
  const data = await requestJson<{ run: CompanyFitRunDetail }>(
    `/api/company-fit/matches/${encodeURIComponent(runId)}`,
    {
      method: 'GET',
      accessToken,
      cache: 'no-store',
      signal,
    },
  );
  return data.run;
}
