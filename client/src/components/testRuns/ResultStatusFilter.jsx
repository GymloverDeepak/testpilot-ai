import SegmentedControl from '../ui/SegmentedControl.jsx';

/** All / Passed / Failed / Blocked / Skipped, with counts. value '' means all. */
export default function ResultStatusFilter({ value, onChange, results }) {
  const count = (s) => results.filter((r) => r.status === s).length;
  const options = [
    { value: 'ALL', label: `All ${results.length}` },
    { value: 'PASSED', label: `Passed ${count('PASSED')}` },
    { value: 'FAILED', label: `Failed ${count('FAILED')}` },
    { value: 'BLOCKED', label: `Blocked ${count('BLOCKED')}` },
    { value: 'SKIPPED', label: `Skipped ${count('SKIPPED')}` },
  ];
  return (
    <div className="max-w-full overflow-x-auto">
      <SegmentedControl value={value || 'ALL'} onChange={(v) => onChange(v === 'ALL' ? '' : v)} options={options} label="Filter results by status" />
    </div>
  );
}
