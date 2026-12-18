import { ChevronDown } from 'lucide-react';

/** Styled native <select>. `options` is [{ value, label }]; '' means "all". */
export default function FilterSelect({ value, onChange, options, allLabel = 'All', label, className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="h-10 w-full appearance-none rounded-xl border border-navy-700 bg-navy-900/80 pr-9 pl-3 text-sm text-slate-200 transition-colors hover:border-navy-600 focus:border-primary-500 focus:outline-none"
      >
        <option value="">{allLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={16}
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-slate-500"
        aria-hidden="true"
      />
    </div>
  );
}
