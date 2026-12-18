// Documentation API calls.
import api from './api.js';

const UPLOAD_TIMEOUT_MS = 180000; // up to 5 x 10 MB plus PDF text extraction

export async function listDocuments(projectId) {
  const { data } = await api.get(`/projects/${encodeURIComponent(projectId)}/documents`);
  return data.data;
}

/**
 * Uploads files in one multipart request.
 * @param {(percent: number) => void} [onProgress] called with 0-100 while sending
 */
export async function uploadDocuments(projectId, files, onProgress) {
  const form = new FormData();
  for (const file of files) form.append('files', file);

  const { data } = await api.post(`/projects/${encodeURIComponent(projectId)}/documents`, form, {
    timeout: UPLOAD_TIMEOUT_MS,
    // Overrides the instance's JSON default; Axios then lets the browser add the boundary.
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (event) => {
      if (onProgress && event.total) onProgress(Math.round((event.loaded / event.total) * 100));
    },
  });
  return data.data;
}

export async function deleteDocument(projectId, documentId) {
  const { data } = await api.delete(
    `/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(documentId)}`
  );
  return data.data;
}

/** Extracted text of one document: { document, text, truncatedAtUpload }. */
export async function getDocumentText(projectId, documentId) {
  const { data } = await api.get(
    `/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(documentId)}/text`
  );
  return data.data;
}
