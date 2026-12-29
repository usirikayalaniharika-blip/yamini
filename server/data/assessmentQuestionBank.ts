import {
  ASSESSMENT_SKILL_IDS,
  type AssessmentDifficulty,
  type AssessmentMcqOption,
  type AssessmentQuestionType,
  type AssessmentSkillId,
} from '../../shared/types.ts';

export const QUESTION_BANK_VERSION = 'v1.0.0';

export interface RubricCriterionDefinition {
  criterion: string;
  description: string;
  max_points: number;
}

export interface QuestionBankMcqItem {
  bank_id: string;
  skill_id: AssessmentSkillId;
  difficulty: AssessmentDifficulty;
  question_type: 'mcq';
  prompt: string;
  options: AssessmentMcqOption[];
  correct_option_id: string;
  reference_answer: string;
}

export interface QuestionBankDescriptiveItem {
  bank_id: string;
  skill_id: AssessmentSkillId;
  difficulty: 'medium' | 'hard' | 'advanced';
  question_type: 'descriptive';
  prompt: string;
  rubric_criteria: RubricCriterionDefinition[];
  reference_answer: string;
}

export type QuestionBankItem = QuestionBankMcqItem | QuestionBankDescriptiveItem;

export interface AssessmentSlotSpec {
  difficulty: AssessmentDifficulty;
  question_type: AssessmentQuestionType;
  count: number;
}

/**
 * Approved fixed assessment blueprint:
 *   Easy:     2 MCQs
 *   Medium:   2 MCQs + 1 descriptive
 *   Hard:     2 MCQs + 1 descriptive
 *   Advanced: 1 MCQ  + 1 descriptive
 *   Total:    7 MCQs (max 70) + 3 descriptive (max 30) = 100 marks
 */
export const ASSESSMENT_SLOT_BLUEPRINT: readonly AssessmentSlotSpec[] = [
  { difficulty: 'easy', question_type: 'mcq', count: 2 },
  { difficulty: 'medium', question_type: 'mcq', count: 2 },
  { difficulty: 'medium', question_type: 'descriptive', count: 1 },
  { difficulty: 'hard', question_type: 'mcq', count: 2 },
  { difficulty: 'hard', question_type: 'descriptive', count: 1 },
  { difficulty: 'advanced', question_type: 'mcq', count: 1 },
  { difficulty: 'advanced', question_type: 'descriptive', count: 1 },
] as const;

export const ASSESSMENT_TOTAL_QUESTIONS = 10;
export const ASSESSMENT_QUESTION_MAX_MARKS = 10;

const QUESTION_BANK_ITEMS: readonly QuestionBankItem[] = [
  // ===========================================================================
  // 1. sql-databases (14 curated questions)
  // ===========================================================================
  {
    bank_id: 'sql-easy-mcq-1',
    skill_id: 'sql-databases',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'Which SQL clause filters grouped aggregate results after GROUP BY has been applied?',
    options: [
      { id: 'a', text: 'WHERE' },
      { id: 'b', text: 'HAVING' },
      { id: 'c', text: 'ORDER BY' },
      { id: 'd', text: 'DISTINCT' },
    ],
    correct_option_id: 'b',
    reference_answer: 'HAVING filters groups created by GROUP BY, whereas WHERE filters individual rows before grouping.',
  },
  {
    bank_id: 'sql-easy-mcq-2',
    skill_id: 'sql-databases',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'What does a LEFT JOIN between table A and table B guarantee in its result set?',
    options: [
      { id: 'a', text: 'Only rows that exist in both A and B are returned.' },
      { id: 'b', text: 'All rows from B are kept, filling unmatched A columns with NULL.' },
      { id: 'c', text: 'All rows from A are kept, filling unmatched B columns with NULL.' },
      { id: 'd', text: 'Every row in A is paired with every row in B.' },
    ],
    correct_option_id: 'c',
    reference_answer: 'LEFT JOIN preserves every row from the left table (A) and fills columns from the right table (B) with NULL when there is no match.',
  },
  {
    bank_id: 'sql-med-mcq-1',
    skill_id: 'sql-databases',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'Why does a query filtering on WHERE email = \'a@example.com\' stay fast when a B-tree index exists on (email)?',
    options: [
      { id: 'a', text: 'The index copies all table columns into memory permanently.' },
      { id: 'b', text: 'The B-tree lets the database locate matching keys in O(log n) steps instead of scanning every row.' },
      { id: 'c', text: 'The index automatically compresses email strings to fixed 4-byte hashes.' },
      { id: 'd', text: 'The index removes duplicate email rows at query time.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'A B-tree index keeps keys sorted in a balanced tree so equality and range lookups traverse O(log n) pages instead of performing a sequential scan.',
  },
  {
    bank_id: 'sql-med-mcq-2',
    skill_id: 'sql-databases',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'What is the main purpose of normalizing a relational schema to Third Normal Form (3NF)?',
    options: [
      { id: 'a', text: 'To eliminate all foreign keys so joins are never needed.' },
      { id: 'b', text: 'To ensure every non-key attribute depends directly on the whole candidate key, reducing update anomalies.' },
      { id: 'c', text: 'To store nested JSON arrays inside primary key columns.' },
      { id: 'd', text: 'To guarantee every table has exactly three columns.' },
    ],
    correct_option_id: 'b',
    reference_answer: '3NF removes repeating groups, partial dependencies, and transitive dependencies so data anomalies during inserts, updates, and deletes are minimized.',
  },
  {
    bank_id: 'sql-med-desc-1',
    skill_id: 'sql-databases',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'A student-enrollments table stores (student_id, course_id, enrolled_at, grade). Explain how you would write a SQL query to find the top 3 courses by number of enrolled students in 2026, and mention one edge case to watch for.',
    rubric_criteria: [
      { criterion: 'Filtering and grouping', description: 'Filters rows for year 2026 using WHERE before grouping by course_id and counting enrollments.', max_points: 4 },
      { criterion: 'Ordering and limiting', description: 'Orders by the enrollment count descending and applies LIMIT 3.', max_points: 3 },
      { criterion: 'Edge-case awareness', description: 'Identifies a valid edge case such as duplicate (student_id, course_id) rows needing COUNT(DISTINCT student_id), ties at rank 3, or NULL course_ids/dates.', max_points: 3 },
    ],
    reference_answer: 'Filter enrolled_at with a half-open range (>= 2026-01-01 AND < 2027-01-01) so indexes remain usable, GROUP BY course_id, compute COUNT(DISTINCT student_id) if retakes can create duplicate rows, ORDER BY cnt DESC, and LIMIT 3. Mention ties at 3rd place (where DENSE_RANK/RANK or deterministic tie-breaking matters).',
  },
  {
    bank_id: 'sql-med-desc-2',
    skill_id: 'sql-databases',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'Explain the difference between DELETE, TRUNCATE, and DROP in PostgreSQL, and describe one situation where each is the appropriate choice.',
    rubric_criteria: [
      { criterion: 'Behavioral differences', description: 'Accurately distinguishes row-level DELETE (supports WHERE), fast table-emptying TRUNCATE (keeps schema), and schema-removing DROP.', max_points: 4 },
      { criterion: 'Transactional and constraint notes', description: 'Mentions triggers, rollback/WAL behavior, or foreign key impact correctly.', max_points: 3 },
      { criterion: 'Practical scenarios', description: 'Provides a sensible real-world use case for each command.', max_points: 3 },
    ],
    reference_answer: 'DELETE removes selected rows matching a WHERE clause and fires row triggers. TRUNCATE quickly deallocates all rows while keeping table structure and permissions (blocked by referencing FKs unless handled). DROP removes the table definition, data, indexes, and constraints. In PostgreSQL all three can run inside transactions.',
  },
  {
    bank_id: 'sql-hard-mcq-1',
    skill_id: 'sql-databases',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'Given a composite B-tree index on (student_id, created_at DESC), which query is LEAST likely to benefit efficiently from the leading index order?',
    options: [
      { id: 'a', text: 'WHERE student_id = $1 ORDER BY created_at DESC LIMIT 10' },
      { id: 'b', text: 'WHERE student_id = $1 AND created_at >= $2' },
      { id: 'c', text: 'WHERE created_at >= $1 ORDER BY created_at DESC LIMIT 10' },
      { id: 'd', text: 'WHERE student_id = $1' },
    ],
    correct_option_id: 'c',
    reference_answer: 'Without constraining the leading column (student_id), a standard B-tree index cannot seek directly to created_at ranges.',
  },
  {
    bank_id: 'sql-hard-mcq-2',
    skill_id: 'sql-databases',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'Under PostgreSQL\'s default READ COMMITTED isolation level, which anomaly can still occur within a single transaction that runs the same SELECT twice?',
    options: [
      { id: 'a', text: 'Dirty read of an uncommitted row from another transaction.' },
      { id: 'b', text: 'Non-repeatable read where another transaction commits an update between the two SELECTs.' },
      { id: 'c', text: 'Violation of a UNIQUE constraint.' },
      { id: 'd', text: 'Reading a row whose primary key is NULL.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'PostgreSQL never permits dirty reads, even at READ COMMITTED, but each statement sees a new snapshot, allowing non-repeatable and phantom reads.',
  },
  {
    bank_id: 'sql-hard-desc-1',
    skill_id: 'sql-databases',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'Two concurrent API requests read a user\'s wallet balance (100), check that balance >= 80, and each update balance = balance - 80. Explain what concurrency bug occurs and compare two safe PostgreSQL fixes.',
    rubric_criteria: [
      { criterion: 'Anomaly diagnosis', description: 'Correctly explains the lost-update / race condition (check-then-act) allowing double spending or negative balance.', max_points: 3 },
      { criterion: 'Fix 1 accuracy', description: 'Describes a valid atomic or locking fix such as conditional UPDATE ... WHERE balance >= 80, SELECT ... FOR UPDATE, or SERIALIZABLE isolation with retries.', max_points: 4 },
      { criterion: 'Fix 2 and trade-offs', description: 'Compares a second valid approach (plus CHECK (balance >= 0) defense-in-depth) and notes lock contention or retry trade-offs.', max_points: 3 },
    ],
    reference_answer: 'This is a lost-update / TOCTOU race condition: both requests pass the balance check before either writes. Safe fixes include (1) a single atomic UPDATE wallets SET balance = balance - 80 WHERE id = $1 AND balance >= 80 RETURNING balance (low lock duration, check affected row), or (2) a transaction using SELECT ... FOR UPDATE (explicit row lock when extra checks are needed) or SERIALIZABLE with retry logic. Always pair with CHECK (balance >= 0).',
  },
  {
    bank_id: 'sql-hard-desc-2',
    skill_id: 'sql-databases',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'Your query joining orders (10M rows) and customers (2M rows) suddenly slowed down from 40ms to 8 seconds. Walk through a systematic PostgreSQL investigation using EXPLAIN ANALYZE.',
    rubric_criteria: [
      { criterion: 'Reading query plan', description: 'Uses EXPLAIN (ANALYZE, BUFFERS) to inspect actual vs estimated rows, join strategies, sequential scans, and I/O buffers.', max_points: 4 },
      { criterion: 'Root causes', description: 'Identifies plausible causes such as stale statistics (ANALYZE), missing/unused index, implicit type cast, or spill-to-disk sorts/hashes.', max_points: 3 },
      { criterion: 'Targeted remediation', description: 'Suggests safe, verifiable fixes like refreshing statistics, adding targeted/partial/covering indexes, or rewriting non-sargable predicates.', max_points: 3 },
    ],
    reference_answer: 'Run EXPLAIN (ANALYZE, BUFFERS) and compare planned vs actual row counts to spot stale stats causing a bad join choice (e.g., Nested Loop on large sets instead of Hash Join). Check for Seq Scans caused by missing indexes or non-sargable filters (functions/casts on indexed columns), temp disk reads from insufficient work_mem, and lock waits or table bloat. Remediate with ANALYZE, matching indexes, or predicate rewrites, then re-verify.',
  },
  {
    bank_id: 'sql-adv-mcq-1',
    skill_id: 'sql-databases',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'Why is a partial unique index like CREATE UNIQUE INDEX ON deployments(env) WHERE status = \'active\' superior to checking active rows in application code before inserting?',
    options: [
      { id: 'a', text: 'Application code cannot read tables with a WHERE clause.' },
      { id: 'b', text: 'It enforces the invariant atomically in the database under concurrent writes and keeps the index smaller.' },
      { id: 'c', text: 'It disables MVCC so reads block all writes globally.' },
      { id: 'd', text: 'It automatically archives inactive deployments to object storage.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'A partial unique index enforces uniqueness atomically at the storage/transaction level against race conditions while indexing only active rows.',
  },
  {
    bank_id: 'sql-adv-mcq-2',
    skill_id: 'sql-databases',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'In a multi-tenant PostgreSQL database using Row Level Security (RLS), why is it risky to omit SET search_path = public on a SECURITY DEFINER helper function?',
    options: [
      { id: 'a', text: 'PostgreSQL disables indexes inside SECURITY DEFINER functions.' },
      { id: 'b', text: 'A caller with a manipulated search_path could shadow referenced objects and execute attacker-controlled code with elevated privileges.' },
      { id: 'c', text: 'SECURITY DEFINER forces queries to execute sequentially across all CPUs.' },
      { id: 'd', text: 'Without search_path, foreign keys stop validating.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Without a fixed search_path, SECURITY DEFINER functions are vulnerable to search_path hijacking, letting a caller redirect unqualified table or function references to malicious objects.',
  },
  {
    bank_id: 'sql-adv-desc-1',
    skill_id: 'sql-databases',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Design a zero-downtime migration strategy to split a non-nullable full_name column on a high-traffic 50M-row table into first_name and last_name without locking writes for minutes.',
    rubric_criteria: [
      { criterion: 'Expand phase', description: 'Adds nullable new columns first and deploys dual-write logic (or trigger) without long table locks.', max_points: 4 },
      { criterion: 'Batched backfill', description: 'Backfills historical rows in small throttled batches (with idempotency and monitoring) rather than a single massive UPDATE.', max_points: 3 },
      { criterion: 'Cutover and contract', description: 'Switches reads, adds NOT NULL via CHECK ... NOT VALID + VALIDATE CONSTRAINT, and drops the old column in a later release.', max_points: 3 },
    ],
    reference_answer: 'Use expand-and-contract: (1) add nullable first_name and last_name (metadata-only instant DDL); (2) deploy dual-writes (app or trigger) for all new inserts/updates; (3) backfill old rows in small primary-key chunks with pauses to avoid bloat/replication lag; (4) switch reads to new columns and verify parity; (5) add CHECK (first_name IS NOT NULL) NOT VALID then VALIDATE CONSTRAINT (ShareUpdateExclusiveLock, non-blocking to writes); (6) stop writing and drop full_name in a follow-up deploy.',
  },
  {
    bank_id: 'sql-adv-desc-2',
    skill_id: 'sql-databases',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Compare offset pagination (LIMIT/OFFSET) and keyset/cursor pagination for a feed table ordered by (created_at DESC, id DESC). Explain indexing, performance at deep pages, and behavior when new rows arrive.',
    rubric_criteria: [
      { criterion: 'Performance and complexity', description: 'Explains why OFFSET scans and discards preceding rows (degrading linearly) while keyset seeks directly using an index.', max_points: 4 },
      { criterion: 'Consistency and tie-breaking', description: 'Correctly uses the composite tie-breaker (created_at, id) and explains why OFFSET duplicates/skips rows under concurrent inserts.', max_points: 3 },
      { criterion: 'Trade-offs', description: 'Mentions limitations of keyset pagination such as no arbitrary page jumps and needing a matching composite index.', max_points: 3 },
    ],
    reference_answer: 'OFFSET N must still walk and discard N rows, growing slower at deep pages, and concurrent inserts shift offsets causing skipped or repeated items. Keyset pagination uses WHERE (created_at, id) < ($cursor_ts, $cursor_id) ORDER BY created_at DESC, id DESC LIMIT k backed by an index on (created_at DESC, id DESC), staying fast at any depth and stable under inserts. Its trade-off is no direct jump to page 50 and requiring deterministic sort keys.',
  },

  // ===========================================================================
  // 2. data-structures-algorithms (14 curated questions)
  // ===========================================================================
  {
    bank_id: 'dsa-easy-mcq-1',
    skill_id: 'data-structures-algorithms',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'What is the average-case time complexity of looking up a value by key in a well-sized hash map?',
    options: [
      { id: 'a', text: 'O(1)' },
      { id: 'b', text: 'O(log n)' },
      { id: 'c', text: 'O(n)' },
      { id: 'd', text: 'O(n log n)' },
    ],
    correct_option_id: 'a',
    reference_answer: 'With a good hash function and bounded load factor, hash map lookup takes O(1) expected time.',
  },
  {
    bank_id: 'dsa-easy-mcq-2',
    skill_id: 'data-structures-algorithms',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'Which data structure follows the Last-In, First-Out (LIFO) ordering principle?',
    options: [
      { id: 'a', text: 'Queue' },
      { id: 'b', text: 'Stack' },
      { id: 'c', text: 'Min-Heap' },
      { id: 'd', text: 'Hash Set' },
    ],
    correct_option_id: 'b',
    reference_answer: 'A stack pops the most recently pushed element first (LIFO).',
  },
  {
    bank_id: 'dsa-med-mcq-1',
    skill_id: 'data-structures-algorithms',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'Which traversal of a Binary Search Tree (BST) outputs its keys in ascending sorted order?',
    options: [
      { id: 'a', text: 'Pre-order (Root, Left, Right)' },
      { id: 'b', text: 'Post-order (Left, Right, Root)' },
      { id: 'c', text: 'In-order (Left, Root, Right)' },
      { id: 'd', text: 'Level-order (BFS)' },
    ],
    correct_option_id: 'c',
    reference_answer: 'In-order traversal visits all smaller left-subtree nodes, then the node itself, then larger right-subtree nodes.',
  },
  {
    bank_id: 'dsa-med-mcq-2',
    skill_id: 'data-structures-algorithms',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'In an unweighted directed graph, which algorithm finds the shortest path (fewest edges) from a source vertex to all reachable vertices?',
    options: [
      { id: 'a', text: 'Depth-First Search (DFS)' },
      { id: 'b', text: 'Breadth-First Search (BFS)' },
      { id: 'c', text: 'Kruskal\'s algorithm' },
      { id: 'd', text: 'Topological sort alone' },
    ],
    correct_option_id: 'b',
    reference_answer: 'BFS explores vertices strictly in order of edge distance from the source, guaranteeing shortest paths in unweighted graphs.',
  },
  {
    bank_id: 'dsa-med-desc-1',
    skill_id: 'data-structures-algorithms',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'Given an array of integers and a target sum, describe how to detect whether any two distinct elements add up to the target in O(n) average time. Include space complexity and an edge case.',
    rubric_criteria: [
      { criterion: 'Algorithm correctness', description: 'Maintains a hash set/map of seen numbers and checks if (target - current) exists before inserting current.', max_points: 4 },
      { criterion: 'Complexity analysis', description: 'States O(n) average time and O(n) auxiliary space accurately.', max_points: 3 },
      { criterion: 'Edge case handling', description: 'Addresses distinct-index requirement (e.g., target = 10 with a single 5), duplicate values, empty/single-element array, or negative numbers.', max_points: 3 },
    ],
    reference_answer: 'Iterate through the array once with a hash set of previously seen values. For each x, compute complement = target - x; if complement is already in the set return true, otherwise add x. Checking before inserting guarantees two distinct indices (avoiding pairing a single 5 with itself for target 10). Time is O(n) average, space is O(n).',
  },
  {
    bank_id: 'dsa-med-desc-2',
    skill_id: 'data-structures-algorithms',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'Compare Merge Sort and Quick Sort across worst-case time complexity, space complexity, stability, and when you would prefer one over the other.',
    rubric_criteria: [
      { criterion: 'Time and space complexity', description: 'States Merge Sort O(n log n) guaranteed time / O(n) extra space (arrays) vs Quick Sort O(n log n) average / O(n^2) worst / O(log n) stack space.', max_points: 4 },
      { criterion: 'Stability and cache behavior', description: 'Notes Merge Sort is typically stable and Quick Sort is unstable but cache-friendly in place.', max_points: 3 },
      { criterion: 'Practical selection', description: 'Gives appropriate scenarios (e.g., Merge Sort for linked lists, external sorting, or guaranteed worst-case; Quick Sort with good pivot/introsort for in-memory arrays).', max_points: 3 },
    ],
    reference_answer: 'Merge Sort guarantees O(n log n) time in all cases and is stable, but uses O(n) auxiliary space on arrays; it excels for linked lists and external sorts. Quick Sort averages O(n log n) with excellent cache locality and O(log n) stack space, is usually unstable, and degrades to O(n^2) on adversarial pivots unless randomized or paired with heapsort (Introsort).',
  },
  {
    bank_id: 'dsa-hard-mcq-1',
    skill_id: 'data-structures-algorithms',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'Why does Dijkstra\'s algorithm fail to guarantee correct shortest paths when a graph contains negative edge weights?',
    options: [
      { id: 'a', text: 'Priority queues cannot store negative numbers.' },
      { id: 'b', text: 'Once a vertex is finalized with the current minimum distance, a later negative edge could yield a shorter path to it.' },
      { id: 'c', text: 'Negative edges always create infinite loops in adjacency lists.' },
      { id: 'd', text: 'It cannot run on directed graphs.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Dijkstra relies on non-negative weights so that path costs only increase; a negative edge can invalidate an already-settled vertex distance.',
  },
  {
    bank_id: 'dsa-hard-mcq-2',
    skill_id: 'data-structures-algorithms',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'Which combination of data structures gives O(1) average time for both get(key) and put(key, value) in a fixed-capacity LRU (Least Recently Used) cache?',
    options: [
      { id: 'a', text: 'Sorted array and stack' },
      { id: 'b', text: 'Hash map and doubly linked list' },
      { id: 'c', text: 'Binary search tree and queue' },
      { id: 'd', text: 'Min-heap and singly linked list' },
    ],
    correct_option_id: 'b',
    reference_answer: 'The hash map locates cache nodes in O(1) and the doubly linked list moves accessed nodes to the front and evicts the tail in O(1).',
  },
  {
    bank_id: 'dsa-hard-desc-1',
    skill_id: 'data-structures-algorithms',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'You have a stream of 10 million integers and want to keep track of the 100 largest values seen so far. Explain which data structure you would use, how updates work, and the time and space complexity.',
    rubric_criteria: [
      { criterion: 'Structure selection', description: 'Selects a min-heap of fixed size k=100 (or accurately compares against sorting/max-heap).', max_points: 4 },
      { criterion: 'Update procedure', description: 'Inserts first k elements; for each subsequent value, if it exceeds heap root, replaces root and sifts down (heapify).', max_points: 3 },
      { criterion: 'Complexity', description: 'States O(n log k) time and O(k) space accurately (where n=10M, k=100).', max_points: 3 },
    ],
    reference_answer: 'Use a min-heap of capacity k=100 so the smallest of the current top-100 sits at the root. Insert the first 100 items; for each new item x, if x > heap.peek(), replace the root (or pop and push) in O(log k). Total time is O(n log k) and memory is O(k), vastly cheaper than sorting all 10M items in O(n log n) time and O(n) space.',
  },
  {
    bank_id: 'dsa-hard-desc-2',
    skill_id: 'data-structures-algorithms',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'Explain how to detect a cycle in a directed graph representing course prerequisites, and how to produce a valid study order if no cycle exists. Mention complexity.',
    rubric_criteria: [
      { criterion: 'Algorithm correctness', description: 'Describes Kahn\'s BFS in-degree algorithm or 3-color DFS (unvisited/visiting/visited) accurately.', max_points: 4 },
      { criterion: 'Cycle vs order detection', description: 'Explains how remaining unvisited nodes (in-degree > 0) or a back-edge to a visiting node proves a cycle, and reverse post-order/BFS dequeue order gives the topological sort.', max_points: 3 },
      { criterion: 'Complexity', description: 'States O(V + E) time and O(V + E) space.', max_points: 3 },
    ],
    reference_answer: 'Use Kahn\'s algorithm: build directed edges prereq -> course and compute each node\'s in-degree. Enqueue all nodes with in-degree 0; repeatedly pop a node, append it to the order, and decrement neighbors\' in-degrees, enqueueing any that hit 0. If the output contains fewer than V nodes, a cycle exists. Alternatively use 3-state DFS detecting back-edges to active stack nodes. Both run in O(V + E) time and O(V + E) space.',
  },
  {
    bank_id: 'dsa-adv-mcq-1',
    skill_id: 'data-structures-algorithms',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'What is the amortized time complexity per operation of n consecutive append (push) calls to a dynamic array that doubles its capacity when full?',
    options: [
      { id: 'a', text: 'O(1)' },
      { id: 'b', text: 'O(log n)' },
      { id: 'c', text: 'O(sqrt(n))' },
      { id: 'd', text: 'O(n)' },
    ],
    correct_option_id: 'a',
    reference_answer: 'Because resize copies follow a geometric series (1 + 2 + 4 + ... + n < 2n), total work across n pushes is O(n), or O(1) amortized per push.',
  },
  {
    bank_id: 'dsa-adv-mcq-2',
    skill_id: 'data-structures-algorithms',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'When implementing a Disjoint Set Union (Union-Find) with both path compression and union by rank/size, what is the amortized time complexity per operation over m operations on n elements?',
    options: [
      { id: 'a', text: 'O(log n)' },
      { id: 'b', text: 'O(alpha(n)), the inverse Ackermann function (effectively constant)' },
      { id: 'c', text: 'O(n)' },
      { id: 'd', text: 'O(n log n)' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Path compression combined with union by rank/size yields O(alpha(n)) amortized time per operation, which is <= 4 for all practical input sizes.',
  },
  {
    bank_id: 'dsa-adv-desc-1',
    skill_id: 'data-structures-algorithms',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'A dynamic programming problem asks for the minimum number of coins summing to amount S using coin denominations C[0..m-1]. Compare top-down memoization with bottom-up tabulation, explain the recurrence, and note one pitfall with greedy selection.',
    rubric_criteria: [
      { criterion: 'Recurrence and complexity', description: 'States dp[x] = 1 + min(dp[x - c]) with base dp[0]=0 and time O(S * m), space O(S).', max_points: 4 },
      { criterion: 'Top-down vs bottom-up', description: 'Contrasts recursion stack risk / lazy subproblem evaluation vs iterative cache-friendly array fill.', max_points: 3 },
      { criterion: 'Greedy counterexample', description: 'Gives a clear counterexample (e.g., coins [1, 3, 4], amount 6) proving greedy fails.', max_points: 3 },
    ],
    reference_answer: 'Define dp[x] as minimum coins to make x, with dp[0]=0 and dp[x] = 1 + min_{c<=x} dp[x-c] (O(S*m) time, O(S) space). Bottom-up tabulation avoids recursion depth limits and has lower overhead; top-down memoization is intuitive and skips unreachable states when denominations are sparse. Greedy fails for non-canonical coin systems: for [1,3,4] and target 6, greedy picks 4+1+1 (3 coins) instead of 3+3 (2 coins).',
  },
  {
    bank_id: 'dsa-adv-desc-2',
    skill_id: 'data-structures-algorithms',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Explain how a Bloom filter works, what kinds of errors it can or cannot produce, and give a real backend scenario where pairing it with a database improves performance.',
    rubric_criteria: [
      { criterion: 'Internal mechanism', description: 'Describes a bit array of size m and k independent hash functions setting/checking bits.', max_points: 4 },
      { criterion: 'Error guarantees', description: 'Correctly notes zero false negatives and tunable false positives, plus inability to delete in a standard Bloom filter.', max_points: 3 },
      { criterion: 'Practical backend use case', description: 'Provides a concrete use case such as avoiding unnecessary disk/DB lookups for missing keys, cache penetration defense, or deduplicating URLs.', max_points: 3 },
    ],
    reference_answer: 'A Bloom filter uses an m-bit array and k hash functions. Inserting hashes an item k times and sets those bit indices to 1; querying checks all k bits. If any bit is 0, the item is definitely absent (no false negatives); if all are 1, it is probably present (false positive rate depends on m, k, n). Standard filters do not support deletion. Databases/LSM-trees use them to skip disk SSTable reads for nonexistent keys.',
  },

  // ===========================================================================
  // 3. rest-apis-backend (14 curated questions)
  // ===========================================================================
  {
    bank_id: 'api-easy-mcq-1',
    skill_id: 'rest-apis-backend',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'Which HTTP status code is most appropriate when a client sends a valid request format, but the requested resource ID does not exist (or must not be revealed)?',
    options: [
      { id: 'a', text: '200 OK' },
      { id: 'b', text: '400 Bad Request' },
      { id: 'c', text: '404 Not Found' },
      { id: 'd', text: '500 Internal Server Error' },
    ],
    correct_option_id: 'c',
    reference_answer: '404 Not Found signals the resource does not exist (and avoids confirming existence of another user\'s private resource).',
  },
  {
    bank_id: 'api-easy-mcq-2',
    skill_id: 'rest-apis-backend',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'What is the core difference between HTTP 401 Unauthorized and HTTP 403 Forbidden?',
    options: [
      { id: 'a', text: '401 means the server crashed; 403 means rate limited.' },
      { id: 'b', text: '401 means authentication is missing or invalid; 403 means the caller is authenticated but lacks permission.' },
      { id: 'c', text: '401 applies only to POST requests; 403 applies only to DELETE.' },
      { id: 'd', text: 'They have identical meanings in HTTP.' },
    ],
    correct_option_id: 'b',
    reference_answer: '401 indicates missing or invalid credentials (unauthenticated), while 403 indicates insufficient authorization for an authenticated principal.',
  },
  {
    bank_id: 'api-med-mcq-1',
    skill_id: 'rest-apis-backend',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'Which HTTP method is generally expected to be NOT idempotent?',
    options: [
      { id: 'a', text: 'GET' },
      { id: 'b', text: 'PUT' },
      { id: 'c', text: 'DELETE' },
      { id: 'd', text: 'POST' },
    ],
    correct_option_id: 'd',
    reference_answer: 'POST is not guaranteed idempotent by HTTP semantics—repeating a POST can create duplicate resources unless protected by an idempotency key.',
  },
  {
    bank_id: 'api-med-mcq-2',
    skill_id: 'rest-apis-backend',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'Why should a backend API ignore a student_id field sent in a POST request body when creating a record owned by the logged-in user?',
    options: [
      { id: 'a', text: 'JSON parsers cannot handle UUID strings in POST bodies.' },
      { id: 'b', text: 'Trusting client-supplied ownership IDs enables Broken Object Level Authorization / spoofing another user\'s account.' },
      { id: 'c', text: 'It slows down TLS negotiation.' },
      { id: 'd', text: 'HTTP GET is required whenever UUIDs are sent.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Always derive the acting user\'s ID from the verified server-side session/JWT, never from untrusted client payloads.',
  },
  {
    bank_id: 'api-med-desc-1',
    skill_id: 'rest-apis-backend',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'Design the request validation and error response contract for POST /api/projects (creating a student project with title, repo_url, and tags). Explain what happens on invalid input and on unexpected server errors.',
    rubric_criteria: [
      { criterion: 'Schema validation', description: 'Validates types, length bounds, trimmed strings, URL protocol allowlist (https/http), and tag count server-side.', max_points: 4 },
      { criterion: 'Consistent 4xx structure', description: 'Returns HTTP 400/422 with a structured error envelope (code, message, field details) and zero stack traces.', max_points: 3 },
      { criterion: 'Safe 5xx handling', description: 'Logs details safely server-side without secrets/PII and returns a generic 500 error message.', max_points: 3 },
    ],
    reference_answer: 'Use a strict server schema (e.g., Zod): title (trimmed 2-120 chars), repo_url (valid https URL, rejecting javascript:), tags (array of max 10 trimmed strings). Derive student_id from the verified JWT. Return 400/422 with {error:{code,message,details}} listing invalid fields. For unexpected errors return 500 with a generic message while logging only non-sensitive metadata server-side.',
  },
  {
    bank_id: 'api-med-desc-2',
    skill_id: 'rest-apis-backend',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'Explain why rate limiting is important on authenticated API endpoints that trigger external LLM or email calls, and describe one key-selection strategy and response header convention.',
    rubric_criteria: [
      { criterion: 'Risk mitigation', description: 'Covers cost/quota exhaustion, abuse/DoS prevention, and downstream service protection.', max_points: 4 },
      { criterion: 'Key strategy', description: 'Keys limits by authenticated user ID (and/or IP fallback for unauthenticated traffic) rather than easily spoofed headers.', max_points: 3 },
      { criterion: 'HTTP contract', description: 'Returns HTTP 429 with Retry-After and/or remaining-limit headers.', max_points: 3 },
    ],
    reference_answer: 'Rate limiting prevents billing/quota exhaustion, retry storms, and abuse against expensive downstream APIs. Key buckets by verified user ID (with IP fallback on public endpoints), enforce sliding-window or token-bucket limits (shared store like Redis in multi-instance setups), and respond with 429 Too Many Requests plus Retry-After.',
  },
  {
    bank_id: 'api-hard-mcq-1',
    skill_id: 'rest-apis-backend',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'A mobile client retries POST /api/payments after a network timeout. What backend mechanism best prevents charging the customer twice?',
    options: [
      { id: 'a', text: 'Increasing the client HTTP timeout to 5 minutes.' },
      { id: 'b', text: 'Requiring a client-generated Idempotency-Key persisted with a unique constraint and returning the original outcome on replay.' },
      { id: 'c', text: 'Switching the endpoint from POST to GET.' },
      { id: 'd', text: 'Returning HTTP 200 immediately before validating the card.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'An idempotency key stored atomically with the operation ensures duplicate retries return the original result instead of executing a second charge.',
  },
  {
    bank_id: 'api-hard-mcq-2',
    skill_id: 'rest-apis-backend',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'When validating a file upload endpoint accepting only PDF files, why is checking req.file.mimetype and the .pdf filename extension insufficient?',
    options: [
      { id: 'a', text: 'Browsers never transmit filenames in multipart requests.' },
      { id: 'b', text: 'Both the extension and Content-Type header are client-controlled and easily spoofed; inspect magic bytes/structure and enforce size limits.' },
      { id: 'c', text: 'PDF files cannot be larger than 64 KB.' },
      { id: 'd', text: 'Server memory is unaffected by file uploads.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'MIME headers and extensions are untrusted client metadata. Secure uploads enforce byte-size limits, inspect magic bytes/container structure, generate server-controlled storage keys, and store files privately.',
  },
  {
    bank_id: 'api-hard-desc-1',
    skill_id: 'rest-apis-backend',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'Explain how you would defend a multi-user REST API against IDOR / BOLA (Broken Object Level Authorization) vulnerabilities across both application code and database layers.',
    rubric_criteria: [
      { criterion: 'Definition and threat', description: 'Explains how guessing/changing an object ID lets an attacker read or modify another user\'s data if only authentication is checked.', max_points: 3 },
      { criterion: 'Application-layer defense', description: 'Enforces ownership checks derived from verified JWT/session on every read/write/delete, never trusts body user IDs, and returns 404/403 safely.', max_points: 4 },
      { criterion: 'Defense in depth', description: 'Uses database-level Row Level Security (RLS), non-sequential UUIDs (as hardening, not auth), and automated cross-user tests.', max_points: 3 },
    ],
    reference_answer: 'BOLA occurs when an endpoint checks authentication but fails to verify the caller owns the targeted resource ID. Defend by deriving actor identity solely from the verified token, scoping every query with owner checks (e.g., eq(student_id, authUser.id)), returning 404 for cross-tenant lookups to prevent enumeration, enforcing PostgreSQL RLS as defense in depth, and verifying isolation with automated two-user tests.',
  },
  {
    bank_id: 'api-hard-desc-2',
    skill_id: 'rest-apis-backend',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'Your backend depends on a slow third-party API that occasionally hangs or returns 503. Describe how timeouts, bounded retries with backoff, and fail-fast handling keep your server healthy.',
    rubric_criteria: [
      { criterion: 'Timeouts and cancellation', description: 'Sets explicit request timeouts (e.g., AbortController) so hung sockets do not exhaust workers/memory.', max_points: 3 },
      { criterion: 'Smart retry policy', description: 'Retries only transient errors (5xx/network) with bounded attempts, exponential backoff, and jitter; never blindly retries 4xx or non-idempotent writes.', max_points: 4 },
      { criterion: 'Graceful failure / breaker', description: 'Describes fail-fast behavior (circuit breaker or clear 502/504 response) and idempotency/state preservation.', max_points: 3 },
    ],
    reference_answer: 'Enforce strict per-call timeouts to release resources quickly. Retry only idempotent, transient failures (5xx, reset) with capped attempts, exponential backoff, and random jitter to prevent thundering herds—never retry 400/401/403. Persist state before external calls and add a circuit breaker / clear 502 or 504 fallback so failing dependencies cannot cascade across the whole API.',
  },
  {
    bank_id: 'api-adv-mcq-1',
    skill_id: 'rest-apis-backend',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'Why is setting Cache-Control: no-store appropriate on authenticated endpoints returning personal student data or assessment answers?',
    options: [
      { id: 'a', text: 'It forces JSON responses to use GZIP compression.' },
      { id: 'b', text: 'It instructs browsers and shared proxies not to persist sensitive responses to cache or disk.' },
      { id: 'c', text: 'It permanently blocks CORS preflight requests.' },
      { id: 'd', text: 'It skips TLS encryption on localhost.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Cache-Control: no-store prevents sensitive private payloads from being retained by intermediate proxies or shared browser caches.',
  },
  {
    bank_id: 'api-adv-mcq-2',
    skill_id: 'rest-apis-backend',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'In an Express API running behind a reverse proxy, why should you configure app.set("trust proxy", 1) rather than app.set("trust proxy", true)?',
    options: [
      { id: 'a', text: 'trust proxy true disables HTTPS entirely.' },
      { id: 'b', text: 'Trusting all proxies lets clients spoof X-Forwarded-For headers and bypass IP-based rate limiters.' },
      { id: 'c', text: 'trust proxy 1 enables HTTP/3 automatically.' },
      { id: 'd', text: 'Express crashes on JSON bodies if trust proxy is true.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Specifying the exact proxy hop count prevents clients from injecting arbitrary X-Forwarded-For values to evade IP-based controls.',
  },
  {
    bank_id: 'api-adv-desc-1',
    skill_id: 'rest-apis-backend',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Design an asynchronous job pattern for long-running backend work (like batch report generation) triggered via HTTP. Explain the API endpoints, status transitions, duplicate-click prevention, and failure recovery.',
    rubric_criteria: [
      { criterion: 'Async HTTP flow', description: 'Returns 202 Accepted with a job ID/status URL instead of holding the HTTP connection open, and offers a polling/SSE endpoint.', max_points: 4 },
      { criterion: 'State machine and idempotency', description: 'Defines explicit transitions (pending -> processing -> completed/failed) and prevents duplicate concurrent jobs via DB constraint/lock or idempotency key.', max_points: 3 },
      { criterion: 'Worker reliability', description: 'Covers lease timeouts/visibility windows, safe error codes, bounded retries, and avoiding leaked internal errors.', max_points: 3 },
    ],
    reference_answer: 'POST creates a job row in pending (using an idempotency key or unique active-job constraint to stop double clicks) and responds 202 Accepted with job ID. Workers claim jobs atomically (SELECT ... FOR UPDATE SKIP LOCKED), move pending -> processing with a heartbeat/lease timeout, persist output, and mark completed or failed with a safe error_code. GET /jobs/:id returns current state under owner auth; stuck processing jobs are reclaimed after lease expiry with bounded retry counts.',
  },
  {
    bank_id: 'api-adv-desc-2',
    skill_id: 'rest-apis-backend',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Your REST API is used by both web and mobile clients that update on different schedules. Explain how you would evolve an API response and endpoint contract with zero breaking changes for older clients.',
    rubric_criteria: [
      { criterion: 'Additive changes first', description: 'Adds optional fields/endpoints rather than renaming, deleting, or changing existing field types.', max_points: 4 },
      { criterion: 'Versioning and deprecation', description: 'Describes URI/header versioning when breaking changes are unavoidable, plus Deprecation/Sunset headers and telemetry-driven removal.', max_points: 3 },
      { criterion: 'Compatibility hygiene', description: 'Addresses contract tests, default handling for older clients, and maintaining security parity across versions.', max_points: 3 },
    ],
    reference_answer: 'Prefer backward-compatible additive changes (new optional fields, new endpoints) and keep field semantics/types stable. When a breaking change is unavoidable, introduce a new version (e.g., /v2), publish Sunset/Deprecation headers on /v1, track active client version traffic, keep security fixes applied to all live versions, and validate with automated contract tests before retiring /v1.',
  },

  // ===========================================================================
  // 4. javascript-typescript (14 curated questions)
  // ===========================================================================
  {
    bank_id: 'jsts-easy-mcq-1',
    skill_id: 'javascript-typescript',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'What is the result of `typeof null` in JavaScript?',
    options: [
      { id: 'a', text: '"null"' },
      { id: 'b', text: '"object"' },
      { id: 'c', text: '"undefined"' },
      { id: 'd', text: '"boolean"' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Due to a historic JavaScript quirk, `typeof null` evaluates to `"object"`; check `value === null` explicitly.',
  },
  {
    bank_id: 'jsts-easy-mcq-2',
    skill_id: 'javascript-typescript',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'In TypeScript, which keyword declares a type that narrows safely when checked before use, unlike `any`?',
    options: [
      { id: 'a', text: 'unknown' },
      { id: 'b', text: 'object' },
      { id: 'c', text: 'Function' },
      { id: 'd', text: 'var' },
    ],
    correct_option_id: 'a',
    reference_answer: '`unknown` accepts any value but forces runtime type narrowing before properties or methods can be accessed.',
  },
  {
    bank_id: 'jsts-med-mcq-1',
    skill_id: 'javascript-typescript',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'In the JavaScript event loop, which runs first after synchronous code finishes on the call stack?',
    options: [
      { id: 'a', text: 'setTimeout(fn, 0) callback' },
      { id: 'b', text: 'Resolved Promise .then() microtask' },
      { id: 'c', text: 'setInterval(fn, 10) callback' },
      { id: 'd', text: 'Next I/O disk read callback' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Microtasks (such as resolved Promise callbacks) drain completely before the event loop moves on to the next macrotask like setTimeout.',
  },
  {
    bank_id: 'jsts-med-mcq-2',
    skill_id: 'javascript-typescript',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'What is the main difference between `Promise.all` and `Promise.allSettled`?',
    options: [
      { id: 'a', text: 'Promise.all runs sequentially; Promise.allSettled runs in parallel.' },
      { id: 'b', text: 'Promise.all rejects as soon as any promise rejects; Promise.allSettled waits for every promise and returns each status.' },
      { id: 'c', text: 'Promise.allSettled automatically retries failed promises three times.' },
      { id: 'd', text: 'Promise.all only accepts two promises.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Promise.all fails fast on the first rejection, while Promise.allSettled collects {status:"fulfilled"|"rejected"} outcomes for all inputs.',
  },
  {
    bank_id: 'jsts-med-desc-1',
    skill_id: 'javascript-typescript',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'Explain what a closure is in JavaScript using a practical example (such as a counter or memoizer), and note one memory or stale-value pitfall to avoid.',
    rubric_criteria: [
      { criterion: 'Clear definition', description: 'Explains that a function retains lexical access to variables from its enclosing scope after the outer function has returned.', max_points: 4 },
      { criterion: 'Working example', description: 'Illustrates a sensible use case such as private counter state, debounce, or callback factory.', max_points: 3 },
      { criterion: 'Pitfall awareness', description: 'Notes a valid pitfall such as var-in-loop capture, stale state in React effects, or retaining large objects in memory.', max_points: 3 },
    ],
    reference_answer: 'A closure bundles a function with references to its surrounding lexical environment. For example, createCounter() initializes `let count = 0` and returns `() => ++count`, preserving private state across calls. Pitfalls include capturing a shared `var` loop variable (use `let`), stale closures in React hooks with missing deps, and accidental memory retention when long-lived callbacks close over large objects.',
  },
  {
    bank_id: 'jsts-med-desc-2',
    skill_id: 'javascript-typescript',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'Why is TypeScript\'s structural type system NOT a substitute for runtime validation of API JSON payloads? Explain how you handle untrusted JSON safely.',
    rubric_criteria: [
      { criterion: 'Type erasure', description: 'Explains that TypeScript types are erased at compile time and provide zero runtime enforcement.', max_points: 4 },
      { criterion: 'Structural risks', description: 'Notes that external JSON can carry missing fields, wrong types, extra properties, or unsafe values (`as T` lies to the compiler).', max_points: 3 },
      { criterion: 'Runtime validation approach', description: 'Uses schema validators (e.g., Zod) or explicit type guards starting from `unknown` to parse and narrow data.', max_points: 3 },
    ],
    reference_answer: 'TypeScript compiles away all type annotations before execution, so `res.json() as User` performs no runtime check. Malformed or malicious payloads can crash code or bypass checks. Treat external data as `unknown` and parse it through runtime schemas (e.g., Zod) or custom type guards, inferring static TS types from the validated schema.',
  },
  {
    bank_id: 'jsts-hard-mcq-1',
    skill_id: 'javascript-typescript',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'Given `type Result<T> = { ok: true; value: T } | { ok: false; error: string }`, why is this discriminated union pattern effective in TypeScript?',
    options: [
      { id: 'a', text: 'It eliminates the need to write return statements.' },
      { id: 'b', text: 'Checking `if (result.ok)` narrows the type so `value` or `error` is guaranteed to exist, and supports exhaustive checks with `never`.' },
      { id: 'c', text: 'It converts exceptions into HTTP 200 responses at runtime.' },
      { id: 'd', text: 'It disables strictNullChecks for the file.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'A shared literal discriminant (`ok`) lets TypeScript perform control-flow narrowing and catch unhandled variants at compile time.',
  },
  {
    bank_id: 'jsts-hard-mcq-2',
    skill_id: 'javascript-typescript',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'Which subtle bug occurs with `for (const item of items) { await fetch(item); }` compared to bounded concurrency with `Promise.all`?',
    options: [
      { id: 'a', text: 'It executes every fetch simultaneously and overloads the browser.' },
      { id: 'b', text: 'It serializes requests one after another, multiplying total latency by the number of items.' },
      { id: 'c', text: 'JavaScript throws a SyntaxError when await appears inside for...of.' },
      { id: 'd', text: 'It mutates the `items` array in place.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Awaiting inside a loop forces sequential execution. Independent requests should run concurrently (with a bounded pool when N is large).',
  },
  {
    bank_id: 'jsts-hard-desc-1',
    skill_id: 'javascript-typescript',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'Explain the difference between shallow copy (`{ ...obj }`) and deep copy (`structuredClone(obj)`), and describe a real bug that happens when updating nested state with a shallow copy.',
    rubric_criteria: [
      { criterion: 'Copy depth distinction', description: 'Explains that object spread copies only top-level properties (nested objects/arrays stay shared references) while structuredClone recursively clones supported types.', max_points: 4 },
      { criterion: 'Concrete bug example', description: 'Shows how mutating a nested property on the shallow copy silently mutates the original (breaking React change detection or corrupting shared state).', max_points: 3 },
      { criterion: 'Limitations', description: 'Notes structuredClone limitations (cannot clone functions, DOM nodes, or symbols; handles circular references, Dates, Maps, Sets).', max_points: 3 },
    ],
    reference_answer: 'Spread (`{ ...user }`) duplicates only top-level keys; nested objects like `user.address` still reference the same heap object. Mutating `copy.address.city` also alters `user.address.city`, causing silent bugs and skipped React re-renders. `structuredClone` creates independent copies (including Date, Map, Set, and circular references), though it throws on functions, Symbols, and DOM nodes.',
  },
  {
    bank_id: 'jsts-hard-desc-2',
    skill_id: 'javascript-typescript',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'In Node.js/Express TypeScript backends, explain why `async` route handlers can cause unhandled rejections or hanging requests if errors are not forwarded properly, and how you safeguard them.',
    rubric_criteria: [
      { criterion: 'Root cause', description: 'Explains that Express 4 does not catch rejected promises returned by async handlers automatically, leaving the request hung or triggering unhandledRejection.', max_points: 4 },
      { criterion: 'Proper error forwarding', description: 'Uses try/catch calling next(err) or an async wrapper middleware feeding centralized errorHandler.', max_points: 3 },
      { criterion: 'Additional hygiene', description: 'Mentions Express 5 native handling or safe error classification so stack traces/secrets are never leaked.', max_points: 3 },
    ],
    reference_answer: 'In Express 4, thrown errors inside an `async` handler reject the returned promise instead of triggering the synchronous catch block, causing hanging requests or unhandled rejections. Wrap handlers in `try { ... } catch (err) { next(err); }` (or a typed `asyncHandler` helper) connected to a centralized error middleware that maps known errors to safe HTTP responses without leaking stack traces.',
  },
  {
    bank_id: 'jsts-adv-mcq-1',
    skill_id: 'javascript-typescript',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'In TypeScript, what does a type predicate return type (`function isUser(x: unknown): x is User`) communicate to the compiler?',
    options: [
      { id: 'a', text: 'It automatically validates all properties of User at runtime.' },
      { id: 'b', text: 'When the function returns true, TypeScript narrows `x` to `User` in the caller\'s true branch.' },
      { id: 'c', text: 'It forces the function to execute asynchronously.' },
      { id: 'd', text: 'It freezes the object with Object.freeze().' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Type predicates inform control-flow narrowing; the function author is responsible for ensuring the runtime checks accurately verify the shape.',
  },
  {
    bank_id: 'jsts-adv-mcq-2',
    skill_id: 'javascript-typescript',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'Why can CPU-bound synchronous work (like parsing a giant regex or tight loop) inside a single Node.js request handler stall unrelated requests?',
    options: [
      { id: 'a', text: 'Node.js executes JavaScript application code on a single main event-loop thread.' },
      { id: 'b', text: 'TCP only allows one open socket per operating system.' },
      { id: 'c', text: 'Promises automatically pause all HTTP listeners.' },
      { id: 'd', text: 'JSON.stringify runs inside the database engine.' },
    ],
    correct_option_id: 'a',
    reference_answer: 'Because JS runs on one event-loop thread per worker process, synchronous CPU blocking (or catastrophic regex backtracking) delays I/O callbacks for all concurrent requests.',
  },
  {
    bank_id: 'jsts-adv-desc-1',
    skill_id: 'javascript-typescript',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Explain how TypeScript conditional types and `infer` work by designing a helper type that unwraps a Promise\'s resolved value (similar to built-in `Awaited<T>`). Discuss one edge case.',
    rubric_criteria: [
      { criterion: 'Syntax and mechanics', description: 'Writes a valid conditional type using `T extends PromiseLike<infer U>` (or `Promise<infer U>`).', max_points: 4 },
      { criterion: 'Recursion / union handling', description: 'Handles nested Promises recursively and notes distributivity over union types.', max_points: 3 },
      { criterion: 'Edge cases', description: 'Addresses non-Promise passthrough (`: T`), `any`/`never`, or arbitrary thenables.', max_points: 3 },
    ],
    reference_answer: 'Define `type Unwrap<T> = T extends PromiseLike<infer U> ? Unwrap<U> : T;`. `infer U` captures the inner type when `T` matches a thenable; recursing on `U` flattens nested `Promise<Promise<string>>` to `string`, and non-thenables pass through unchanged. Because `T` is naked, conditional types distribute over unions (`Unwrap<Promise<number> | string>` -> `number | string`). Note edge cases like `Promise<void>` and `never` (empty union returns `never`).',
  },
  {
    bank_id: 'jsts-adv-desc-2',
    skill_id: 'javascript-typescript',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Diagnose how a React/Node TypeScript app can suffer from a memory leak via uncleaned timers, listeners, or unbounded caches, and describe concrete tools and patterns to prevent it.',
    rubric_criteria: [
      { criterion: 'Leak sources', description: 'Identifies concrete causes like unremoved event listeners, uncleaned setInterval/AbortController, or unbounded Map/array caches.', max_points: 4 },
      { criterion: 'Prevention patterns', description: 'Describes cleanup functions in useEffect, AbortSignal, WeakMap/LRU/TTL bounds with periodic sweep.', max_points: 3 },
      { criterion: 'Diagnostic tooling', description: 'Mentions heap snapshots / Chrome DevTools Memory profiler or Node `--inspect` / RSS monitoring.', max_points: 3 },
    ],
    reference_answer: 'Common leaks occur when references stay reachable: global Maps acting as unbounded caches, forgotten event listeners, or running intervals holding closures over request/component objects. Prevent them with bounded LRU/TTL caches (plus `.unref()` sweep intervals on servers), AbortController and listener removal in React `useEffect` cleanups, and WeakMap for object-keyed metadata. Diagnose by taking two heap snapshots under load and inspecting retained object growth.',
  },

  // ===========================================================================
  // 5. git-software-engineering (14 curated questions)
  // ===========================================================================
  {
    bank_id: 'git-easy-mcq-1',
    skill_id: 'git-software-engineering',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'Which Git command moves changes from your working directory into the staging area (index) so they are included in the next commit?',
    options: [
      { id: 'a', text: 'git commit' },
      { id: 'b', text: 'git add' },
      { id: 'c', text: 'git push' },
      { id: 'd', text: 'git fetch' },
    ],
    correct_option_id: 'b',
    reference_answer: '`git add` stages changes into the index before `git commit` records a snapshot.',
  },
  {
    bank_id: 'git-easy-mcq-2',
    skill_id: 'git-software-engineering',
    difficulty: 'easy',
    question_type: 'mcq',
    prompt: 'What is the difference between `git fetch` and `git pull`?',
    options: [
      { id: 'a', text: 'git fetch downloads remote commits without modifying your working branch; git pull fetches and integrates (merges/rebases) them.' },
      { id: 'b', text: 'git pull only updates tags; git fetch deletes local branches.' },
      { id: 'c', text: 'git fetch pushes local commits to origin.' },
      { id: 'd', text: 'They perform the exact same action.' },
    ],
    correct_option_id: 'a',
    reference_answer: '`git fetch` updates remote-tracking refs safely; `git pull` runs fetch followed by merge (or rebase).',
  },
  {
    bank_id: 'git-med-mcq-1',
    skill_id: 'git-software-engineering',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'A buggy commit has already been pushed to the shared `main` branch. Which command safely undoes it without rewriting shared history?',
    options: [
      { id: 'a', text: 'git reset --hard HEAD~1 && git push --force' },
      { id: 'b', text: 'git revert <commit-sha>' },
      { id: 'c', text: 'git rebase -i HEAD~2' },
      { id: 'd', text: 'git clean -fd' },
    ],
    correct_option_id: 'b',
    reference_answer: '`git revert` creates a new inverse commit on top of history, safely undoing changes on shared branches without force-pushing.',
  },
  {
    bank_id: 'git-med-mcq-2',
    skill_id: 'git-software-engineering',
    difficulty: 'medium',
    question_type: 'mcq',
    prompt: 'Why should `.env` files containing real API keys be listed in `.gitignore`?',
    options: [
      { id: 'a', text: 'Because Git cannot store files that start with a dot.' },
      { id: 'b', text: 'To prevent accidentally committing secrets into permanent repository history where anyone with repo access can read them.' },
      { id: 'c', text: 'To make `npm run build` compile faster.' },
      { id: 'd', text: 'Because `.gitignore` automatically encrypts files on disk.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Ignoring `.env` prevents credential leakage into Git history; note that files already tracked must be removed from index and exposed keys must be rotated.',
  },
  {
    bank_id: 'git-med-desc-1',
    skill_id: 'git-software-engineering',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'Compare `git merge` and `git rebase` when updating a feature branch from `main`. State when each is appropriate and the golden rule of rebasing.',
    rubric_criteria: [
      { criterion: 'History mechanics', description: 'Explains that merge preserves exact branch topology with a merge commit while rebase replays commits linearly onto the target base (new commit SHAs).', max_points: 4 },
      { criterion: 'Golden rule', description: 'Explicitly warns not to rebase shared/public branches that others base work on.', max_points: 3 },
      { criterion: 'Practical guidance', description: 'Gives clear guidance on when to use each (e.g., rebase local feature branch for clean PR history, merge for shared integration branches).', max_points: 3 },
    ],
    reference_answer: '`git merge` creates a merge commit preserving both branch histories without changing existing SHAs. `git rebase` replays feature commits onto the latest `main` for a linear history, generating brand-new commit hashes. Golden rule: never rebase public/shared branches others pull from. Use rebase to clean up your own unshared feature branch; use merge (or PR merge policy) on shared branches.',
  },
  {
    bank_id: 'git-med-desc-2',
    skill_id: 'git-software-engineering',
    difficulty: 'medium',
    question_type: 'descriptive',
    prompt: 'You accidentally committed a real API key to your latest commit and pushed it to a GitHub repository. List the exact remediation steps in the right priority order.',
    rubric_criteria: [
      { criterion: 'Immediate rotation', description: 'Prioritizes revoking and rotating the exposed API key FIRST before focusing on Git cleanup.', max_points: 4 },
      { criterion: 'Repository cleanup', description: 'Removes secret from config/code, keeps it ignored via .gitignore (with placeholder in .env.example), and explains history rewriting if needed (git filter-repo / BFG).', max_points: 3 },
      { criterion: 'Verification and prevention', description: 'Mentions checking usage logs for unauthorized access and adding secret scanning / pre-commit hooks.', max_points: 3 },
    ],
    reference_answer: '1. Immediately revoke and rotate the leaked key—assume it is compromised once pushed. 2. Audit provider logs for unauthorized usage. 3. Remove the key from tracked files, add the secret file to `.gitignore`, and document only placeholder names in `.env.example`. 4. Clean history with `git filter-repo` if required and notify collaborators to re-clone/reset. 5. Enable pre-commit secret scanning and CI checks.',
  },
  {
    bank_id: 'git-hard-mcq-1',
    skill_id: 'git-software-engineering',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'You ran `git reset --hard` by mistake and lost your last two local commits on your branch. Which command is best for locating those unreachable commits so you can recover them?',
    options: [
      { id: 'a', text: 'git status' },
      { id: 'b', text: 'git reflog' },
      { id: 'c', text: 'git branch -D' },
      { id: 'd', text: 'git diff --staged' },
    ],
    correct_option_id: 'b',
    reference_answer: '`git reflog` records recent HEAD movements locally, allowing you to find the old commit SHA and restore it until garbage collection runs.',
  },
  {
    bank_id: 'git-hard-mcq-2',
    skill_id: 'git-software-engineering',
    difficulty: 'hard',
    question_type: 'mcq',
    prompt: 'Why is `git push --force-with-lease` strongly preferred over `git push --force` after rebasing your own feature branch?',
    options: [
      { id: 'a', text: 'It compresses commits twice as fast.' },
      { id: 'b', text: 'It refuses to overwrite the remote branch if someone else pushed new commits since your last fetch.' },
      { id: 'c', text: 'It automatically resolves merge conflicts on GitHub.' },
      { id: 'd', text: 'It bypasses branch protection rules.' },
    ],
    correct_option_id: 'b',
    reference_answer: '`--force-with-lease` checks that the remote ref matches your expected commit SHA before updating, preventing silent overwriting of a teammate\'s work.',
  },
  {
    bank_id: 'git-hard-desc-1',
    skill_id: 'git-software-engineering',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'A regression appeared somewhere in the last 128 commits on a large repository. Explain how `git bisect` finds the exact offending commit efficiently, and how you can automate it with a test script.',
    rubric_criteria: [
      { criterion: 'Binary search workflow', description: 'Explains marking a known bad commit and known good commit so bisect binary-searches commits in ~log2(128)=7 steps.', max_points: 4 },
      { criterion: 'Automation', description: 'Shows using `git bisect run <test-command>` (exit 0 = good, non-zero except 125 = bad, 125 = skip).', max_points: 3 },
      { criterion: 'Clean exit', description: 'Mentions running `git bisect reset` afterwards and writing a regression test/safe fix.', max_points: 3 },
    ],
    reference_answer: 'Run `git bisect start`, `git bisect bad HEAD`, and `git bisect good <known-good-sha>`. Git performs a binary search (~7 steps for 128 commits). Automate with `git bisect run ./check.sh` where exit 0 means good, 1–127 (except 125) means bad, and 125 skips unbuildable commits. Finish with `git bisect reset` to return to your branch and lock in a regression test with the fix.',
  },
  {
    bank_id: 'git-hard-desc-2',
    skill_id: 'git-software-engineering',
    difficulty: 'hard',
    question_type: 'descriptive',
    prompt: 'What makes a code review effective in a team shipping production software? Outline concrete practices for both the PR author and the reviewer.',
    rubric_criteria: [
      { criterion: 'Author responsibilities', description: 'Keeps PRs small and focused, writes clear context/testing notes, self-reviews diff, and ensures CI passes.', max_points: 4 },
      { criterion: 'Reviewer responsibilities', description: 'Focuses on correctness, security, maintainability, edge cases, and test coverage while giving constructive, actionable feedback.', max_points: 3 },
      { criterion: 'Process hygiene', description: 'Separates style nitpicks (handled by linters/formatters) from blocking issues and keeps review turnaround timely.', max_points: 3 },
    ],
    reference_answer: 'Authors keep PRs small, single-purpose, self-reviewed, and documented with motivation, risk, and verification steps. Reviewers check logic, security/auth boundaries, edge cases, data integrity, and test quality—leaving respectful comments that distinguish blocking issues from optional nits (while leaving formatting to linters).',
  },
  {
    bank_id: 'git-adv-mcq-1',
    skill_id: 'git-software-engineering',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'You merged a feature branch into `main`, discovered a bug, and reverted the merge commit using `git revert -m 1 <merge-sha>`. What happens if you later fix the bug on the same feature branch and merge it into `main` again?',
    options: [
      { id: 'a', text: 'Git automatically re-applies all original commits from the feature branch.' },
      { id: 'b', text: 'Because the original feature commits are already ancestors of `main`, only new commits since the merge apply—the reverted changes stay missing unless you revert the revert or cherry-pick.' },
      { id: 'c', text: 'Git refuses to merge because revert commits lock the repository.' },
      { id: 'd', text: 'Git silently drops the new bug-fix commits.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Reverting a merge undoes the diff in history without removing ancestry. Re-merging the same branch omits the old commits unless you revert the revert commit or reapply them cleanly.',
  },
  {
    bank_id: 'git-adv-mcq-2',
    skill_id: 'git-software-engineering',
    difficulty: 'advanced',
    question_type: 'mcq',
    prompt: 'Which practice best reduces integration pain and deployment risk when multiple engineers work on the same backend service?',
    options: [
      { id: 'a', text: 'Keeping feature branches open for 6–8 weeks before merging once.' },
      { id: 'b', text: 'Short-lived branches merged frequently behind feature flags with automated CI checks (trunk-based workflow).' },
      { id: 'c', text: 'Committing directly to production servers over SSH.' },
      { id: 'd', text: 'Disabling automated tests to speed up merges.' },
    ],
    correct_option_id: 'b',
    reference_answer: 'Trunk-based development with short-lived PRs, CI verification, and feature flags keeps diffs small, surfaces conflicts early, and enables safe incremental rollouts.',
  },
  {
    bank_id: 'git-adv-desc-1',
    skill_id: 'git-software-engineering',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Explain the testing pyramid (unit, integration, end-to-end tests) for a full-stack web app with a database and external APIs. Explain what belongs at each layer and why inverting the pyramid hurts velocity.',
    rubric_criteria: [
      { criterion: 'Layer responsibilities', description: 'Accurately assigns pure logic/validation to unit tests, API+DB+RLS boundaries to integration tests, and critical user journeys to fewer E2E tests.', max_points: 4 },
      { criterion: 'Failure mode of inversion', description: 'Explains why E2E-heavy suites become slow, flaky, expensive to maintain, and give poor failure localization.', max_points: 3 },
      { criterion: 'Mocking boundary', description: 'Notes avoiding over-mocking internal DB constraints while isolating flaky/billed third-party APIs safely.', max_points: 3 },
    ],
    reference_answer: 'Many fast unit tests cover pure business logic, parsers, and schema/rubric validators. Focused integration tests verify real API routes, auth checks, DB constraints/RLS, and transactions (mocking only external billed APIs). A lean set of E2E tests verifies critical user journeys. Inverting the pyramid creates slow, flaky CI runs where failures are hard to diagnose.',
  },
  {
    bank_id: 'git-adv-desc-2',
    skill_id: 'git-software-engineering',
    difficulty: 'advanced',
    question_type: 'descriptive',
    prompt: 'Design a safe release and rollback checklist for deploying a change that includes both a database migration and backend API updates to production.',
    rubric_criteria: [
      { criterion: 'Decoupled backward compatibility', description: 'Uses expand-and-contract migrations so old and new app versions both work during rolling deploys.', max_points: 4 },
      { criterion: 'Pre-deploy and monitoring', description: 'Includes backup/staging verification, health checks, error-rate/latency monitoring, and feature flag kill switch.', max_points: 3 },
      { criterion: 'Rollback strategy', description: 'Separates instant app rollback from careful forward-fix DB recovery (avoiding destructive down migrations on live user data).', max_points: 3 },
    ],
    reference_answer: 'Keep DB changes backward compatible (expand-and-contract) so app deploys can roll forward or back cleanly. Validate migrations on staging with realistic data and ensure backups exist. Roll out behind a feature flag when risky, monitoring error rates, latency, and DB locks. On regression, roll back the app artifact or disable the flag first; prefer forward-fix SQL over destructive down-migrations that risk data loss.',
  },
];

export interface SampledAssessmentQuestion {
  bank_id: string;
  question_number: number;
  difficulty: AssessmentDifficulty;
  question_type: AssessmentQuestionType;
  prompt: string;
  options: AssessmentMcqOption[] | null;
  max_marks: 10;
  // Backend-only answer key fields (never send to client before completion)
  correct_option_id: string | null;
  rubric_criteria: RubricCriterionDefinition[] | null;
  reference_answer: string | null;
}

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

export function isApprovedAssessmentSkillId(skillId: string): skillId is AssessmentSkillId {
  return (ASSESSMENT_SKILL_IDS as readonly string[]).includes(skillId);
}

const FORBIDDEN_OPTION_KEYS = ['is_correct', 'correct', 'answer', 'rubric'] as const;
const BOUNDARY_TAG_REGEX = /<\s*\/?\s*(system|untrusted_student_input|trusted_grading_rubrics)\s*>/i;
export const MAX_RUBRIC_CRITERION_LENGTH = 200;

export function validateQuestionBankItems(items: readonly QuestionBankItem[]): {
  valid: boolean;
  errors: string[];
  questionCount: number;
  skillCounts: Record<string, number>;
} {
  const errors: string[] = [];
  const seenBankIds = new Set<string>();
  const skillCounts: Record<string, number> = {};

  for (const item of items) {
    if (seenBankIds.has(item.bank_id)) {
      errors.push(`Duplicate bank_id: ${item.bank_id}`);
    }
    seenBankIds.add(item.bank_id);
    skillCounts[item.skill_id] = (skillCounts[item.skill_id] ?? 0) + 1;

    const promptLen = item.prompt.trim().length;
    if (promptLen < 10 || item.prompt.length > 2000) {
      errors.push(`${item.bank_id}: prompt length out of range (10..2000)`);
    }
    if (BOUNDARY_TAG_REGEX.test(item.prompt)) {
      errors.push(`${item.bank_id}: prompt contains forbidden boundary tag`);
    }

    if (item.reference_answer.length > 3000) {
      errors.push(`${item.bank_id}: reference_answer exceeds 3000 chars`);
    }
    if (BOUNDARY_TAG_REGEX.test(item.reference_answer)) {
      errors.push(`${item.bank_id}: reference_answer contains forbidden boundary tag`);
    }

    if (item.question_type === 'mcq') {
      if (item.options.length < 2 || item.options.length > 6) {
        errors.push(`${item.bank_id}: MCQ options count must be 2..6`);
      }
      const optionIds = new Set<string>();
      for (const opt of item.options) {
        const rawOpt = opt as unknown as Record<string, unknown>;
        for (const forbidden of FORBIDDEN_OPTION_KEYS) {
          if (Object.prototype.hasOwnProperty.call(rawOpt, forbidden)) {
            errors.push(`${item.bank_id}: MCQ option contains forbidden key "${forbidden}"`);
          }
        }
        if (!opt.id || opt.id !== opt.id.trim() || opt.id.length > 40) {
          errors.push(`${item.bank_id}: invalid option id "${opt.id}"`);
        }
        if (!opt.text.trim()) {
          errors.push(`${item.bank_id}: empty option text for id "${opt.id}"`);
        }
        if (optionIds.has(opt.id)) {
          errors.push(`${item.bank_id}: duplicate option id "${opt.id}"`);
        }
        optionIds.add(opt.id);
      }
      if (!optionIds.has(item.correct_option_id) || item.correct_option_id !== item.correct_option_id.trim()) {
        errors.push(`${item.bank_id}: correct_option_id "${item.correct_option_id}" not found in options`);
      }
    } else {
      if (!['medium', 'hard', 'advanced'].includes(item.difficulty)) {
        errors.push(`${item.bank_id}: descriptive questions cannot have difficulty "easy"`);
      }
      if (item.rubric_criteria.length < 1) {
        errors.push(`${item.bank_id}: descriptive rubric_criteria must be non-empty`);
      }
      const seenCriteria = new Set<string>();
      let sum = 0;
      for (const c of item.rubric_criteria) {
        const trimmedName = c.criterion.trim();
        const trimmedDesc = c.description.trim();
        if (!trimmedName || !trimmedDesc) {
          errors.push(`${item.bank_id}: rubric criterion text cannot be empty`);
        }
        if (trimmedName.length > MAX_RUBRIC_CRITERION_LENGTH) {
          errors.push(
            `${item.bank_id}: rubric criterion "${trimmedName.slice(0, 30)}…" exceeds ${MAX_RUBRIC_CRITERION_LENGTH} chars`,
          );
        }
        if (BOUNDARY_TAG_REGEX.test(c.criterion) || BOUNDARY_TAG_REGEX.test(c.description)) {
          errors.push(`${item.bank_id}: rubric criterion contains forbidden boundary tag`);
        }
        const normalizedName = trimmedName.toLowerCase();
        if (seenCriteria.has(normalizedName)) {
          errors.push(`${item.bank_id}: duplicate rubric criterion "${trimmedName}"`);
        }
        seenCriteria.add(normalizedName);

        if (!Number.isInteger(c.max_points) || c.max_points < 1 || c.max_points > 10) {
          errors.push(`${item.bank_id}: rubric max_points must be integer 1..10`);
        }
        sum += c.max_points;
      }
      if (sum !== 10) {
        errors.push(`${item.bank_id}: rubric max_points sum is ${sum}, expected 10`);
      }
    }
  }

  for (const skillId of ASSESSMENT_SKILL_IDS) {
    for (const slot of ASSESSMENT_SLOT_BLUEPRINT) {
      const matching = items.filter(
        (q) =>
          q.skill_id === skillId &&
          q.difficulty === slot.difficulty &&
          q.question_type === slot.question_type,
      );
      if (matching.length < slot.count) {
        errors.push(
          `${skillId}: needs >= ${slot.count} ${slot.difficulty} ${slot.question_type}, found ${matching.length}`,
        );
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    questionCount: items.length,
    skillCounts,
  };
}

/**
 * Validates the entire curated question bank against all 003_skill_assessments.sql
 * invariants so malformed questions or rubrics can never reach production.
 */
export function validateQuestionBank(): {
  valid: boolean;
  errors: string[];
  questionCount: number;
  skillCounts: Record<string, number>;
} {
  return validateQuestionBankItems(QUESTION_BANK_ITEMS);
}

/**
 * Samples exactly 10 immutable snapshot questions in progressive difficulty order
 * matching the approved 7 MCQ + 3 descriptive blueprint.
 */
export function sampleAssessmentQuestions(
  skillId: AssessmentSkillId,
  rng: () => number = Math.random,
): SampledAssessmentQuestion[] {
  const selected: QuestionBankItem[] = [];

  for (const slot of ASSESSMENT_SLOT_BLUEPRINT) {
    const pool = QUESTION_BANK_ITEMS.filter(
      (q) =>
        q.skill_id === skillId &&
        q.difficulty === slot.difficulty &&
        q.question_type === slot.question_type,
    );
    if (pool.length < slot.count) {
      throw new Error(
        `Question bank insufficient for ${skillId} (${slot.difficulty} ${slot.question_type}).`,
      );
    }
    const copy = shuffleInPlace([...pool], rng);
    selected.push(...copy.slice(0, slot.count));
  }

  return selected.map((item, idx) => {
    const questionNumber = idx + 1;
    if (item.question_type === 'mcq') {
      return {
        bank_id: item.bank_id,
        question_number: questionNumber,
        difficulty: item.difficulty,
        question_type: 'mcq',
        prompt: item.prompt,
        // Clone clean {id, text} objects only — zero correctness markers
        options: item.options.map((opt) => ({ id: opt.id.trim(), text: opt.text })),
        max_marks: 10,
        correct_option_id: item.correct_option_id.trim(),
        rubric_criteria: null,
        reference_answer: item.reference_answer || null,
      };
    }

    return {
      bank_id: item.bank_id,
      question_number: questionNumber,
      difficulty: item.difficulty,
      question_type: 'descriptive',
      prompt: item.prompt,
      options: null,
      max_marks: 10,
      correct_option_id: null,
      rubric_criteria: item.rubric_criteria.map((c) => ({
        criterion: c.criterion.trim(),
        description: c.description.trim(),
        max_points: c.max_points,
      })),
      reference_answer: item.reference_answer || null,
    };
  });
}

export function getQuestionBankItemCount(): number {
  return QUESTION_BANK_ITEMS.length;
}
