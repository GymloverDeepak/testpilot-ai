// Zod schemas for AI-generated test cases, test case edits and the related
// request bodies / query strings. AI output is untrusted: it is normalized and
// validated here before anything is stored.
import { z } from 'zod';

export const CATEGORIES = ['FUNCTIONAL', 'UI', 'FORM_VALIDATION', 'NEGATIVE', 'NAVIGATION', 'ERROR_HANDLING', 'SECURITY'];
export const PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'];
export const REVIEW_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];

export const MIN_TEST_CASES = 1;
export const MAX_TEST_CASES = 30;
export const DEFAULT_TEST_CASES = 10;

/** Field limits shared by AI output validation, edits and the Gemini JSON schema. */
export const LIMITS = {
  title: 150,
  module: 80,
  description: 1000,
  preconditions: 1000,
  steps: 15,
  step: 500,
  expectedResult: 1000,
  testData: 1000,
  references: 10,
  reference: 200,
  assumptions: 10,
  assumption: 300,
  notes: 1500,
};

// Text that looks like code or commands rather than plain test instructions.
const CODE_PATTERNS = [
  /```/,
  /<\s*\/?\s*script\b/i,
  /\bawait\s+[\w.]+\s*\(/,
  /\bpage\.(goto|click|fill|locator|type|press|evaluate)\s*\(/,
  /\bdocument\.(querySelector|getElementById)\s*\(/,
  /\b(require|eval)\s*\(/,
  /\bnew\s+Function\s*\(/,
  /\bfunction\s*\w*\s*\([^)]*\)\s*\{/,
  /\([^)]*\)\s*=>\s*[{(]/,
  /\bconsole\.log\s*\(/,
  /^\s*import\s+[\w{*].*\bfrom\b/m,
  /^\s*(\$|#!|>\s*\w+\s+-)/m,
  /\b(npm|npx|yarn|pnpm|pip|curl|wget|sudo|chmod|powershell|bash)\s+(-{1,2}\w|install|run|exec|http)/i,
];

/** True if text looks like executable code or a shell command. */
export const looksLikeCode = (text) => CODE_PATTERNS.some((pattern) => pattern.test(text));

/** Removes control characters (keeps newlines and tabs) and trims. */
const cleanText = (value) =>
  typeof value === 'string'
    ? value
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
    : value;

/** Single-line text: whitespace collapsed. */
const cleanLine = (value) => (typeof value === 'string' ? cleanText(value).replace(/\s+/g, ' ') : value);

/** Removes leading numbering such as "1.", "2)", "Step 3:" from a step. */
const stripNumbering = (value) =>
  typeof value === 'string' ? value.replace(/^\s*(step\s*)?\d{1,2}\s*[.):-]\s*/i, '') : value;

/** Plain text field with a maximum length and a code check. */
const plainText = (label, max, { min = 0, line = false } = {}) =>
  z.preprocess(
    line ? cleanLine : cleanText,
    z
      .string({ error: `${label} must be text.` })
      .min(min, min > 1 ? `${label} must be at least ${min} characters.` : `${label} is required.`)
      .max(max, `${label} must be ${max} characters or fewer.`)
      .refine((value) => !looksLikeCode(value), `${label} must be plain text, not code or commands.`)
  );

/**
 * Test data: literal input values a tester types, stored and shown as escaped text
 * and never executed. Security input-validation tests need hostile strings here
 * (for example a script tag or a SQL fragment), so the code check is not applied.
 */
const testDataText = z.preprocess(
  cleanText,
  z.string({ error: 'Test data must be text.' }).max(LIMITS.testData, `Test data must be ${LIMITS.testData} characters or fewer.`)
);

/** Enum that accepts any letter case and spaces/dashes ("form validation" -> FORM_VALIDATION). */
const looseEnum = (values, label) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim().toUpperCase().replace(/[\s-]+/g, '_') : value),
    z.enum(values, { error: `${label} must be one of: ${values.join(', ')}.` })
  );

/** List of short plain-text strings; empty strings are dropped and exact duplicates removed. */
const textList = (label, maxItems, maxLength) =>
  z.preprocess(
    (value) =>
      Array.isArray(value)
        ? [...new Set(value.map((item) => (typeof item === 'string' ? cleanLine(item) : item)).filter((item) => item !== ''))]
        : value,
    z
      .array(
        z
          .string({ error: `${label} entries must be text.` })
          .max(maxLength, `${label} entries must be ${maxLength} characters or fewer.`)
          .refine((value) => !looksLikeCode(value), `${label} must be plain text, not code or commands.`),
        { error: `${label} must be a list.` }
      )
      .max(maxItems, `At most ${maxItems} ${label.toLowerCase()} are allowed.`)
  );

const testSteps = z.preprocess(
  (value) =>
    Array.isArray(value) ? value.map((step) => (typeof step === 'string' ? cleanLine(stripNumbering(step)) : step)).filter((s) => s !== '') : value,
  z
    .array(
      z
        .string({ error: 'Each test step must be text.' })
        .max(LIMITS.step, `Each test step must be ${LIMITS.step} characters or fewer.`)
        .refine((value) => !looksLikeCode(value), 'Test steps must be plain instructions, not code or commands.'),
      { error: 'Test steps must be a list.' }
    )
    .min(1, 'At least one test step is required.')
    .max(LIMITS.steps, `At most ${LIMITS.steps} test steps are allowed.`)
);

/**
 * One test case as returned by Gemini (snake_case). strict(): unexpected fields
 * (for example "code" or "script") make the item invalid.
 */
export const aiTestCaseSchema = z
  .object({
    title: plainText('Title', LIMITS.title, { min: 3, line: true }),
    module: plainText('Module', LIMITS.module, { line: true }).optional().default(''),
    description: plainText('Description', LIMITS.description, { min: 1 }),
    category: looseEnum(CATEGORIES, 'Category'),
    priority: looseEnum(PRIORITIES, 'Priority'),
    preconditions: plainText('Preconditions', LIMITS.preconditions),
    test_steps: testSteps,
    test_data: testDataText.optional().default(''),
    expected_result: plainText('Expected result', LIMITS.expectedResult, { min: 1 }),
    source_references: textList('Source references', LIMITS.references, LIMITS.reference),
    assumptions: textList('Assumptions', LIMITS.assumptions, LIMITS.assumption),
    confidence: z
      .number({ error: 'Confidence must be a number between 0 and 1.' })
      .min(0, 'Confidence must be between 0 and 1.')
      .max(1, 'Confidence must be between 0 and 1.'),
  })
  .strict();

/** Envelope: { test_cases: [...], context_notes }. Items are validated one by one later. */
export const aiResponseEnvelopeSchema = z
  .object({
    test_cases: z.array(z.unknown(), { error: 'test_cases must be a list.' }).max(MAX_TEST_CASES, `At most ${MAX_TEST_CASES} test cases are allowed.`),
    context_notes: z.preprocess(cleanText, z.string().max(LIMITS.notes * 4)).optional(),
  })
  .strict();

const JSON_TEXT = { type: 'string' };
const JSON_TEXT_LIST = { type: 'array', items: JSON_TEXT };

/**
 * JSON Schema sent to Gemini (structured output). It fixes the shape, field
 * names and enum values only: Gemini rejects schemas with many length, count or
 * range constraints ("too many states for serving"). Those limits are stated in
 * the prompt and enforced by aiTestCaseSchema on the server.
 */
export function buildResponseJsonSchema(categories) {
  return {
    type: 'object',
    properties: {
      test_cases: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: JSON_TEXT,
            module: JSON_TEXT,
            description: JSON_TEXT,
            category: { type: 'string', enum: categories },
            priority: { type: 'string', enum: PRIORITIES },
            preconditions: JSON_TEXT,
            test_steps: JSON_TEXT_LIST,
            test_data: JSON_TEXT,
            expected_result: JSON_TEXT,
            source_references: JSON_TEXT_LIST,
            assumptions: JSON_TEXT_LIST,
            confidence: { type: 'number' },
          },
          required: [
            'title',
            'module',
            'description',
            'category',
            'priority',
            'preconditions',
            'test_steps',
            'test_data',
            'expected_result',
            'source_references',
            'assumptions',
            'confidence',
          ],
          propertyOrdering: [
            'title',
            'module',
            'description',
            'category',
            'priority',
            'preconditions',
            'test_steps',
            'test_data',
            'expected_result',
            'source_references',
            'assumptions',
            'confidence',
          ],
        },
      },
      context_notes: JSON_TEXT,
    },
    required: ['test_cases', 'context_notes'],
    propertyOrdering: ['test_cases', 'context_notes'],
  };
}

// ----- Request schemas -----

const idParam = (label) =>
  z
    .string()
    .regex(/^[1-9]\d{0,9}$/, `Invalid ${label}.`)
    .transform(Number)
    .refine((n) => n <= 2147483647, `Invalid ${label}.`);

export const testCaseIdParams = z.object({ testCaseId: idParam('test case ID') });
export const generationIdParams = z.object({ generationId: idParam('generation ID') });

export const generateTestCasesBody = z.preprocess(
  (value) => value ?? {}, // an empty request uses the defaults
  z
    .object(
      {
        count: z
          .number({ error: `Number of test cases must be a whole number from ${MIN_TEST_CASES} to ${MAX_TEST_CASES}.` })
          .int(`Number of test cases must be a whole number from ${MIN_TEST_CASES} to ${MAX_TEST_CASES}.`)
          .min(MIN_TEST_CASES, `Request at least ${MIN_TEST_CASES} test case.`)
          .max(MAX_TEST_CASES, `You can generate at most ${MAX_TEST_CASES} test cases at a time.`)
          .default(DEFAULT_TEST_CASES),
        categories: z
          .array(z.enum(CATEGORIES, { error: `Categories must be from: ${CATEGORIES.join(', ')}.` }), {
            error: 'Categories must be a list.',
          })
          .min(1, 'Select at least one category.')
          .max(CATEGORIES.length)
          .transform((list) => CATEGORIES.filter((c) => list.includes(c)))
          .default(CATEGORIES),
      },
      { error: 'Request body must be a JSON object.' }
    )
    .strict()
);

/** Optional projectId: when given, the test case must belong to that project. */
const projectGuard = idParam('project ID').or(z.number().int().positive().max(2147483647)).optional();

export const reviewBody = z
  .object({ projectId: projectGuard }, { error: 'Request body must be a JSON object.' })
  .strict()
  .nullish()
  .transform((value) => value || {});

/** Editable fields (camelCase, as in the API). At least one is required. */
export const updateTestCaseBody = z
  .object(
    {
      projectId: projectGuard,
      title: plainText('Title', LIMITS.title, { min: 3, line: true }).optional(),
      module: plainText('Module', LIMITS.module, { line: true }).optional(),
      description: plainText('Description', LIMITS.description, { min: 1 }).optional(),
      category: z.enum(CATEGORIES, { error: `Category must be one of: ${CATEGORIES.join(', ')}.` }).optional(),
      priority: z.enum(PRIORITIES, { error: `Priority must be one of: ${PRIORITIES.join(', ')}.` }).optional(),
      preconditions: plainText('Preconditions', LIMITS.preconditions).optional(),
      testSteps: testSteps.optional(),
      testData: testDataText.optional(),
      expectedResult: plainText('Expected result', LIMITS.expectedResult, { min: 1 }).optional(),
      assumptions: textList('Assumptions', LIMITS.assumptions, LIMITS.assumption).optional(),
    },
    { error: 'Request body must be a JSON object.' }
  )
  .strict()
  .refine((body) => Object.keys(body).some((key) => key !== 'projectId'), 'Change at least one field.');

const optionalQueryText = (max) => z.string().trim().max(max, `Search must be ${max} characters or fewer.`).optional();

/** Query string filters for test case lists. */
export const listTestCasesQuery = z.object({
  projectId: idParam('project ID').optional(),
  generationId: idParam('generation ID').optional(),
  category: z.enum(CATEGORIES, { error: 'Unknown category.' }).optional(),
  priority: z.enum(PRIORITIES, { error: 'Unknown priority.' }).optional(),
  status: z.enum(REVIEW_STATUSES, { error: 'Unknown review status.' }).optional(),
  search: optionalQueryText(100),
});
