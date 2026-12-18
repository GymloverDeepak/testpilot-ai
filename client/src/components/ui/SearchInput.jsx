import { Search, X } from 'lucide-react';

/** Search field with an icon and a clear button. `onChange` receives the string value. */
export default function SearchInput({ value, onChange, placeholder = 'Search...', label, className = '', ...props }) {
  return (
    <div className={`relative ${className}`}>
      <Search
        size={16}
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-500"
        aria-hidden="true"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label || placeholder}
        className="h-10 w-full rounded-xl border border-navy-700 bg-navy-900/80 pr-9 pl-9 text-sm text-slate-100 placeholder:text-slate-500 transition-colors hover:border-navy-600 focus:border-primary-500 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
        {...props}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-slate-500 hover:bg-navy-700 hover:text-slate-200"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
