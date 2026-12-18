import {
  FilePlus2,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LifeBuoy,
  ListChecks,
  PlayCircle,
  Settings,
} from 'lucide-react';

// Sidebar navigation. Add new pages here and in App.jsx.
export const MAIN_NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/projects/new', label: 'New Project', icon: FilePlus2 },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/test-cases', label: 'Test Cases', icon: ListChecks },
  { to: '/test-runs', label: 'Test Runs', icon: PlayCircle },
  { to: '/reports', label: 'Reports', icon: FileText },
];

export const SECONDARY_NAV = [
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/help', label: 'Help & Documentation', icon: LifeBuoy },
];
