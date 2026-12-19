// Builds the limited, cleaned project context that is sent to Gemini.
// Uses only data already stored in Phase 3 (repository metadata, file names,
// extracted document text). Nothing is downloaded, installed or executed.
//
// Repository data and document text are UNTRUSTED: they are packed as data
// (JSON) and the prompt tells the model never to follow instructions in them.
import ApiError from '../utils/ApiError.js';
import { findProjectById } from '../db/projectRepository.js';
import { findDocumentTextsByProject } from '../db/documentRepository.js';
import { findTestCaseTitles } from '../db/testCaseRepository.js';

export const CONTEXT_LIMITS = {
  documentChars: 60000, // all documents together
  minDocumentShare: 2000, // a document never gets less than this, if it has that much text
  rootEntries: 100,
  sourceFiles: 300,
  languages: 10,
  existingTitles: 100,
  repoDescription: 500,
  paragraphMinForDedup: 40,
};

// Filenames that usually describe expected behaviour get priority.
const RELEVANT_NAME = /(requirement|spec|feature|user|guide|manual|acceptance|story|stories|test|readme|prd|functional|flow|use[-_ ]?case)/i;

/** Normalizes whitespace and removes characters that only add noise. */
function cleanDocumentText(text) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Removes paragraphs already seen in an earlier document (exact match after normalizing). */
function removeDuplicateParagraphs(text, seen) {
  const kept = [];
  let removed = 0;
  for (const paragraph of text.split(/\n{2,}/)) {
    const key = paragraph.toLowerCase().replace(/\s+/g, ' ').trim();
    if (key.length >= CONTEXT_LIMITS.paragraphMinForDedup && seen.has(key)) {
      removed++;
      continue;
    }
    if (key.length >= CONTEXT_LIMITS.paragraphMinForDedup) seen.add(key);
    kept.push(paragraph);
  }
  return { text: kept.join('\n\n'), removed };
}

/**
 * Shares the character budget fairly: small documents are included in full,
 * the remaining budget is split among larger ones.
 */
function allocateBudget(docs, budget) {
  const allocation = new Map();
  let remaining = budget;
  const bySize = [...docs].sort((a, b) => a.text.length - b.text.length);
  bySize.forEach((doc, index) => {
    const share = Math.floor(remaining / (bySize.length - index));
    const amount = Math.min(doc.text.length, Math.max(share, Math.min(CONTEXT_LIMITS.minDocumentShare, remaining)));
    allocation.set(doc.id, amount);
    remaining -= amount;
  });
  return allocation;
}

/** Cuts text at a paragraph or sentence boundary near `max`. */
function truncateText(text, max) {
  if (text.length <= max) return text;
  const slice = text.slice(0, max);
  const boundary = Math.max(slice.lastIndexOf('\n\n'), slice.lastIndexOf('. '));
  return (boundary > max * 0.7 ? slice.slice(0, boundary + 1) : slice).trim();
}

/** Language bytes -> percentages, largest first. */
function languageShares(languages = {}) {
  const entries = Object.entries(languages).filter(([, bytes]) => Number.isFinite(bytes) && bytes > 0);
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  return entries
    .sort((a, b) => b[1] - a[1])
    .slice(0, CONTEXT_LIMITS.languages)
    .map(([name, bytes]) => ({ name, percent: Math.round((bytes / total) * 1000) / 10 }));
}

/**
 * Prepares the context for a project.
 * @returns {{ project: object, context: object, summary: object, knownSources: Set<string> }}
 *   `context` is what Gemini receives; `summary` (no document text) is safe to
 *   return to the client and to store.
 */
export async function buildProjectContext(projectId) {
  const project = await findProjectById(projectId);
  if (!project) throw new ApiError(404, 'Project not found.', { code: 'PROJECT_NOT_FOUND' });
  const repo = project.repository;

  // Repository: metadata and file names only.
  const rootEntries = (repo.rootEntries || [])
    .slice(0, CONTEXT_LIMITS.rootEntries)
    .map((entry) => (entry.type === 'dir' ? `${entry.name}/` : entry.name));
  const sourceFiles = (repo.sourceFiles || [])
    .map((file) => (typeof file === 'string' ? file : file.path))
    .filter(Boolean)
    .slice(0, CONTEXT_LIMITS.sourceFiles);

  // Documents: usable text only, cleaned, de-duplicated, prioritized and limited.
  const allDocs = await findDocumentTextsByProject(projectId);
  const seenParagraphs = new Set();
  const usable = [];
  for (const doc of allDocs) {
    if (!doc.text || !['completed', 'truncated'].includes(doc.textStatus)) continue;
    const { text, removed } = removeDuplicateParagraphs(cleanDocumentText(doc.text), seenParagraphs);
    if (text) usable.push({ ...doc, text, duplicateParagraphsRemoved: removed, relevant: RELEVANT_NAME.test(doc.filename) });
  }
  usable.sort((a, b) => Number(b.relevant) - Number(a.relevant)); // stable: upload order within each group
  const allocation = allocateBudget(usable, CONTEXT_LIMITS.documentChars);

  const documents = usable.map((doc, index) => {
    const included = truncateText(doc.text, allocation.get(doc.id));
    return {
      ref: `DOC-${index + 1}`,
      filename: doc.filename,
      type: doc.mimeType,
      text: included,
      _meta: {
        id: doc.id,
        totalChars: doc.text.length,
        includedChars: included.length,
        truncatedForContext: included.length < doc.text.length,
        truncatedAtUpload: doc.truncatedAtUpload,
        duplicateParagraphsRemoved: doc.duplicateParagraphsRemoved,
        prioritized: doc.relevant,
      },
    };
  });

  const existingTitles = (await findTestCaseTitles(projectId)).slice(0, CONTEXT_LIMITS.existingTitles);

  const context = {
    project: {
      name: project.name,
      description: project.description || null,
      application_host: (() => {
        try {
          return new URL(project.applicationUrl).host;
        } catch {
          return null;
        }
      })(),
    },
    repository: {
      owner: project.owner,
      name: project.repositoryName,
      description: repo.description ? String(repo.description).slice(0, CONTEXT_LIMITS.repoDescription) : null,
      default_branch: project.defaultBranch,
      primary_language: repo.primaryLanguage || null,
      languages: languageShares(repo.languages),
      analysis_status: repo.analysisStatus,
      total_files: repo.totalFiles ?? null,
      root_entries: rootEntries,
      relevant_source_files: sourceFiles,
      file_list_truncated: Boolean(repo.treeTruncated) || (repo.sourceFiles || []).length > sourceFiles.length,
    },
    documents: documents.map(({ ref, filename, type, text, _meta }) => ({
      ref,
      filename,
      type,
      truncated: _meta.truncatedForContext || _meta.truncatedAtUpload,
      text,
    })),
    existing_test_case_titles: existingTitles,
  };

  // Sources a test case may cite.
  const knownSources = new Set([
    'project description',
    'repository metadata',
    ...documents.flatMap((d) => [d.ref.toLowerCase(), d.filename.toLowerCase()]),
    ...sourceFiles.map((p) => p.toLowerCase()),
    ...rootEntries.map((p) => p.replace(/\/$/, '').toLowerCase()),
  ]);

  const documentChars = documents.reduce((sum, d) => sum + d.text.length, 0);
  const contextChars = JSON.stringify(context).length;
  const warnings = [];
  if (allDocs.length === 0) warnings.push('No documentation uploaded: test cases will rely on repository structure only and have lower confidence.');
  else if (usable.length === 0) warnings.push('No readable text was extracted from the uploaded documents.');
  if (documents.some((d) => d._meta.truncatedForContext)) warnings.push('Some document text was shortened to fit the AI context limit.');
  if (repo.analysisStatus !== 'completed') warnings.push(`Repository analysis is "${repo.analysisStatus || 'unknown'}": the file list may be incomplete.`);
  if (!sourceFiles.length) warnings.push('No relevant source files were found in the repository.');

  const summary = {
    project: { id: project.id, name: project.name },
    repository: {
      fullName: `${project.owner}/${project.repositoryName}`,
      analysisStatus: repo.analysisStatus,
      defaultBranch: project.defaultBranch,
      primaryLanguage: repo.primaryLanguage || null,
      languages: context.repository.languages,
      rootEntriesIncluded: rootEntries.length,
      sourceFilesIncluded: sourceFiles.length,
      sourceFilesTotal: (repo.sourceFiles || []).length,
    },
    documents: allDocs.map((doc) => {
      const included = documents.find((d) => d._meta.id === doc.id);
      return {
        id: doc.id,
        ref: included?.ref || null,
        filename: doc.filename,
        textStatus: doc.textStatus,
        included: Boolean(included),
        totalChars: included?._meta.totalChars ?? doc.charCount,
        includedChars: included?._meta.includedChars ?? 0,
        truncatedForContext: included?._meta.truncatedForContext ?? false,
        duplicateParagraphsRemoved: included?._meta.duplicateParagraphsRemoved ?? 0,
        prioritized: included?._meta.prioritized ?? false,
      };
    }),
    existingTestCases: existingTitles.length,
    totals: {
      documentChars,
      documentCharLimit: CONTEXT_LIMITS.documentChars,
      contextChars,
      estimatedTokens: Math.ceil(contextChars / 4),
    },
    warnings,
  };

  return { project, context, summary, knownSources };
}
