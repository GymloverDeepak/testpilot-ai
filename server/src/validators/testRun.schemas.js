// Request validation for test execution (Phase 5).
import { z } from 'zod';

const idParam = (label) =>
  z
    .string()
    .regex(/^[1-9]\d{0,9}$/, `Invalid ${label}.`)
    .transform(Number)
    .refine((n) => n <= 2147483647, `Invalid ${label}.`);

export const runIdParams = z.object({ runId: idParam('run ID') });
export const resultIdParams = z.object({ resultId: idParam('result ID') });

/** Optional subset of test cases; when omitted every approved test case of the project runs. */
export const startRunBody = z.preprocess(
  (value) => value ?? {},
  z
    .object(
      {
        testCaseIds: z
          .array(z.number().int().positive().max(2147483647), { error: 'testCaseIds must be a list of test case IDs.' })
          .min(1, 'Select at least one test case.')
          .max(500, 'At most 500 test cases per run.')
          .optional(),
        // Also record the project's pending/rejected test cases in the run, as never-executed
        // BLOCKED (not applicable) or SKIPPED (not approved) rows, so its report covers every test case.
        includeNotApproved: z.boolean({ error: 'includeNotApproved must be true or false.' }).optional(),
      },
      { error: 'Request body must be a JSON object.' }
    )
    .strict()
);

export const reportQuery = z.object({
  format: z.enum(['pdf', 'xlsx', 'csv'], { error: 'format must be pdf, xlsx or csv.' }).default('pdf'),
});

export const latestResultsQuery = z.object({ projectId: idParam('project ID').optional() });

export const listRunsQuery = z.object({ projectId: idParam('project ID').optional() });
