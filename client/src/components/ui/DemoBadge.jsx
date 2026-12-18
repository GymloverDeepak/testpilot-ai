import { FlaskConical, Info } from 'lucide-react';
import { DEMO_DATA_NOTICE } from '../../utils/constants.js';

/** Small pill that marks sample content as demo data. */
export default function DemoBadge({ label = 'Demo data', className = '' }) {
  return (
    <span
      title={DEMO_DATA_NOTICE}
      className={`inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-amber-300 uppercase ${className}`}
    >
      <FlaskConical size={12} aria-hidden="true" />
      {label}
    </span>
  );
}

/** Full-width notice explaining that a page shows demo data. */
export function DemoNotice({ children = DEMO_DATA_NOTICE }) {
  return (
    <div
      role="note"
      className="flex items-start gap-3 rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-sm text-amber-200/90"
    >
      <Info size={18} className="mt-0.5 shrink-0 text-amber-300" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}
