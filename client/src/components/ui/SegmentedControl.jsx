/**
 * Row of mutually exclusive buttons (e.g. 7D / 30D / 90D, grid / list).
 * options: [{ value, label, icon? }]; set `iconOnly` to show icons with labels as tooltips.
 */
export default function SegmentedControl({ value, onChange, options, label, iconOnly = false }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xl border border-navy-700 bg-navy-900/80 p-1">
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            aria-pressed={active}
            title={iconOnly ? option.label : undefined}
            aria-label={iconOnly ? option.label : undefined}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors ${
              active ? 'bg-primary-500 text-white shadow-glow' : 'text-slate-400 hover:text-white'
            }`}
          >
            {Icon && <Icon size={15} aria-hidden="true" />}
            {!iconOnly && option.label}
          </button>
        );
      })}
    </div>
  );
}
