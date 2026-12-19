// Shared Axios instance for all backend calls.
import axios from 'axios';

const baseURL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

/**
 * True when the backend is a hosted server (e.g. Render's free plan), which
 * sleeps when idle and needs up to about a minute to wake up. Local development
 * (localhost) keeps the original behaviour: 10 s timeout, no retries.
 */
export const IS_REMOTE_BACKEND = !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\//i.test(baseURL);

const DEFAULT_TIMEOUT_MS = IS_REMOTE_BACKEND ? 75000 : 10000;
const RETRY_DELAYS_MS = [2000, 5000, 10000]; // read-only requests only
const SLOW_AFTER_MS = 4000;

const api = axios.create({
  baseURL,
  timeout: DEFAULT_TIMEOUT_MS,
  headers: { 'Content-Type': 'application/json' },
});

// ----- "server is waking up" signal (remote backend only) -----
let slowCount = 0;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn(slowCount > 0));

/** Calls `fn(isWaking)` whenever a request is slow or being retried. Returns an unsubscribe function. */
export function onServerWaking(fn) {
  listeners.add(fn);
  fn(slowCount > 0);
  return () => listeners.delete(fn);
}

function markSlow(config) {
  if (config.__slow) return;
  config.__slow = true;
  slowCount += 1;
  emit();
}

function clearSlow(config) {
  if (config?.__slowTimer) clearTimeout(config.__slowTimer);
  if (config?.__slow) {
    config.__slow = false;
    slowCount = Math.max(0, slowCount - 1);
    emit();
  }
}

const isRetryable = (error) => {
  const { config, response } = error;
  if (!config || axios.isCancel(error)) return false;
  const method = (config.method || 'get').toLowerCase();
  if (method !== 'get' && method !== 'head') return false; // never repeat writes
  if (!response) return true; // network error or timeout
  return [502, 503, 504].includes(response.status);
};

if (IS_REMOTE_BACKEND) {
  api.interceptors.request.use((config) => {
    if (!config.__slowTimer) config.__slowTimer = setTimeout(() => markSlow(config), SLOW_AFTER_MS);
    return config;
  });

  api.interceptors.response.use(
    (response) => {
      clearSlow(response.config);
      return response;
    },
    async (error) => {
      const { config } = error;
      const attempt = config?.__retries ?? 0;
      if (isRetryable(error) && attempt < RETRY_DELAYS_MS.length) {
        config.__retries = attempt + 1;
        markSlow(config);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        return api.request(config);
      }
      clearSlow(config);
      return Promise.reject(error);
    }
  );
}

export default api;
