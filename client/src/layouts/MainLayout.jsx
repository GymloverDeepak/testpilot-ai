import { Suspense, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import Sidebar from '../components/layout/Sidebar.jsx';
import Header from '../components/layout/Header.jsx';
import ServerWakingBanner from '../components/ServerWakingBanner.jsx';
import LoadingState from '../components/ui/LoadingState.jsx';
import { SidebarProvider, useSidebar } from '../context/SidebarContext.jsx';
import { APP_NAME, APP_VERSION } from '../utils/constants.js';

function Shell() {
  const { collapsed, closeMobile } = useSidebar();
  const { pathname } = useLocation();

  // On navigation: close the mobile drawer and start at the top of the new page.
  useEffect(() => {
    closeMobile();
    window.scrollTo(0, 0);
    // closeMobile is recreated each render; only the path change matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  return (
    <div className="min-h-screen">
      <Sidebar />

      <div className={`flex min-h-screen flex-col transition-[padding] duration-200 ${collapsed ? 'md:pl-20' : 'md:pl-64'}`}>
        <Header />
        <ServerWakingBanner />

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto w-full max-w-7xl">
            <Suspense fallback={<LoadingState label="Loading page..." />}>
              {/* key restarts the fade-in animation on every page change */}
              <div key={pathname} className="motion-safe:animate-fade-in">
                <Outlet />
              </div>
            </Suspense>
          </div>
        </main>

        <footer className="border-t border-navy-700/60 px-4 py-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-2">
            <span>
               Created By :- Deepak Singh ©  {new Date().getFullYear()} {APP_NAME}  
            </span>
            <span>v{APP_VERSION}</span>
          </div>
        </footer>
      </div>
    </div>
  );
}

/** App shell: collapsible sidebar, sticky header and the current page. */
export default function MainLayout() {
  return (
    <SidebarProvider>
      <Shell />
    </SidebarProvider>
  );
}
