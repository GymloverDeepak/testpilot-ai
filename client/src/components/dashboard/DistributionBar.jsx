import { formatNumber, formatPercent } from '../../utils/format.js';

/**
 * One horizontal bar split into parts, with a legend that always names each part and its count
 * (identity is never shown by colour alone). parts: [{ key, label, value, color }].
 */
export default function DistributionBar({ parts, label, emptyText = 'No data yet.' }) {
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  if (!total) return <p className="text-sm text-slate-500">{emptyText}</p>;
  const shown = parts.filter((p) => p.value > 0);
  return (
    <div>
      <div
        className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-navy-700"
        role="img"
        aria-label={`${label}: ${parts.map((p) => `${p.value} ${p.label.toLowerCase()}`).join(', ')}`}
      >
        {shown.map((p) => (
          <div key={p.key} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(p.value / total) * 100}%`, background: p.color }} title={`${p.label}: ${p.value}`} />
        ))}
      </div>
      <ul className="mt-3 space-y-1.5 text-xs">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5 text-slate-400">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} aria-hidden="true" />
            <span>{p.label}</span>
            <span className="ml-auto font-medium text-slate-200 tabular-nums">
              {formatNumber(p.value)} <span className="font-normal text-slate-500">({formatPercent(p.value / total)})</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
