import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  calculateMilestoneCompletion,
  filterSafeSearchTerms,
  formatRoadmapFailureCode,
  formatRoadmapRunStatus,
  formatRoadmapTrackerSummary,
  formatTaskProgressStatus,
  formatTaskTypeLabel,
  groupTasksByWeek,
} from '../src/lib/roadmapPresentation.ts';
import type { RoadmapTask, RoadmapTaskProgressRecord } from '../shared/types.ts';

test('roadmapPresentation formats statuses, failure codes, and tracker summaries accurately', () => {
  assert.equal(formatRoadmapRunStatus('completed').label, 'Completed');
  assert.equal(formatRoadmapRunStatus('processing').label, 'Generating');
  assert.equal(formatRoadmapRunStatus('failed').label, 'Failed');

  assert.equal(formatTaskProgressStatus('pending').label, 'Pending');
  assert.equal(formatTaskProgressStatus('in_progress').label, 'In Progress');
  assert.equal(formatTaskProgressStatus('completed').label, 'Completed');

  assert.equal(formatTaskTypeLabel('assessment'), 'Diagnostic');
  assert.equal(formatTaskTypeLabel('project'), 'Project');

  assert.match(formatRoadmapFailureCode('GEMINI_RATE_LIMITED'), /rate limit/i);
  assert.match(formatRoadmapFailureCode('INVALID_GEMINI_URL_REJECTED'), /external link/i);

  assert.equal(formatRoadmapTrackerSummary(null, null), 'Not generated yet');
  assert.equal(
    formatRoadmapTrackerSummary(
      {
        total_tasks: 8,
        completed_tasks: 3,
        in_progress_tasks: 1,
        pending_tasks: 4,
        completion_percent: 38,
        completed_milestones: 1,
        total_milestones: 3,
      },
      'completed',
    ),
    '1/3 milestones · 3/8 tasks',
  );
});

test('filterSafeSearchTerms drops external URLs so invented links are never rendered', () => {
  const result = filterSafeSearchTerms([
    'PostgreSQL window functions official docs',
    'https://malicious.example.com/course',
    'www.fake-cert.com/pass',
    'REST API status codes guide',
    'ab', // too short
  ]);
  assert.deepEqual(result, [
    'PostgreSQL window functions official docs',
    'REST API status codes guide',
  ]);
});

test('calculateMilestoneCompletion and groupTasksByWeek compute accurate summaries', () => {
  const tasks: RoadmapTask[] = [
    {
      id: 't1',
      roadmap_id: 'r1',
      milestone_id: 'm1',
      task_key: 'k1',
      week_number: 2,
      sequence_order: 2,
      title: 'Task 2',
      description: 'Desc 2',
      task_type: 'practice',
      estimated_hours: 3,
      measurable_criteria: 'Criteria 2',
      resource_search_terms: ['SQL joins'],
      linked_assessment_skill_id: null,
      created_at: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 't2',
      roadmap_id: 'r1',
      milestone_id: 'm1',
      task_key: 'k2',
      week_number: 1,
      sequence_order: 1,
      title: 'Task 1',
      description: 'Desc 1',
      task_type: 'study',
      estimated_hours: 2.5,
      measurable_criteria: 'Criteria 1',
      resource_search_terms: ['SQL basics'],
      linked_assessment_skill_id: null,
      created_at: '2026-01-01T00:00:00.000Z',
    },
  ];

  const progressMap = new Map<string, RoadmapTaskProgressRecord>([
    [
      't2',
      {
        id: 'p1',
        student_id: 's1',
        roadmap_id: 'r1',
        task_id: 't2',
        status: 'completed',
        evidence_note: 'Done',
        started_at: '2026-01-01T00:00:00.000Z',
        completed_at: '2026-01-02T00:00:00.000Z',
        updated_at: '2026-01-02T00:00:00.000Z',
      },
    ],
  ]);

  const ms = calculateMilestoneCompletion('m1', tasks, progressMap);
  assert.deepEqual(ms, { completed: 1, total: 2, isComplete: false });

  const weeks = groupTasksByWeek(tasks);
  assert.equal(weeks.length, 2);
  assert.equal(weeks[0].weekNumber, 1);
  assert.equal(weeks[0].totalHours, 2.5);
  assert.equal(weeks[1].weekNumber, 2);
  assert.equal(weeks[1].totalHours, 3);
});

test('Learning Roadmap frontend components avoid unsafe HTML, browser popups, and fabricated external links', () => {
  const files = [
    'src/pages/RoadmapPage.tsx',
    'src/components/roadmap/RoadmapGeneratorForm.tsx',
    'src/components/roadmap/RoadmapDetailView.tsx',
    'src/components/roadmap/RoadmapHistoryList.tsx',
    'src/lib/roadmapsApi.ts',
    'src/lib/roadmapPresentation.ts',
  ];

  for (const rel of files) {
    const content = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.doesNotMatch(content, /dangerouslySetInnerHTML/);
    assert.doesNotMatch(content, /\bwindow\.(?:alert|open|confirm)\b/);
    assert.doesNotMatch(content, /href=["']https?:\/\//i);
  }
});

test('filterSafeSearchTerms blocks javascript:, data:, mailto:, and generic domain paths while keeping tech names', () => {
  const result = filterSafeSearchTerms([
    'Node.js event loop guide',
    'Next.js App Router docs',
    'javascript:alert(1)',
    'data:text/html,<h1>x</h1>',
    'mailto:admin@example.com',
    'stackoverflow.com/questions/12345',
    'bit.ly/3abcXYZ',
  ]);
  assert.deepEqual(result, ['Node.js event loop guide', 'Next.js App Router docs']);
});

test('formatRoadmapTrackerSummary never treats failed, pending, or processing roadmaps as completed evidence', () => {
  const fakeStats = {
    total_tasks: 12,
    completed_tasks: 12,
    in_progress_tasks: 0,
    pending_tasks: 0,
    completion_percent: 100,
    completed_milestones: 4,
    total_milestones: 4,
  };
  assert.equal(formatRoadmapTrackerSummary(fakeStats, 'failed'), 'Generation failed');
  assert.equal(formatRoadmapTrackerSummary(fakeStats, 'pending'), 'Generating roadmap');
  assert.equal(formatRoadmapTrackerSummary(fakeStats, 'processing'), 'Generating roadmap');
  assert.equal(
    formatRoadmapTrackerSummary({ ...fakeStats, total_tasks: 0, completed_tasks: 0 }, 'completed'),
    'Generated · 0 tasks',
  );
});

test('RoadmapPage and DashboardPage guard against stale account-switch state and silent list errors', () => {
  const roadmapPage = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/RoadmapPage.tsx'),
    'utf8',
  );
  assert.match(roadmapPage, /const appliedRoleParamRef = useRef\(false\);/);
  assert.match(roadmapPage, /fetchRoadmapList\(accessToken\),\s*\]\);/);
  assert.doesNotMatch(
    roadmapPage,
    /fetchRoadmapList\(accessToken\)\.catch\(\(\) => \(\{ roadmaps: \[\]/,
  );
  // Ensure handleGenerate and handleUpdateTaskProgress capture loadEpochRef
  const epochChecks = roadmapPage.match(/if \(loadEpochRef\.current !== epoch\) return;/g) ?? [];
  assert.ok(epochChecks.length >= 6, `Expected >=6 epoch guards, got ${epochChecks.length}`);

  const dashboardPage = fs.readFileSync(
    path.resolve(process.cwd(), 'src/pages/DashboardPage.tsx'),
    'utf8',
  );
  assert.match(
    dashboardPage,
    /useEffect\(\(\) => \{\s*setLatestRoadmap\(null\);/,
  );
  assert.match(
    dashboardPage,
    /const roadmapVerified =\s*latestRoadmap\?\.status === 'completed' && latestRoadmap\.progress\.total_tasks > 0;/,
  );
});

