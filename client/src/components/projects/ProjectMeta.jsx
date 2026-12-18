// Small helpers for showing project fields consistently.

/** "https://github.com/example/app" -> "example/app" */
export const repoShortName = (url) => url.replace(/^https?:\/\/github\.com\//, '').replace(/\.git$|\/$/g, '');

/** "https://app.example.com/" -> "app.example.com" */
export const urlHost = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Icon + text line used on project cards. */
export function MetaLine({ icon: Icon, children, title }) {
  return (
    <p className="flex min-w-0 items-center gap-2 text-sm text-slate-400" title={title}>
      <Icon size={15} className="shrink-0 text-slate-500" aria-hidden="true" />
      <span className="truncate">{children}</span>
    </p>
  );
}
