/** Thin progress bar with an accessible value. */
export default function ProgressBar({ value, label }) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div>
      {label && (
        <div className="mb-1.5 flex justify-between text-xs text-slate-400">
          <span>{label}</span>
          <span className="tabular-nums">{percent}%</span>
        </div>
      )}
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
        className="h-1.5 w-full overflow-hidden rounded-full bg-navy-700"
      >
        <div className="h-full rounded-full bg-primary-400 transition-[width] duration-200" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
