import type {
  CreateMentorSessionRequest,
  MentorContextResponse,
  MentorSessionDetail,
  MentorSessionStatus,
  MentorSessionSummary,
  SendMentorMessageResponse,
  UpdateMentorSessionRequest,
} from '../../shared/types.ts';
import { requestJson } from './api.ts';

export function fetchMentorContext(
  accessToken: string,
  signal?: AbortSignal,
): Promise<MentorContextResponse> {
  return requestJson<MentorContextResponse>('/api/mentor/context', {
    method: 'GET',
    accessToken,
    signal,
    cache: 'no-store',
  });
}

export function fetchMentorSessions(
  accessToken: string,
  status: MentorSessionStatus | 'all' = 'active',
  signal?: AbortSignal,
): Promise<{ sessions: MentorSessionSummary[] }> {
  return requestJson<{ sessions: MentorSessionSummary[] }>(
    `/api/mentor/sessions?status=${encodeURIComponent(status)}`,
    {
      method: 'GET',
      accessToken,
      signal,
      cache: 'no-store',
    },
  );
}

export function fetchMentorSessionDetail(
  accessToken: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<{ session: MentorSessionDetail }> {
  return requestJson<{ session: MentorSessionDetail }>(
    `/api/mentor/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'GET',
      accessToken,
      signal,
      cache: 'no-store',
    },
  );
}

export function createMentorSession(
  accessToken: string,
  payload: CreateMentorSessionRequest,
  signal?: AbortSignal,
): Promise<{ session: MentorSessionDetail }> {
  return requestJson<{ session: MentorSessionDetail }>('/api/mentor/sessions', {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
    signal,
    cache: 'no-store',
  });
}

export function updateMentorSession(
  accessToken: string,
  sessionId: string,
  payload: UpdateMentorSessionRequest,
  signal?: AbortSignal,
): Promise<{ session: MentorSessionSummary }> {
  return requestJson<{ session: MentorSessionSummary }>(
    `/api/mentor/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'PATCH',
      accessToken,
      body: JSON.stringify(payload),
      signal,
      cache: 'no-store',
    },
  );
}

export function deleteMentorSession(
  accessToken: string,
  sessionId: string,
  signal?: AbortSignal,
): Promise<{ deleted: true; id: string }> {
  return requestJson<{ deleted: true; id: string }>(
    `/api/mentor/sessions/${encodeURIComponent(sessionId)}`,
    {
      method: 'DELETE',
      accessToken,
      signal,
      cache: 'no-store',
    },
  );
}

export function sendMentorMessage(
  accessToken: string,
  sessionId: string,
  message: string,
  signal?: AbortSignal,
): Promise<SendMentorMessageResponse> {
  return requestJson<SendMentorMessageResponse>(
    `/api/mentor/sessions/${encodeURIComponent(sessionId)}/messages`,
    {
      method: 'POST',
      accessToken,
      body: JSON.stringify({ message }),
      signal,
      cache: 'no-store',
    },
  );
}
