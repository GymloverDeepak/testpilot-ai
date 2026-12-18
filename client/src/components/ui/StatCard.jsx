import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

const TONES = {
  primary: 'bg-primary-500/15 text-primary-300 ring-primary-400/25',
  violet: 'bg-violet-500/15 text-violet-300 ring-violet-400/25',
  success: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/25',
  danger: 'bg-rose-500/15 text-rose-300 ring-rose-400/25',
  warning: 'bg-amber-500/15 text-amber-300 ring-amber-400/25',
};

/**
 * Headline number with an icon and an optional change indicator.
 * `change` is a percentage (or null); `goodWhenUp=false` makes a decrease green
 * (e.g. fewer failed tests is good).
 */
export default function StatCard({ label, value, icon: Icon, tone = 'primary', change, changeLabel, goodWhenUp = true, badge, hint }) {
  let trend = null;
  if (change !== undefined) {
    if (change === null || Math.abs(change) < 0.5) {
      trend = { Arrow: Minus, className: 'text-slate-400', text: change === null ? 'No prior data' : 'No change' };
    } else {
      const up = change > 0;
      const good = up === goodWhenUp;
      trend = {
        Arrow: up ? ArrowUpRight : ArrowDownRight,
        className: good ? 'text-emerald-400' : 'text-rose-400',
        text: `${up ? '+' : ''}${change.toFixed(0)}%`,
      };
    }
  }

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-navy-700/80 bg-navy-850/80 p-5 shadow-card transition-colors hover:border-navy-600">
      {/* Soft gradient wash in the corner, tinted by the card's tone. */}
      <div className="pointer-events-none absolute -top-16 -right-16 h-40 w-40 rounded-full bg-primary-500/5 blur-2xl transition-opacity group-hover:opacity-80" />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-400">{label}</p>
          {badge && <div className="mt-1.5">{badge}</div>}
        </div>
        {Icon && (
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${TONES[tone]}`}>
            <Icon size={20} aria-hidden="true" />
          </span>
        )}
      </div>

      <p className="mt-2 text-3xl font-semibold tracking-tight text-white tabular-nums">{value}</p>

      {trend && (
        <p className="mt-2 flex items-center gap-1 text-xs">
          <span className={`inline-flex items-center gap-0.5 font-semibold ${trend.className}`}>
            <trend.Arrow size={14} aria-hidden="true" />
            {trend.text}
          </span>
          {changeLabel && change !== null && <span className="text-slate-500">{changeLabel}</span>}
        </p>
      )}
      {hint && <p className="mt-2 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
