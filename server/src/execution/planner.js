// Decides, per approved test case, whether it can be executed on the target and
// with which reviewed automation scenario. Nothing here runs a browser.
//
// Order: (1) "unsupported feature" rules -> BLOCKED with the rule's reason,
// (2) the first scenario whose matcher accepts the test case -> run,
// (3) otherwise BLOCKED: no reviewed automation exists for it.

/** Lowercase "module title" text used by matchers. */
export const matchText = (testCase) => `${testCase.module || ''} :: ${testCase.title || ''}`.toLowerCase();

export function planTestCase(adapter, testCase) {
  const title = String(testCase.title || '').toLowerCase();
  const module = String(testCase.module || '').toLowerCase();
  for (const rule of adapter.unsupported) {
    // Rules match the title, and the module too unless the rule sets module: false.
    const hit = rule.pattern.test(title) || (rule.module !== false && rule.pattern.test(module));
    if (hit) return { action: 'block', reason: `Not applicable to ${adapter.name}: ${rule.reason}` };
  }
  const scenario = adapter.scenarios.find((s) => s.matches(testCase, matchText(testCase)));
  if (scenario) return { action: 'run', scenario };
  return {
    action: 'block',
    reason: adapter.noMatchReason || `No reviewed automation scenario for ${adapter.name} matches this test case. Test it manually or add a scenario.`,
  };
}

/** Plan for a list of test cases: [{ testCase, plan }]. */
export const planTestCases = (adapter, testCases) => testCases.map((testCase) => ({ testCase, plan: planTestCase(adapter, testCase) }));
