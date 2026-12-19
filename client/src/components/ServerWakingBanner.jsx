import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { IS_REMOTE_BACKEND, onServerWaking } from '../services/api.js';

/**
 * Shown while a request to the hosted backend is slow or being retried, which
 * on the free hosting plan usually means the server is starting after sleeping.
 * Never shown for a local backend.
 */
export default function ServerWakingBanner() {
  const [waking, setWaking] = useState(false);

  useEffect(() => (IS_REMOTE_BACKEND ? onServerWaking(setWaking) : undefined), []);

  if (!waking) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center justify-center gap-2 border-b border-amber-400/25 bg-amber-500/10 px-4 py-2 text-center text-sm text-amber-200"
    >
      <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
      The server is waking up after being idle. This can take up to a minute; your request will continue automatically.
    </div>
  );
}
