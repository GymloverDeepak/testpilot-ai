// Test case priority label with a leading dot. Accepts the API values (HIGH,
// MEDIUM, LOW) and the demo values used by sample test runs.
const PRIORITIES = {
  CRITICAL: ['Critical', 'text-rose-300 bg-rose-400'],
  HIGH: ['High', 'text-orange-300 bg-orange-400'],
  MEDIUM: ['Medium', 'text-primary-300 bg-primary-400'],
  LOW: ['Low', 'text-slate-300 bg-slate-400'],
};

export default function PriorityBadge({ priority }) {
  const [label, classes] = PRIORITIES[String(priority).toUpperCase()] || PRIORITIES.LOW;
  const [textClass, dotClass] = classes.split(' ');
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${textClass}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} aria-hidden="true" />
      {label}
    </span>
  );
}
