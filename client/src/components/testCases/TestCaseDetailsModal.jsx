import { useEffect, useState } from 'react';
import { AlertCircle, Check, FileText, History, Loader2, Pencil, X } from 'lucide-react';

import Modal, { DetailRow } from '../ui/Modal.jsx';
import Button from '../ui/Button.jsx';
import StatusBadge from '../ui/StatusBadge.jsx';
import PriorityBadge from '../ui/PriorityBadge.jsx';
import FormField, { inputClasses } from '../ui/FormField.jsx';
import ConfidenceBadge from './ConfidenceBadge.jsx';
import { approveTestCase, getTestCase, rejectTestCase, updateTestCase } from '../../services/testCase.service.js';
import { getErrorMessage, getFieldErrors } from '../../services/apiErrors.js';
import { CATEGORY_LABELS, CATEGORY_OPTIONS, PRIORITY_OPTIONS, TEST_CASE_LIMITS } from '../../utils/testCaseMeta.js';
import { formatDateTime } from '../../utils/format.js';

const ACTION_LABELS = { APPROVE: 'Approved', REJECT: 'Rejected', EDIT: 'Edited' };
const lines = (text) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function toForm(tc) {
  return {
    title: tc.title,
    module: tc.module || '',
    description: tc.description,
    category: tc.category,
    priority: tc.priority,
    preconditions: tc.preconditions,
    testSteps: tc.testSteps.join('\n'),
    testData: tc.testData || '',
    expectedResult: tc.expectedResult,
    assumptions: tc.assumptions.join('\n'),
  };
}

function validateForm(form) {
  const errors = {};
  if (form.title.trim().length < 3) errors.title = 'Title must be at least 3 characters.';
  else if (form.title.trim().length > TEST_CASE_LIMITS.title) errors.title = `Title must be ${TEST_CASE_LIMITS.title} characters or fewer.`;
  if (form.module.trim().length > TEST_CASE_LIMITS.module) errors.module = `Module must be ${TEST_CASE_LIMITS.module} characters or fewer.`;
  if (!form.description.trim()) errors.description = 'Description is required.';
  const steps = lines(form.testSteps);
  if (!steps.length) errors.testSteps = 'Add at least one step (one per line).';
  else if (steps.length > TEST_CASE_LIMITS.steps) errors.testSteps = `At most ${TEST_CASE_LIMITS.steps} steps are allowed.`;
  else if (steps.some((s) => s.length > TEST_CASE_LIMITS.step)) errors.testSteps = `Each step must be ${TEST_CASE_LIMITS.step} characters or fewer.`;
  if (form.testData.trim().length > TEST_CASE_LIMITS.testData) errors.testData = `Test data must be ${TEST_CASE_LIMITS.testData} characters or fewer.`;
  if (!form.expectedResult.trim()) errors.expectedResult = 'Expected result is required.';
  return errors;
}

function Section({ title, children }) {
  return (
    <section className="mt-5">
      <h3 className="text-sm font-medium text-slate-200">{title}</h3>
      <div className="mt-1.5 text-sm text-slate-400">{children}</div>
    </section>
  );
}

/**
 * Details of one test case with edit, approve and reject.
 * `testCase`: the list item (shown immediately); full details and history load on open.
 * `onChange(updated)`: called after a successful edit or review.
 */
export default function TestCaseDetailsModal({ testCase, onClose, onChange }) {
  const [details, setDetails] = useState(null);
  const [mode, setMode] = useState('view');
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(null); // 'approve' | 'reject' | 'save'
  const [message, setMessage] = useState(null);

  const id = testCase?.id;
  useEffect(() => {
    if (!id) return undefined;
    let active = true;
    setDetails(null);
    setMode('view');
    setMessage(null);
    getTestCase(id)
      .then((data) => active && setDetails(data))
      .catch((err) => active && setMessage({ tone: 'error', text: getErrorMessage(err) }));
    return () => {
      active = false;
    };
  }, [id]);

  if (!testCase) return null;
  const tc = details || testCase;

  const applyUpdate = (updated, text) => {
    setDetails(updated);
    onChange?.(updated);
    setMessage({ tone: 'success', text });
  };

  const review = async (action) => {
    setBusy(action);
    setMessage(null);
    try {
      const updated = action === 'approve' ? await approveTestCase(tc.id, tc.projectId) : await rejectTestCase(tc.id, tc.projectId);
      applyUpdate(updated, action === 'approve' ? 'Test case approved.' : 'Test case rejected.');
    } catch (err) {
      setMessage({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const startEdit = () => {
    setForm(toForm(tc));
    setErrors({});
    setMessage(null);
    setMode('edit');
  };

  const save = async () => {
    const formErrors = validateForm(form);
    setErrors(formErrors);
    if (Object.keys(formErrors).length) return;
    setBusy('save');
    setMessage(null);
    try {
      const updated = await updateTestCase(tc.id, tc.projectId, {
        title: form.title.trim(),
        module: form.module.trim(),
        description: form.description.trim(),
        category: form.category,
        priority: form.priority,
        preconditions: form.preconditions.trim(),
        testSteps: lines(form.testSteps),
        testData: form.testData.trim(),
        expectedResult: form.expectedResult.trim(),
        assumptions: lines(form.assumptions),
      });
      setMode('view');
      applyUpdate(updated, 'Changes saved. The test case is back to pending review.');
    } catch (err) {
      const fieldErrors = getFieldErrors(err);
      // "testSteps.3" -> testSteps
      setErrors(Object.fromEntries(Object.entries(fieldErrors).map(([key, value]) => [key.split('.')[0], value])));
      setMessage({ tone: 'error', text: getErrorMessage(err) });
    } finally {
      setBusy(null);
    }
  };

  const field = (name) => ({
    id: `tc-${name}`,
    value: form[name],
    onChange: (e) => setForm((prev) => ({ ...prev, [name]: e.target.value })),
    'aria-invalid': Boolean(errors[name]),
  });

  const canApprove = tc.reviewStatus !== 'APPROVED';
  const canReject = tc.reviewStatus !== 'REJECTED';

  const footer =
    mode === 'edit' ? (
      <>
        <Button variant="secondary" onClick={() => setMode('view')} disabled={busy === 'save'}>
          Cancel
        </Button>
        <Button onClick={save} disabled={busy === 'save'}>
          {busy === 'save' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
          Save changes
        </Button>
      </>
    ) : (
      <div className="flex w-full flex-wrap justify-end gap-2">
        <Button variant="ghost" icon={Pencil} onClick={startEdit} disabled={Boolean(busy)} className="mr-auto">
          Edit
        </Button>
        <Button variant="danger" onClick={() => review('reject')} disabled={!canReject || Boolean(busy)}>
          {busy === 'reject' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <X size={16} aria-hidden="true" />}
          Reject
        </Button>
        <Button onClick={() => review('approve')} disabled={!canApprove || Boolean(busy)}>
          {busy === 'approve' ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Check size={16} aria-hidden="true" />}
          Approve
        </Button>
      </div>
    );

  return (
    <Modal
      open
      size="lg"
      onClose={() => !busy && onClose()}
      title={mode === 'edit' ? 'Edit test case' : tc.title}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={`review-${tc.reviewStatus}`} />
          <span className="text-xs text-slate-500">AI-generated suggestion · TC-{tc.id}</span>
        </span>
      }
      footer={footer}
    >
      {message && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={`mb-4 flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${
            message.tone === 'error' ? 'border-rose-400/20 bg-rose-500/5 text-rose-200' : 'border-emerald-400/20 bg-emerald-500/5 text-emerald-200'
          }`}
        >
          {message.tone === 'error' ? <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> : <Check size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}
          {message.text}
        </p>
      )}

      {mode === 'edit' ? (
        <div className="space-y-4">
          <FormField id="tc-title" label="Title" required error={errors.title}>
            <input {...field('title')} className={inputClasses(errors.title, 'h-11')} maxLength={TEST_CASE_LIMITS.title + 20} />
          </FormField>
          <FormField id="tc-module" label="Module" optional error={errors.module} hint="Functional area, for example Checkout.">
            <input {...field('module')} className={inputClasses(errors.module, 'h-11')} maxLength={TEST_CASE_LIMITS.module + 20} />
          </FormField>
          <FormField id="tc-description" label="Description" required error={errors.description}>
            <textarea {...field('description')} rows={3} className={inputClasses(errors.description, 'resize-y py-2.5')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="tc-category" label="Category" required error={errors.category}>
              <select {...field('category')} className={inputClasses(errors.category, 'h-11')}>
                {CATEGORY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField id="tc-priority" label="Priority" required error={errors.priority}>
              <select {...field('priority')} className={inputClasses(errors.priority, 'h-11')}>
                {PRIORITY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <FormField id="tc-preconditions" label="Preconditions" optional error={errors.preconditions}>
            <textarea {...field('preconditions')} rows={2} className={inputClasses(errors.preconditions, 'resize-y py-2.5')} />
          </FormField>
          <FormField
            id="tc-testSteps"
            label="Test steps"
            required
            error={errors.testSteps}
            hint={`One plain-language step per line (max ${TEST_CASE_LIMITS.steps}). No code or commands.`}
          >
            <textarea {...field('testSteps')} rows={6} className={inputClasses(errors.testSteps, 'resize-y py-2.5')} />
          </FormField>
          <FormField id="tc-testData" label="Test data" optional error={errors.testData} hint="Input values the tester uses.">
            <textarea {...field('testData')} rows={2} className={inputClasses(errors.testData, 'resize-y py-2.5')} />
          </FormField>
          <FormField id="tc-expectedResult" label="Expected result" required error={errors.expectedResult}>
            <textarea {...field('expectedResult')} rows={3} className={inputClasses(errors.expectedResult, 'resize-y py-2.5')} />
          </FormField>
          <FormField id="tc-assumptions" label="Assumptions" optional error={errors.assumptions} hint="One per line.">
            <textarea {...field('assumptions')} rows={3} className={inputClasses(errors.assumptions, 'resize-y py-2.5')} />
          </FormField>
          <p className="text-xs text-slate-500">Saving returns the test case to pending review.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-slate-300">{tc.description}</p>
          <dl className="mt-3 divide-y divide-navy-700/70">
            {tc.projectName && <DetailRow label="Project">{tc.projectName}</DetailRow>}
            {tc.module && <DetailRow label="Module">{tc.module}</DetailRow>}
            <DetailRow label="Category">{CATEGORY_LABELS[tc.category] || tc.category}</DetailRow>
            <DetailRow label="Priority">
              <PriorityBadge priority={tc.priority} />
            </DetailRow>
            <DetailRow label="AI confidence">
              <ConfidenceBadge confidence={tc.confidence} />
            </DetailRow>
          </dl>

          {tc.preconditions && <Section title="Preconditions">{tc.preconditions}</Section>}

          <Section title="Test steps">
            <ol className="list-decimal space-y-1 pl-5">
              {tc.testSteps.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </Section>

          {tc.testData && (
            <Section title="Test data">
              <span className="whitespace-pre-wrap break-words">{tc.testData}</span>
            </Section>
          )}

          <Section title="Expected result">{tc.expectedResult}</Section>

          <Section title="Source references">
            {tc.sourceReferences.length ? (
              <ul className="flex flex-wrap gap-2">
                {tc.sourceReferences.map((ref) => (
                  <li key={ref} className="inline-flex items-center gap-1.5 rounded-lg bg-navy-800 px-2.5 py-1 text-xs text-slate-300 ring-1 ring-navy-700">
                    <FileText size={12} aria-hidden="true" /> {ref}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-amber-300/90">No source in the project context supports this test case. Review it carefully.</p>
            )}
          </Section>

          <Section title="Assumptions">
            {tc.assumptions.length ? (
              <ul className="list-disc space-y-1 pl-5">
                {tc.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            ) : (
              'None stated.'
            )}
          </Section>

          {details?.reviewHistory?.length > 0 && (
            <Section title="Review history">
              <ul className="space-y-1">
                {details.reviewHistory.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center gap-x-2 text-xs">
                    <History size={12} className="text-slate-500" aria-hidden="true" />
                    <span className="text-slate-300">{ACTION_LABELS[h.action]}</span>
                    <span>
                      {h.previousStatus.toLowerCase()} → {h.newStatus.toLowerCase()}
                    </span>
                    <span className="text-slate-500">{formatDateTime(new Date(h.changedAt).getTime())}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <p className="mt-5 text-xs text-slate-500">
            Generated {formatDateTime(new Date(tc.createdAt).getTime())}
            {tc.editedAt && ` · edited ${formatDateTime(new Date(tc.editedAt).getTime())}`}. Approved test cases are not run
            automatically; test execution comes in a later phase.
          </p>
        </>
      )}
    </Modal>
  );
}
