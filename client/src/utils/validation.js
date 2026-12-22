// Frontend validation for the New Project form and documentation uploads.

export const ALLOWED_DOC_EXTENSIONS = ['pdf', 'docx', 'txt', 'md'];
/** For the file picker: extensions plus MIME types (some systems filter by type). */
export const DOC_ACCEPT = [
  '.pdf', '.docx', '.txt', '.md',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
].join(',');
export const MAX_DOC_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_DOC_FILES = 5;
export const DESCRIPTION_MAX_LENGTH = 500;

// https://github.com/<owner>/<repo>, optionally ending in .git or a slash.
const GITHUB_REPO_PATTERN = /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]+?(?:\.git)?\/?$/;

function parseHttpUrl(value) {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname ? url : null;
  } catch {
    return null;
  }
}

// Quick feedback only; the backend performs the full check (private IPs, DNS).
const LOCAL_HOST_PATTERN = /^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1?\])$|\.localhost$|\.local$/i;

/** Validates one field; returns an error message or '' when valid. Field names match the API. */
export function validateProjectField(name, rawValue) {
  const value = (rawValue ?? '').trim();

  switch (name) {
    case 'name':
      if (!value) return 'Project name is required.';
      if (value.length < 3) return 'Project name must be at least 3 characters.';
      if (value.length > 80) return 'Project name must be 80 characters or fewer.';
      return '';
    case 'githubUrl':
      if (!value) return 'GitHub repository URL is required.';
      if (!GITHUB_REPO_PATTERN.test(value))
        return 'Enter a GitHub repository URL like https://github.com/owner/repository.';
      return '';
    case 'applicationUrl': {
      if (!value) return 'Application URL is required.';
      const url = parseHttpUrl(value);
      if (!url) return 'Enter a full URL starting with http:// or https://.';
      if (url.username || url.password) return 'URLs with a username or password are not allowed.';
      if (LOCAL_HOST_PATTERN.test(url.hostname))
        return 'Local and internal hostnames (such as localhost) are not allowed.';
      return '';
    }
    case 'description':
      if (value.length > DESCRIPTION_MAX_LENGTH)
        return `Description must be ${DESCRIPTION_MAX_LENGTH} characters or fewer.`;
      return '';
    default:
      return '';
  }
}

/** Validates every field; returns an object of { field: message } for invalid fields only. */
export function validateProjectForm(values) {
  return Object.fromEntries(
    Object.entries(values)
      .map(([name, value]) => [name, validateProjectField(name, value)])
      .filter(([, error]) => error)
  );
}

export const getFileExtension = (fileName) =>
  fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';

/**
 * Splits newly chosen files into accepted files and rejections, given the files
 * already selected. Rejections are { name, reason }.
 */
export function validateDocFiles(newFiles, existingFiles) {
  const accepted = [];
  const rejected = [];
  const takenNames = new Set(existingFiles.map((f) => f.name));

  for (const file of newFiles) {
    const extension = getFileExtension(file.name);

    if (!ALLOWED_DOC_EXTENSIONS.includes(extension)) {
      rejected.push({ name: file.name, reason: 'Unsupported type. Use PDF, DOCX, TXT or MD.' });
    } else if (file.size === 0) {
      rejected.push({ name: file.name, reason: 'File is empty.' });
    } else if (file.size > MAX_DOC_SIZE_BYTES) {
      rejected.push({ name: file.name, reason: 'File is larger than 10 MB.' });
    } else if (takenNames.has(file.name)) {
      rejected.push({ name: file.name, reason: 'A file with this name is already added.' });
    } else if (existingFiles.length + accepted.length >= MAX_DOC_FILES) {
      rejected.push({ name: file.name, reason: `You can add up to ${MAX_DOC_FILES} files.` });
    } else {
      accepted.push(file);
      takenNames.add(file.name);
    }
  }

  return { accepted, rejected };
}

// ----- Authentication Setup (optional "With Authentication" mode) -----

export const EMPTY_AUTH = {
  enabled: false,
  loginUrl: '',
  username: '',
  password: '',
  usernameSelector: '',
  passwordSelector: '',
  submitSelector: '',
  successCheck: '',
};

/**
 * Validates the authentication fields; returns { field: message }. Nothing is checked when
 * authentication is disabled. With `saved` (editing existing settings) the user ID and
 * password may be left blank to keep the saved ones. The backend repeats every check.
 */
export function validateAuthentication(auth, applicationUrl, { saved = false } = {}) {
  if (!auth.enabled) return {};
  const errors = {};
  const loginUrl = parseHttpUrl(auth.loginUrl.trim());
  const appUrl = parseHttpUrl((applicationUrl || '').trim());
  if (!auth.loginUrl.trim()) errors.loginUrl = 'Login URL is required when authentication is enabled.';
  else if (!loginUrl) errors.loginUrl = 'Enter a full login URL starting with http:// or https://.';
  else if (loginUrl.username || loginUrl.password) errors.loginUrl = 'The login URL must not contain a username or password.';
  else if (appUrl && loginUrl.origin !== appUrl.origin) errors.loginUrl = `The login URL must be on the same site as the application URL (${appUrl.origin}).`;
  if (!auth.username.trim() && !saved) errors.username = 'User ID / username / email is required when authentication is enabled.';
  if (!auth.password && !saved) errors.password = 'Password is required when authentication is enabled.';
  if (auth.username.length > 256) errors.username = 'User ID must be 256 characters or fewer.';
  if (auth.password.length > 512) errors.password = 'Password must be 512 characters or fewer.';
  for (const name of ['usernameSelector', 'passwordSelector', 'submitSelector']) {
    if (auth[name].length > 300) errors[name] = 'Selectors must be 300 characters or fewer.';
  }
  return errors;
}

/** Request body for the API: only the fields that are set (blank user ID / password keep saved values). */
export function authenticationPayload(auth) {
  if (!auth.enabled) return { enabled: false };
  const body = { enabled: true, loginUrl: auth.loginUrl.trim() };
  if (auth.username.trim()) body.username = auth.username.trim();
  if (auth.password) body.password = auth.password;
  for (const name of ['usernameSelector', 'passwordSelector', 'submitSelector', 'successCheck']) {
    body[name] = auth[name].trim() || null;
  }
  return body;
}

/** Field errors from the API ("authentication.loginUrl") as { loginUrl: message }. */
export const authFieldErrors = (fieldErrors) =>
  Object.fromEntries(
    Object.entries(fieldErrors)
      .filter(([field]) => field.startsWith('authentication.'))
      .map(([field, message]) => [field.slice('authentication.'.length), message])
  );
