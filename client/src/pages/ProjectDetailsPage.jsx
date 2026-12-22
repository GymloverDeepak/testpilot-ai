import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  Folder,
  FolderGit2,
  Globe,
  KeyRound,
  Loader2,
  PlayCircle,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card, { CardHeader } from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import ProgressBar from '../components/ui/ProgressBar.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import Modal, { DetailRow } from '../components/ui/Modal.jsx';
import FileDropzone from '../components/projects/FileDropzone.jsx';
import AuthenticationFields from '../components/projects/AuthenticationFields.jsx';
import useDocumentTitle from '../hooks/useDocumentTitle.js';
import { useProject } from '../hooks/useProjects.js';
import { deleteProject, disableAuthentication, saveAuthentication } from '../services/project.service.js';
import { getProjectTestCaseCounts } from '../services/testCase.service.js';
import { listTestRuns } from '../services/testRun.service.js';
import { deleteDocument, getDocumentText, listDocuments, uploadDocuments } from '../services/document.service.js';
import { getErrorMessage, getFieldErrors, getFileErrors } from '../services/apiErrors.js';
import {
  EMPTY_AUTH,
  MAX_DOC_FILES,
  authFieldErrors,
  authenticationPayload,
  validateAuthentication,
  validateDocFiles,
} from '../utils/validation.js';
import { formatDateTime, formatFileSize, formatNumber } from '../utils/format.js';

const toTime = (iso) => (iso ? new Date(iso).getTime() : null);
const dateOrDash = (iso) => (iso ? formatDateTime(toTime(iso)) : '—');
const SOURCE_FILES_SHOWN = 40;

function Banner({ tone = 'success', children, onDismiss }) {
  const styles = {
    success: ['border-emerald-400/20 bg-emerald-500/5 text-emerald-100', CheckCircle2, 'text-emerald-300'],
    warning: ['border-amber-400/20 bg-amber-500/5 text-amber-100', AlertTriangle, 'text-amber-300'],
    error: ['border-rose-400/20 bg-rose-500/5 text-rose-100', AlertCircle, 'text-rose-300'],
  }[tone];
  const [boxClass, Icon, iconClass] = styles;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`flex items-start gap-3 rounded-2xl border p-4 text-sm ${boxClass}`}>
      <Icon size={18} className={`mt-0.5 shrink-0 ${iconClass}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="rounded p-0.5 text-slate-400 hover:text-white">
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function FileErrorList({ files }) {
  if (!files?.length) return null;
  return (
    <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-xs">
      {files.map((f) => (
        <li key={f.name}>
          <span className="font-medium">{f.name}</span>: {f.reason}
        </li>
      ))}
    </ul>
  );
}

/** Repository metadata and structure collected from GitHub. */
function RepositoryCard({ project }) {
  const repo = project.repository;
  const languages = Object.entries(repo.languages || {}).sort((a, b) => b[1] - a[1]);
  const languageTotal = languages.reduce((sum, [, bytes]) => sum + bytes, 0);
  const sourceFiles = repo.sourceFiles || [];

  return (
    <Card>
      <CardHeader
        title="Repository"
        description="Metadata and file names read from the GitHub API. No code is downloaded or run."
      />
      <div className="space-y-5 px-5 pb-5 sm:px-6 sm:pb-6">
        {repo.errorMessage && (
          <Banner tone="warning">
            <p className="font-medium">Some repository details could not be collected.</p>
            <p className="mt-0.5 text-xs text-amber-200/80">{repo.errorMessage}</p>
          </Banner>
        )}
        {repo.analysisStatus === 'empty' && (
          <Banner tone="warning">This repository has no files yet.</Banner>
        )}

        <dl className="divide-y divide-navy-700/70">
          <DetailRow label="Repository">
            <a
              href={repo.htmlUrl || project.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary-300 hover:underline"
            >
              {project.owner}/{project.repositoryName}
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </DetailRow>
          <DetailRow label="Owner">{project.owner}</DetailRow>
          <DetailRow label="Visibility">
            <span className="capitalize">{project.repositoryVisibility || '—'}</span>
            {repo.archived && <span className="ml-1.5 text-amber-300">(archived)</span>}
          </DetailRow>
          <DetailRow label="Default branch">{project.defaultBranch || '—'}</DetailRow>
          <DetailRow label="Primary language">{repo.primaryLanguage || '—'}</DetailRow>
          <DetailRow label="Stars / forks">
            {formatNumber(repo.stars ?? 0)} / {formatNumber(repo.forks ?? 0)}
          </DetailRow>
          <DetailRow label="Files / folders">
            {repo.totalFiles == null ? '—' : `${formatNumber(repo.totalFiles)} / ${formatNumber(repo.totalDirectories ?? 0)}`}
            {repo.treeTruncated && <span className="ml-1.5 text-xs text-amber-300">(partial listing)</span>}
          </DetailRow>
          <DetailRow label="Last push">{dateOrDash(repo.pushedAt)}</DetailRow>
          <DetailRow label="Analyzed">{dateOrDash(repo.analyzedAt)}</DetailRow>
        </dl>

        {languageTotal > 0 && (
          <div>
            <h3 className="text-sm font-medium text-slate-200">Languages</h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {languages.slice(0, 8).map(([name, bytes]) => (
                <li key={name} className="rounded-lg bg-navy-800 px-2.5 py-1 text-xs text-slate-300 ring-1 ring-navy-700">
                  {name} <span className="text-slate-500 tabular-nums">{((bytes / languageTotal) * 100).toFixed(1)}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-2">
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-slate-200">
              Root folder <span className="text-xs font-normal text-slate-500">({repo.rootEntries?.length ?? 0})</span>
            </h3>
            {repo.rootEntries?.length ? (
              <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto rounded-xl border border-navy-700 bg-navy-900/50 p-2">
                {repo.rootEntries.map((entry) => {
                  const Icon = entry.type === 'dir' ? Folder : FileText;
                  return (
                    <li key={entry.name} className="flex min-w-0 items-center gap-2 px-1.5 py-0.5 text-sm text-slate-300">
                      <Icon size={14} className={`shrink-0 ${entry.type === 'dir' ? 'text-primary-300' : 'text-slate-500'}`} aria-hidden="true" />
                      <span className="truncate">{entry.name}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500">Not available.</p>
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-medium text-slate-200">
              Relevant source files{' '}
              <span className="text-xs font-normal text-slate-500">
                ({sourceFiles.length > SOURCE_FILES_SHOWN ? `first ${SOURCE_FILES_SHOWN} of ` : ''}
                {formatNumber(sourceFiles.length)})
              </span>
            </h3>
            {sourceFiles.length ? (
              <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto rounded-xl border border-navy-700 bg-navy-900/50 p-2">
                {sourceFiles.slice(0, SOURCE_FILES_SHOWN).map((file) => {
                  const path = typeof file === 'string' ? file : file.path;
                  return (
                    <li key={path} className="flex min-w-0 items-center gap-2 px-1.5 py-0.5 text-sm text-slate-300" title={path}>
                      <FileCode2 size={14} className="shrink-0 text-slate-500" aria-hidden="true" />
                      <span className="truncate font-mono text-xs">{path}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-slate-500">No relevant source files found.</p>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

/** Uploaded documentation: list, delete and upload more. */
/** Read-only view of a document's extracted text (rendered as plain text, never as HTML). */
function DocumentTextModal({ projectId, doc, onClose }) {
  const [state, setState] = useState({ loading: true, error: '', data: null });

  useEffect(() => {
    let active = true;
    getDocumentText(projectId, doc.id)
      .then((data) => active && setState({ loading: false, error: '', data }))
      .catch((error) => active && setState({ loading: false, error: getErrorMessage(error), data: null }));
    return () => {
      active = false;
    };
  }, [projectId, doc.id]);

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={doc.originalFilename}
      subtitle={`Extracted text · ${formatNumber(doc.extractedCharCount)} characters`}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {state.loading ? (
        <LoadingState label="Loading text..." className="py-6" />
      ) : state.error ? (
        <Banner tone="error">
          <p>{state.error}</p>
        </Banner>
      ) : state.data.text ? (
        <>
          {state.data.truncatedAtUpload && (
            <p className="mb-3 text-xs text-amber-300/90">The text was shortened when the file was uploaded.</p>
          )}
          <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-navy-700 bg-navy-950/60 p-4 font-sans text-sm leading-relaxed text-slate-300">
            {state.data.text}
          </pre>
        </>
      ) : (
        <p className="text-sm text-slate-400">No text could be extracted from this file.</p>
      )}
    </Modal>
  );
}

function DocumentsCard({ projectId, onCountChange }) {
  const [documents, setDocuments] = useState([]);
  const [loadState, setLoadState] = useState({ loading: true, error: '' });
  const [reloadKey, setReloadKey] = useState(0);
  const [files, setFiles] = useState([]);
  const [rejected, setRejected] = useState([]);
  const [upload, setUpload] = useState({ active: false, progress: 0 });
  const [message, setMessage] = useState(null); // { tone, text, files }
  const [deletingId, setDeletingId] = useState(null);
  const [viewing, setViewing] = useState(null);

  useEffect(() => {
    let active = true;
    setLoadState({ loading: true, error: '' });
    listDocuments(projectId)
      .then((docs) => {
        if (!active) return;
        setDocuments(docs);
        setLoadState({ loading: false, error: '' });
      })
      .catch((error) => active && setLoadState({ loading: false, error: getErrorMessage(error) }));
    return () => {
      active = false;
    };
  }, [projectId, reloadKey]);

  const existingNames = documents.map((d) => ({ name: d.originalFilename }));
  const remaining = MAX_DOC_FILES - documents.length;

  const handleAddFiles = (newFiles) => {
    const result = validateDocFiles(newFiles, [...existingNames, ...files]);
    setFiles((prev) => [...prev, ...result.accepted]);
    setRejected(result.rejected);
  };

  const handleUpload = async () => {
    if (!files.length || upload.active) return;
    setMessage(null);
    setUpload({ active: true, progress: 0 });
    try {
      const created = await uploadDocuments(projectId, files, (progress) => setUpload({ active: true, progress }));
      const next = [...documents, ...created];
      setDocuments(next);
      onCountChange(next.length);
      setFiles([]);
      setMessage({ tone: 'success', text: `Uploaded ${created.length} file${created.length === 1 ? '' : 's'}.` });
    } catch (error) {
      setMessage({ tone: 'error', text: getErrorMessage(error), files: getFileErrors(error) });
    } finally {
      setUpload({ active: false, progress: 0 });
    }
  };

  const handleDelete = async (doc) => {
    if (deletingId) return;
    setDeletingId(doc.id);
    setMessage(null);
    try {
      await deleteDocument(projectId, doc.id);
      const next = documents.filter((d) => d.id !== doc.id);
      setDocuments(next);
      onCountChange(next.length);
      setMessage({ tone: 'success', text: `Deleted ${doc.originalFilename}.` });
    } catch (error) {
      setMessage({ tone: 'error', text: getErrorMessage(error) });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Documentation"
        description={`PDF, DOCX, TXT or MD, up to 10 MB each, ${MAX_DOC_FILES} per project. Extracted text is used as context for AI test case generation.`}
        actions={
          <span className="text-xs text-slate-400 tabular-nums">
            {documents.length}/{MAX_DOC_FILES}
          </span>
        }
      />
      <div className="space-y-4 px-5 pb-5 sm:px-6 sm:pb-6">
        {message && (
          <Banner tone={message.tone} onDismiss={() => setMessage(null)}>
            <p>{message.text}</p>
            <FileErrorList files={message.files} />
          </Banner>
        )}

        {loadState.loading ? (
          <LoadingState label="Loading documents..." className="py-6" />
        ) : loadState.error ? (
          <Banner tone="error">
            <p>{loadState.error}</p>
            <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="mt-1 text-xs font-medium text-primary-300 hover:underline">
              Try again
            </button>
          </Banner>
        ) : documents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-navy-700 px-4 py-5 text-center text-sm text-slate-500">
            No documentation uploaded yet.
          </p>
        ) : (
          <ul className="divide-y divide-navy-700/70 rounded-xl border border-navy-700">
            {documents.map((doc) => (
              <li key={doc.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <FileText size={18} className="shrink-0 text-slate-500" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-100" title={doc.originalFilename}>
                      {doc.originalFilename}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatFileSize(doc.fileSize)} · {formatNumber(doc.extractedCharCount)} characters ·{' '}
                      {formatDateTime(toTime(doc.createdAt))}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-8 sm:pl-0">
                  <StatusBadge status={`text-${doc.extractedTextStatus}`} />
                  <Button variant="ghost" size="sm" onClick={() => setViewing(doc)} aria-label={`View text of ${doc.originalFilename}`}>
                    <Eye size={14} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(doc)}
                    disabled={Boolean(deletingId) || upload.active}
                    aria-label={`Delete ${doc.originalFilename}`}
                  >
                    {deletingId === doc.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {!loadState.loading && !loadState.error && (
          <>
            {remaining > 0 ? (
              <FileDropzone
                files={files}
                rejected={rejected}
                existingCount={documents.length}
                disabled={upload.active}
                onAddFiles={handleAddFiles}
                onRemoveFile={(name) => setFiles((prev) => prev.filter((f) => f.name !== name))}
                onDismissRejected={() => setRejected([])}
              />
            ) : (
              <p className="text-xs text-slate-500">This project has the maximum of {MAX_DOC_FILES} documents. Delete one to upload another.</p>
            )}
            {upload.active && <ProgressBar value={upload.progress} label="Uploading" />}
            {files.length > 0 && (
              <div className="flex justify-end">
                <Button icon={upload.active ? undefined : Upload} onClick={handleUpload} disabled={upload.active}>
                  {upload.active && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                  {upload.active ? 'Uploading...' : `Upload ${files.length} file${files.length === 1 ? '' : 's'}`}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
      {viewing && <DocumentTextModal projectId={projectId} doc={viewing} onClose={() => setViewing(null)} />}
    </Card>
  );
}

/** "Without / With Authentication" mode of the project. Never receives the password or the full user ID. */
function AuthenticationCard({ project }) {
  const [current, setCurrent] = useState(project.authentication || { enabled: false });
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(EMPTY_AUTH);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // { tone, text }

  const startEditing = () => {
    setForm({
      ...EMPTY_AUTH,
      enabled: true,
      loginUrl: current.loginUrl || '',
      usernameSelector: current.usernameSelector || '',
      passwordSelector: current.passwordSelector || '',
      submitSelector: current.submitSelector || '',
      successCheck: current.successCheck || '',
    });
    setErrors({});
    setMessage(null);
    setEditing(true);
  };

  const finish = (next, text) => {
    setCurrent(next);
    setForm(EMPTY_AUTH); // drop the typed password from memory
    setEditing(false);
    setMessage({ tone: 'success', text });
  };

  const save = async (event) => {
    event.preventDefault();
    if (busy) return;
    // A stored setting that cannot be decrypted needs the user ID and password again.
    const saved = current.enabled && current.status !== 'error';
    const problems = validateAuthentication(form, project.applicationUrl, { saved });
    setErrors(problems);
    if (Object.keys(problems).length) return;
    setBusy(true);
    try {
      if (!form.enabled) {
        if (current.enabled) await disableAuthentication(project.id);
        finish({ enabled: false }, 'Authentication disabled. Runs open the application URL directly; the saved credentials were deleted.');
      } else {
        const next = await saveAuthentication(project.id, authenticationPayload(form));
        finish(next, 'Authentication settings saved. Approved test cases will run after signing in.');
      }
    } catch (error) {
      setErrors(authFieldErrors(getFieldErrors(error)));
      setMessage({ tone: 'error', text: getErrorMessage(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader
        title="Authentication"
        description={
          current.enabled
            ? "With Authentication: approved test cases run after signing in with this project's test account."
            : 'Without Authentication: test runs open the application URL directly (public access).'
        }
        actions={
          !editing && (
            <Button size="sm" variant="secondary" icon={KeyRound} onClick={startEditing}>
              {current.enabled ? 'Edit' : 'Set up'}
            </Button>
          )
        }
      />
      <div className="space-y-4 px-5 pb-5 sm:px-6 sm:pb-6" data-testid="authentication-card">
        {message && (
          <Banner tone={message.tone} onDismiss={() => setMessage(null)}>
            <p>{message.text}</p>
          </Banner>
        )}
        {current.enabled && current.status === 'error' && !editing && (
          <Banner tone="error">
            <p>{current.problem}</p>
          </Banner>
        )}
        {editing ? (
          <form onSubmit={save} noValidate className="space-y-4">
            <AuthenticationFields
              value={form}
              onChange={setForm}
              errors={errors}
              disabled={busy}
              saved={current.enabled && current.status !== 'error' ? current : null}
              idPrefix="edit-auth"
            />
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                {busy ? 'Saving...' : 'Save'}
              </Button>
            </div>
          </form>
        ) : current.enabled ? (
          <dl className="divide-y divide-navy-700/70">
            <DetailRow label="Login URL">
              <span className="break-all">{current.loginUrl}</span>
            </DetailRow>
            <DetailRow label="User ID">{current.username || 'unavailable'}</DetailRow>
            <DetailRow label="Password">{current.passwordSaved ? 'Saved (encrypted)' : 'Missing'}</DetailRow>
            <DetailRow label="Success check">{current.successCheck || 'Login form disappears'}</DetailRow>
          </dl>
        ) : null}
      </div>
    </Card>
  );
}

export default function ProjectDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { project, loading, error, notFound, reload } = useProject(id);
  const [docCount, setDocCount] = useState(null);
  const [notice, setNotice] = useState(() => location.state || null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [testCaseCounts, setTestCaseCounts] = useState(null);
  // Latest run of this project from the database: null while loading, undefined on error, false when none.
  const [lastRun, setLastRun] = useState(null);

  // Real test case review counts for this project.
  useEffect(() => {
    let active = true;
    setTestCaseCounts(null);
    getProjectTestCaseCounts(id)
      .then((counts) => active && setTestCaseCounts(counts))
      .catch(() => active && setTestCaseCounts(undefined));
    setLastRun(null);
    listTestRuns(id)
      .then((runs) => active && setLastRun(runs[0] || false))
      .catch(() => active && setLastRun(undefined));
    return () => {
      active = false;
    };
  }, [id]);

  useDocumentTitle(project ? project.name : 'Project');

  // Clear the one-time "created" state so a refresh doesn't show it again.
  useEffect(() => {
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  }, [location.state, location.pathname, navigate]);

  if (loading && !project) return <LoadingState label="Loading project..." className="py-24" />;

  if (notFound) {
    return (
      <EmptyState
        icon={FolderGit2}
        title="Project not found"
        description="It may have been deleted, or the link is wrong."
        action={
          <Button as={Link} to="/projects" icon={ArrowLeft}>
            Back to projects
          </Button>
        }
        className="py-24"
      />
    );
  }

  if (error) {
    return (
      <EmptyState
        icon={AlertCircle}
        title="Could not load project"
        description={error}
        action={
          <Button icon={RefreshCw} onClick={reload}>
            Try again
          </Button>
        }
        className="py-24"
      />
    );
  }

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteProject(project.id);
      navigate('/projects', { state: { deletedProjectName: project.name } });
    } catch (err) {
      setDeleteError(getErrorMessage(err));
      setDeleting(false);
    }
  };

  const documentCount = docCount ?? project.documentationCount;

  return (
    <div className="space-y-6">
      <Link to="/projects" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
        <ArrowLeft size={15} aria-hidden="true" /> Projects
      </Link>

      <PageHeader
        title={project.name}
        description={project.description || project.repository.description || 'No description'}
        badge={<StatusBadge status={`repo-${project.repositoryStatus}`} />}
        actions={
          <>
            <Button as={Link} to={`/test-cases/generate?projectId=${project.id}`} icon={Sparkles}>
              Generate Test Cases
            </Button>
            <Button as={Link} variant="secondary" to={`/test-runs?projectId=${project.id}`} icon={PlayCircle}>
              Run Tests
            </Button>
            <Button variant="danger" icon={Trash2} onClick={() => setConfirmOpen(true)}>
              Delete project
            </Button>
          </>
        }
      />

      {notice?.created && (
        <Banner tone="success" onDismiss={() => setNotice(null)}>
          <p className="font-medium">Project created.</p>
          <p className="mt-0.5 text-xs text-emerald-200/80">
            The repository was verified on GitHub
            {notice.uploadedCount > 0 && ` and ${notice.uploadedCount} document${notice.uploadedCount === 1 ? ' was' : 's were'} uploaded`}.
          </p>
        </Banner>
      )}
      {notice?.uploadError && (
        <Banner tone="warning" onDismiss={() => setNotice((n) => ({ ...n, uploadError: null }))}>
          <p className="font-medium">The project was saved, but the documents were not uploaded.</p>
          <p className="mt-0.5 text-xs">{notice.uploadError.message} You can upload them again below.</p>
          <FileErrorList files={notice.uploadError.files} />
        </Banner>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <RepositoryCard project={project} />
          <DocumentsCard projectId={project.id} onCountChange={setDocCount} />
          <AuthenticationCard key={project.id} project={project} />
        </div>

        <aside className="space-y-6">
          <Card>
            <CardHeader title="Application" />
            <div className="space-y-2 px-5 pb-5 sm:px-6">
              <p className="flex min-w-0 items-center gap-2 text-sm text-slate-200">
                <Globe size={15} className="shrink-0 text-slate-500" aria-hidden="true" />
                <span className="truncate break-all" title={project.applicationUrl}>
                  {project.applicationUrl}
                </span>
              </p>
              <p className="text-xs text-slate-500">Approved test cases run against this URL on the Test Runs page.</p>
            </div>
          </Card>

          <Card>
            <CardHeader title="Project" />
            <dl className="divide-y divide-navy-700/70 px-5 pb-3 sm:px-6">
              <DetailRow label="Project ID">#{project.id}</DetailRow>
              <DetailRow label="Documents">
                {documentCount}/{MAX_DOC_FILES}
              </DetailRow>
              <DetailRow label="Created">{dateOrDash(project.createdAt)}</DetailRow>
              <DetailRow label="Updated">{dateOrDash(project.updatedAt)}</DetailRow>
              <DetailRow label="Test cases">
                {testCaseCounts === null ? (
                  '…'
                ) : testCaseCounts === undefined ? (
                  'Unavailable'
                ) : testCaseCounts.total ? (
                  <Link to={`/test-cases?projectId=${project.id}`} className="text-primary-300 hover:underline">
                    {testCaseCounts.total} ({testCaseCounts.APPROVED} approved, {testCaseCounts.PENDING} pending)
                  </Link>
                ) : (
                  'Not generated yet'
                )}
              </DetailRow>
              <DetailRow label="Last test run">
                {lastRun === null ? (
                  '…'
                ) : lastRun === undefined ? (
                  'Unavailable'
                ) : lastRun ? (
                  <Link to={`/test-runs/${lastRun.id}`} className="text-primary-300 hover:underline">
                    RUN-{lastRun.id} · {formatDateTime(new Date(lastRun.startedAt))} · {lastRun.passed} passed, {lastRun.failed} failed, {lastRun.blocked} blocked
                  </Link>
                ) : (
                  'Not run yet'
                )}
              </DetailRow>
            </dl>
          </Card>
        </aside>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => !deleting && setConfirmOpen(false)}
        title="Delete project?"
        subtitle={project.name}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmOpen(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="danger" onClick={handleDelete} disabled={deleting}>
              {deleting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Trash2 size={16} aria-hidden="true" />}
              {deleting ? 'Deleting...' : 'Delete project'}
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-300">
          This permanently removes the project, its saved repository details and all {documentCount} uploaded document
          {documentCount === 1 ? '' : 's'}. Your GitHub repository is not affected.
        </p>
        {deleteError && (
          <p role="alert" className="mt-3 flex items-center gap-1.5 text-sm text-rose-300">
            <AlertCircle size={14} aria-hidden="true" /> {deleteError}
          </p>
        )}
      </Modal>
    </div>
  );
}
