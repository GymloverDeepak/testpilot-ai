import { Loader2 } from 'lucide-react';

/** Spinner with a label. Used as the fallback while a page's code loads. */
export default function LoadingState({ label = 'Loading...', className = '' }) {
  return (
    <div role="status" className={`flex flex-col items-center justify-center gap-3 py-24 text-slate-400 ${className}`}>
      <Loader2 size={28} className="animate-spin text-primary-400" aria-hidden="true" />
      <span className="text-sm">{label}</span>
    </div>
  );
}
