import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const STORAGE_KEY = 'testpilot:sidebar-collapsed';

const SidebarContext = createContext(null);

// Collapsed by default on tablet widths, unless the user chose otherwise before.
function getInitialCollapsed() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved === 'true';
  } catch {
    // localStorage can be unavailable (e.g. privacy mode); fall through to the default.
  }
  return window.innerWidth < 1280;
}

/**
 * Sidebar state shared by the layout, sidebar, header and settings page.
 * - collapsed: icon-only sidebar on tablet/desktop (remembered between visits)
 * - mobileOpen: slide-in drawer on mobile
 */
export function SidebarProvider({ children }) {
  const [collapsed, setCollapsedState] = useState(getInitialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);

  const setCollapsed = useCallback((value) => {
    setCollapsedState((prev) => {
      const next = typeof value === 'function' ? value(prev) : value;
      try {
        localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors; the state still updates for this session.
      }
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      collapsed,
      setCollapsed,
      toggleCollapsed: () => setCollapsed((c) => !c),
      mobileOpen,
      openMobile: () => setMobileOpen(true),
      closeMobile: () => setMobileOpen(false),
    }),
    [collapsed, setCollapsed, mobileOpen]
  );

  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSidebar() {
  const context = useContext(SidebarContext);
  if (!context) throw new Error('useSidebar must be used inside <SidebarProvider>');
  return context;
}
