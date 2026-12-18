import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertCircle, Check, CheckCircle2, Clock, ListChecks, Loader2, PlayCircle, RefreshCw, SearchX, Sparkles, X, XCircle } from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import StatCard from '../components/ui/StatCard.jsx';
import Card from '../components/ui/Card.jsx';
import DataTable from '../components/ui/DataTable.jsx';
import SearchInput from '../components/ui/SearchInput.jsx';
import FilterSelect from '../components/ui/FilterSelect.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import PriorityBadge from '../components/ui/PriorityBadge.jsx';
import EmptyState from '../components/ui/EmptyState.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import Button from '../components/ui/Button.jsx';
import Modal from '../components/ui/Modal.jsx';
import ConfidenceBadge from '../components/testCases/ConfidenceBadge.jsx';
import TestCaseDetailsModal from '../components/testCases/TestCaseDetailsModal.jsx';
import { approveTestCase, listTestCases, rejectTestCase } from '../services/testCase.service.js';
import { getExecutionCompatibility, getLatestResults } from '../services/testRun.service.js';
import { getErrorMessage } from '../services/apiErrors.js';
import { CATEGORY_LABELS, CATEGORY_OPTIONS, PRIORITY_OPTIONS, REVIEW_STATUS_OPTIONS } from '../utils/testCaseMeta.js';
import { formatNumber } from '../utils/format.js';

const EMPTY_FILTERS = { projectId: '', category: '', priority: '', status: '' };

// Which review actions a status allows (matches the API's transitions).
const canApprove = (tc) => tc.reviewStatus !== 'APPROVED';
const canReject = (tc) => tc.reviewStatus !== 'REJECTED';
const ACTIONS = {
  approve: { verb: 'Approve', past: 'approved', call: approveTestCase, allowed: canApprove },
  reject: { verb: 'Reject', past: 'rejected', call: rejectTestCase, allowed: canReject },
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Success or error banner for review actions. */
function Notice({ notice, onClose }) {
  if (!notice) return null;
  const error = notice.type === 'error';
  return (
    <div
      role={error ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-xl border p-4 text-sm ${
        error ? 'border-rose-500/30 bg-rose-500/10 text-rose-100' : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-100'
      }`}
    >
      {error ? <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> : <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        <p className="font-medium">{notice.text}</p>
        {notice.details?.length > 0 && (
          <ul className="mt-1 list-disc space-y-0.5 pl-5 opacity-90">
            {notice.details.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
      </div>
      <button type="button" onClick={onClose} aria-label="Dismiss message" className="rounded-lg p-1 opacity-70 hover:opacity-100">
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Automation support for one test case against the project's target (read-only). */
function AutomationBadge({ item }) {
  if (!item) return <span className="text-xs text-slate-500">—</span>;
  return item.action === 'run' ? (
    <span title={`Automation: ${item.scenarioTitle}`} className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-primary-300">
      <PlayCircle size={14} aria-hidden="true" /> Automatable
    </span>
  ) : (
    <span title={item.reason} className="inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap text-amber-300">
      <AlertCircle size={14} aria-hidden="true" /> Not applicable
    </span>
  );
}

export default function TestCasesPage() {
  const [searchParams] = useSearchParams();
  const [state, setState] = useState({ loading: true, error: '', testCases: [] });
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(() => ({ ...EMPTY_FILTERS, projectId: searchParams.get('projectId') || '' }));
  const [selected, setSelected] = useState(null);
  const [checked, setChecked] = useState(() => new Set()); // ids ticked for bulk review
  const [rowBusy, setRowBusy] = useState({}); // id -> 'approve' | 'reject'
  const [confirm, setConfirm] = useState(null); // { action, items }
  const [bulkBusy, setBulkBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [compat, setCompat] = useState({ projectId: '', byId: null, target: null, error: '' });
  const [latest, setLatest] = useState(() => new Map()); // test case id -> latest execution result

  useEffect(() => {
    let active = true;
    setState((prev) => ({ ...prev, loading: true, error: '' }));
    listTestCases()
      .then(({ testCases }) => active && setState({ loading: false, error: '', testCases }))
      .catch((err) => active && setState({ loading: false, error: getErrorMessage(err), testCases: [] }));
    return () => {
      active = false;
    };
  }, [reloadKey]);

  // Read-only automation support for the filtered project. Never changes a test case.
  useEffect(() => {
    const projectId = filters.projectId;
    if (!projectId) {
      setCompat({ projectId: '', byId: null, target: null, error: '' });
      return undefined;
    }
    let active = true;
    getExecutionCompatibility(projectId)
      .then((data) => active && setCompat({ projectId, byId: new Map(data.items.map((i) => [i.testCaseId, i])), target: data.target, error: '' }))
      .catch((err) => active && setCompat({ projectId, byId: null, target: null, error: getErrorMessage(err) }));
    return () => {
      active = false;
    };
  }, [filters.projectId, reloadKey]);

  // Latest execution result per test case (kept separate from the review status).
  useEffect(() => {
    let active = true;
    getLatestResults()
      .then((rows) => active && setLatest(new Map(rows.map((r) => [r.testCaseId, r]))))
      .catch(() => active && setLatest(new Map()));
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const all = state.testCases;
  const setFilter = (key) => (value) => setFilters((prev) => ({ ...prev, [key]: value }));
  const hasFilters = Boolean(query || Object.values(filters).some(Boolean));

  const projectOptions = useMemo(() => {
    const byId = new Map(all.map((tc) => [String(tc.projectId), tc.projectName]));
    return [...byId].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
  }, [all]);

  const testCases = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter(
      (tc) =>
        (!filters.projectId || String(tc.projectId) === filters.projectId) &&
        (!filters.category || tc.category === filters.category) &&
        (!filters.priority || tc.priority === filters.priority) &&
        (!filters.status || tc.reviewStatus === filters.status) &&
        (!q || [`tc-${tc.id}`, tc.title, tc.description, tc.expectedResult, tc.projectName, tc.module || ''].some((f) => f.toLowerCase().includes(q)))
    );
  }, [all, query, filters]);

  // Summary cards follow the project filter (all projects when none is chosen).
  const scoped = useMemo(() => (filters.projectId ? all.filter((tc) => String(tc.projectId) === filters.projectId) : all), [all, filters.projectId]);
  const counts = useMemo(
    () =>
      scoped.reduce((acc, tc) => ({ ...acc, [tc.reviewStatus]: acc[tc.reviewStatus] + 1 }), { PENDING: 0, APPROVED: 0, REJECTED: 0 }),
    [scoped]
  );
  const showCompat = Boolean(compat.byId && compat.target?.supported && compat.projectId === filters.projectId);

  // Bulk selection only ever covers rows that are currently shown.
  const visibleChecked = useMemo(() => testCases.filter((tc) => checked.has(tc.id)), [testCases, checked]);
  const allShownChecked = testCases.length > 0 && visibleChecked.length === testCases.length;
  const eligiblePending = useMemo(
    () => (showCompat ? testCases.filter((tc) => tc.reviewStatus === 'PENDING' && compat.byId.get(tc.id)?.action === 'run') : []),
    [showCompat, testCases, compat.byId]
  );
  const toggleChecked = (id) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAllShown = () => setChecked(allShownChecked ? new Set() : new Set(testCases.map((tc) => tc.id)));

  // Keep the list in sync after a review or edit in the dialog.
  const handleChange = useCallback((updated) => {
    setState((prev) => ({ ...prev, testCases: prev.testCases.map((tc) => (tc.id === updated.id ? { ...tc, ...updated } : tc)) }));
  }, []);

  // One test case, from its row. Only the user's click triggers this.
  const reviewOne = async (tc, action) => {
    if (rowBusy[tc.id] || bulkBusy) return;
    setRowBusy((prev) => ({ ...prev, [tc.id]: action }));
    try {
      const updated = await ACTIONS[action].call(tc.id, tc.projectId);
      handleChange(updated);
      setNotice({ type: 'success', text: `TC-${tc.id} ${ACTIONS[action].past}: ${tc.title}` });
    } catch (err) {
      setNotice({ type: 'error', text: `Could not ${action} TC-${tc.id}: ${getErrorMessage(err)}` });
    } finally {
      setRowBusy((prev) => {
        const next = { ...prev };
        delete next[tc.id];
        return next;
      });
    }
  };

  // Bulk review asks first; the dialog lists exactly what will change.
  const askBulk = (action) => {
    const items = visibleChecked.filter(ACTIONS[action].allowed);
    if (!items.length) {
      setNotice({ type: 'error', text: `None of the selected test cases can be ${ACTIONS[action].past}; they already are.` });
      return;
    }
    setConfirm({ action, items, skipped: visibleChecked.length - items.length });
  };

  const runBulk = async () => {
    if (!confirm || bulkBusy) return;
    const { action, items } = confirm;
    setBulkBusy(true);
    const failures = [];
    let done = 0;
    for (const tc of items) {
      try {
        const updated = await ACTIONS[action].call(tc.id, tc.projectId);
        handleChange(updated);
        done += 1;
      } catch (err) {
        failures.push(`TC-${tc.id}: ${getErrorMessage(err)}`);
      }
    }
    setBulkBusy(false);
    setConfirm(null);
    setChecked(new Set());
    setNotice(
      failures.length
        ? { type: 'error', text: `${plural(done, 'test case')} ${ACTIONS[action].past}; ${failures.length} failed.`, details: failures }
        : { type: 'success', text: `${plural(done, 'test case')} ${ACTIONS[action].past}.` }
    );
  };

  const columns = [
    {
      key: 'select',
      header: (
        <input
          type="checkbox"
          checked={allShownChecked}
          onChange={toggleAllShown}
          aria-label="Select all shown test cases"
          className="h-4 w-4 accent-primary-500"
        />
      ),
      hideOnMobile: true,
      render: (tc) => (
        <input
          type="checkbox"
          checked={checked.has(tc.id)}
          onChange={() => toggleChecked(tc.id)}
          aria-label={`Select TC-${tc.id}`}
          className="h-4 w-4 accent-primary-500"
        />
      ),
    },
    {
      key: 'title',
      header: 'Test case',
      primary: true,
      render: (tc) => (
        <div className="min-w-56">
          <p className="font-medium text-slate-100">{tc.title}</p>
          <p className="text-xs text-slate-500">
            <span className="font-mono">TC-{tc.id}</span> · {tc.projectName}
            {tc.module && <> · {tc.module}</>}
          </p>
          {showCompat && (
            <p className="mt-1">
              <AutomationBadge item={compat.byId.get(tc.id)} />
            </p>
          )}
        </div>
      ),
    },
    { key: 'category', header: 'Category', className: 'whitespace-nowrap', render: (tc) => CATEGORY_LABELS[tc.category] || tc.category },
    { key: 'priority', header: 'Priority', render: (tc) => <PriorityBadge priority={tc.priority} /> },
    { key: 'confidence', header: 'Confidence', hideOnMobile: true, render: (tc) => <ConfidenceBadge confidence={tc.confidence} /> },
    {
      key: 'reviewStatus',
      header: 'Review / Last run',
      render: (tc) => {
        const r = latest.get(tc.id);
        return (
          <div className="flex flex-col items-start gap-1">
            <StatusBadge status={`review-${tc.reviewStatus}`} />
            {r ? (
              <Link to={`/test-runs/${r.runId}`} title={r.reason || `Result of RUN-${r.runId}`} className="inline-flex items-center gap-1.5 hover:opacity-90">
                <StatusBadge status={`result-${r.status}`} />
                <span className="text-[11px] whitespace-nowrap text-slate-500">RUN-{r.runId}</span>
              </Link>
            ) : (
              <span className="text-[11px] text-slate-500">Not run yet</span>
            )}
          </div>
        );
      },
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (tc) => {
        const busy = rowBusy[tc.id];
        const locked = Boolean(busy) || bulkBusy;
        return (
          <div className="flex flex-wrap justify-end gap-1.5">
            {canApprove(tc) && (
              <Button size="sm" onClick={() => reviewOne(tc, 'approve')} disabled={locked}>
                {busy === 'approve' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
                Approve<span className="sr-only"> TC-{tc.id}</span>
              </Button>
            )}
            {canReject(tc) && (
              <Button variant="danger" size="sm" onClick={() => reviewOne(tc, 'reject')} disabled={locked}>
                {busy === 'reject' ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
                Reject<span className="sr-only"> TC-{tc.id}</span>
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => setSelected(tc)} disabled={bulkBusy}>
              Review<span className="sr-only"> {tc.title}</span>
            </Button>
          </div>
        );
      },
    },
  ];

  let content;
  if (state.loading && !all.length) {
    content = <LoadingState label="Loading test cases..." className="py-16" />;
  } else if (state.error) {
    content = (
      <EmptyState
        icon={AlertCircle}
        title="Could not load test cases"
        description={state.error}
        action={
          <Button variant="secondary" icon={RefreshCw} onClick={() => setReloadKey((k) => k + 1)}>
            Try again
          </Button>
        }
      />
    );
  } else if (!all.length) {
    content = (
      <EmptyState
        icon={Sparkles}
        title="No test cases yet"
        description="Generate test cases for a project with Gemini. They appear here for you to review and approve."
        action={
          <Button as={Link} to="/test-cases/generate" icon={Sparkles}>
            Generate test cases
          </Button>
        }
      />
    );
  } else {
    content = (
      <DataTable
        columns={columns}
        data={testCases}
        resetKey={JSON.stringify([query, filters])}
        caption="Test cases"
        emptyState={
          <EmptyState
            icon={SearchX}
            title="No matching test cases"
            description="Try another search term or clear the filters."
            action={
              hasFilters && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setQuery('');
                    setFilters(EMPTY_FILTERS);
                  }}
                >
                  Clear filters
                </Button>
              )
            }
          />
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Test Cases"
        description="AI-generated test cases are suggestions. Review each one, edit it if needed, then approve or reject it."
        actions={
          <Button as={Link} to={`/test-cases/generate${filters.projectId ? `?projectId=${filters.projectId}` : ''}`} icon={Sparkles}>
            Generate Test Cases
          </Button>
        }
      />

      <Notice notice={notice} onClose={() => setNotice(null)} />

      <section aria-label="Test case summary" className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Total Test Cases" value={formatNumber(scoped.length)} icon={ListChecks} tone="primary" />
        <StatCard label="Pending Review" value={formatNumber(counts.PENDING)} icon={Clock} tone="warning" />
        <StatCard label="Approved" value={formatNumber(counts.APPROVED)} icon={CheckCircle2} tone="success" />
        <StatCard label="Rejected" value={formatNumber(counts.REJECTED)} icon={XCircle} tone="danger" />
      </section>

      <Card>
        <div className="flex flex-col gap-3 p-5 lg:flex-row lg:items-center">
          <SearchInput value={query} onChange={setQuery} placeholder="Search title, module, description or result..." className="lg:max-w-xs lg:flex-1" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:flex lg:flex-1 lg:justify-end">
            <FilterSelect value={filters.projectId} onChange={setFilter('projectId')} options={projectOptions} allLabel="All projects" label="Filter by project" className="lg:w-44" />
            <FilterSelect value={filters.category} onChange={setFilter('category')} options={CATEGORY_OPTIONS} allLabel="All categories" label="Filter by category" className="lg:w-40" />
            <FilterSelect value={filters.priority} onChange={setFilter('priority')} options={PRIORITY_OPTIONS} allLabel="All priorities" label="Filter by priority" className="lg:w-36" />
            <FilterSelect value={filters.status} onChange={setFilter('status')} options={REVIEW_STATUS_OPTIONS} allLabel="All reviews" label="Filter by review status" className="lg:w-40" />
          </div>
        </div>
        {all.length > 0 && !state.error && (
          <div className="flex flex-col gap-3 border-t border-navy-700/70 px-5 py-3 text-sm sm:flex-row sm:items-center">
            <p className="text-slate-400" aria-live="polite">
              {visibleChecked.length ? `${visibleChecked.length} selected` : 'Select test cases to approve or reject them together.'}
            </p>
            <div className="flex flex-wrap gap-2 sm:ml-auto">
              <Button variant="ghost" size="sm" onClick={toggleAllShown} disabled={!testCases.length || bulkBusy}>
                {allShownChecked ? 'Clear selection' : `Select all shown (${testCases.length})`}
              </Button>
              {eligiblePending.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  icon={PlayCircle}
                  onClick={() => setChecked(new Set(eligiblePending.map((tc) => tc.id)))}
                  disabled={bulkBusy}
                  title={`Select the pending test cases that ${compat.target.name} automation supports. Nothing is approved until you confirm.`}
                >
                  Select automatable pending ({eligiblePending.length})
                </Button>
              )}
              {visibleChecked.length > 0 && !allShownChecked && (
                <Button variant="ghost" size="sm" onClick={() => setChecked(new Set())} disabled={bulkBusy}>
                  Clear
                </Button>
              )}
              <Button variant="danger" size="sm" icon={X} onClick={() => askBulk('reject')} disabled={!visibleChecked.length || bulkBusy}>
                Reject selected
              </Button>
              <Button size="sm" icon={Check} onClick={() => askBulk('approve')} disabled={!visibleChecked.length || bulkBusy}>
                Approve selected
              </Button>
            </div>
          </div>
        )}
        {compat.error && filters.projectId && (
          <p className="border-t border-navy-700/70 px-5 py-2 text-xs text-amber-200">Automation support could not be checked: {compat.error}</p>
        )}
        <div className="border-t border-navy-700/70">{content}</div>
      </Card>

      <Modal
        open={Boolean(confirm)}
        onClose={() => !bulkBusy && setConfirm(null)}
        title={confirm ? `${ACTIONS[confirm.action].verb} ${plural(confirm.items.length, 'test case')}?` : ''}
        subtitle={
          confirm &&
          (confirm.action === 'approve'
            ? 'Approved test cases can be executed from the Test Runs page. Pending and rejected ones are never run.'
            : 'Rejected test cases are never run. You can approve them again later.')
        }
        size="lg"
        footer={
          confirm && (
            <>
              <Button variant="secondary" onClick={() => setConfirm(null)} disabled={bulkBusy}>
                Cancel
              </Button>
              <Button variant={confirm.action === 'reject' ? 'danger' : 'primary'} onClick={runBulk} disabled={bulkBusy}>
                {bulkBusy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : confirm.action === 'reject' ? <X size={16} aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
                {ACTIONS[confirm.action].verb} {plural(confirm.items.length, 'test case')}
              </Button>
            </>
          )
        }
      >
        {confirm && (
          <div className="space-y-3 text-sm">
            {confirm.skipped > 0 && (
              <p className="text-slate-400">
                {plural(confirm.skipped, 'selected test case')} already {confirm.skipped === 1 ? 'is' : 'are'} {ACTIONS[confirm.action].past} and will not change.
              </p>
            )}
            <ul className="divide-y divide-navy-700/70 rounded-xl border border-navy-700">
              {confirm.items.map((tc) => (
                <li key={tc.id} className="flex items-start gap-3 p-3">
                  <span className="w-14 shrink-0 font-mono text-xs text-slate-500">TC-{tc.id}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-slate-100">{tc.title}</p>
                    <p className="text-xs text-slate-500">
                      {tc.projectName}
                      {tc.module && <> · {tc.module}</>}
                    </p>
                  </div>
                  {showCompat && <AutomationBadge item={compat.byId.get(tc.id)} />}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>

      {selected && <TestCaseDetailsModal testCase={selected} onClose={() => setSelected(null)} onChange={handleChange} />}
    </div>
  );
}
