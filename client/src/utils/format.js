// Display formatting helpers. All take timestamps in milliseconds.

const dateFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const dateTimeFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

const shortDateFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

const numberFormatter = new Intl.NumberFormat('en-US');

export const formatDate = (ts) => dateFormatter.format(ts);
export const formatDateTime = (ts) => dateTimeFormatter.format(ts);
export const formatShortDate = (ts) => shortDateFormatter.format(ts);
export const formatNumber = (n) => numberFormatter.format(n);

/** e.g. "just now", "5m ago", "3h ago", "2d ago", or a date when older than a week. */
export function formatRelativeTime(ts, now = Date.now()) {
  const seconds = Math.round((now - ts) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(ts);
}

/** Seconds to "45s", "4m 12s" or "1h 05m". */
export function formatDuration(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/** Bytes to "512 B", "14.2 KB", "3.1 MB". */
export function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 0.873 -> "87.3%" (drops a trailing ".0"). */
export function formatPercent(ratio) {
  const value = (ratio * 100).toFixed(1);
  return `${value.endsWith('.0') ? value.slice(0, -2) : value}%`;
}
