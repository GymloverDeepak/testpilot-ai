import { lazy } from 'react';
import { Routes, Route } from 'react-router-dom';

import MainLayout from './layouts/MainLayout.jsx';

// Pages are loaded on demand, so each route only downloads the code it needs.
// MainLayout shows a LoadingState while a page loads.
const DashboardPage = lazy(() => import('./pages/DashboardPage.jsx'));
const NewProjectPage = lazy(() => import('./pages/NewProjectPage.jsx'));
const ProjectsPage = lazy(() => import('./pages/ProjectsPage.jsx'));
const ProjectDetailsPage = lazy(() => import('./pages/ProjectDetailsPage.jsx'));
const TestCasesPage = lazy(() => import('./pages/TestCasesPage.jsx'));
const GenerateTestCasesPage = lazy(() => import('./pages/GenerateTestCasesPage.jsx'));
const TestRunsPage = lazy(() => import('./pages/TestRunsPage.jsx'));
const TestRunDetailsPage = lazy(() => import('./pages/TestRunDetailsPage.jsx'));
const ReportsPage = lazy(() => import('./pages/ReportsPage.jsx'));
const SettingsPage = lazy(() => import('./pages/SettingsPage.jsx'));
const HelpPage = lazy(() => import('./pages/HelpPage.jsx'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage.jsx'));

// Application routes. Pages render inside MainLayout via <Outlet />.
export default function App() {
  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="projects" element={<ProjectsPage />} />
        <Route path="projects/new" element={<NewProjectPage />} />
        <Route path="projects/:id" element={<ProjectDetailsPage />} />
        <Route path="test-cases" element={<TestCasesPage />} />
        <Route path="test-cases/generate" element={<GenerateTestCasesPage />} />
        <Route path="test-runs" element={<TestRunsPage />} />
        <Route path="test-runs/:runId" element={<TestRunDetailsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
