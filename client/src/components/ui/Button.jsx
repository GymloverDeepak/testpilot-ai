// Button with consistent variants. Pass `as={Link}` (plus `to`) to render a router link.

const VARIANTS = {
  primary:
    'bg-gradient-to-b from-primary-400 to-primary-600 text-white shadow-glow hover:from-primary-300 hover:to-primary-500',
  secondary: 'border border-navy-600 bg-navy-800 text-slate-200 hover:border-navy-600 hover:bg-navy-700',
  ghost: 'text-slate-300 hover:bg-navy-800 hover:text-white',
  danger: 'border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20',
};

const SIZES = {
  sm: 'h-8 gap-1.5 rounded-lg px-3 text-xs',
  md: 'h-10 gap-2 rounded-xl px-4 text-sm',
  icon: 'h-10 w-10 rounded-xl',
};

export default function Button({
  as: Component = 'button',
  variant = 'primary',
  size = 'md',
  icon: Icon,
  className = '',
  children,
  ...props
}) {
  const isNativeButton = Component === 'button';

  return (
    <Component
      {...(isNativeButton && { type: 'button' })}
      {...props}
      className={`inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${VARIANTS[variant]} ${SIZES[size]} ${className}`}
    >
      {Icon && <Icon size={size === 'sm' ? 14 : 16} aria-hidden="true" />}
      {children}
    </Component>
  );
}
