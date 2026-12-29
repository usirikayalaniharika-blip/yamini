import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  filterSafeMentorPrompts,
  formatCertaintyBadge,
  formatMentorFailureCode,
  formatMentorFocusLabel,
  formatMentorTimestamp,
  formatSuggestionCategoryLabel,
  MENTOR_STARTER_PROMPTS,
} from '../src/lib/mentorPresentation.ts';

test('mentorPresentation formats labels, badges, failure codes, and timestamps cleanly', () => {
  assert.equal(formatMentorFocusLabel('career_goal'), 'Career Goals');
  assert.equal(formatMentorFocusLabel('roadmap_guidance'), 'Roadmap Guidance');
  assert.equal(formatMentorFocusLabel('interview_prep'), 'Interview Prep');

  assert.equal(formatCertaintyBadge('verified_evidence').label, 'Verified Evidence');
  assert.equal(formatCertaintyBadge('claimed_only').label, 'Claimed Only');
  assert.equal(formatCertaintyBadge('missing_evidence').label, 'Missing Evidence');

  assert.equal(formatSuggestionCategoryLabel('project'), 'Project');
  assert.equal(formatSuggestionCategoryLabel('interview'), 'Interview');

  assert.match(formatMentorFailureCode('GEMINI_RATE_LIMITED'), /rate limit/i);
  assert.match(formatMentorFailureCode('GEMINI_TIMEOUT'), /timed out/i);
  assert.match(formatMentorFailureCode('INVALID_GEMINI_URL_REJECTED'), /external link/i);
  assert.match(formatMentorFailureCode('MENTOR_BUSY'), /previous message/i);

  assert.equal(formatMentorTimestamp(null), '—');
  assert.equal(formatMentorTimestamp('not-a-date'), '—');
  assert.notEqual(formatMentorTimestamp('2026-02-01T10:30:00.000Z'), '—');
});

test('filterSafeMentorPrompts blocks external URLs, dangerous schemes, and bare domain paths while keeping Node.js', () => {
  const filtered = filterSafeMentorPrompts([
    'Explain event loop behavior in Node.js',
    'https://malicious.example.com/phish',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'mailto:fake@example.com',
    'github.com/untrusted/repo',
    'scam-courses.com',
    'evil.xyz/free',
    'short',
    'How do I build a Next.js portfolio project?',
  ]);

  assert.deepEqual(filtered, [
    'Explain event loop behavior in Node.js',
    'How do I build a Next.js portfolio project?',
  ]);
  assert.ok(MENTOR_STARTER_PROMPTS.length >= 4);
  for (const starter of MENTOR_STARTER_PROMPTS) {
    assert.ok(starter.prompt.length >= 12);
  }
});

test('Step 7 mentor frontend files satisfy safety and account-switch isolation invariants', () => {
  const files = [
    'src/pages/MentorPage.tsx',
    'src/components/mentor/MentorSessionSidebar.tsx',
    'src/components/mentor/MentorContextPanel.tsx',
    'src/components/mentor/MentorMessageList.tsx',
    'src/lib/mentorPresentation.ts',
    'src/lib/mentorApi.ts',
  ];

  for (const relPath of files) {
    const content = fs.readFileSync(path.resolve(relPath), 'utf8');
    assert.doesNotMatch(
      content,
      /dangerouslySetInnerHTML/,
      `${relPath} must not use dangerouslySetInnerHTML`,
    );
    assert.doesNotMatch(
      content,
      /\bwindow\.(?:alert|confirm|open)\s*\(/,
      `${relPath} must not use window.alert/confirm/open`,
    );
    assert.doesNotMatch(
      content,
      /href\s*=\s*["']https?:\/\//i,
      `${relPath} must not render hardcoded external href links`,
    );
  }

  const mentorPage = fs.readFileSync(path.resolve('src/pages/MentorPage.tsx'), 'utf8');
  assert.match(mentorPage, /loadEpochRef/);
  assert.match(mentorPage, /detailRequestIdRef/);
  assert.match(mentorPage, /activeAbortRef\.current\?\.abort\(\)/);
  assert.match(mentorPage, /detailAbortRef\.current\?\.abort\(\)/);
  assert.match(mentorPage, /setContextData\(null\)/);
  assert.match(mentorPage, /setSessions\(\[\]\)/);
  assert.match(mentorPage, /setSelectedSessionId\(null\)/);
  assert.match(mentorPage, /setSelectedDetail\(null\)/);
  assert.match(mentorPage, /setDraftMessage\(''\)/);
});
