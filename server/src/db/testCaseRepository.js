// Data access for AI test generations, test cases and their review history.
// All queries are parameterized.
import { getDb, now, transaction } from './database.js';

const parseJson = (text, fallback) => {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
};

/** API shape of a test case (camelCase). */
const toTestCase = (row) => ({
  id: row.id,
  projectId: row.project_id,
  projectName: row.project_name ?? undefined,
  generationId: row.generation_id,
  title: row.title,
  module: row.module ?? '',
  description: row.description,
  category: row.category,
  priority: row.priority,
  preconditions: row.preconditions,
  testSteps: parseJson(row.test_steps_json, []),
  testData: row.test_data ?? '',
  expectedResult: row.expected_result,
  sourceReferences: parseJson(row.source_references_json, []),
  assumptions: parseJson(row.assumptions_json, []),
  confidence: row.confidence,
  reviewStatus: row.review_status,
  editedAt: row.edited_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/** API shape of a generation. */
const toGeneration = (row) => ({
  id: row.id,
  projectId: row.project_id,
  modelName: row.model_name,
  status: row.generation_status,
  requestedCount: row.requested_count,
  generatedCount: row.generated_count,
  discardedCount: row.discarded_count,
  duplicateCount: row.duplicate_count,
  categories: parseJson(row.categories_json, []),
  contextSummary: parseJson(row.context_summary, null),
  notes: row.ai_notes,
  errorMessage: row.error_message,
  createdAt: row.created_at,
  completedAt: row.completed_at,
});

// ----- Generations -----

/** Creates a generation in the "running" state; returns its id. */
export async function insertGeneration({ projectId, modelName, requestedCount, categories, contextSummary }) {
  const { lastInsertRowid } = await getDb()
    .prepare(
      `INSERT INTO test_generations (project_id, model_name, generation_status, requested_count, categories_json,
                                     context_summary, created_at)
       VALUES (?, ?, 'running', ?, ?, ?, ?)
       RETURNING id`
    )
    .run(projectId, modelName, requestedCount, JSON.stringify(categories), JSON.stringify(contextSummary), now());
  return Number(lastInsertRowid);
}

export async function markGenerationFailed(generationId, errorMessage) {
  await getDb()
    .prepare(
      `UPDATE test_generations SET generation_status = 'failed', error_message = ?, completed_at = ?
       WHERE id = ? AND generation_status = 'running'`
    )
    .run(String(errorMessage).slice(0, 500), now(), generationId);
}

/** True if the project has a generation in progress. */
export async function hasRunningGeneration(projectId) {
  return Boolean(
    await getDb().prepare(`SELECT 1 FROM test_generations WHERE project_id = ? AND generation_status = 'running'`).get(projectId)
  );
}

export async function findGeneration(generationId) {
  const row = await getDb().prepare('SELECT * FROM test_generations WHERE id = ?').get(generationId);
  return row ? toGeneration(row) : null;
}

export async function findGenerationsByProject(projectId) {
  return (await getDb()
    .prepare('SELECT * FROM test_generations WHERE project_id = ? ORDER BY created_at DESC, id DESC')
    .all(projectId))
    .map(toGeneration);
}

/**
 * Saves validated test cases and completes the generation in one transaction.
 * `testCases` use the API field names (camelCase), already normalized.
 */
export async function completeGeneration(generationId, projectId, testCases, { discardedCount, duplicateCount, notes }) {
  return transaction(async (db) => {
    const timestamp = now();
    const insert = db.prepare(
      `INSERT INTO test_cases (project_id, generation_id, title, module, description, category, priority, preconditions,
                               test_steps_json, test_data, expected_result, source_references_json, assumptions_json, confidence,
                               review_status, created_at, updated_at)
       VALUES (@projectId, @generationId, @title, @module, @description, @category, @priority, @preconditions,
               @testStepsJson, @testData, @expectedResult, @sourceReferencesJson, @assumptionsJson, @confidence,
               'PENDING', @timestamp, @timestamp)`
    );
    for (const testCase of testCases) {
      await insert.run({
        projectId,
        generationId,
        title: testCase.title,
        module: testCase.module ?? '',
        description: testCase.description,
        category: testCase.category,
        priority: testCase.priority,
        preconditions: testCase.preconditions,
        testStepsJson: JSON.stringify(testCase.testSteps),
        testData: testCase.testData ?? '',
        expectedResult: testCase.expectedResult,
        sourceReferencesJson: JSON.stringify(testCase.sourceReferences),
        assumptionsJson: JSON.stringify(testCase.assumptions),
        confidence: testCase.confidence,
        timestamp,
      });
    }
    await db.prepare(
      `UPDATE test_generations
       SET generation_status = 'completed', generated_count = ?, discarded_count = ?, duplicate_count = ?,
           ai_notes = ?, completed_at = ?
       WHERE id = ?`
    ).run(testCases.length, discardedCount, duplicateCount, notes || null, timestamp, generationId);
  });
}

// ----- Test cases -----

const LIST_SELECT = `
  SELECT tc.*, p.name AS project_name
  FROM test_cases tc
  JOIN projects p ON p.id = tc.project_id`;

/** Escapes LIKE wildcards so user search text is matched literally; lower-cased for a case-insensitive match. */
const likePattern = (text) => `%${text.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Lists test cases with optional filters:
 * { projectId, generationId, category, priority, status, search }.
 */
export async function findTestCases(filters = {}) {
  const where = [];
  const params = {};
  if (filters.projectId) {
    where.push('tc.project_id = @projectId');
    params.projectId = filters.projectId;
  }
  if (filters.generationId) {
    where.push('tc.generation_id = @generationId');
    params.generationId = filters.generationId;
  }
  if (filters.category) {
    where.push('tc.category = @category');
    params.category = filters.category;
  }
  if (filters.priority) {
    where.push('tc.priority = @priority');
    params.priority = filters.priority;
  }
  if (filters.status) {
    where.push('tc.review_status = @status');
    params.status = filters.status;
  }
  if (filters.search) {
    where.push(
      `(lower(tc.title) LIKE @search ESCAPE '\\' OR lower(tc.module) LIKE @search ESCAPE '\\' OR lower(tc.description) LIKE @search ESCAPE '\\' OR lower(tc.expected_result) LIKE @search ESCAPE '\\')`
    );
    params.search = likePattern(filters.search);
  }
  const sql = `${LIST_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY tc.created_at DESC, tc.id DESC LIMIT 5000`;
  return (await getDb().prepare(sql).all(params)).map(toTestCase);
}

export async function findTestCase(testCaseId) {
  const row = await getDb().prepare(`${LIST_SELECT} WHERE tc.id = ?`).get(testCaseId);
  return row ? toTestCase(row) : null;
}

/** Normalized titles of a project's test cases (for duplicate detection). */
export async function findTestCaseTitles(projectId) {
  return (await getDb()
    .prepare('SELECT title FROM test_cases WHERE project_id = ? ORDER BY created_at DESC, id DESC')
    .all(projectId))
    .map((row) => row.title);
}

/** Review counts: { total, PENDING, APPROVED, REJECTED }, optionally for one project. */
export async function countTestCasesByStatus(projectId = null) {
  const rows = await getDb()
    .prepare(
      `SELECT review_status, COUNT(*) AS n FROM test_cases
       ${projectId ? 'WHERE project_id = ?' : ''} GROUP BY review_status`
    )
    .all(...(projectId ? [projectId] : []));
  const counts = { total: 0, PENDING: 0, APPROVED: 0, REJECTED: 0 };
  for (const row of rows) {
    counts[row.review_status] = row.n;
    counts.total += row.n;
  }
  return counts;
}

export async function findReviewHistory(testCaseId) {
  return (await getDb()
    .prepare(
      `SELECT id, action, previous_status, new_status, changed_at FROM test_case_review_history
       WHERE test_case_id = ? ORDER BY changed_at, id`
    )
    .all(testCaseId))
    .map((row) => ({
      id: row.id,
      action: row.action,
      previousStatus: row.previous_status,
      newStatus: row.new_status,
      changedAt: row.changed_at,
    }));
}

/**
 * Changes the review status and records history, atomically. The UPDATE only
 * matches when the status is still `expectedStatus`, so concurrent reviews
 * cannot both apply. Returns false if the status had changed.
 */
export async function changeReviewStatus(testCaseId, expectedStatus, newStatus, action) {
  return transaction(async (db) => {
    const timestamp = now();
    const { changes } = await db
      .prepare('UPDATE test_cases SET review_status = ?, updated_at = ? WHERE id = ? AND review_status = ?')
      .run(newStatus, timestamp, testCaseId, expectedStatus);
    if (!changes) return false;
    await db.prepare(
      `INSERT INTO test_case_review_history (test_case_id, action, previous_status, new_status, changed_at)
       VALUES (?, ?, ?, ?, ?)`
    ).run(testCaseId, action, expectedStatus, newStatus, timestamp);
    return true;
  });
}

const EDITABLE_COLUMNS = {
  title: ['title', (v) => v],
  module: ['module', (v) => v],
  description: ['description', (v) => v],
  category: ['category', (v) => v],
  priority: ['priority', (v) => v],
  preconditions: ['preconditions', (v) => v],
  testSteps: ['test_steps_json', (v) => JSON.stringify(v)],
  testData: ['test_data', (v) => v],
  expectedResult: ['expected_result', (v) => v],
  assumptions: ['assumptions_json', (v) => JSON.stringify(v)],
};

/**
 * Applies an edit. An edited test case goes back to PENDING (its content changed
 * after review), which is recorded in the review history.
 */
export async function updateTestCase(testCaseId, changes, currentStatus) {
  return transaction(async (db) => {
    const timestamp = now();
    const sets = [];
    const params = { id: testCaseId, timestamp };
    for (const [field, value] of Object.entries(changes)) {
      const mapping = EDITABLE_COLUMNS[field];
      if (!mapping || value === undefined) continue;
      sets.push(`${mapping[0]} = @${field}`);
      params[field] = mapping[1](value);
    }
    sets.push("review_status = 'PENDING'", 'edited_at = @timestamp', 'updated_at = @timestamp');
    await db.prepare(`UPDATE test_cases SET ${sets.join(', ')} WHERE id = @id`).run(params);
    await db.prepare(
      `INSERT INTO test_case_review_history (test_case_id, action, previous_status, new_status, changed_at)
       VALUES (?, 'EDIT', ?, 'PENDING', ?)`
    ).run(testCaseId, currentStatus, timestamp);
  });
}
