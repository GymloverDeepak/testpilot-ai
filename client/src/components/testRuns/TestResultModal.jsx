import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, HelpCircle, XCircle } from 'lucide-react';

import Modal, { DetailRow } from '../ui/Modal.jsx';
import Button from '../ui/Button.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import LoadingState from '../ui/LoadingState.jsx';
import { getTestResult, screenshotUrl } from '../../services/testRun.service.js';
import { getErrorMessage } from '../../services/apiErrors.js';
import { formatDateTime } from '../../utils/format.js';
import { formatMs } from '../../utils/testRunMeta.js';

const CHECK_ICONS = {
  passed: { icon: CheckCircle2, className: 'text-emerald-400', label: 'Passed' },
  failed: { icon: XCircle, className: 'text-rose-400', label: 'Failed' },
  unverifiable: { icon: HelpCircle, className: 'text-amber-400', label: 'Not verifiable' },
};
const LOG_TONES = { info: 'text-slate-300', warn: 'text-amber-300', error: 'text-rose-300' };

function Section({ title, children }) {
  return (
    <section className="mt-5">
      <h3 className="text-sm font-medium text-slate-200">{title}</h3>
      <div className="mt-1.5 text-sm text-slate-400">{children}</div>
    </section>
  );
}

const time = (iso) => (iso ? formatDateTime(new Date(iso).getTime()) : '—');

/** Details of one test result: times, expected vs actual, checks, error, screenshot and logs. */
export default function TestResultModal({ result, onClose }) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const id = result?.id;

  useEffect(() => {
    if (!id) return undefined;
    let active = true;
    setState({ loading: true, error: '', data: null });
    getTestResult(id)
      .then((data) => active && setState({ loading: false, error: '', data }))
      .catch((err) => active && setState({ loading: false, error: getErrorMessage(err), data: null }));
    return () => {
      active = false;
    };
  }, [id]);

  if (!result) return null;
  const r = state.data || result;

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={r.title}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={`result-${r.status}`} />
          <span className="text-xs text-slate-500">
            TC-{r.testCaseId} · RUN-{r.runId} · result #{r.id}
          </span>
        </span>
      }
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {state.error && (
        <p role="alert" className="mb-3 flex items-start gap-2 text-sm text-rose-200">
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {state.error}
        </p>
      )}

      <dl className="divide-y divide-navy-700/70">
        <DetailRow label="Test case ID">TC-{r.testCaseId}</DetailRow>
        <DetailRow label="Execution ID">RUN-{r.runId}</DetailRow>
        {r.module && <DetailRow label="Module">{r.module}</DetailRow>}
        <DetailRow label="Automation">{r.scenarioTitle || 'None (not executed)'}</DetailRow>
        <DetailRow label="Start time">{time(r.startedAt)}</DetailRow>
        <DetailRow label="End time">{time(r.endedAt)}</DetailRow>
        <DetailRow label="Duration">{formatMs(r.durationMs)}</DetailRow>
      </dl>

      {r.reason && (
        <p className="mt-4 rounded-xl border border-amber-400/20 bg-amber-500/5 px-3 py-2 text-sm text-amber-100">{r.reason}</p>
      )}

      <Section title="Expected result">{r.expectedResult}</Section>
      <Section title="Actual result">{r.actualResult || '—'}</Section>

      {r.checks?.length > 0 && (
        <Section title="Checks">
          <ul className="space-y-2">
            {r.checks.map((c, i) => {
              const meta = CHECK_ICONS[c.status] || CHECK_ICONS.failed;
              const Icon = meta.icon;
              return (
                <li key={i} className="flex items-start gap-2">
                  <Icon size={16} className={`mt-0.5 shrink-0 ${meta.className}`} aria-label={meta.label} />
                  <span>
                    <span className="text-slate-200">{c.label}</span>
                    {c.actual && <span className="block text-xs text-slate-400">{c.actual}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      {r.errorDetails && (
        <Section title="Error details">
          <pre className="overflow-x-auto rounded-xl border border-rose-400/20 bg-rose-500/5 p-3 font-mono text-xs whitespace-pre-wrap text-rose-200">
            {r.errorDetails}
          </pre>
        </Section>
      )}

      {r.hasScreenshot && (
        <Section title="Failure screenshot">
          <a href={screenshotUrl(r.id)} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-navy-700">
            <img src={screenshotUrl(r.id)} alt={`Browser screenshot when TC-${r.testCaseId} failed`} className="w-full" />
          </a>
          <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono">{r.screenshotPath}</span>
            <a href={screenshotUrl(r.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary-300 hover:underline">
              Open full size <ExternalLink size={12} aria-hidden="true" />
            </a>
          </p>
        </Section>
      )}

      <Section title="Execution log">
        {state.loading ? (
          <LoadingState label="Loading log..." className="py-4" />
        ) : r.logs?.length ? (
          <ol className="max-h-72 overflow-auto rounded-xl border border-navy-700 bg-navy-950/60 p-3 font-mono text-xs leading-relaxed">
            {r.logs.map((entry, i) => (
              <li key={i} className={LOG_TONES[entry.level] || LOG_TONES.info}>
                <span className="text-slate-500">+{String(entry.at).padStart(5, ' ')} ms </span>
                {entry.message}
              </li>
            ))}
          </ol>
        ) : (
          <p>No log entries (this test case was not executed).</p>
        )}
      </Section>
    </Modal>
  );
}
