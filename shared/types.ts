export const ACADEMIC_YEARS = [
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year',
  '5th Year',
  'Postgraduate',
  'Recent Graduate',
] as const;

export type AcademicYear = (typeof ACADEMIC_YEARS)[number];

export interface StudentProfile {
  id: string;
  full_name: string;
  email: string;
  college: string;
  branch: string;
  academic_year: AcademicYear;
  career_interest: string;
  created_at: string;
  updated_at: string;
}

export interface StudentProfileInput {
  full_name: string;
  college: string;
  branch: string;
  academic_year: AcademicYear;
  career_interest: string;
}

export interface PublicRuntimeConfig {
  supabaseConfigured: boolean;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  geminiConfigured: boolean;
  geminiModel: string;
  appUrl: string | null;
}

export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: Record<string, string>;
  };
}

export interface GeminiTestResult {
  ok: boolean;
  model: string;
  latencyMs: number;
  responseText: string;
  attempts: number;
  timestamp: string;
}

export interface HealthStatus {
  status: 'ok';
  timestamp: string;
  environment: string;
  services: {
    geminiApiKeyConfigured: boolean;
    geminiModel: string;
    supabaseUrlConfigured: boolean;
    supabaseAnonKeyConfigured: boolean;
    supabaseServiceRoleConfigured: boolean;
    appUrlConfigured: boolean;
  };
}

export const RESUME_MAX_FILE_BYTES = 10 * 1024 * 1024;
export const RESUME_ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;

export type ResumeMimeType = (typeof RESUME_ALLOWED_MIME_TYPES)[number];

export interface ResumeVersion {
  id: string;
  resume_id: string;
  version_number: number;
  original_filename: string;
  file_type: ResumeMimeType;
  file_size: number;
  file_hash: string;
  created_at: string;
}

export interface ResumeSummary {
  id: string;
  student_id: string;
  title: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  version_count: number;
  latest_version: ResumeVersion | null;
}

export interface ResumeDetail {
  id: string;
  student_id: string;
  title: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  versions: ResumeVersion[];
}

export interface DeleteResumeResult {
  deleted: true;
  id: string;
  deleted_files: number;
}

export type ResumeAnalysisStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type EvidenceClassification = 'claimed' | 'demonstrated' | 'verified';

export interface SkillEvidenceItem {
  skill: string;
  classification: EvidenceClassification;
  evidence_snippet: string | null;
  note: string;
}

export interface ScoreCriterionItem {
  criterion: string;
  status: 'strong' | 'partial' | 'missing';
  explanation: string;
  evidence_snippet: string | null;
}

export interface ResumeScoreSummary {
  score: number;
  explanation: string;
  criteria: ScoreCriterionItem[];
}

export interface ResumeEducationItem {
  institution: string;
  degree: string;
  field_of_study: string | null;
  timeframe: string | null;
  details: string | null;
}

export interface ResumeProjectItem {
  title: string;
  description: string;
  technologies: string[];
  evidence_snippet: string | null;
}

export interface ResumeExperienceItem {
  role: string;
  organization: string;
  timeframe: string | null;
  highlights: string[];
  kind: 'experience' | 'internship';
}

export interface ResumeExtractedData {
  summary?: string;
  quality_assessment?: ResumeScoreSummary;
  alignment_assessment?: ResumeScoreSummary & {
    target_role: string;
    disclaimer: string;
  };
  education?: ResumeEducationItem[];
  technical_skills?: SkillEvidenceItem[];
  soft_skills?: SkillEvidenceItem[];
  projects?: ResumeProjectItem[];
  experience?: ResumeExperienceItem[];
  internships?: ResumeExperienceItem[];
  certifications?: string[];
  achievements?: string[];
  relevant_activities?: string[];
  strengths?: string[];
  missing_sections?: string[];
  missing_role_skills?: string[];
  evidence_policy_note?: string;
  prompt_injection_flagged?: boolean;
  extraction_meta?: {
    source_type: 'pdf' | 'docx';
    extracted_chars: number;
    truncated: boolean;
    page_count?: number;
  };
  model?: string;
}

export interface ResumeSuggestionItem {
  category: 'quality' | 'alignment' | 'skills' | 'projects' | 'experience' | 'formatting';
  priority: 'high' | 'medium' | 'low';
  title: string;
  action: string;
  evidence_gap: string | null;
}

export interface ResumeAnalysisRecord {
  id: string;
  resume_version_id: string;
  version_number: number | null;
  original_filename: string | null;
  analysis_number: number;
  career_role: string;
  status: ResumeAnalysisStatus;
  quality_score: number | null;
  alignment_score: number | null;
  extracted_data: ResumeExtractedData;
  suggestions: ResumeSuggestionItem[];
  error_code: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface AnalyzeResumeRequest {
  career_role: string;
  version_id?: string;
}

export const ASSESSMENT_SKILL_IDS = [
  'sql-databases',
  'data-structures-algorithms',
  'rest-apis-backend',
  'javascript-typescript',
  'git-software-engineering',
] as const;

export type AssessmentSkillId = (typeof ASSESSMENT_SKILL_IDS)[number];
export type AssessmentDifficulty = 'easy' | 'medium' | 'hard' | 'advanced';
export type AssessmentQuestionType = 'mcq' | 'descriptive';
export type AssessmentStatus = 'in_progress' | 'evaluating' | 'completed' | 'failed';
export type ProficiencyBand = 'Beginner' | 'Developing' | 'Intermediate' | 'Strong';
export type AssessmentEvaluationSource = 'deterministic_mcq' | 'gemini_rubric';

export interface AssessmentSkillRecord {
  id: string;
  name: string;
  category: string;
  description: string;
  display_order: number;
  attempts_count: number;
  completed_count: number;
  best_score: number | null;
  latest_attempt_status: AssessmentStatus | null;
  latest_attempt_id: string | null;
}

export interface AssessmentMcqOption {
  id: string;
  text: string;
}

export interface AssessmentCriterionScore {
  criterion: string;
  max_points: number;
  points_awarded: number;
  rationale: string;
}

/**
 * Student-facing question snapshot. Intentionally omits correct_option_id,
 * rubric_criteria, and reference_answer.
 */
export interface AssessmentQuestionPublic {
  id: string;
  question_number: number;
  difficulty: AssessmentDifficulty;
  question_type: AssessmentQuestionType;
  prompt: string;
  options: AssessmentMcqOption[] | null;
  max_marks: number;
}

export interface AssessmentAnswerPublic {
  id: string;
  question_id: string;
  selected_option_id: string | null;
  response_text: string | null;
  marks_awarded: number | null;
  evaluation_source: AssessmentEvaluationSource | null;
  criterion_scores: AssessmentCriterionScore[];
  feedback: string | null;
  submitted_at: string;
  evaluated_at: string | null;
}

export interface AssessmentDifficultyBreakdown {
  difficulty: AssessmentDifficulty;
  questions: number;
  score: number;
  max_score: number;
}

export interface AssessmentResultSummary {
  assessment_type?: 'internal_diagnostic';
  disclaimer?: string;
  mcq_correct_count?: number;
  mcq_total_count?: number;
  descriptive_total_count?: number;
  difficulty_breakdown?: AssessmentDifficultyBreakdown[];
  strengths?: string[];
  areas_for_improvement?: string[];
  model?: string;
  prompt_injection_flagged?: boolean;
}

export interface SkillAssessmentSummary {
  id: string;
  student_id: string;
  skill_id: string;
  skill_name?: string;
  attempt_number: number;
  question_bank_version: string;
  assessment_type: 'internal_diagnostic';
  status: AssessmentStatus;
  total_questions: number;
  max_score: number;
  mcq_score: number | null;
  descriptive_score: number | null;
  total_score: number | null;
  proficiency_band: ProficiencyBand | null;
  result_summary: AssessmentResultSummary;
  error_code: string | null;
  retry_count: number;
  created_at: string;
  submitted_at: string | null;
  last_failed_at: string | null;
  completed_at: string | null;
}

export interface AssessmentCompletedReviewItem {
  question_id: string;
  correct_option_id: string | null;
  reference_answer: string | null;
}

export interface SkillAssessmentDetail extends SkillAssessmentSummary {
  questions: AssessmentQuestionPublic[];
  answers: AssessmentAnswerPublic[];
  review: AssessmentCompletedReviewItem[] | null;
}

export interface CreateAssessmentRequest {
  skill_id: AssessmentSkillId;
}

export interface SubmitAssessmentAnswerInput {
  question_id: string;
  selected_option_id?: string | null;
  response_text?: string | null;
}

export interface SubmitAssessmentRequest {
  answers: SubmitAssessmentAnswerInput[];
}

// =============================================================================
// Phase B Step 5: Career Recommendation Engine Types
// =============================================================================

export const CAREER_ROLE_IDS = [
  'ai-engineer',
  'machine-learning-engineer',
  'data-analyst',
  'data-scientist',
  'software-developer',
  'frontend-developer',
  'backend-developer',
  'full-stack-developer',
  'cloud-engineer',
  'cybersecurity-analyst',
] as const;

export type CareerRoleId = (typeof CAREER_ROLE_IDS)[number];

export const CAREER_DOMAINS = [
  'AI & Machine Learning',
  'Data & Analytics',
  'Software Engineering',
  'Cloud & Infrastructure',
  'Security',
] as const;

export type CareerDomain = (typeof CAREER_DOMAINS)[number];
export type CareerSkillImportance = 'core' | 'supporting';
export type CareerSkillEvidenceStatus = 'demonstrated' | 'claimed' | 'not_yet_assessed';
export type CareerConfidenceLevel = 'low' | 'medium' | 'high';
export type CareerRecommendationRunStatus = 'pending' | 'processing' | 'completed' | 'failed';

export interface CareerRoleRequiredSkill {
  name: string;
  category: string;
  importance: CareerSkillImportance;
  mapped_assessment_skill_id: string | null;
  aliases?: string[];
}

export interface CareerRoleRecord {
  id: string;
  title: string;
  domain: string;
  overview: string;
  required_skills: CareerRoleRequiredSkill[];
  typical_responsibilities: string[];
  related_assessment_skill_ids: string[];
  roadmap_slug: string;
  display_order: number;
}

export interface StudentCareerPreferences {
  student_id: string;
  career_interests: string[];
  preferred_domains: string[];
  target_role_ids: string[];
  updated_at: string | null;
}

export interface UpdateCareerPreferencesRequest {
  career_interests: string[];
  preferred_domains: string[];
  target_role_ids: string[];
}

export interface CareerResumeEvidenceSummary {
  analysis_id: string;
  resume_version_id: string;
  career_role: string;
  quality_score: number;
  alignment_score: number;
  completed_at: string;
  demonstrated_skills: string[];
  claimed_skills: string[];
  project_count: number;
  internship_count: number;
  experience_count: number;
  prompt_injection_flagged: boolean;
}

export interface CareerAssessmentEvidenceSummary {
  assessment_id: string;
  skill_id: string;
  skill_name: string;
  attempt_number: number;
  total_score: number;
  proficiency_band: ProficiencyBand;
  assessment_type: 'internal_diagnostic';
  completed_at: string;
  strengths: string[];
  areas_for_improvement: string[];
}

export interface CareerEvidenceSnapshot {
  profile_available: boolean;
  branch: string | null;
  academic_year: string | null;
  primary_career_interest: string | null;
  preferences: {
    career_interests: string[];
    preferred_domains: string[];
    target_role_ids: string[];
  };
  resume_analysis: CareerResumeEvidenceSummary | null;
  completed_assessments: CareerAssessmentEvidenceSummary[];
  missing_evidence: string[];
  generated_from_completed_only: true;
}

export interface CareerProfileResponse {
  profile: StudentProfile | null;
  preferences: StudentCareerPreferences;
  evidence: CareerEvidenceSnapshot;
  scoring_version: string;
  disclaimer: string;
}

export interface CareerMatchedSkillItem {
  skill: string;
  evidence_status: 'demonstrated' | 'claimed';
  source: 'skill_assessment' | 'resume_analysis' | 'resume_project';
  evidence_note: string;
}

export interface CareerMissingSkillItem {
  skill: string;
  importance: CareerSkillImportance;
  assessment_available: boolean;
  mapped_assessment_skill_id: string | null;
}

export interface CareerNotAssessedSkillItem {
  skill: string;
  reason: string;
  mapped_assessment_skill_id: string | null;
}

export interface CareerDevelopmentPriority {
  priority: 'high' | 'medium' | 'low';
  title: string;
  action: string;
  linked_skill_id: string | null;
}

export interface CareerRecommendationItem {
  id: string;
  run_id: string;
  role_id: string;
  role_title?: string;
  role_domain?: string;
  role_overview?: string;
  required_skills?: CareerRoleRequiredSkill[];
  rank_order: number;
  suitability_score: number;
  evidence_score: number;
  interest_alignment_score: number;
  confidence_level: CareerConfidenceLevel;
  rationale: string;
  matching_skills: CareerMatchedSkillItem[];
  missing_skills: CareerMissingSkillItem[];
  not_yet_assessed_skills: CareerNotAssessedSkillItem[];
  development_priorities: CareerDevelopmentPriority[];
  recommended_next_steps: string[];
  roadmap_entry_key: string;
  created_at: string;
}

export interface CareerRecommendationRunSummary {
  id: string;
  student_id: string;
  run_number: number;
  status: CareerRecommendationRunStatus;
  expected_recommendations_count: number | null;
  scoring_version: string;
  model_name: string | null;
  disclaimer: string;
  prompt_injection_flagged: boolean;
  error_code: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface CareerRecommendationRunDetail extends CareerRecommendationRunSummary {
  evidence_snapshot: CareerEvidenceSnapshot;
  recommendations: CareerRecommendationItem[];
}

export interface GenerateCareerRecommendationsRequest {
  max_recommendations?: number;
}

// =============================================================================
// Phase B — Step 6: Learning Roadmap Generator
// =============================================================================

export const ROADMAP_RUN_STATUSES = [
  'pending',
  'processing',
  'completed',
  'failed',
] as const;

export type RoadmapRunStatus = (typeof ROADMAP_RUN_STATUSES)[number];

export const ROADMAP_TASK_TYPES = [
  'study',
  'practice',
  'project',
  'assessment',
  'review',
] as const;

export type RoadmapTaskType = (typeof ROADMAP_TASK_TYPES)[number];

export const ROADMAP_PROGRESS_STATUSES = [
  'pending',
  'in_progress',
  'completed',
] as const;

export type RoadmapProgressStatus = (typeof ROADMAP_PROGRESS_STATUSES)[number];

export const WEEKLY_HOURS_OPTIONS = [4, 6, 8, 10, 12, 16, 20] as const;
export const MIN_WEEKLY_HOURS = 2;
export const MAX_WEEKLY_HOURS = 40;
export const MIN_ROADMAP_DURATION_WEEKS = 2;
export const MAX_ROADMAP_DURATION_WEEKS = 24;

export interface RoadmapSkillStatusItem {
  skill: string;
  importance: CareerSkillImportance;
  evidence_status: 'demonstrated' | 'claimed' | 'missing' | 'not_yet_assessed';
  source: 'skill_assessment' | 'resume_analysis' | 'resume_project' | 'role_requirement';
  mapped_assessment_skill_id: string | null;
  detail: string;
}

export interface RoadmapEvidenceSnapshot {
  target_role_id: string;
  target_role_title: string;
  target_role_domain: string;
  weekly_hours: number;
  duration_weeks: number;
  profile_available: boolean;
  branch: string | null;
  academic_year: string | null;
  primary_career_interest: string | null;
  source_recommendation_run_id: string | null;
  source_recommendation_rank: number | null;
  resume_analysis: {
    analysis_id: string;
    career_role: string;
    quality_score: number;
    alignment_score: number;
    completed_at: string;
    demonstrated_skills: string[];
    claimed_skills: string[];
    prompt_injection_flagged: boolean;
  } | null;
  completed_assessments: CareerAssessmentEvidenceSummary[];
  demonstrated_skills: RoadmapSkillStatusItem[];
  claimed_skills: RoadmapSkillStatusItem[];
  missing_skills: RoadmapSkillStatusItem[];
  not_yet_assessed_skills: RoadmapSkillStatusItem[];
  role_required_skills: string[];
  missing_evidence: string[];
  generated_from_completed_only: true;
}

export interface RoadmapPracticalProject {
  title: string;
  summary: string;
  deliverable: string;
  verification_method: string;
}

export interface RoadmapCheckpoint {
  title: string;
  verification_prompt: string;
  pass_criteria: string;
  linked_assessment_skill_id: string | null;
}

export interface RoadmapMilestone {
  id: string;
  roadmap_id: string;
  milestone_number: number;
  title: string;
  objective: string;
  week_start: number;
  week_end: number;
  focus_skills: string[];
  practical_project: RoadmapPracticalProject;
  checkpoint: RoadmapCheckpoint;
  completion_criteria: string[];
  linked_assessment_skill_id: string | null;
  created_at: string;
}

export interface RoadmapTask {
  id: string;
  roadmap_id: string;
  milestone_id: string;
  task_key: string;
  week_number: number;
  sequence_order: number;
  title: string;
  description: string;
  task_type: RoadmapTaskType;
  estimated_hours: number;
  measurable_criteria: string;
  resource_search_terms: string[];
  linked_assessment_skill_id: string | null;
  created_at: string;
}

export interface RoadmapTaskProgressRecord {
  id: string;
  student_id: string;
  roadmap_id: string;
  task_id: string;
  status: RoadmapProgressStatus;
  evidence_note: string | null;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

export interface RoadmapProgressStats {
  total_tasks: number;
  completed_tasks: number;
  in_progress_tasks: number;
  pending_tasks: number;
  completion_percent: number;
  completed_milestones: number;
  total_milestones: number;
}

export interface LearningRoadmapRunSummary {
  id: string;
  student_id: string;
  roadmap_number: number;
  target_role_id: string;
  target_role_title?: string;
  target_role_domain?: string;
  source_recommendation_run_id: string | null;
  weekly_hours: number;
  duration_weeks: number;
  status: RoadmapRunStatus;
  expected_milestones_count: number | null;
  expected_tasks_count: number | null;
  planning_version: string;
  model_name: string | null;
  disclaimer: string;
  prompt_injection_flagged: boolean;
  error_code: string | null;
  created_at: string;
  completed_at: string | null;
  progress: RoadmapProgressStats;
}

export interface LearningRoadmapRunDetail extends LearningRoadmapRunSummary {
  evidence_snapshot: RoadmapEvidenceSnapshot;
  milestones: RoadmapMilestone[];
  tasks: RoadmapTask[];
  task_progress: RoadmapTaskProgressRecord[];
}

export interface GenerateRoadmapRequest {
  target_role_id: string;
  weekly_hours: number;
  source_recommendation_run_id?: string | null;
}

export interface UpdateRoadmapTaskProgressRequest {
  status: RoadmapProgressStatus;
  evidence_note?: string | null;
}

export interface RoadmapContextResponse {
  roles: CareerRoleRecord[];
  recommended_role_ids: string[];
  latest_completed_recommendation_run_id: string | null;
  latest_completed_recommendation_summary: {
    run_id: string;
    run_number: number;
    completed_at: string;
    top_roles: Array<{
      role_id: string;
      role_title: string;
      rank_order: number;
      suitability_score: number;
    }>;
  } | null;
  completed_evidence_summary: {
    profile_available: boolean;
    has_completed_resume_analysis: boolean;
    completed_resume_career_role: string | null;
    completed_assessments_count: number;
    assessed_skill_ids: string[];
    missing_evidence: string[];
    generated_from_completed_only: true;
  };
  default_target_role_id: string | null;
  weekly_hours_options: number[];
  planning_version: string;
  disclaimer: string;
  latest_roadmap: LearningRoadmapRunSummary | null;
}

// =============================================================================
// Phase B — Step 7: Interactive AI Mentor
// =============================================================================

export const MENTOR_FOCUS_TOPICS = [
  'general',
  'career_goal',
  'technical_concept',
  'programming_doubt',
  'interview_prep',
  'project_guidance',
  'roadmap_guidance',
] as const;

export type MentorFocusTopic = (typeof MENTOR_FOCUS_TOPICS)[number];

export const MENTOR_SESSION_STATUSES = ['active', 'archived'] as const;
export type MentorSessionStatus = (typeof MENTOR_SESSION_STATUSES)[number];

export const MENTOR_MESSAGE_ROLES = ['user', 'assistant'] as const;
export type MentorMessageRole = (typeof MENTOR_MESSAGE_ROLES)[number];

export const MENTOR_MESSAGE_STATUSES = ['completed', 'failed'] as const;
export type MentorMessageStatus = (typeof MENTOR_MESSAGE_STATUSES)[number];

export const MENTOR_EVIDENCE_SOURCE_TYPES = [
  'student_profile',
  'resume_analysis',
  'skill_assessment',
  'career_recommendation',
  'learning_roadmap',
  'missing_evidence',
] as const;

export type MentorEvidenceSourceType = (typeof MENTOR_EVIDENCE_SOURCE_TYPES)[number];

export const MENTOR_EVIDENCE_CERTAINTIES = [
  'verified_evidence',
  'claimed_only',
  'missing_evidence',
] as const;

export type MentorEvidenceCertainty = (typeof MENTOR_EVIDENCE_CERTAINTIES)[number];

export const MENTOR_SUGGESTION_CATEGORIES = [
  'learning',
  'technical',
  'interview',
  'project',
  'career',
] as const;

export type MentorSuggestionCategory = (typeof MENTOR_SUGGESTION_CATEGORIES)[number];

export const MENTOR_MAX_MESSAGE_CHARS = 2000;
export const MENTOR_MAX_MESSAGES_PER_SESSION = 200;

export interface MentorEvidenceFact {
  statement: string;
  source_type: MentorEvidenceSourceType;
  certainty: MentorEvidenceCertainty;
}

export interface MentorSuggestionItem {
  title: string;
  recommendation: string;
  rationale: string;
  category: MentorSuggestionCategory;
}

export interface MentorReferencedTask {
  task_id: string;
  roadmap_id: string;
  title: string;
  week_number: number;
  task_type: RoadmapTaskType;
  status: RoadmapProgressStatus;
  reason: string;
}

export interface MentorContextTaskItem {
  task_id: string;
  roadmap_id: string;
  title: string;
  week_number: number;
  sequence_order: number;
  task_type: RoadmapTaskType;
  status: RoadmapProgressStatus;
  estimated_hours: number;
  focus_skill: string;
  measurable_criteria: string;
}

export interface MentorContextSnapshot {
  profile_available: boolean;
  branch: string | null;
  academic_year: string | null;
  primary_career_interest: string | null;
  target_role_id: string | null;
  target_role_title: string | null;
  resume_analysis: {
    analysis_id: string;
    career_role: string;
    quality_score: number;
    alignment_score: number;
    completed_at: string;
    demonstrated_skills: string[];
    claimed_skills: string[];
    prompt_injection_flagged: boolean;
  } | null;
  completed_assessments: Array<{
    assessment_id: string;
    skill_id: string;
    skill_name: string;
    total_score: number;
    proficiency_band: ProficiencyBand;
    completed_at: string;
    areas_for_improvement: string[];
  }>;
  latest_recommendation: {
    run_id: string;
    run_number: number;
    completed_at: string;
    top_roles: Array<{
      role_id: string;
      role_title: string;
      rank_order: number;
      suitability_score: number;
      missing_skills: string[];
    }>;
  } | null;
  active_roadmap: {
    roadmap_id: string;
    roadmap_number: number;
    target_role_id: string;
    target_role_title: string;
    weekly_hours: number;
    duration_weeks: number;
    completion_percent: number;
    completed_tasks: number;
    total_tasks: number;
    demonstrated_skills: string[];
    claimed_skills: string[];
    missing_skills: string[];
  } | null;
  next_recommended_tasks: MentorContextTaskItem[];
  missing_evidence: string[];
  generated_from_completed_only: true;
  captured_at: string;
}

export interface MentorSessionSummary {
  id: string;
  student_id: string;
  title: string;
  focus_topic: MentorFocusTopic;
  target_role_id: string | null;
  target_role_title?: string | null;
  linked_roadmap_id: string | null;
  linked_recommendation_run_id: string | null;
  status: MentorSessionStatus;
  is_responding: boolean;
  message_count: number;
  prompt_injection_flagged: boolean;
  last_message_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MentorMessageRecord {
  id: string;
  session_id: string;
  student_id: string;
  sequence_number: number;
  role: MentorMessageRole;
  content: string;
  status: MentorMessageStatus;
  evidence_facts: MentorEvidenceFact[];
  suggestions: MentorSuggestionItem[];
  referenced_tasks: MentorReferencedTask[];
  follow_up_prompts: string[];
  model_name: string | null;
  disclaimer: string | null;
  prompt_injection_flagged: boolean;
  error_code: string | null;
  created_at: string;
}

export interface MentorSessionDetail extends MentorSessionSummary {
  context_snapshot: MentorContextSnapshot;
  messages: MentorMessageRecord[];
  live_context: MentorContextSnapshot;
}

export interface MentorContextResponse {
  roles: CareerRoleRecord[];
  focus_topics: MentorFocusTopic[];
  context: MentorContextSnapshot;
  session_count: number;
  active_roadmap_id: string | null;
  latest_recommendation_run_id: string | null;
  disclaimer: string;
}

export interface CreateMentorSessionRequest {
  title?: string;
  focus_topic?: MentorFocusTopic;
  target_role_id?: string | null;
  linked_roadmap_id?: string | null;
  linked_recommendation_run_id?: string | null;
}

export interface UpdateMentorSessionRequest {
  title?: string;
  focus_topic?: MentorFocusTopic;
  status?: MentorSessionStatus;
}

export interface SendMentorMessageRequest {
  message: string;
}

export interface SendMentorMessageResponse {
  session: MentorSessionSummary;
  user_message: MentorMessageRecord;
  assistant_message: MentorMessageRecord;
  live_context: MentorContextSnapshot;
}



// =============================================================================
// Phase B — Step 9: Company Fit & Candidate Matching Engine
// =============================================================================

export const COMPANY_DATA_SOURCES = [
  'curated_sample',
  'verified_external_provider',
] as const;
export type CompanyDataSource = (typeof COMPANY_DATA_SOURCES)[number];

export const COMPANY_TYPES = [
  'product',
  'analytics',
  'cloud_platform',
  'fintech',
  'cybersecurity',
  'enterprise_services',
] as const;
export type CompanyType = (typeof COMPANY_TYPES)[number];

export const COMPANY_EXPERIENCE_LEVELS = [
  'internship',
  'entry',
  'junior',
  'associate',
] as const;
export type CompanyExperienceLevel = (typeof COMPANY_EXPERIENCE_LEVELS)[number];

export const COMPANY_WORK_MODES = [
  'onsite',
  'hybrid',
  'remote',
  'unspecified',
] as const;
export type CompanyWorkMode = (typeof COMPANY_WORK_MODES)[number];

export const COMPANY_HIRING_STATUSES = [
  'not_verified',
  'open',
  'closed',
] as const;
export type CompanyHiringStatus = (typeof COMPANY_HIRING_STATUSES)[number];

export const COMPANY_FIT_RUN_STATUSES = [
  'pending',
  'processing',
  'completed',
  'failed',
] as const;
export type CompanyFitRunStatus = (typeof COMPANY_FIT_RUN_STATUSES)[number];

export const COMPANY_FIT_BANDS = [
  'Strong Fit',
  'Moderate Fit',
  'Developing Fit',
  'Limited Evidence',
] as const;
export type CompanyFitBand = (typeof COMPANY_FIT_BANDS)[number];

export type CompanyDataSourceSummary =
  | 'curated_sample_only'
  | 'verified_external_only'
  | 'mixed';

export interface CompanyRoleSkillRequirement {
  name: string;
  category: string;
  importance: CareerSkillImportance;
  mapped_assessment_skill_id: string | null;
  aliases?: string[];
}

export interface CompanyProfileRecord {
  id: string;
  name: string;
  industry: string;
  company_type: CompanyType;
  overview: string;
  headquarters_region: string;
  data_source: CompanyDataSource;
  is_sample_data: boolean;
  external_provider_name: string | null;
  display_order: number;
}

export interface CompanyRoleListingRecord {
  id: string;
  company_id: string;
  company_name: string;
  company_industry: string;
  company_type: CompanyType;
  headquarters_region: string;
  career_role_id: string | null;
  title: string;
  domain: string;
  experience_level: CompanyExperienceLevel;
  min_years_experience: number;
  work_mode: CompanyWorkMode;
  location_label: string;
  overview: string;
  required_skills: CompanyRoleSkillRequirement[];
  preferred_skills: string[];
  responsibilities: string[];
  data_source: CompanyDataSource;
  is_sample_data: boolean;
  hiring_status: CompanyHiringStatus;
  external_provider_name: string | null;
  source_url: string | null;
  display_order: number;
}

export interface CompanyProviderDescriptor {
  id: string;
  name: string;
  status: 'not_configured' | 'active';
  description: string;
}

export interface CompanyFitSkillEvidenceItem {
  skill: string;
  importance: CareerSkillImportance;
  evidence_status: 'demonstrated' | 'claimed';
  source: 'skill_assessment' | 'resume_analysis' | 'resume_project';
  evidence_note: string;
  mapped_assessment_skill_id: string | null;
}

export interface CompanyFitMissingSkillItem {
  skill: string;
  importance: CareerSkillImportance;
  assessment_available: boolean;
  mapped_assessment_skill_id: string | null;
}

export interface CompanyFitExperienceEvidence {
  experience_level_required: CompanyExperienceLevel;
  min_years_experience: number;
  resume_available: boolean;
  project_count: number;
  internship_count: number;
  experience_count: number;
  summary: string;
}

export interface CompanyFitImprovementArea {
  priority: 'high' | 'medium' | 'low';
  area: string;
  suggestion: string;
  linked_assessment_skill_id: string | null;
}

export interface CompanyFitEvidenceSnapshot {
  profile_available: boolean;
  branch: string | null;
  academic_year: string | null;
  primary_career_interest: string | null;
  preferences: {
    career_interests: string[];
    preferred_domains: string[];
    target_role_ids: string[];
  };
  resume_analysis: CareerResumeEvidenceSummary | null;
  completed_assessments: CareerAssessmentEvidenceSummary[];
  missing_evidence: string[];
  filters_applied: {
    domain: string | null;
    experience_level: CompanyExperienceLevel | null;
    company_id: string | null;
    data_source: CompanyDataSource | null;
  };
  generated_from_completed_only: true;
}

export interface CompanyFitMatchItem {
  id: string;
  run_id: string;
  company_role_id: string;
  linked_career_role_id: string | null;
  rank_order: number;
  fit_score: number;
  skill_evidence_score: number;
  experience_fit_score: number;
  goal_alignment_score: number;
  fit_band: CompanyFitBand;
  confidence_level: CareerConfidenceLevel;
  matching_skills: CompanyFitSkillEvidenceItem[];
  claimed_skills: CompanyFitSkillEvidenceItem[];
  missing_skills: CompanyFitMissingSkillItem[];
  experience_evidence: CompanyFitExperienceEvidence;
  qualitative_explanation: string;
  improvement_areas: CompanyFitImprovementArea[];
  suggested_next_steps: string[];
  company_role: CompanyRoleListingRecord | null;
  created_at: string;
}

export interface CompanyFitRunSummary {
  id: string;
  student_id: string;
  run_number: number;
  status: CompanyFitRunStatus;
  filter_domain: string | null;
  filter_experience_level: CompanyExperienceLevel | null;
  filter_company_id: string | null;
  expected_matches_count: number | null;
  scoring_version: string;
  data_source_summary: CompanyDataSourceSummary;
  model_name: string | null;
  disclaimer: string;
  prompt_injection_flagged: boolean;
  error_code: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface CompanyFitRunDetail extends CompanyFitRunSummary {
  evidence_snapshot: CompanyFitEvidenceSnapshot;
  matches: CompanyFitMatchItem[];
}

export interface GenerateCompanyFitRequest {
  domain?: string | null;
  experience_level?: CompanyExperienceLevel | null;
  company_id?: string | null;
  data_source?: CompanyDataSource | null;
  max_matches?: number;
}

export interface CompanyCatalogFiltersResponse {
  companies: CompanyProfileRecord[];
  roles: CompanyRoleListingRecord[];
  providers: CompanyProviderDescriptor[];
  data_source_notice: string;
}

export interface CompanyFitContextResponse {
  evidence: CompanyFitEvidenceSnapshot;
  scoring_version: string;
  disclaimer: string;
  data_source_notice: string;
  providers: CompanyProviderDescriptor[];
  latest_run: CompanyFitRunSummary | null;
  latest_completed_summary: {
    run_id: string;
    run_number: number;
    completed_at: string;
    scoring_version: string;
    top_match_title: string | null;
    top_company_name: string | null;
    top_fit_score: number | null;
    top_fit_band: CompanyFitBand | null;
    data_source_summary: CompanyDataSourceSummary;
    matches_count: number;
  } | null;
  available_domains: string[];
  available_experience_levels: CompanyExperienceLevel[];
}

export interface CareerModuleInfo {
  number: string;
  id: string;
  title: string;
  summary: string;
  deliverable: string;
  phase: string;
  evidenceCategory: string;
}

export const CAREER_MODULES: CareerModuleInfo[] = [
  {
    number: '01',
    id: 'resume-intelligence',
    title: 'Resume Intelligence Engine',
    summary:
      'Parses student resumes into structured sections, surfaces missing technical evidence, and flags unsupported claims before applications.',
    deliverable: 'Structured audit & revision checklist',
    phase: 'Phase 2 · Active',
    evidenceCategory: 'Document Quality',
  },
  {
    number: '02',
    id: 'skill-assessment',
    title: 'Skill Assessment Engine',
    summary:
      'Measures role-relevant fundamentals through grounded diagnostic exercises rather than self-reported skill sliders.',
    deliverable: 'Topic-level proficiency breakdown',
    phase: 'Phase 3 · Active',
    evidenceCategory: 'Verified Skills',
  },
  {
    number: '03',
    id: 'career-recommendation',
    title: 'Career Recommendation Engine',
    summary:
      'Matches academic foundation, interests, and verified evidence against realistic engineering and analytics career tracks.',
    deliverable: 'Evidence-linked role shortlist',
    phase: 'Phase 4 · Active',
    evidenceCategory: 'Role Alignment',
  },
  {
    number: '04',
    id: 'learning-roadmap',
    title: 'Learning Roadmap Generator',
    summary:
      'Translates observed skill gaps into sequenced weekly milestones with concrete artifacts to build and verify.',
    deliverable: 'Milestone-based study plan',
    phase: 'Phase 5 · Active',
    evidenceCategory: 'Execution Progress',
  },
  {
    number: '05',
    id: 'ai-mentor',
    title: 'Interactive AI Mentor',
    summary:
      'Provides context-aware interview preparation, portfolio critique, and study guidance grounded strictly in the student’s profile.',
    deliverable: 'Guided coaching sessions',
    phase: 'Phase 6 · Active',
    evidenceCategory: 'Mentor Feedback',
  },
  {
    number: '06',
    id: 'company-fit',
    title: 'Company Fit & Candidate Matching Engine',
    summary:
      'Compares verified student readiness against structured company role criteria using transparent scoring without fabricating vacancies.',
    deliverable: 'Criteria-by-criteria gap matrix',
    phase: 'Phase 7 · Active',
    evidenceCategory: 'Market Fit',
  },
];
