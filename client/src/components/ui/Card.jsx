// Dark panel used as the container for most content blocks.
export default function Card({ as: Component = 'div', className = '', children, ...props }) {
  return (
    <Component
      {...props}
      className={`rounded-2xl border border-navy-700/80 bg-navy-850/80 shadow-card backdrop-blur-sm ${className}`}
    >
      {children}
    </Component>
  );
}

/** Optional header row: title (+ description) on the left, actions on the right. */
export function CardHeader({ title, description, actions, className = '' }) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-3 px-5 pt-5 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-white">{title}</h2>
        {description && <p className="mt-0.5 text-sm text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
