import type {
  AnalyzeResumeRequest,
  ApiErrorResponse,
  DeleteResumeResult,
  ResumeAnalysisRecord,
  ResumeDetail,
  ResumeSummary,
  ResumeVersion,
} from '../../shared/types.ts';
import { ApiClientError } from './api.ts';

async function parseResponse<T>(response: Response): Promise<T> {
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

export async function listResumes(accessToken: string): Promise<ResumeSummary[]> {
  const res = await fetch('/api/resumes', {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });
  const data = await parseResponse<{ resumes: ResumeSummary[] }>(res);
  return data.resumes;
}

export async function getResumeDetail(
  accessToken: string,
  resumeId: string,
): Promise<ResumeDetail> {
  const res = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });
  const data = await parseResponse<{ resume: ResumeDetail }>(res);
  return data.resume;
}

export async function createResume(
  accessToken: string,
  input: { title: string; set_active?: boolean },
): Promise<ResumeSummary> {
  const res = await fetch('/api/resumes', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  const data = await parseResponse<{ resume: ResumeSummary }>(res);
  return data.resume;
}

export async function setActiveResume(
  accessToken: string,
  resumeId: string,
): Promise<Omit<ResumeSummary, 'version_count' | 'latest_version'>> {
  const res = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}/set-active`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
  });
  const data = await parseResponse<{
    resume: Omit<ResumeSummary, 'version_count' | 'latest_version'>;
  }>(res);
  return data.resume;
}

export async function deleteResume(
  accessToken: string,
  resumeId: string,
): Promise<DeleteResumeResult> {
  const res = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}`, {
    method: 'DELETE',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
  });
  return parseResponse<DeleteResumeResult>(res);
}

/**
 * Uploads a PDF or DOCX resume version using FormData.
 * Intentionally omits Content-Type so the browser sets the multipart boundary.
 */
export async function uploadResumeVersion(
  accessToken: string,
  resumeId: string,
  file: File,
): Promise<ResumeVersion> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}/versions`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: formData,
  });

  const data = await parseResponse<{ version: ResumeVersion }>(res);
  return data.version;
}

export async function listResumeAnalyses(
  accessToken: string,
  resumeId: string,
): Promise<ResumeAnalysisRecord[]> {
  const res = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}/analyses`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });
  const data = await parseResponse<{ analyses: ResumeAnalysisRecord[] }>(res);
  return data.analyses;
}

export async function analyzeResume(
  accessToken: string,
  resumeId: string,
  input: AnalyzeResumeRequest,
): Promise<ResumeAnalysisRecord> {
  const res = await fetch(`/api/resumes/${encodeURIComponent(resumeId)}/analyze`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify(input),
  });
  const data = await parseResponse<{ analysis: ResumeAnalysisRecord }>(res);
  return data.analysis;
}
