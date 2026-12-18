import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  FileText,
  FolderGit2,
  Info,
  Loader2,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card, { CardHeader } from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import PriorityBadge from '../components/ui/PriorityBadge.jsx';
import FormField, { inputClasses } from '../components/ui/FormField.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import { DetailRow } from '../components/ui/Modal.jsx';
import ConfidenceBadge from '../components/testCases/ConfidenceBadge.jsx';
import TestCaseDetailsModal from '../components/testCases/TestCaseDetailsModal.jsx';
import { useProjects } from '../hooks/useProjects.js';
import { analyzeProject, approveTestCase, generateTestCases, rejectTestCase } from '../services/testCase.service.js';
import { getErrorCode, getErrorMessage } from '../services/apiErrors.js';
import {
  CATEGORIES,
  CATEGORY_DESCRIPTIONS,
  CATEGORY_LABELS,
  DEFAULT_TEST_CASES,
  MAX_TEST_CASES,
  MIN_TEST_CASES,
} from '../utils/testCaseMeta.js';
import { formatNumber } from '../utils/format.js';

/** Project context summary returned by POST /projects/:id/analyze (no AI call). */
function ContextSummary({ summary }) {
  const docsIncluded = summary.documents.filter((d) => d.included);
  return (
    <div className="space-y-4">
      <dl className="divide-y divide-navy-700/70">
        <DetailRow label="Repository">{summary.repository.fullName}</DetailRow>
        <DetailRow label="Analysis status">
          <StatusBadge
            status={summary.repository.analysisStatus === 'completed' ? 'repo-connected' : 'repo-partial'}
            label={summary.repository.analysisStatus === 'completed' ? 'Complete' : `Analysis ${summary.repository.analysisStatus || 'unknown'}`}
          />
        </DetailRow>
        <DetailRow label="Source files used">
          {formatNumber(summary.repository.sourceFilesIncluded)} of {formatNumber(summary.repository.sourceFilesTotal)}
        </DetailRow>
        <DetailRow label="Documents used">
          {docsIncluded.length} of {summary.documents.length}
        </DetailRow>
        <DetailRow label="Context size">
          {formatNumber(summary.totals.contextChars)} characters (~{formatNumber(summary.totals.estimatedTokens)} tokens)
        </DetailRow>
        <DetailRow label="Existing test cases">{summary.existingTestCases}</DetailRow>
      </dl>

      {summary.documents.length > 0 && (
        <ul className="space-y-1.5">
          {summary.documents.map((doc) => (
            <li key={doc.id} className="flex min-w-0 items-center gap-2 text-sm">
              <FileText size={14} className={doc.included ? 'shrink-0 text-primary-300' : 'shrink-0 text-slate-600'} aria-hidden="true" />
              <span className={`truncate ${doc.included ? 'text-slate-200' : 'text-slate-500 line-through'}`} title={doc.filename}>
                {doc.ref && <span className="mr-1.5 font-mono text-xs text-slate-500">{doc.ref}</span>}
                {doc.filename}
              </span>
              <span className="ml-auto shrink-0 text-xs text-slate-500 tabular-nums">
                {doc.included
                  ? `${formatNumber(doc.includedChars)} chars${doc.truncatedForContext ? ' (shortened)' : ''}`
                  : 'no text'}
              </span>
            </li>
          ))}
        </ul>
      )}

      {summary.warnings.length > 0 && (
        <ul className="space-y-1.5 rounded-xl border border-amber-400/20 bg-amber-500/5 p-3 text-xs text-amber-200">
          {summary.warnings.map((w) => (
            <li key={w} className="flex gap-2">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              {w}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One generated test case with quick review actions. */
function GeneratedItem({ testCase, onOpen, onChange }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

  const review = async (action) => {
    setBusy(action);
    setError('');
    try {
      const fn = action === 'approve' ? approveTestCase : rejectTestCase;
      onChange(await fn(testCase.id, testCase.projectId));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <li className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => onOpen(testCase)} className="text-left font-medium text-slate-100 hover:text-primary-300">
          {testCase.title}
        </button>
        <p className="mt-0.5 line-clamp-2 text-sm text-slate-400">{testCase.description}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-400">
          {testCase.module && <span className="text-slate-300">{testCase.module}</span>}
          <span>{CATEGORY_LABELS[testCase.category]}</span>
          <PriorityBadge priority={testCase.priority} />
          <ConfidenceBadge confidence={testCase.confidence} />
          <span>{testCase.testSteps.length} steps</span>
          {testCase.assumptions.length > 0 && <span className="text-amber-300/90">{testCase.assumptions.length} assumption(s)</span>}
        </div>
        {error && (
          <p role="alert" className="mt-1.5 text-xs text-rose-300">
            {error}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <StatusBadge status={`review-${testCase.reviewStatus}`} />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => review('reject')}
          disabled={Boolean(busy) || testCase.reviewStatus === 'REJECTED'}
          aria-label={`Reject ${testCase.title}`}
        >
          {busy === 'reject' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => review('approve')}
          disabled={Boolean(busy) || testCase.reviewStatus === 'APPROVED'}
          aria-label={`Approve ${testCase.title}`}
        >
          {busy === 'approve' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
        </Button>
      </div>
    </li>
  );
}

export default function GenerateTestCasesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const projectId = searchParams.get('projectId') || '';
  const { projects, loading: projectsLoading, error: projectsError } = useProjects();

  const [analysis, setAnalysis] = useState({ loading: false, error: '', data: null });
  const [count, setCount] = useState(DEFAULT_TEST_CASES);
  const [categories, setCategories] = useState(CATEGORIES);
  const [run, setRun] = useState({ status: 'idle', error: '', errorCode: null, result: null, startedAt: null });
  const [elapsed, setElapsed] = useState(0);
  const [selected, setSelected] = useState(null);
  const submittingRef = useRef(false);

  const loadAnalysis = useCallback(() => {
    if (!projectId) return undefined;
    let active = true;
    setAnalysis({ loading: true, error: '', data: null });
    analyzeProject(projectId)
      .then((data) => active && setAnalysis({ loading: false, error: '', data }))
      .catch((err) => active && setAnalysis({ loading: false, error: getErrorMessage(err), data: null }));
    return () => {
      active = false;
    };
  }, [projectId]);

  useEffect(() => loadAnalysis(), [loadAnalysis]);

  // Elapsed-time counter while waiting for Gemini (real time, not fake progress).
  useEffect(() => {
    if (run.status !== 'running') return undefined;
    const timer = setInterval(() => setElapsed(Math.round((Date.now() - run.startedAt) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [run.status, run.startedAt]);

  const selectProject = (value) => {
    setRun({ status: 'idle', error: '', errorCode: null, result: null, startedAt: null });
    setSearchParams(value ? { projectId: value } : {});
  };

  const toggleCategory = (category) =>
    setCategories((prev) => (prev.includes(category) ? prev.filter((c) => c !== category) : CATEGORIES.filter((c) => prev.includes(c) || c === category)));

  const countError =
    !Number.isInteger(count) || count < MIN_TEST_CASES || count > MAX_TEST_CASES
      ? `Enter a whole number from ${MIN_TEST_CASES} to ${MAX_TEST_CASES}.`
      : '';
  const categoryError = categories.length ? '' : 'Select at least one category.';
  const geminiConfigured = analysis.data?.gemini?.configured;
  const running = run.status === 'running';
  const canGenerate = Boolean(projectId && analysis.data && geminiConfigured && !countError && !categoryError && !running);

  const handleGenerate = async () => {
    if (!canGenerate || submittingRef.current) return;
    submittingRef.current = true;
    setElapsed(0);
    setRun({ status: 'running', error: '', errorCode: null, result: null, startedAt: Date.now() });
    try {
      const result = await generateTestCases(projectId, { count, categories });
      setRun({ status: 'done', error: '', errorCode: null, result, startedAt: null });
      // Refresh the summary quietly (the existing test case count changed).
      analyzeProject(projectId)
        .then((data) => setAnalysis((prev) => (prev.data?.project.id === data.project.id ? { ...prev, data } : prev)))
        .catch(() => {});
    } catch (err) {
      setRun({ status: 'error', error: getErrorMessage(err), errorCode: getErrorCode(err), result: null, startedAt: null });
    } finally {
      submittingRef.current = false;
    }
  };

  const updateGenerated = useCallback((updated) => {
    setRun((prev) =>
      prev.result
        ? { ...prev, result: { ...prev.result, testCases: prev.result.testCases.map((tc) => (tc.id === updated.id ? { ...tc, ...updated } : tc)) } }
        : prev
    );
  }, []);

  const project = projects.find((p) => String(p.id) === projectId);
  const result = run.result;

  return (
    <div className="space-y-6">
      <Link to="/test-cases" className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white">
        ← Test Cases
      </Link>
      <PageHeader
        title="Generate Test Cases"
        description="Gemini reads the saved repository structure and documentation of a project and suggests sanity test cases for you to review."
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="1. Choose a project" />
            <div className="px-5 pb-5 sm:px-6 sm:pb-6">
              {projectsLoading && !projects.length ? (
                <LoadingState label="Loading projects..." className="py-6" />
              ) : projectsError ? (
                <p className="text-sm text-rose-300">{projectsError}</p>
              ) : !projects.length ? (
                <EmptyState
                  icon={FolderGit2}
                  title="No projects yet"
                  description="Create a project first. Test cases are generated from its repository and documents."
                  action={
                    <Button as={Link} to="/projects/new">
                      New Project
                    </Button>
                  }
                />
              ) : (
                <FormField id="project" label="Project" required>
                  <select
                    id="project"
                    value={projectId}
                    onChange={(e) => selectProject(e.target.value)}
                    disabled={running}
                    className={inputClasses(false, 'h-11')}
                  >
                    <option value="">Select a project...</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.owner}/{p.repositoryName})
                      </option>
                    ))}
                  </select>
                </FormField>
              )}
              {projectId && !projectsLoading && !project && projects.length > 0 && (
                <p className="mt-2 text-sm text-amber-300">This project was not found. Choose another one.</p>
              )}
            </div>
          </Card>

          {projectId && (
            <Card>
              <CardHeader title="2. Review the project context" description="This is what Gemini will receive. Nothing is sent until you select Generate." />
              <div className="px-5 pb-5 sm:px-6 sm:pb-6">
                {analysis.loading ? (
                  <LoadingState label="Preparing context..." className="py-6" />
                ) : analysis.error ? (
                  <p role="alert" className="flex items-center gap-2 text-sm text-rose-300">
                    <AlertCircle size={15} aria-hidden="true" /> {analysis.error}
                  </p>
                ) : (
                  analysis.data && <ContextSummary summary={analysis.data} />
                )}
              </div>
            </Card>
          )}

          {projectId && analysis.data && (
            <Card>
              <CardHeader title="3. Choose what to generate" />
              <fieldset disabled={running} className="space-y-5 px-5 pb-5 sm:px-6 sm:pb-6">
                <FormField
                  id="count"
                  label="Number of test cases"
                  required
                  error={countError}
                  hint={`${MIN_TEST_CASES} to ${MAX_TEST_CASES} per request. Gemini may return fewer if the context is thin.`}
                >
                  <input
                    id="count"
                    type="number"
                    min={MIN_TEST_CASES}
                    max={MAX_TEST_CASES}
                    value={Number.isNaN(count) ? '' : count}
                    onChange={(e) => setCount(e.target.value === '' ? NaN : Number(e.target.value))}
                    className={inputClasses(Boolean(countError), 'h-11 sm:max-w-40')}
                  />
                </FormField>

                <div>
                  <p className="mb-2 text-sm font-medium text-slate-200">
                    Categories <span className="text-rose-400">*</span>
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {CATEGORIES.map((category) => {
                      const checked = categories.includes(category);
                      return (
                        <label
                          key={category}
                          className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors ${
                            checked ? 'border-primary-400/50 bg-primary-500/5' : 'border-navy-700 bg-navy-900/40 hover:border-navy-600'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleCategory(category)}
                            className="mt-0.5 h-4 w-4 accent-primary-500"
                          />
                          <span>
                            <span className="block text-sm text-slate-100">{CATEGORY_LABELS[category]}</span>
                            <span className="block text-xs text-slate-500">{CATEGORY_DESCRIPTIONS[category]}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {categoryError && <p className="mt-1.5 text-xs text-rose-300">{categoryError}</p>}
                </div>

                {!geminiConfigured && (
                  <div role="alert" className="flex items-start gap-3 rounded-xl border border-amber-400/20 bg-amber-500/5 p-4 text-sm text-amber-100">
                    <Settings size={18} className="mt-0.5 shrink-0 text-amber-300" aria-hidden="true" />
                    <p>
                      Gemini is not configured. Add <code className="text-xs">GEMINI_API_KEY</code> to{' '}
                      <code className="text-xs">server/.env</code> and restart the backend. See{' '}
                      <Link to="/help" className="text-primary-300 underline-offset-2 hover:underline">
                        Help
                      </Link>{' '}
                      for steps. No sample test cases are shown instead.
                    </p>
                  </div>
                )}

                <div className="flex flex-col gap-3 border-t border-navy-700/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs text-slate-500">Model: {analysis.data.gemini.model}</p>
                  <Button icon={running ? undefined : Sparkles} onClick={handleGenerate} disabled={!canGenerate}>
                    {running && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                    {running ? 'Generating...' : 'Generate Test Cases'}
                  </Button>
                </div>
              </fieldset>
            </Card>
          )}

          {running && (
            <Card className="p-5 sm:p-6" aria-live="polite">
              <div className="flex items-start gap-3">
                <Loader2 size={20} className="mt-0.5 shrink-0 animate-spin text-primary-300" aria-hidden="true" />
                <div>
                  <p className="font-medium text-slate-100">Waiting for Gemini... {elapsed}s</p>
                  <p className="mt-1 text-sm text-slate-400">
                    Gemini is writing up to {count} test case{count === 1 ? '' : 's'}. This usually takes 10 to 60 seconds. If the
                    answer is invalid, it is checked and requested once more, which can take longer. Keep this page open.
                  </p>
                </div>
              </div>
            </Card>
          )}

          {run.status === 'error' && (
            <div role="alert" className="flex items-start gap-3 rounded-2xl border border-rose-400/20 bg-rose-500/5 p-4 text-sm text-rose-100">
              <AlertCircle size={18} className="mt-0.5 shrink-0 text-rose-300" aria-hidden="true" />
              <div>
                <p className="font-medium">Generation failed. Nothing was saved.</p>
                <p className="mt-0.5 text-rose-200/80">{run.error}</p>
                {run.errorCode === 'GEMINI_NOT_CONFIGURED' && <p className="mt-1 text-xs">Configure the key in server/.env, then reload this page.</p>}
              </div>
            </div>
          )}

          {result && (
            <Card>
              <CardHeader
                title="Generated test cases"
                description="These are suggestions. Approve the ones you want to keep; nothing is executed."
                actions={<StatusBadge status={`generation-${result.generation.status}`} />}
              />
              <div className="space-y-4 px-5 pb-5 sm:px-6 sm:pb-6">
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 size={15} className="text-emerald-300" aria-hidden="true" />
                    {result.generation.generatedCount} of {result.generation.requestedCount} saved
                  </span>
                  {result.generation.duplicateCount > 0 && <span>{result.generation.duplicateCount} duplicate(s) skipped</span>}
                  {result.generation.discardedCount > 0 && <span>{result.generation.discardedCount} invalid suggestion(s) discarded</span>}
                </p>
                {result.generation.notes && (
                  <p className="flex gap-2 rounded-xl border border-navy-700 bg-navy-900/50 p-3 text-sm text-slate-300">
                    <Info size={15} className="mt-0.5 shrink-0 text-primary-300" aria-hidden="true" />
                    <span>
                      <span className="font-medium text-slate-200">Notes from Gemini:</span> {result.generation.notes}
                    </span>
                  </p>
                )}
                {result.testCases.length ? (
                  <ul className="divide-y divide-navy-700/70 rounded-xl border border-navy-700">
                    {result.testCases.map((tc) => (
                      <GeneratedItem key={tc.id} testCase={tc} onOpen={setSelected} onChange={updateGenerated} />
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-400">No new test cases were saved: every suggestion duplicated an existing test case.</p>
                )}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button as={Link} to={`/test-cases?projectId=${projectId}`} variant="secondary">
                    View all test cases
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>

        <aside className="space-y-4">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Bot size={16} className="text-primary-300" aria-hidden="true" /> How generation works
            </h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-400">
              <li>TestPilot builds a limited context from saved repository details, file names and document text.</li>
              <li>Gemini returns test cases as structured JSON.</li>
              <li>The server validates every field, removes duplicates and saves valid ones as Pending review.</li>
              <li>You review, edit, approve or reject them.</li>
            </ol>
          </Card>
          <div className="flex gap-3 rounded-2xl border border-primary-400/20 bg-primary-500/5 p-4 text-sm text-slate-300">
            <ShieldCheck size={18} className="mt-0.5 shrink-0 text-primary-300" aria-hidden="true" />
            <p>
              Repository and document content is treated as untrusted data. Gemini has no tools or internet access, its output
              is never executed, and your API key never leaves the server.
            </p>
          </div>
        </aside>
      </div>

      {selected && <TestCaseDetailsModal testCase={selected} onClose={() => setSelected(null)} onChange={updateGenerated} />}
    </div>
  );
}
