import type {
  GenerateRoadmapRequest,
  LearningRoadmapRunDetail,
  LearningRoadmapRunSummary,
  RoadmapContextResponse,
  RoadmapProgressStats,
  RoadmapTaskProgressRecord,
  UpdateRoadmapTaskProgressRequest,
} from '../../shared/types.ts';
import { requestJson } from './api.ts';

export function fetchRoadmapContext(
  accessToken: string,
  signal?: AbortSignal,
): Promise<RoadmapContextResponse> {
  return requestJson<RoadmapContextResponse>('/api/roadmaps/context', {
    method: 'GET',
    accessToken,
    signal,
    cache: 'no-store',
  });
}

export function fetchRoadmapList(
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ roadmaps: LearningRoadmapRunSummary[] }> {
  return requestJson<{ roadmaps: LearningRoadmapRunSummary[] }>('/api/roadmaps', {
    method: 'GET',
    accessToken,
    signal,
    cache: 'no-store',
  });
}

export function fetchRoadmapDetail(
  accessToken: string,
  roadmapId: string,
  signal?: AbortSignal,
): Promise<{ roadmap: LearningRoadmapRunDetail }> {
  return requestJson<{ roadmap: LearningRoadmapRunDetail }>(
    `/api/roadmaps/${encodeURIComponent(roadmapId)}`,
    {
      method: 'GET',
      accessToken,
      signal,
      cache: 'no-store',
    },
  );
}

export function generateRoadmap(
  accessToken: string,
  payload: GenerateRoadmapRequest,
  signal?: AbortSignal,
): Promise<{ roadmap: LearningRoadmapRunDetail }> {
  return requestJson<{ roadmap: LearningRoadmapRunDetail }>('/api/roadmaps/generate', {
    method: 'POST',
    accessToken,
    body: JSON.stringify(payload),
    signal,
    cache: 'no-store',
  });
}

export function updateRoadmapTaskProgress(
  accessToken: string,
  roadmapId: string,
  taskId: string,
  payload: UpdateRoadmapTaskProgressRequest,
  signal?: AbortSignal,
): Promise<{
  task_progress: RoadmapTaskProgressRecord;
  progress: RoadmapProgressStats;
}> {
  return requestJson<{
    task_progress: RoadmapTaskProgressRecord;
    progress: RoadmapProgressStats;
  }>(
    `/api/roadmaps/${encodeURIComponent(roadmapId)}/tasks/${encodeURIComponent(taskId)}/progress`,
    {
      method: 'PUT',
      accessToken,
      body: JSON.stringify(payload),
      signal,
      cache: 'no-store',
    },
  );
}
