import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  FolderGit2,
  Info,
  Loader2,
  Lock,
  PlayCircle,
  Sparkles,
} from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import ProgressBar from '../components/ui/ProgressBar.jsx';
import FormField, { inputClasses } from '../components/ui/FormField.jsx';
import FileDropzone from '../components/projects/FileDropzone.jsx';
import AuthenticationFields from '../components/projects/AuthenticationFields.jsx';
import { createProject } from '../services/project.service.js';
import { uploadDocuments } from '../services/document.service.js';
import { verifyRepository } from '../services/github.service.js';
import { getErrorMessage, getFieldErrors, getFileErrors } from '../services/apiErrors.js';
import {
  DESCRIPTION_MAX_LENGTH,
  EMPTY_AUTH,
  authFieldErrors,
  authenticationPayload,
  validateAuthentication,
  validateDocFiles,
  validateProjectField,
  validateProjectForm,
} from '../utils/validation.js';

// Field names match the API (POST /api/projects).
const EMPTY_FORM = { name: '', githubUrl: '', applicationUrl: '', description: '' };
const FIELD_ORDER = ['name', 'githubUrl', 'applicationUrl', 'description'];

const NEXT_STEPS = [
  { icon: FolderGit2, title: 'Verify repository', text: 'Checked on GitHub when you create the project.', now: true },
  { icon: FileSearch, title: 'Collect structure', text: 'Repository metadata and file names are saved.', now: true },
  { icon: Sparkles, title: 'Generate test cases', text: 'Google Gemini drafts tests for you to review.' },
  { icon: PlayCircle, title: 'Run approved tests', text: 'Playwright executes them in a real browser.' },
];

/** Feedback under the repository field after checking it on GitHub. */
function RepositoryCheck({ check }) {
  if (check.status === 'idle') return null;
  if (check.status === 'checking') {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-400" role="status">
        <Loader2 size={13} className="animate-spin" aria-hidden="true" /> Checking repository on GitHub...
      </p>
    );
  }
  if (check.status === 'error') {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-xs text-amber-300" role="status">
        <AlertTriangle size={13} aria-hidden="true" /> {check.message}
      </p>
    );
  }
  const repo = check.data;
  if (repo.existingProject) {
    return (
      <p className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-amber-300" role="status">
        <AlertTriangle size={13} aria-hidden="true" /> Already added as project “{repo.existingProject.name}”.
        <Link to={`/projects/${repo.existingProject.id}`} className="font-medium text-primary-300 underline-offset-2 hover:underline">
          Open it
        </Link>
      </p>
    );
  }
  return (
    <div className="mt-2 flex items-start gap-2 rounded-lg border border-emerald-400/20 bg-emerald-500/5 px-3 py-2 text-xs" role="status">
      <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />
      <div className="min-w-0 text-slate-300">
        <p className="font-medium text-emerald-200">
          Found {repo.fullName}
          {repo.visibility === 'private' && <Lock size={11} className="ml-1 inline" aria-label="private" />}
        </p>
        <p className="text-slate-400">
          {repo.visibility} · default branch {repo.defaultBranch}
          {repo.primaryLanguage && ` · ${repo.primaryLanguage}`}
          {repo.archived && ' · archived'}
        </p>
      </div>
    </div>
  );
}

export default function NewProjectPage() {
  const navigate = useNavigate();
  const fieldRefs = useRef({});
  const submittingRef = useRef(false); // guards against double submission
  const lastCheckedUrl = useRef('');

  const [values, setValues] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [files, setFiles] = useState([]);
  const [rejectedFiles, setRejectedFiles] = useState([]);
  const [repoCheck, setRepoCheck] = useState({ status: 'idle' });
  // phase: idle | creating | uploading
  const [submission, setSubmission] = useState({ phase: 'idle', progress: 0 });
  const [formError, setFormError] = useState('');
  // Optional "With Authentication" mode (off by default: the existing behaviour).
  const [auth, setAuth] = useState(EMPTY_AUTH);
  const [authErrors, setAuthErrors] = useState({});

  const busy = submission.phase !== 'idle';

  const runRepositoryCheck = async (url) => {
    const trimmed = url.trim();
    if (!trimmed || validateProjectField('githubUrl', trimmed) || trimmed === lastCheckedUrl.current) return;
    lastCheckedUrl.current = trimmed;
    setRepoCheck({ status: 'checking' });
    try {
      const data = await verifyRepository(trimmed);
      if (lastCheckedUrl.current === trimmed) setRepoCheck({ status: 'valid', data });
    } catch (error) {
      if (lastCheckedUrl.current !== trimmed) return;
      const fieldMessage = getFieldErrors(error).githubUrl || getFieldErrors(error).url;
      if (fieldMessage) {
        setRepoCheck({ status: 'idle' });
        setErrors((prev) => ({ ...prev, githubUrl: fieldMessage }));
      } else {
        // Rate limit / network: not necessarily the user's fault; creation will re-check.
        setRepoCheck({ status: 'error', message: getErrorMessage(error) });
      }
    }
  };

  const handleChange = (event) => {
    const { name, value } = event.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    if (name === 'githubUrl' && value.trim() !== lastCheckedUrl.current) {
      setRepoCheck({ status: 'idle' });
      lastCheckedUrl.current = '';
    }
    // Re-validate as the user types once the field has been visited.
    if (touched[name]) setErrors((prev) => ({ ...prev, [name]: validateProjectField(name, value) }));
  };

  const handleBlur = (event) => {
    const { name, value } = event.target;
    setTouched((prev) => ({ ...prev, [name]: true }));
    const error = validateProjectField(name, value);
    setErrors((prev) => ({ ...prev, [name]: error }));
    if (name === 'githubUrl' && !error) runRepositoryCheck(value);
  };

  const handleAddFiles = (newFiles) => {
    const { accepted, rejected } = validateDocFiles(newFiles, files);
    setFiles((prev) => [...prev, ...accepted]);
    setRejectedFiles(rejected);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current) return;
    setFormError('');

    const formErrors = validateProjectForm(values);
    setErrors(formErrors);
    setTouched(Object.fromEntries(FIELD_ORDER.map((f) => [f, true])));
    const authProblems = validateAuthentication(auth, values.applicationUrl);
    setAuthErrors(authProblems);
    const firstInvalid = FIELD_ORDER.find((f) => formErrors[f]);
    if (firstInvalid) {
      fieldRefs.current[firstInvalid]?.focus();
      return;
    }
    const firstAuthInvalid = Object.keys(authProblems)[0];
    if (firstAuthInvalid) {
      document.getElementById(`auth-${firstAuthInvalid}`)?.focus();
      return;
    }

    submittingRef.current = true;
    setSubmission({ phase: 'creating', progress: 0 });

    // 1. Create the project (the backend verifies the repository on GitHub).
    let project;
    try {
      project = await createProject({
        name: values.name.trim(),
        githubUrl: values.githubUrl.trim(),
        applicationUrl: values.applicationUrl.trim(),
        description: values.description.trim() || null,
        // Sent only when enabled, so a project without authentication is created exactly as before.
        ...(auth.enabled ? { authentication: authenticationPayload(auth) } : {}),
      });
    } catch (error) {
      const fieldErrors = getFieldErrors(error);
      setErrors((prev) => ({ ...prev, ...fieldErrors }));
      setAuthErrors(authFieldErrors(fieldErrors));
      setFormError(getErrorMessage(error));
      const firstServerInvalid = FIELD_ORDER.find((f) => fieldErrors[f]);
      if (firstServerInvalid) fieldRefs.current[firstServerInvalid]?.focus();
      submittingRef.current = false;
      setSubmission({ phase: 'idle', progress: 0 });
      return;
    }

    // 2. Upload documentation. The project already exists, so upload problems are
    //    reported on the project page, where uploads can be retried.
    let uploadError = null;
    if (files.length) {
      setSubmission({ phase: 'uploading', progress: 0 });
      try {
        await uploadDocuments(project.id, files, (progress) => setSubmission({ phase: 'uploading', progress }));
      } catch (error) {
        uploadError = { message: getErrorMessage(error), files: getFileErrors(error) };
      }
    }

    navigate(`/projects/${project.id}`, {
      state: { created: true, uploadedCount: uploadError ? 0 : files.length, uploadError },
    });
  };

  const fieldProps = (name) => ({
    id: name,
    name,
    value: values[name],
    onChange: handleChange,
    onBlur: handleBlur,
    ref: (el) => {
      fieldRefs.current[name] = el;
    },
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `${name}-error` : `${name}-hint`,
  });

  let submitLabel = 'Create Project';
  if (submission.phase === 'creating') submitLabel = 'Verifying repository...';
  if (submission.phase === 'uploading') submitLabel = `Uploading ${submission.progress}%`;

  return (
    <div className="space-y-6">
      <PageHeader
        title="New Project"
        description="Connect an application to TestPilot AI. Fields marked * are required."
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <form onSubmit={handleSubmit} noValidate className="lg:col-span-2" aria-busy={busy}>
          <Card className="divide-y divide-navy-700/70">
            {formError && (
              <div role="alert" className="flex items-start gap-3 rounded-t-2xl bg-rose-500/5 px-5 py-4 text-sm text-rose-200 sm:px-6">
                <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-300" aria-hidden="true" />
                <p>{formError}</p>
              </div>
            )}

            {/* fieldset disables every input while submitting */}
            <fieldset disabled={busy} className="min-w-0 divide-y divide-navy-700/70">
              <section className="space-y-5 p-5 sm:p-6">
                <div>
                  <h2 className="text-base font-semibold text-white">Project details</h2>
                  <p className="mt-0.5 text-sm text-slate-400">Basic information about the application to test.</p>
                </div>

                <FormField id="name" label="Project Name" required error={errors.name} hint="3 to 80 characters.">
                  <input
                    {...fieldProps('name')}
                    type="text"
                    placeholder="e.g. Customer Portal"
                    autoComplete="off"
                    maxLength={120}
                    className={inputClasses(errors.name, 'h-11')}
                  />
                </FormField>

                <div className="grid gap-5 md:grid-cols-2">
                  <div>
                    <FormField
                      id="githubUrl"
                      label="GitHub Repository URL"
                      required
                      error={errors.githubUrl}
                      hint="Checked on GitHub when you leave this field."
                    >
                      <input
                        {...fieldProps('githubUrl')}
                        type="url"
                        inputMode="url"
                        placeholder="https://github.com/owner/repository"
                        className={inputClasses(errors.githubUrl, 'h-11')}
                      />
                    </FormField>
                    {!errors.githubUrl && <RepositoryCheck check={repoCheck} />}
                  </div>

                  <FormField
                    id="applicationUrl"
                    label="Application URL"
                    required
                    error={errors.applicationUrl}
                    hint="Public URL of the running app. Approved test cases run against it."
                  >
                    <input
                      {...fieldProps('applicationUrl')}
                      type="url"
                      inputMode="url"
                      placeholder="https://staging.your-app.com"
                      className={inputClasses(errors.applicationUrl, 'h-11')}
                    />
                  </FormField>
                </div>

                <FormField
                  id="description"
                  label="Project Description"
                  optional
                  error={errors.description}
                  hint="What the application does and which areas matter most."
                  trailing={
                    <span
                      className={`text-xs tabular-nums ${
                        values.description.length > DESCRIPTION_MAX_LENGTH ? 'text-rose-300' : 'text-slate-500'
                      }`}
                    >
                      {values.description.length}/{DESCRIPTION_MAX_LENGTH}
                    </span>
                  }
                >
                  <textarea
                    {...fieldProps('description')}
                    rows={4}
                    placeholder="e.g. Online store with product search, cart and checkout."
                    className={inputClasses(errors.description, 'resize-y py-3')}
                  />
                </FormField>
              </section>

              <section className="space-y-4 p-5 sm:p-6" aria-labelledby="auth-setup-heading">
                <div>
                  <h2 id="auth-setup-heading" className="text-base font-semibold text-white">
                    Authentication Setup <span className="text-xs font-normal text-slate-500">(optional)</span>
                  </h2>
                  <p className="mt-0.5 text-sm text-slate-400">
                    Leave this off for public websites. Turn it on when the pages to test require signing in.
                  </p>
                </div>
                <AuthenticationFields
                  value={auth}
                  onChange={(next) => {
                    setAuth(next);
                    if (Object.keys(authErrors).length) setAuthErrors(validateAuthentication(next, values.applicationUrl));
                  }}
                  errors={authErrors}
                  disabled={busy}
                />
              </section>

              <section className="space-y-4 p-5 sm:p-6">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    Product documentation <span className="text-xs font-normal text-slate-500">(optional)</span>
                  </h2>
                  <p className="mt-0.5 text-sm text-slate-400">
                    Requirements, user guides or specs that describe how the application should behave. Uploaded after
                    the project is created.
                  </p>
                </div>
                <FileDropzone
                  files={files}
                  rejected={rejectedFiles}
                  disabled={busy}
                  onAddFiles={handleAddFiles}
                  onRemoveFile={(name) => setFiles((prev) => prev.filter((f) => f.name !== name))}
                  onDismissRejected={() => setRejectedFiles([])}
                />
                {submission.phase === 'uploading' && (
                  <ProgressBar value={submission.progress} label={`Uploading ${files.length} file${files.length > 1 ? 's' : ''}`} />
                )}
              </section>
            </fieldset>

            <div className="flex flex-col-reverse gap-2 p-5 sm:flex-row sm:justify-end sm:p-6">
              <Button variant="secondary" onClick={() => navigate('/projects')} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy} aria-live="polite">
                {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                {submitLabel}
              </Button>
            </div>
          </Card>
        </form>

        <aside className="space-y-4">
          <Card className="p-5">
            <h2 className="text-sm font-semibold text-white">What happens next</h2>
            <ol className="mt-4 space-y-4">
              {NEXT_STEPS.map((step, i) => (
                <li key={step.title} className="flex gap-3">
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ring-1 ${
                      step.now ? 'bg-primary-500/10 text-primary-300 ring-primary-400/20' : 'bg-navy-800 text-slate-500 ring-navy-600'
                    }`}
                  >
                    <step.icon size={16} aria-hidden="true" />
                  </span>
                  <div>
                    <p className={`text-sm font-medium ${step.now ? 'text-slate-100' : 'text-slate-400'}`}>
                      {i + 1}. {step.title}
                      {!step.now && <span className="ml-1.5 text-[10px] tracking-wide text-slate-500 uppercase">Later phase</span>}
                    </p>
                    <p className="text-xs text-slate-400">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
          <div className="flex gap-3 rounded-2xl border border-primary-400/20 bg-primary-500/5 p-4 text-sm text-slate-300">
            <Info size={18} className="mt-0.5 shrink-0 text-primary-300" aria-hidden="true" />
            <p>
              TestPilot only reads repository metadata and file names from GitHub. It never downloads or runs repository
              code, and it does not visit your application URL yet.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
