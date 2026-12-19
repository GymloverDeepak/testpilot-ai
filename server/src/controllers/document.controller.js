// HTTP handlers for /api/projects/:id/documents.
import * as documentService from '../services/document.service.js';

/** Runs before the upload body is read: rejects missing or full projects early. */
export async function checkUploadAllowed(req, res, next) {
  await documentService.assertCanUpload(req.validated.params.id);
  next();
}

export async function uploadDocuments(req, res) {
  const documents = await documentService.uploadDocuments(req.validated.params.id, req.files);
  res.status(201).json({
    success: true,
    message: documents.length === 1 ? 'Document uploaded successfully' : `${documents.length} documents uploaded successfully`,
    data: documents,
  });
}

export async function listDocuments(req, res) {
  const documents = await documentService.listDocuments(req.validated.params.id);
  res.json({ success: true, message: 'Documents retrieved successfully', data: documents });
}

export async function deleteDocument(req, res) {
  const { id, documentId } = req.validated.params;
  const result = await documentService.deleteDocument(id, documentId);
  res.json({ success: true, message: 'Document deleted successfully', data: result });
}

export async function getDocumentText(req, res) {
  const { id, documentId } = req.validated.params;
  const result = await documentService.getDocumentText(id, documentId);
  res.json({ success: true, message: 'Document text retrieved successfully', data: result });
}
