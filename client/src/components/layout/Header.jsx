import { useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellOff, ChevronDown, LifeBuoy, LogIn, Menu, Search, Settings, UserRound } from 'lucide-react';

import BackendStatus from '../BackendStatus.jsx';
import Logo from './Logo.jsx';
import { useSidebar } from '../../context/SidebarContext.jsx';
import useClickOutside from '../../hooks/useClickOutside.js';

/** Small dropdown shell: a trigger button and a panel that closes on outside click / Escape. */
function Dropdown({ trigger, label, children, panelClassName = 'w-72' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const close = useCallback(() => setOpen(false), []);
  useClickOutside(ref, close, open);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={label}
        className="flex h-10 items-center gap-2 rounded-xl text-slate-400 transition-colors hover:bg-navy-800 hover:text-white"
      >
        {trigger}
      </button>
      {open && (
        <div
          className={`absolute right-0 z-50 mt-2 animate-fade-in rounded-2xl border border-navy-600 bg-navy-850 p-2 shadow-2xl ${panelClassName}`}
          onClick={(e) => e.target.closest('a') && close()}
        >
          {children}
        </div>
      )}
    </div>
  );
}

function MenuLink({ to, icon: Icon, children }) {
  return (
    <Link
      to={to}
      className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-navy-700 hover:text-white"
    >
      <Icon size={16} className="text-slate-500" aria-hidden="true" />
      {children}
    </Link>
  );
}

/** Sticky top bar: mobile menu button, search (visual only), API status, notifications, profile. */
export default function Header() {
  const { openMobile } = useSidebar();

  return (
    <header className="sticky top-0 z-20 border-b border-navy-700/70 bg-navy-950/75 backdrop-blur-xl">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-6 lg:px-8">
        <button
          type="button"
          onClick={openMobile}
          aria-label="Open menu"
          className="-ml-1 rounded-lg p-2 text-slate-300 hover:bg-navy-800 md:hidden"
        >
          <Menu size={22} aria-hidden="true" />
        </button>
        <Link to="/" className="md:hidden" aria-label="TestPilot AI dashboard">
          <Logo showText={false} />
        </Link>

        {/* Global search: visual only in this phase. */}
        <div className="relative hidden max-w-md flex-1 sm:block">
          <Search
            size={16}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-500"
            aria-hidden="true"
          />
          <input
            type="search"
            readOnly
            placeholder="Search projects, test cases, runs..."
            aria-label="Search (coming in a later phase)"
            title="Global search is coming in a later phase"
            className="h-10 w-full cursor-default rounded-xl border border-navy-700 bg-navy-900/70 pr-14 pl-9 text-sm text-slate-300 placeholder:text-slate-500 focus:border-navy-600 focus:outline-none"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 rounded-md border border-navy-600 bg-navy-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
            Ctrl K
          </kbd>
        </div>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <BackendStatus variant="compact" />

          <Dropdown
            label="Notifications"
            trigger={
              <span className="flex w-10 justify-center">
                <Bell size={19} aria-hidden="true" />
              </span>
            }
          >
            <p className="px-3 pt-2 pb-1 text-sm font-semibold text-white">Notifications</p>
            <div className="flex flex-col items-center px-4 py-6 text-center">
              <BellOff size={22} className="text-slate-500" aria-hidden="true" />
              <p className="mt-2 text-sm text-slate-300">No notifications yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Alerts for finished test runs will appear here once test execution is connected.
              </p>
            </div>
          </Dropdown>

          <Dropdown
            label="User menu"
            panelClassName="w-60"
            trigger={
              <>
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-primary-500 text-xs font-semibold text-white">
                  LU
                </span>
                <span className="hidden text-left lg:block">
                  <span className="block text-sm leading-tight font-medium text-slate-100">Local User</span>
                  <span className="block text-xs leading-tight text-slate-500">Local workspace</span>
                </span>
                <ChevronDown size={16} className="mr-1 hidden lg:block" aria-hidden="true" />
              </>
            }
          >
            <div className="border-b border-navy-700 px-3 pt-1 pb-3">
              <p className="text-sm font-medium text-white">Local User</p>
              <p className="text-xs text-slate-500">User accounts are not enabled yet</p>
            </div>
            <div className="py-1">
              <MenuLink to="/settings" icon={Settings}>
                Settings
              </MenuLink>
              <MenuLink to="/help" icon={LifeBuoy}>
                Help & Documentation
              </MenuLink>
            </div>
            <div className="border-t border-navy-700 pt-1">
              <button
                type="button"
                disabled
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-500"
              >
                <UserRound size={16} aria-hidden="true" />
                Profile
                <span className="ml-auto text-[10px] tracking-wide uppercase">Soon</span>
              </button>
              <button
                type="button"
                disabled
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-500"
              >
                <LogIn size={16} aria-hidden="true" />
                Sign in
                <span className="ml-auto text-[10px] tracking-wide uppercase">Soon</span>
              </button>
            </div>
          </Dropdown>
        </div>
      </div>
    </header>
  );
}
