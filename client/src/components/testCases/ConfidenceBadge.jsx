import { describeConfidence } from '../../utils/testCaseMeta.js';

const TONES = {
  High: 'text-emerald-300',
  Medium: 'text-amber-300',
  Low: 'text-rose-300',
};

/** AI confidence as "82% · High", with a small bar. Text carries the meaning, not color. */
export default function ConfidenceBadge({ confidence }) {
  const { percent, label } = describeConfidence(confidence);
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium" title={`AI confidence: ${percent}%`}>
      <span className="h-1.5 w-10 overflow-hidden rounded-full bg-navy-700" aria-hidden="true">
        <span className="block h-full rounded-full bg-primary-400" style={{ width: `${percent}%` }} />
      </span>
      <span className={TONES[label]}>
        {percent}% · {label}
      </span>
    </span>
  );
}
