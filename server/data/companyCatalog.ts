import type {
  CompanyDataSource,
  CompanyExperienceLevel,
  CompanyProfileRecord,
  CompanyProviderDescriptor,
  CompanyRoleListingRecord,
  CompanyRoleSkillRequirement,
  CompanyType,
  CompanyWorkMode,
} from '../../shared/types.ts';

export interface CompanyCatalogEntry extends CompanyProfileRecord {
  is_active: boolean;
}

export interface CompanyRoleCatalogEntry {
  id: string;
  company_id: string;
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
  keywords: string[];
  data_source: CompanyDataSource;
  is_sample_data: boolean;
  hiring_status: 'not_verified' | 'open' | 'closed';
  external_provider_name: string | null;
  source_url: string | null;
  is_active: boolean;
  display_order: number;
}

/**
 * Extension point for future trusted external job data providers
 * (e.g., licensed ATS feeds or verified campus placement portals).
 * Returns no fabricated jobs while unconfigured.
 */
export interface ExternalJobDataProvider {
  descriptor: CompanyProviderDescriptor;
  fetchActiveListings(): Promise<CompanyRoleListingRecord[]>;
}

export const COMPANY_DATA_SOURCE_NOTICE =
  'Curated sample profiles shown below are strictly illustrative benchmarks — NOT real employer vacancies, active job postings, or application links. No external job provider is connected yet.';

export const COMPANY_PROVIDERS: readonly CompanyProviderDescriptor[] = [
  {
    id: 'curated-sample-catalog',
    name: 'Curated Sample Benchmarks',
    status: 'active',
    description:
      'Illustrative fictional company/role criteria maintained locally in VidyaGuide AI for diagnostic readiness comparison.',
  },
  {
    id: 'verified-external-ats',
    name: 'Verified External Job Feed',
    status: 'not_configured',
    description:
      'Reserved adapter interface for future licensed job-board or campus-placement API integrations. Zero unverified postings are imported.',
  },
];

/**
 * Approved illustrative sample companies mirroring supabase/migrations/007_company_fit.sql.
 */
export const COMPANY_CATALOG: readonly CompanyCatalogEntry[] = [
  {
    id: 'sample-sahyadri-ai-labs',
    name: 'Sahyadri AI Labs (Sample)',
    industry: 'Applied Artificial Intelligence',
    company_type: 'product' satisfies CompanyType,
    overview:
      'Illustrative sample organization focused on applied language systems, evaluation pipelines, and reliable backend APIs. Not a real employer vacancy.',
    headquarters_region: 'Bengaluru Region (Sample)',
    data_source: 'curated_sample',
    is_sample_data: true,
    external_provider_name: null,
    is_active: true,
    display_order: 1,
  },
  {
    id: 'sample-northstar-analytics',
    name: 'Northstar Analytics Group (Sample)',
    industry: 'Data & Business Intelligence',
    company_type: 'analytics' satisfies CompanyType,
    overview:
      'Illustrative sample organization representing structured analytics, SQL reporting, experimentation, and predictive modeling teams. Not a real employer vacancy.',
    headquarters_region: 'Hyderabad Region (Sample)',
    data_source: 'curated_sample',
    is_sample_data: true,
    external_provider_name: null,
    is_active: true,
    display_order: 2,
  },
  {
    id: 'sample-deccan-fintech',
    name: 'Deccan FinTech Systems (Sample)',
    industry: 'Digital Financial Infrastructure',
    company_type: 'fintech' satisfies CompanyType,
    overview:
      'Illustrative sample organization representing high-reliability API, database integrity, and secure web application engineering teams. Not a real employer vacancy.',
    headquarters_region: 'Mumbai Region (Sample)',
    data_source: 'curated_sample',
    is_sample_data: true,
    external_provider_name: null,
    is_active: true,
    display_order: 3,
  },
  {
    id: 'sample-verve-commerce',
    name: 'Verve Commerce Tech (Sample)',
    industry: 'Digital Commerce Platforms',
    company_type: 'product' satisfies CompanyType,
    overview:
      'Illustrative sample organization focused on responsive web storefronts, full-stack TypeScript services, and product engineering. Not a real employer vacancy.',
    headquarters_region: 'Pune Region (Sample)',
    data_source: 'curated_sample',
    is_sample_data: true,
    external_provider_name: null,
    is_active: true,
    display_order: 4,
  },
  {
    id: 'sample-kaveri-cloud',
    name: 'Kaveri Cloud Platform (Sample)',
    industry: 'Cloud & Developer Infrastructure',
    company_type: 'cloud_platform' satisfies CompanyType,
    overview:
      'Illustrative sample organization representing container orchestration, CI/CD automation, Linux networking, and cloud reliability teams. Not a real employer vacancy.',
    headquarters_region: 'Chennai Region (Sample)',
    data_source: 'curated_sample',
    is_sample_data: true,
    external_provider_name: null,
    is_active: true,
    display_order: 5,
  },
  {
    id: 'sample-sentinelgrid-cyber',
    name: 'SentinelGrid Security (Sample)',
    industry: 'Application & Cloud Security',
    company_type: 'cybersecurity' satisfies CompanyType,
    overview:
      'Illustrative sample organization representing vulnerability triage, web/API hardening, and security operations teams. Not a real employer vacancy.',
    headquarters_region: 'Delhi NCR Region (Sample)',
    data_source: 'curated_sample',
    is_sample_data: true,
    external_provider_name: null,
    is_active: true,
    display_order: 6,
  },
];

/**
 * Approved illustrative sample company roles mirroring supabase/migrations/007_company_fit.sql.
 */
export const COMPANY_ROLE_CATALOG: readonly CompanyRoleCatalogEntry[] = [
  {
    id: 'sample-sahyadri-ai-eng-entry',
    company_id: 'sample-sahyadri-ai-labs',
    career_role_id: 'ai-engineer',
    title: 'Junior AI Application Engineer (Sample)',
    domain: 'AI & Machine Learning',
    experience_level: 'entry',
    min_years_experience: 0,
    work_mode: 'hybrid',
    location_label: 'Bengaluru (Sample)',
    overview:
      'Illustrative role benchmark covering backend APIs, Python fundamentals, structured LLM integration, and deterministic evaluation workflows.',
    required_skills: [
      { name: 'Python', category: 'Programming', importance: 'core', mapped_assessment_skill_id: null, aliases: ['python3'] },
      { name: 'REST APIs & Backend Design', category: 'Backend', importance: 'core', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['rest api', 'fastapi', 'flask', 'express'] },
      { name: 'Data Structures & Algorithms', category: 'CS Core', importance: 'core', mapped_assessment_skill_id: 'data-structures-algorithms', aliases: ['dsa', 'algorithms'] },
      { name: 'LLM Application Design', category: 'AI/ML', importance: 'core', mapped_assessment_skill_id: null, aliases: ['llm', 'rag', 'genai', 'prompt engineering'] },
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'supporting', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'postgresql', 'vector db'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'supporting', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'testing', 'ci/cd'] },
    ],
    preferred_skills: ['TypeScript', 'Evaluation Benchmarks', 'Docker'],
    responsibilities: [
      'Build validated backend endpoints integrating structured AI workflows',
      'Write automated tests and evaluation rubrics for model outputs',
      'Document data privacy boundaries and prompt-safety safeguards',
    ],
    keywords: ['ai', 'llm', 'genai', 'rag', 'python', 'api'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 1,
  },
  {
    id: 'sample-sahyadri-ml-intern',
    company_id: 'sample-sahyadri-ai-labs',
    career_role_id: 'machine-learning-engineer',
    title: 'Machine Learning Intern (Sample)',
    domain: 'AI & Machine Learning',
    experience_level: 'internship',
    min_years_experience: 0,
    work_mode: 'remote',
    location_label: 'Remote / India (Sample)',
    overview:
      'Illustrative internship benchmark emphasizing Python data workflows, foundational ML evaluation, statistics, and reproducible experimentation.',
    required_skills: [
      { name: 'Python', category: 'Programming', importance: 'core', mapped_assessment_skill_id: null, aliases: ['python3', 'numpy', 'pandas'] },
      { name: 'Machine Learning', category: 'AI/ML', importance: 'core', mapped_assessment_skill_id: null, aliases: ['ml', 'scikit-learn', 'pytorch', 'tensorflow'] },
      { name: 'Statistics & Probability', category: 'Math', importance: 'core', mapped_assessment_skill_id: null, aliases: ['statistics', 'probability', 'linear algebra'] },
      { name: 'Data Structures & Algorithms', category: 'CS Core', importance: 'supporting', mapped_assessment_skill_id: 'data-structures-algorithms', aliases: ['dsa', 'algorithms'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'supporting', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'github'] },
    ],
    preferred_skills: ['SQL', 'Feature Engineering', 'Notebooks'],
    responsibilities: [
      'Clean and split datasets without leakage',
      'Train baseline supervised models and report validation metrics',
      'Version experiments and document failure cases clearly',
    ],
    keywords: ['ml', 'machine learning', 'python', 'intern', 'statistics'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 2,
  },
  {
    id: 'sample-northstar-data-analyst-entry',
    company_id: 'sample-northstar-analytics',
    career_role_id: 'data-analyst',
    title: 'Associate Data Analyst (Sample)',
    domain: 'Data & Analytics',
    experience_level: 'entry',
    min_years_experience: 0,
    work_mode: 'hybrid',
    location_label: 'Hyderabad (Sample)',
    overview:
      'Illustrative analytics benchmark focused on SQL querying, spreadsheet analysis, KPI visualization, and clear stakeholder communication.',
    required_skills: [
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'core', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'postgresql', 'mysql', 'joins'] },
      { name: 'Data Visualization', category: 'Analytics', importance: 'core', mapped_assessment_skill_id: null, aliases: ['power bi', 'tableau', 'matplotlib', 'dashboard'] },
      { name: 'Excel & Spreadsheets', category: 'Analytics', importance: 'core', mapped_assessment_skill_id: null, aliases: ['excel', 'google sheets', 'pivot table'] },
      { name: 'Statistics Fundamentals', category: 'Math', importance: 'supporting', mapped_assessment_skill_id: null, aliases: ['statistics', 'hypothesis testing', 'a/b testing'] },
      { name: 'Python', category: 'Programming', importance: 'supporting', mapped_assessment_skill_id: null, aliases: ['python3', 'pandas'] },
    ],
    preferred_skills: ['Data Cleaning', 'Storytelling', 'Looker'],
    responsibilities: [
      'Write accurate SQL aggregations for recurring product reports',
      'Audit data quality issues before publishing dashboards',
      'Summarize trends and caveats clearly in plain language',
    ],
    keywords: ['data analyst', 'sql', 'tableau', 'power bi', 'excel', 'analytics'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 3,
  },
  {
    id: 'sample-northstar-data-scientist-junior',
    company_id: 'sample-northstar-analytics',
    career_role_id: 'data-scientist',
    title: 'Junior Data Scientist (Sample)',
    domain: 'Data & Analytics',
    experience_level: 'junior',
    min_years_experience: 0.5,
    work_mode: 'hybrid',
    location_label: 'Hyderabad (Sample)',
    overview:
      'Illustrative data science benchmark balancing SQL extraction, Python modeling, statistical testing, and disciplined validation.',
    required_skills: [
      { name: 'Python', category: 'Programming', importance: 'core', mapped_assessment_skill_id: null, aliases: ['python3', 'pandas', 'numpy', 'scipy'] },
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'core', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'postgresql', 'bigquery'] },
      { name: 'Statistics & Experimentation', category: 'Math', importance: 'core', mapped_assessment_skill_id: null, aliases: ['statistics', 'a/b testing', 'regression', 'probability'] },
      { name: 'Machine Learning', category: 'AI/ML', importance: 'core', mapped_assessment_skill_id: null, aliases: ['machine learning', 'ml', 'scikit-learn', 'xgboost'] },
      { name: 'Data Visualization', category: 'Analytics', importance: 'supporting', mapped_assessment_skill_id: null, aliases: ['matplotlib', 'seaborn', 'plotly', 'tableau'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'supporting', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'testing'] },
    ],
    preferred_skills: ['Feature Engineering', 'Experiment Design', 'Communication'],
    responsibilities: [
      'Formulate measurable analytical hypotheses with product partners',
      'Build and validate predictive models with clear error analysis',
      'Document assumptions, confidence limits, and data gaps',
    ],
    keywords: ['data scientist', 'statistics', 'python', 'sql', 'modeling'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 4,
  },
  {
    id: 'sample-deccan-backend-entry',
    company_id: 'sample-deccan-fintech',
    career_role_id: 'backend-developer',
    title: 'Backend Software Engineer I (Sample)',
    domain: 'Software Engineering',
    experience_level: 'entry',
    min_years_experience: 0,
    work_mode: 'onsite',
    location_label: 'Mumbai (Sample)',
    overview:
      'Illustrative backend benchmark emphasizing REST API contracts, relational database integrity, authentication controls, and algorithmic problem solving.',
    required_skills: [
      { name: 'REST APIs & Backend Design', category: 'Backend', importance: 'core', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['rest api', 'node.js', 'express', 'spring boot', 'fastapi'] },
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'core', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'postgresql', 'transactions', 'indexing'] },
      { name: 'Data Structures & Algorithms', category: 'CS Core', importance: 'core', mapped_assessment_skill_id: 'data-structures-algorithms', aliases: ['dsa', 'algorithms'] },
      { name: 'Authentication & Security', category: 'Security', importance: 'core', mapped_assessment_skill_id: null, aliases: ['jwt', 'oauth', 'authentication', 'authorization', 'rls'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'supporting', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'testing', 'ci/cd'] },
      { name: 'JavaScript & TypeScript', category: 'Programming', importance: 'supporting', mapped_assessment_skill_id: 'javascript-typescript', aliases: ['javascript', 'typescript', 'node.js'] },
    ],
    preferred_skills: ['Redis', 'Automated Testing', 'Observability'],
    responsibilities: [
      'Design validated API endpoints with predictable error responses',
      'Model transactional schemas and enforce access policies',
      'Add integration tests covering edge cases and failure modes',
    ],
    keywords: ['backend', 'api', 'sql', 'postgresql', 'security', 'node'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 5,
  },
  {
    id: 'sample-deccan-sde-associate',
    company_id: 'sample-deccan-fintech',
    career_role_id: 'software-developer',
    title: 'Software Development Engineer — Core (Sample)',
    domain: 'Software Engineering',
    experience_level: 'associate',
    min_years_experience: 1,
    work_mode: 'hybrid',
    location_label: 'Mumbai (Sample)',
    overview:
      'Illustrative associate engineering benchmark requiring solid CS fundamentals, maintainable code reviews, SQL familiarity, and API integration.',
    required_skills: [
      { name: 'Data Structures & Algorithms', category: 'CS Core', importance: 'core', mapped_assessment_skill_id: 'data-structures-algorithms', aliases: ['dsa', 'algorithms', 'problem solving'] },
      { name: 'Object-Oriented Design', category: 'CS Core', importance: 'core', mapped_assessment_skill_id: null, aliases: ['oop', 'java', 'c++', 'python', 'design patterns'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'core', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'code review', 'unit testing'] },
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'supporting', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'postgresql', 'mysql'] },
      { name: 'REST APIs & Backend Design', category: 'Backend', importance: 'supporting', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['rest api', 'http', 'apis'] },
    ],
    preferred_skills: ['TypeScript', 'System Design Basics', 'CI/CD'],
    responsibilities: [
      'Deliver well-tested modules from technical specifications',
      'Investigate production bugs systematically using logs and tests',
      'Collaborate through structured pull-request reviews',
    ],
    keywords: ['sde', 'software developer', 'oop', 'dsa', 'git', 'sql'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 6,
  },
  {
    id: 'sample-verve-frontend-entry',
    company_id: 'sample-verve-commerce',
    career_role_id: 'frontend-developer',
    title: 'Junior Frontend Developer (Sample)',
    domain: 'Software Engineering',
    experience_level: 'entry',
    min_years_experience: 0,
    work_mode: 'hybrid',
    location_label: 'Pune (Sample)',
    overview:
      'Illustrative frontend benchmark centered on TypeScript/JavaScript fundamentals, component architecture, responsive CSS, accessibility, and REST API integration.',
    required_skills: [
      { name: 'JavaScript & TypeScript', category: 'Programming', importance: 'core', mapped_assessment_skill_id: 'javascript-typescript', aliases: ['javascript', 'typescript', 'es6', 'js', 'ts'] },
      { name: 'React or Modern UI Framework', category: 'Frontend', importance: 'core', mapped_assessment_skill_id: null, aliases: ['react', 'next.js', 'vue', 'angular'] },
      { name: 'HTML & CSS', category: 'Frontend', importance: 'core', mapped_assessment_skill_id: null, aliases: ['html', 'css', 'tailwind', 'responsive design'] },
      { name: 'Web Accessibility', category: 'Frontend', importance: 'supporting', mapped_assessment_skill_id: null, aliases: ['accessibility', 'a11y', 'aria', 'wcag'] },
      { name: 'REST APIs & Backend Design', category: 'Integration', importance: 'supporting', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['rest api', 'fetch', 'http', 'json'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'supporting', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'testing', 'code review'] },
    ],
    preferred_skills: ['Performance Profiling', 'Component Testing', 'Figma Handoff'],
    responsibilities: [
      'Build responsive, WCAG-aware UI screens across mobile and desktop',
      'Handle loading, empty, and error states cleanly for API calls',
      'Maintain reusable typed components with clear state flows',
    ],
    keywords: ['frontend', 'react', 'typescript', 'javascript', 'css', 'ui'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 7,
  },
  {
    id: 'sample-verve-fullstack-junior',
    company_id: 'sample-verve-commerce',
    career_role_id: 'full-stack-developer',
    title: 'Full Stack Developer (Sample)',
    domain: 'Software Engineering',
    experience_level: 'junior',
    min_years_experience: 0.5,
    work_mode: 'remote',
    location_label: 'Remote / India (Sample)',
    overview:
      'Illustrative full-stack benchmark covering end-to-end TypeScript UI, REST backend endpoints, relational SQL storage, and git delivery practices.',
    required_skills: [
      { name: 'JavaScript & TypeScript', category: 'Programming', importance: 'core', mapped_assessment_skill_id: 'javascript-typescript', aliases: ['javascript', 'typescript', 'node.js'] },
      { name: 'REST APIs & Backend Design', category: 'Backend', importance: 'core', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['rest api', 'express', 'node.js', 'fastapi'] },
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'core', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'postgresql', 'supabase'] },
      { name: 'React or Modern UI Framework', category: 'Frontend', importance: 'core', mapped_assessment_skill_id: null, aliases: ['react', 'next.js', 'vue', 'html', 'css', 'tailwind'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'supporting', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'ci/cd', 'testing'] },
      { name: 'Data Structures & Algorithms', category: 'CS Core', importance: 'supporting', mapped_assessment_skill_id: 'data-structures-algorithms', aliases: ['dsa', 'algorithms'] },
    ],
    preferred_skills: ['Schema Validation', 'Accessibility', 'Docker'],
    responsibilities: [
      'Ship end-to-end features spanning UI, API validation, and SQL tables',
      'Trace bugs across browser state, network calls, and database constraints',
      'Maintain automated build and regression checks',
    ],
    keywords: ['full stack', 'fullstack', 'react', 'typescript', 'node', 'sql'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 8,
  },
  {
    id: 'sample-kaveri-cloud-entry',
    company_id: 'sample-kaveri-cloud',
    career_role_id: 'cloud-engineer',
    title: 'Cloud Infrastructure Engineer I (Sample)',
    domain: 'Cloud & Infrastructure',
    experience_level: 'entry',
    min_years_experience: 0,
    work_mode: 'hybrid',
    location_label: 'Chennai (Sample)',
    overview:
      'Illustrative cloud benchmark focusing on Linux fundamentals, networking, container workflows, cloud platform basics, and automated Git CI/CD.',
    required_skills: [
      { name: 'Linux & Networking', category: 'Infrastructure', importance: 'core', mapped_assessment_skill_id: null, aliases: ['linux', 'bash', 'networking', 'tcp/ip', 'dns'] },
      { name: 'Cloud Platforms (AWS/GCP/Azure)', category: 'Cloud', importance: 'core', mapped_assessment_skill_id: null, aliases: ['aws', 'gcp', 'azure', 'google cloud', 'cloud'] },
      { name: 'Containers & Orchestration', category: 'Infrastructure', importance: 'core', mapped_assessment_skill_id: null, aliases: ['docker', 'kubernetes', 'k8s'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'core', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'ci/cd', 'github actions'] },
      { name: 'Infrastructure as Code', category: 'Automation', importance: 'supporting', mapped_assessment_skill_id: null, aliases: ['terraform', 'iac', 'ansible'] },
      { name: 'REST APIs & Backend Design', category: 'Backend', importance: 'supporting', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['rest api', 'http'] },
    ],
    preferred_skills: ['Monitoring', 'Shell Scripting', 'PostgreSQL'],
    responsibilities: [
      'Automate build and deployment checks using version-controlled workflows',
      'Package services in containers with explicit health endpoints',
      'Troubleshoot networking, configuration, and environment issues',
    ],
    keywords: ['cloud', 'devops', 'docker', 'kubernetes', 'linux', 'aws', 'gcp'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 9,
  },
  {
    id: 'sample-kaveri-sre-intern',
    company_id: 'sample-kaveri-cloud',
    career_role_id: 'cloud-engineer',
    title: 'Site Reliability Engineering Intern (Sample)',
    domain: 'Cloud & Infrastructure',
    experience_level: 'internship',
    min_years_experience: 0,
    work_mode: 'remote',
    location_label: 'Remote / India (Sample)',
    overview:
      'Illustrative SRE internship benchmark centered on Linux CLI comfort, version control, HTTP APIs, basic SQL diagnostics, and operational rigor.',
    required_skills: [
      { name: 'Linux & Networking', category: 'Infrastructure', importance: 'core', mapped_assessment_skill_id: null, aliases: ['linux', 'bash', 'shell', 'http', 'dns'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'core', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'ci/cd', 'automation'] },
      { name: 'REST APIs & Backend Design', category: 'Backend', importance: 'supporting', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['rest api', 'http', 'health checks'] },
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'supporting', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'postgresql'] },
      { name: 'Containers & Orchestration', category: 'Infrastructure', importance: 'supporting', mapped_assessment_skill_id: null, aliases: ['docker', 'kubernetes'] },
    ],
    preferred_skills: ['Python', 'Observability', 'Log Parsing'],
    responsibilities: [
      'Document incident timelines and repeatable runbook checks',
      'Verify service readiness endpoints in staging environments',
      'Automate small diagnostic scripts under code review',
    ],
    keywords: ['sre', 'cloud', 'intern', 'linux', 'docker', 'git'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 10,
  },
  {
    id: 'sample-sentinelgrid-sec-entry',
    company_id: 'sample-sentinelgrid-cyber',
    career_role_id: 'cybersecurity-analyst',
    title: 'Junior Cybersecurity Analyst (Sample)',
    domain: 'Security',
    experience_level: 'entry',
    min_years_experience: 0,
    work_mode: 'hybrid',
    location_label: 'Delhi NCR (Sample)',
    overview:
      'Illustrative security benchmark focused on network fundamentals, web/API threat awareness, Linux scripting, log triage, and least-privilege practices.',
    required_skills: [
      { name: 'Networking & Security Fundamentals', category: 'Security', importance: 'core', mapped_assessment_skill_id: null, aliases: ['networking', 'tcp/ip', 'dns', 'tls', 'firewall', 'security'] },
      { name: 'Web & API Security', category: 'Security', importance: 'core', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['owasp', 'rest api', 'xss', 'csrf', 'sql injection', 'authentication'] },
      { name: 'Linux & Scripting', category: 'Systems', importance: 'core', mapped_assessment_skill_id: null, aliases: ['linux', 'bash', 'python', 'shell scripting'] },
      { name: 'SIEM & Log Analysis', category: 'Operations', importance: 'supporting', mapped_assessment_skill_id: null, aliases: ['siem', 'splunk', 'soc', 'incident response'] },
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'supporting', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'rls', 'database security'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'supporting', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'devsecops', 'code review'] },
    ],
    preferred_skills: ['IAM', 'Threat Modeling', 'Vulnerability Triage'],
    responsibilities: [
      'Review access logs and alerts to triage common misconfigurations',
      'Check API routes for authorization, validation, and secret-handling gaps',
      'Write clear remediation notes aligned with least privilege',
    ],
    keywords: ['cybersecurity', 'security', 'soc', 'owasp', 'networking', 'infosec'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 11,
  },
  {
    id: 'sample-sentinelgrid-appsec-associate',
    company_id: 'sample-sentinelgrid-cyber',
    career_role_id: 'cybersecurity-analyst',
    title: 'Associate Application Security Engineer (Sample)',
    domain: 'Security',
    experience_level: 'associate',
    min_years_experience: 1,
    work_mode: 'hybrid',
    location_label: 'Delhi NCR (Sample)',
    overview:
      'Illustrative AppSec benchmark combining backend API literacy, relational policy review, secure code review, and vulnerability reporting.',
    required_skills: [
      { name: 'Web & API Security', category: 'Security', importance: 'core', mapped_assessment_skill_id: 'rest-apis-backend', aliases: ['owasp', 'rest api', 'authentication', 'authorization', 'csrf', 'xss'] },
      { name: 'Git & Software Engineering', category: 'Workflow', importance: 'core', mapped_assessment_skill_id: 'git-software-engineering', aliases: ['git', 'code review', 'devsecops', 'testing'] },
      { name: 'SQL & Databases', category: 'Data & Storage', importance: 'core', mapped_assessment_skill_id: 'sql-databases', aliases: ['sql', 'rls', 'parameterized queries'] },
      { name: 'JavaScript & TypeScript', category: 'Programming', importance: 'supporting', mapped_assessment_skill_id: 'javascript-typescript', aliases: ['javascript', 'typescript', 'node.js'] },
      { name: 'Networking & Security Fundamentals', category: 'Security', importance: 'supporting', mapped_assessment_skill_id: null, aliases: ['tls', 'oauth', 'jwt', 'networking'] },
    ],
    preferred_skills: ['Threat Modeling', 'SAST/DAST', 'Cloud IAM'],
    responsibilities: [
      'Perform structured code reviews on authentication and database access paths',
      'Validate schema sanitization and security regression tests',
      'Partner with engineering teams to close verified findings',
    ],
    keywords: ['appsec', 'security', 'owasp', 'api', 'sql', 'devsecops'],
    data_source: 'curated_sample',
    is_sample_data: true,
    hiring_status: 'not_verified',
    external_provider_name: null,
    source_url: null,
    is_active: true,
    display_order: 12,
  },
];

export function stripCompanyToPublicRecord(company: CompanyCatalogEntry): CompanyProfileRecord {
  return {
    id: company.id,
    name: company.name,
    industry: company.industry,
    company_type: company.company_type,
    overview: company.overview,
    headquarters_region: company.headquarters_region,
    data_source: company.data_source,
    is_sample_data: company.is_sample_data,
    external_provider_name: company.external_provider_name,
    display_order: company.display_order,
  };
}

export function buildCompanyRolePublicRecord(
  role: CompanyRoleCatalogEntry,
  company: CompanyCatalogEntry | undefined,
): CompanyRoleListingRecord {
  return {
    id: role.id,
    company_id: role.company_id,
    company_name: company?.name ?? role.company_id,
    company_industry: company?.industry ?? 'Technology',
    company_type: company?.company_type ?? 'product',
    headquarters_region: company?.headquarters_region ?? role.location_label,
    career_role_id: role.career_role_id,
    title: role.title,
    domain: role.domain,
    experience_level: role.experience_level,
    min_years_experience: role.min_years_experience,
    work_mode: role.work_mode,
    location_label: role.location_label,
    overview: role.overview,
    required_skills: role.required_skills,
    preferred_skills: role.preferred_skills,
    responsibilities: role.responsibilities,
    data_source: role.data_source,
    is_sample_data: role.is_sample_data,
    hiring_status: role.hiring_status,
    external_provider_name: role.external_provider_name,
    source_url: role.data_source === 'curated_sample' ? null : role.source_url,
    display_order: role.display_order,
  };
}
