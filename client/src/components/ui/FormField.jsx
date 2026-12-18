import { AlertCircle } from 'lucide-react';

const inputBase =
  'w-full rounded-xl border bg-navy-900/70 px-3.5 text-sm text-slate-100 placeholder:text-slate-500 transition-colors focus:outline-none';

/** Returns input classes for the normal or error state. */
export const inputClasses = (hasError, extra = '') =>
  `${inputBase} ${
    hasError
      ? 'border-rose-400/60 focus:border-rose-400'
      : 'border-navy-700 hover:border-navy-600 focus:border-primary-500'
  } ${extra}`;

/** Label, input (children), hint and error message for one form field. */
export default function FormField({ id, label, required, optional, hint, error, children, trailing }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-slate-200">
          {label}
          {required && (
            <span className="ml-0.5 text-rose-400" aria-hidden="true">
              *
            </span>
          )}
          {optional && <span className="ml-1.5 text-xs font-normal text-slate-500">(optional)</span>}
        </label>
        {trailing}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 flex items-center gap-1.5 text-xs text-rose-300">
          <AlertCircle size={13} aria-hidden="true" />
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="mt-1.5 text-xs text-slate-500">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
