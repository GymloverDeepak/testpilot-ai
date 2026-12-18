import { useCallback, useEffect, useState } from 'react';
import { Bot, FolderGit2, Info, Monitor, Moon, RefreshCw, Server, Sun, TestTubeDiagonal } from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card, { CardHeader } from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import FormField, { inputClasses } from '../components/ui/FormField.jsx';
import StatusBadge from '../components/ui/StatusBadge.jsx';
import { DetailRow } from '../components/ui/Modal.jsx';
import { useSidebar } from '../context/SidebarContext.jsx';
import useBackendHealth from '../hooks/useBackendHealth.js';
import api from '../services/api.js';
import { getGitHubStatus } from '../services/github.service.js';
import { getGeminiStatus, testGeminiConnection } from '../services/gemini.service.js';
import { getErrorMessage } from '../services/apiErrors.js';
import { APP_NAME, APP_TAGLINE, APP_VERSION } from '../utils/constants.js';
import { formatDateTime } from '../utils/format.js';

/** Accessible on/off switch. */
function Toggle({ id, checked, onChange, label, description }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-slate-200">
          {label}
        </label>
        {description && <p className="text-xs text-slate-500">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-primary-500' : 'bg-navy-600'
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-5.5' : 'translate-x-0.5'
          }`}
        />
      </button>
    </div>
  );
}

function IntegrationRow({ icon: Icon, name, description, status, statusLabel, action }) {
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-800 text-slate-300 ring-1 ring-navy-600">
        <Icon size={19} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-100">{name}</p>
        <p className="text-xs text-slate-500">{description}</p>
      </div>
      <div className="flex items-center gap-2">
        <StatusBadge status={status} label={statusLabel} />
        {action}
      </div>
    </li>
  );
}

/** Reads GitHub access status from the backend (the token itself never reaches the browser). */
function useGitHubStatus() {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const refresh = useCallback(() => {
    setState((prev) => ({ ...prev, loading: true }));
    getGitHubStatus()
      .then((data) => setState({ loading: false, data, error: '' }))
      .catch((error) => setState({ loading: false, data: null, error: getErrorMessage(error) }));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { ...state, refresh };
}

function describeGitHub(github) {
  if (github.loading && !github.data) return { status: 'running', label: 'Checking', text: 'Checking GitHub access...' };
  if (github.error) return { status: 'offline', label: 'Unavailable', text: github.error };
  const { tokenConfigured, rateLimit } = github.data;
  const limits =
    rateLimit.remaining != null ? ` · ${rateLimit.remaining}/${rateLimit.limit} API requests left this hour` : '';
  return tokenConfigured
    ? { status: 'connected', label: 'Token configured', text: `Authenticated access (public and permitted private repositories)${limits}.` }
    : { status: 'connected', label: 'Public access', text: `No token set: public repositories only${limits}. Add GITHUB_TOKEN in server/.env for more.` };
}

/** Gemini configuration (never the key) plus an on-demand connection test. */
function useGeminiStatus() {
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [test, setTest] = useState({ running: false, ok: null, message: '' });
  const refresh = useCallback(() => {
    setState((prev) => ({ ...prev, loading: true }));
    getGeminiStatus()
      .then((data) => setState({ loading: false, data, error: '' }))
      .catch((error) => setState({ loading: false, data: null, error: getErrorMessage(error) }));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const runTest = useCallback(async () => {
    setTest({ running: true, ok: null, message: '' });
    try {
      const result = await testGeminiConnection();
      setTest({ running: false, ok: true, message: `Connected. Model ${result.displayName || result.model} is available.` });
    } catch (error) {
      setTest({ running: false, ok: false, message: getErrorMessage(error) });
    }
  }, []);
  return { ...state, refresh, test, runTest };
}

function describeGemini(gemini) {
  if (gemini.loading && !gemini.data) return { status: 'running', label: 'Checking', text: 'Checking Gemini configuration...' };
  if (gemini.error) return { status: 'offline', label: 'Unavailable', text: gemini.error };
  const { configured, model } = gemini.data;
  return configured
    ? { status: 'connected', label: 'API key configured', text: `AI test case generation · model ${model}` }
    : { status: 'not-connected', label: 'Not configured', text: 'Add GEMINI_API_KEY to server/.env and restart the backend to enable AI test case generation.' };
}

const THEMES = [
  { value: 'dark', label: 'Dark', icon: Moon, available: true },
  { value: 'light', label: 'Light', icon: Sun, available: false },
  { value: 'system', label: 'System', icon: Monitor, available: false },
];

export default function SettingsPage() {
  const { collapsed, setCollapsed } = useSidebar();
  const health = useBackendHealth(0); // check once; refreshed with the button
  const github = useGitHubStatus();
  const githubInfo = describeGitHub(github);
  const gemini = useGeminiStatus();
  const geminiInfo = describeGemini(gemini);
  const [general, setGeneral] = useState({ workspace: 'My Workspace', browser: 'chromium', timeout: '30' });

  const backendBadge =
    health.status === 'online'
      ? { status: 'connected', label: 'Connected' }
      : health.status === 'offline'
        ? { status: 'offline', label: 'Unreachable' }
        : { status: 'running', label: 'Checking' };

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Workspace preferences and integration status." />

      <div className="grid gap-6 xl:grid-cols-2">
        {/* General */}
        <Card>
          <CardHeader title="General Settings" description="Defaults for new projects and test runs." />
          <div className="space-y-5 p-5">
            <FormField id="workspace" label="Workspace name">
              <input
                id="workspace"
                value={general.workspace}
                onChange={(e) => setGeneral((g) => ({ ...g, workspace: e.target.value }))}
                className={inputClasses(false, 'h-11')}
              />
            </FormField>
            <div className="grid gap-5 sm:grid-cols-2">
              <FormField id="browser" label="Default browser">
                <select
                  id="browser"
                  value={general.browser}
                  onChange={(e) => setGeneral((g) => ({ ...g, browser: e.target.value }))}
                  className={inputClasses(false, 'h-11')}
                >
                  <option value="chromium">Chromium</option>
                  <option value="firefox">Firefox</option>
                  <option value="webkit">WebKit</option>
                </select>
              </FormField>
              <FormField id="timeout" label="Test timeout (seconds)">
                <input
                  id="timeout"
                  type="number"
                  min="5"
                  max="300"
                  value={general.timeout}
                  onChange={(e) => setGeneral((g) => ({ ...g, timeout: e.target.value }))}
                  className={inputClasses(false, 'h-11')}
                />
              </FormField>
            </div>
            <div className="flex flex-col gap-3 border-t border-navy-700/70 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-2 text-xs text-slate-500">
                <Info size={14} aria-hidden="true" />
                Saving settings is enabled once workspace storage is added.
              </p>
              <Button disabled>Save changes</Button>
            </div>
          </div>
        </Card>

        {/* Appearance */}
        <Card>
          <CardHeader title="Appearance" description="Customize how TestPilot AI looks." />
          <div className="space-y-6 p-5">
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-slate-200">Theme</legend>
              <div className="grid grid-cols-3 gap-3">
                {THEMES.map((theme) => {
                  const active = theme.value === 'dark';
                  return (
                    <button
                      key={theme.value}
                      type="button"
                      disabled={!theme.available}
                      aria-pressed={active}
                      className={`flex flex-col items-center gap-2 rounded-xl border px-3 py-4 text-sm transition-colors disabled:cursor-not-allowed ${
                        active
                          ? 'border-primary-400/60 bg-primary-500/10 text-white'
                          : 'border-navy-700 bg-navy-900/50 text-slate-500'
                      }`}
                    >
                      <theme.icon size={20} aria-hidden="true" />
                      {theme.label}
                      {!theme.available && <span className="text-[10px] tracking-wide uppercase">Coming soon</span>}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <Toggle
              id="collapse-sidebar"
              label="Collapsed sidebar"
              description="Show only icons in the sidebar on tablet and desktop. Saved in this browser."
              checked={collapsed}
              onChange={setCollapsed}
            />
          </div>
        </Card>

        {/* Application information */}
        <Card>
          <CardHeader title="Application Information" description="Details about this installation." />
          <dl className="divide-y divide-navy-700/70 px-5 pt-2 pb-3">
            <DetailRow label="Application">{APP_NAME}</DetailRow>
            <DetailRow label="Description">{APP_TAGLINE}</DetailRow>
            <DetailRow label="Version">v{APP_VERSION}</DetailRow>
            <DetailRow label="Environment">{import.meta.env.MODE}</DetailRow>
            <DetailRow label="API base URL">
              <code className="text-xs">{api.defaults.baseURL}</code>
            </DetailRow>
          </dl>
        </Card>

        {/* Integrations */}
        <Card>
          <CardHeader
            title="API Integration Status"
            description="Keys and tokens are stored on the server and never shown here. Playwright is connected in a later phase."
          />
          <ul className="divide-y divide-navy-700/70 px-5 pb-1">
            <IntegrationRow
              icon={Server}
              name="TestPilot Backend API"
              description={
                health.checkedAt ? `${health.message} · checked ${formatDateTime(health.checkedAt)}` : health.message
              }
              status={backendBadge.status}
              statusLabel={backendBadge.label}
              action={
                <button
                  type="button"
                  onClick={health.refresh}
                  aria-label="Check backend again"
                  title="Check again"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white"
                >
                  <RefreshCw size={15} className={health.status === 'loading' ? 'animate-spin' : ''} aria-hidden="true" />
                </button>
              }
            />
            <IntegrationRow
              icon={FolderGit2}
              name="GitHub"
              description={githubInfo.text}
              status={githubInfo.status}
              statusLabel={githubInfo.label}
              action={
                <button
                  type="button"
                  onClick={github.refresh}
                  aria-label="Check GitHub again"
                  title="Check again"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-navy-700 hover:text-white"
                >
                  <RefreshCw size={15} className={github.loading ? 'animate-spin' : ''} aria-hidden="true" />
                </button>
              }
            />
            <IntegrationRow
              icon={Bot}
              name="Google Gemini"
              description={
                <>
                  {geminiInfo.text}
                  {gemini.test.message && (
                    <span role="status" className={`mt-1 block ${gemini.test.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {gemini.test.message}
                    </span>
                  )}
                </>
              }
              status={geminiInfo.status}
              statusLabel={geminiInfo.label}
              action={
                gemini.data?.configured && (
                  <Button variant="secondary" size="sm" onClick={gemini.runTest} disabled={gemini.test.running}>
                    {gemini.test.running ? 'Testing...' : 'Test connection'}
                  </Button>
                )
              }
            />
            <IntegrationRow
              icon={TestTubeDiagonal}
              name="Playwright"
              description="Browser test execution."
              status="not-connected"
              statusLabel="Not configured"
            />
          </ul>
        </Card>
      </div>
    </div>
  );
}
