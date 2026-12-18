// Helpers for turning Axios errors from the TestPilot API into UI messages.
// The backend always answers errors as { success: false, message, code?, errors? }.

/** A user-facing message for any failed API call. */
export function getErrorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.response?.data?.message) return error.response.data.message;
  if (error?.code === 'ECONNABORTED') return 'The request took too long. Please try again.';
  if (error?.request && !error.response) {
    return 'Cannot reach the TestPilot backend. Make sure it is running (npm run dev:server).';
  }
  return fallback;
}

/** Field errors as { fieldName: message } (first message per field). */
export function getFieldErrors(error) {
  const list = error?.response?.data?.errors;
  if (!Array.isArray(list)) return {};
  const result = {};
  for (const item of list) {
    if (item.field && !result[item.field]) result[item.field] = item.message;
  }
  return result;
}

/** Per-file upload errors as [{ name, reason }]. */
export function getFileErrors(error) {
  const list = error?.response?.data?.errors;
  if (!Array.isArray(list)) return [];
  return list.filter((item) => item.file).map((item) => ({ name: item.file, reason: item.message }));
}

export const getErrorCode = (error) => error?.response?.data?.code || null;
export const getStatus = (error) => error?.response?.status || null;
