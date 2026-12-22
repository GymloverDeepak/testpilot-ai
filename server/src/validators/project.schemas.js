// Zod schemas for request bodies and route parameters.
// URL checks here are synchronous, so every field problem is reported at once.
// The DNS check for the application URL and the GitHub lookup happen in
// project.service.js.
import { z } from 'zod';
import { parseGitHubRepoUrl } from '../utils/githubUrl.js';
import { checkApplicationUrlSyntax } from '../utils/networkSafety.js';

const GITHUB_URL_MESSAGE = 'Enter a GitHub repository URL like https://github.com/owner/repository.';

/** Required trimmed string with friendly messages. */
const requiredText = (label, { min = 1, max }) =>
  z
    .string({ error: (issue) => (issue.input === undefined || issue.input === null ? `${label} is required.` : `${label} must be text.`) })
    .trim()
    .min(min, min > 1 ? `${label} must be at least ${min} characters.` : `${label} is required.`)
    .max(max, `${label} must be ${max} characters or fewer.`);

const githubUrl = requiredText('GitHub repository URL', { max: 300 }).refine(
  (value) => value === '' || parseGitHubRepoUrl(value) !== null,
  GITHUB_URL_MESSAGE
);

const applicationUrl = requiredText('Application URL', { max: 2048 }).superRefine((value, ctx) => {
  if (!value) return;
  const { problem } = checkApplicationUrlSyntax(value);
  if (problem) ctx.addIssue({ code: 'custom', message: problem });
});

// Optional "With Authentication" settings. Detailed checks (same origin as the application
// URL, required fields) are in services/projectAuth.service.js. Unknown keys are rejected.
const optionalLine = (label, max) =>
  z.string({ error: `${label} must be text.` }).max(max, `${label} must be ${max} characters or fewer.`).nullish();

export const authenticationInput = z.strictObject(
  {
    enabled: z.boolean({ error: 'authentication.enabled must be true or false.' }),
    loginUrl: optionalLine('Login URL', 2048),
    username: optionalLine('User ID', 256),
    password: optionalLine('Password', 512),
    usernameSelector: optionalLine('Username field selector', 300),
    passwordSelector: optionalLine('Password field selector', 300),
    submitSelector: optionalLine('Login button selector', 300),
    successCheck: optionalLine('Successful login check', 2048),
  },
  { error: 'Authentication settings must be a JSON object.' }
);

export const createProjectBody = z.object(
  {
    name: requiredText('Project name', { min: 3, max: 80 }),
    githubUrl,
    applicationUrl,
    description: z
      .string({ error: 'Description must be text.' })
      .trim()
      .max(500, 'Description must be 500 characters or fewer.')
      .nullish()
      .transform((value) => value || null),
    authentication: authenticationInput.optional(),
  },
  { error: 'Request body must be a JSON object.' }
);

export const verifyRepositoryBody = z.object({ url: githubUrl }, { error: 'Request body must be a JSON object.' });

// Positive 32-bit integer ids, given as path segments.
const idParam = (label) =>
  z
    .string()
    .regex(/^[1-9]\d{0,9}$/, `Invalid ${label}.`)
    .transform(Number)
    .refine((n) => n <= 2147483647, `Invalid ${label}.`);

export const projectIdParams = z.object({ id: idParam('project ID') });
export const documentParams = z.object({ id: idParam('project ID'), documentId: idParam('document ID') });
