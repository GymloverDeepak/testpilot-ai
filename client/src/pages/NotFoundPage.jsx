import { Link, useLocation } from 'react-router-dom';
import { Compass, LayoutDashboard, LifeBuoy } from 'lucide-react';

import Button from '../components/ui/Button.jsx';
import useDocumentTitle from '../hooks/useDocumentTitle.js';

export default function NotFoundPage() {
  const { pathname } = useLocation();
  useDocumentTitle('Page not found');

  return (
    <section className="flex flex-col items-center px-4 py-20 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-primary-500/10 text-primary-300 ring-1 ring-primary-400/25">
        <Compass size={30} aria-hidden="true" />
      </span>
      <p className="mt-6 bg-gradient-to-b from-white to-slate-500 bg-clip-text text-7xl font-bold tracking-tight text-transparent">
        404
      </p>
      <h1 className="mt-2 text-2xl font-semibold text-white">Page not found</h1>
      <p className="mt-2 max-w-md text-slate-400">
        There is no page at <code className="rounded bg-navy-800 px-1.5 py-0.5 text-sm text-slate-200 break-all">{pathname}</code>.
        Check the address or head back to the dashboard.
      </p>
      <div className="mt-8 flex flex-col gap-2 sm:flex-row">
        <Button as={Link} to="/" icon={LayoutDashboard}>
          Back to Dashboard
        </Button>
        <Button as={Link} to="/help" variant="secondary" icon={LifeBuoy}>
          Help & Documentation
        </Button>
      </div>
    </section>
  );
}
