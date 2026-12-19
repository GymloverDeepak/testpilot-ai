import { Link, NavLink } from 'react-router-dom';
import { ChevronsLeft, ChevronsRight, X } from 'lucide-react';

import Logo from './Logo.jsx';
import { MAIN_NAV, SECONDARY_NAV } from './navigation.js';
import { useSidebar } from '../../context/SidebarContext.jsx';

function NavItem({ item, collapsed }) {
  const Icon = item.icon;
  return (
    <li>
      <NavLink
        to={item.to}
        end // exact match, so "/projects" is not active on "/projects/new"
        title={collapsed ? item.label : undefined}
        className={({ isActive }) =>
          `group relative flex h-10 items-center gap-3 rounded-xl text-sm font-medium transition-colors ${
            collapsed ? 'justify-center px-0' : 'px-3'
          } ${
            isActive
              ? 'bg-gradient-to-r from-primary-500/20 to-primary-500/5 text-white ring-1 ring-primary-400/25'
              : 'text-slate-400 hover:bg-navy-800 hover:text-slate-100'
          }`
        }
      >
        {({ isActive }) => (
          <>
            {isActive && (
              <span className="absolute top-2 bottom-2 left-0 w-0.5 rounded-full bg-primary-400" aria-hidden="true" />
            )}
            <Icon
              size={19}
              className={`shrink-0 ${isActive ? 'text-primary-300' : 'text-slate-500 group-hover:text-slate-300'}`}
              aria-hidden="true"
            />
            {collapsed ? <span className="sr-only">{item.label}</span> : <span className="truncate">{item.label}</span>}
          </>
        )}
      </NavLink>
    </li>
  );
}

function UserCard({ collapsed }) {
  return (
    <div
      className={`flex items-center gap-3 rounded-xl border border-navy-700 bg-navy-800/60 ${collapsed ? 'justify-center p-1.5' : 'p-2.5'}`}
      title={collapsed ? 'Local User · Local workspace' : undefined}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-violet-500 to-primary-500 text-xs font-semibold text-white">
        LU
      </span>
      {!collapsed && (
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-slate-100">Local User</span>
          <span className="block truncate text-xs text-slate-500">Local workspace</span>
        </span>
      )}
    </div>
  );
}

/** Shared sidebar body, used by both the desktop sidebar and the mobile drawer. */
function SidebarContent({ collapsed, onClose, onToggleCollapse }) {
  return (
    <div className="flex h-full flex-col">
      <div
        className={`flex h-16 shrink-0 items-center border-b border-navy-700/70 ${
          collapsed ? 'justify-center px-2' : 'justify-between px-5'
        }`}
      >
        <Link to="/" aria-label="TestPilot AI dashboard">
          <Logo showText={!collapsed} />
        </Link>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white"
          >
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </div>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 py-5">
        {!collapsed && (
          <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">Workspace</p>
        )}
        <ul className="space-y-1">
          {MAIN_NAV.map((item) => (
            <NavItem key={item.to} item={item} collapsed={collapsed} />
          ))}
        </ul>
      </nav>

      <div className="space-y-3 border-t border-navy-700/70 px-3 py-4">
        <ul className="space-y-1">
          {SECONDARY_NAV.map((item) => (
            <NavItem key={item.to} item={item} collapsed={collapsed} />
          ))}
        </ul>

        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`flex h-9 w-full items-center gap-3 rounded-xl text-sm text-slate-500 transition-colors hover:bg-navy-800 hover:text-slate-200 ${
              collapsed ? 'justify-center' : 'px-3'
            }`}
          >
            {collapsed ? <ChevronsRight size={18} aria-hidden="true" /> : <ChevronsLeft size={18} aria-hidden="true" />}
            {!collapsed && 'Collapse'}
          </button>
        )}

        <UserCard collapsed={collapsed} />
      </div>
    </div>
  );
}

/**
 * Desktop/tablet: fixed sidebar that collapses to an icon rail.
 * Mobile (< md): hidden; opens as a slide-in drawer from the header menu button.
 */
export default function Sidebar() {
  const { collapsed, toggleCollapsed, mobileOpen, closeMobile } = useSidebar();

  return (
    <>
      <aside
        className={`fixed inset-y-0 left-0 z-30 hidden border-r border-navy-700/70 bg-navy-900/95 backdrop-blur transition-[width] duration-200 md:block ${
          collapsed ? 'w-20' : 'w-64'
        }`}
      >
        <SidebarContent collapsed={collapsed} onToggleCollapse={toggleCollapsed} />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-navy-950/80 backdrop-blur-sm" onClick={closeMobile} aria-hidden="true" />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navigation"
            className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-in border-r border-navy-700 bg-navy-900"
          >
            <SidebarContent collapsed={false} onClose={closeMobile} />
          </aside>
        </div>
      )}
    </>
  );
}
