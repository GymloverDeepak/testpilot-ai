// Frontend validation for the New Project form and documentation uploads.

export const ALLOWED_DOC_EXTENSIONS = ['pdf', 'txt', 'md'];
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
      rejected.push({ name: file.name, reason: 'Unsupported type. Use PDF, TXT or MD.' });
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
