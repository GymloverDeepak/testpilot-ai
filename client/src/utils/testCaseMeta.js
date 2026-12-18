// Labels and options for test case fields (values match the API).

export const CATEGORY_LABELS = {
  FUNCTIONAL: 'Functional',
  UI: 'UI',
  FORM_VALIDATION: 'Form validation',
  NEGATIVE: 'Negative',
  NAVIGATION: 'Navigation',
  ERROR_HANDLING: 'Error handling',
  SECURITY: 'Basic security',
};

export const CATEGORY_DESCRIPTIONS = {
  FUNCTIONAL: 'Core features work as described',
  UI: 'Layout, content and interface states',
  FORM_VALIDATION: 'Required fields, formats and messages',
  NEGATIVE: 'Invalid input and unexpected actions',
  NAVIGATION: 'Links, menus and page transitions',
  ERROR_HANDLING: 'Error messages and recovery',
  SECURITY: 'Simple checks a tester can do in the UI',
};

export const CATEGORIES = Object.keys(CATEGORY_LABELS);
export const CATEGORY_OPTIONS = CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] }));

export const PRIORITIES = ['HIGH', 'MEDIUM', 'LOW'];
export const PRIORITY_OPTIONS = PRIORITIES.map((value) => ({ value, label: value[0] + value.slice(1).toLowerCase() }));

export const REVIEW_STATUS_OPTIONS = [
  { value: 'PENDING', label: 'Pending review' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
];

export const MIN_TEST_CASES = 1;
export const MAX_TEST_CASES = 30;
export const DEFAULT_TEST_CASES = 10;

/** Field limits, matching the backend. */
export const TEST_CASE_LIMITS = { title: 150, module: 80, description: 1000, preconditions: 1000, steps: 15, step: 500, testData: 1000, expectedResult: 1000 };

/** 0.82 -> { percent: 82, label: 'High' } */
export function describeConfidence(confidence) {
  const percent = Math.round((confidence ?? 0) * 100);
  const label = percent >= 75 ? 'High' : percent >= 50 ? 'Medium' : 'Low';
  return { percent, label };
}
