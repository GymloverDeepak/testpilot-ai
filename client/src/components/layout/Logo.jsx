import { ShieldCheck } from 'lucide-react';

/** Brand mark: gradient icon, product name and an "AI" badge. */
export default function Logo({ showText = true }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary-400 to-primary-700 text-white shadow-glow">
        <ShieldCheck size={20} aria-hidden="true" />
      </span>
      {showText && (
        <span className="flex items-center gap-2">
          <span className="text-base font-semibold tracking-tight whitespace-nowrap text-white">TestPilot</span>
          <span className="rounded-md bg-primary-500/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-primary-300 ring-1 ring-primary-400/30">
            AI
          </span>
        </span>
      )}
    </span>
  );
}
