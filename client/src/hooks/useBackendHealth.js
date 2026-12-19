import { useCallback, useEffect, useState } from 'react';
import { getHealth } from '../services/health.service.js';
import { IS_REMOTE_BACKEND } from '../services/api.js';

const OFFLINE_MESSAGE = IS_REMOTE_BACKEND
  ? 'Backend is not reachable. It may still be starting; try again in a minute.'
  : 'Backend is not reachable. Start it with "npm run dev:server".';

/**
 * Checks GET /api/health on mount and then every `intervalMs` (0 disables polling).
 * Returns { status: 'loading' | 'online' | 'offline', message, checkedAt, refresh }.
 */
export default function useBackendHealth(intervalMs = 30000) {
  const [state, setState] = useState({
    status: 'loading',
    message: 'Checking backend connection...',
    checkedAt: null,
  });

  const check = useCallback(async (isCancelled = () => false) => {
    try {
      const data = await getHealth();
      if (isCancelled()) return;
      setState({
        status: data.success ? 'online' : 'offline',
        message: data.message,
        checkedAt: Date.now(),
      });
    } catch {
      if (isCancelled()) return;
      setState({
        status: 'offline',
        message: OFFLINE_MESSAGE,
        checkedAt: Date.now(),
      });
    }
  }, []);

  useEffect(() => {
    let cancelled = false; // avoids state updates after unmount
    const isCancelled = () => cancelled;

    check(isCancelled);
    const timer = intervalMs > 0 ? setInterval(() => check(isCancelled), intervalMs) : null;

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
  }, [check, intervalMs]);

  const refresh = useCallback(() => {
    setState((prev) => ({ ...prev, status: 'loading', message: 'Checking backend connection...' }));
    return check();
  }, [check]);

  return { ...state, refresh };
}
