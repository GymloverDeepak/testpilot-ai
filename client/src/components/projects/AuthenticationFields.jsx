import { useState } from 'react';
import { ChevronDown, KeyRound, ShieldCheck } from 'lucide-react';

import FormField, { inputClasses } from '../ui/FormField.jsx';

const ADVANCED_FIELDS = [
  {
    name: 'usernameSelector',
    label: 'Username input selector',
    placeholder: '#email',
    hint: 'CSS or Playwright selector. Detected automatically when empty.',
  },
  {
    name: 'passwordSelector',
    label: 'Password input selector',
    placeholder: 'input[name="password"]',
    hint: 'Detected automatically when empty.',
  },
  {
    name: 'submitSelector',
    label: 'Login button selector',
    placeholder: 'button[type="submit"]',
    hint: 'Detected automatically when empty (Enter is pressed if no button is found).',
  },
  {
    name: 'successCheck',
    label: 'Successful login verification (URL or selector)',
    placeholder: '/dashboard or #welcome-message',
    hint: 'A URL/path reached after signing in, or an element shown only when signed in. When empty, success means the login form is gone.',
  },
];

/**
 * "Enable Authentication Setup" toggle plus the login fields. Disabled by default; the
 * fields are hidden (and nothing is sent) while it is off.
 *
 * @param {object} props
 * @param {typeof import('../../utils/validation.js').EMPTY_AUTH} props.value
 * @param {(next: object) => void} props.onChange
 * @param {Record<string, string>} props.errors
 * @param {boolean} [props.disabled]
 * @param {{ username: string } | null} [props.saved] existing settings: blank user ID / password keep them
 * @param {string} [props.idPrefix]
 */
export default function AuthenticationFields({ value, onChange, errors = {}, disabled = false, saved = null, idPrefix = 'auth' }) {
  const hasAdvanced = ADVANCED_FIELDS.some((f) => value[f.name]);
  const [advancedOpen, setAdvancedOpen] = useState(hasAdvanced);
  const showAdvanced = advancedOpen || ADVANCED_FIELDS.some((f) => errors[f.name]);

  const set = (name) => (event) => onChange({ ...value, [name]: event.target.value });
  const id = (name) => `${idPrefix}-${name}`;
  const described = (name) => (errors[name] ? `${id(name)}-error` : `${id(name)}-hint`);

  return (
    <div className="space-y-4">
      <label
        htmlFor={id('enabled')}
        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${
          value.enabled ? 'border-primary-400/40 bg-primary-500/5' : 'border-navy-700 hover:border-navy-600'
        }`}
      >
        <input
          id={id('enabled')}
          type="checkbox"
          role="switch"
          className="mt-0.5 h-4 w-4 accent-primary-500"
          checked={value.enabled}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, enabled: event.target.checked })}
          data-testid="auth-enabled"
        />
        <span>
          <span className="block text-sm font-medium text-slate-100">Enable Authentication Setup</span>
          <span className="mt-0.5 block text-xs text-slate-400">
            {value.enabled
              ? 'Approved test cases run after signing in with these credentials; the signed-in session is reused during a run.'
              : 'Off: TestPilot opens the application URL directly, without signing in (public website testing).'}
          </span>
        </span>
      </label>

      {value.enabled && (
        <div className="space-y-5 rounded-xl border border-navy-700/70 p-4 sm:p-5" data-testid="auth-fields">
          <FormField id={id('loginUrl')} label="Login URL" required error={errors.loginUrl} hint="The page that shows the sign-in form (e.g. …/index.htm), on the same site as the application URL — not a protected page and not the address the form submits to (e.g. …/login.htm).">
            <input
              id={id('loginUrl')}
              type="url"
              inputMode="url"
              value={value.loginUrl}
              onChange={set('loginUrl')}
              disabled={disabled}
              placeholder="https://staging.your-app.com/login"
              autoComplete="off"
              aria-invalid={Boolean(errors.loginUrl)}
              aria-describedby={described('loginUrl')}
              className={inputClasses(errors.loginUrl, 'h-11')}
            />
          </FormField>

          <div className="grid gap-5 md:grid-cols-2">
            <FormField
              id={id('username')}
              label="User ID / Username / Email"
              required={!saved}
              error={errors.username}
              hint={saved ? `Saved: ${saved.username || 'hidden'}. Leave blank to keep it.` : 'Use a dedicated test account, not a personal one.'}
            >
              <input
                id={id('username')}
                type="text"
                value={value.username}
                onChange={set('username')}
                disabled={disabled}
                placeholder={saved ? 'Leave blank to keep the saved user ID' : 'test.user@example.com'}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={Boolean(errors.username)}
                aria-describedby={described('username')}
                className={inputClasses(errors.username, 'h-11')}
              />
            </FormField>
            <FormField
              id={id('password')}
              label="Password"
              required={!saved}
              error={errors.password}
              hint={saved ? 'A password is saved (encrypted). Leave blank to keep it.' : 'Stored encrypted. Never shown again, sent to Gemini or written to logs.'}
            >
              <input
                id={id('password')}
                type="password"
                value={value.password}
                onChange={set('password')}
                disabled={disabled}
                placeholder={saved ? '••••••••  (saved)' : ''}
                autoComplete="new-password"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={described('password')}
                className={inputClasses(errors.password, 'h-11')}
              />
            </FormField>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setAdvancedOpen((open) => !open)}
              aria-expanded={showAdvanced}
              className="flex items-center gap-1.5 text-sm font-medium text-primary-300 hover:text-primary-200"
            >
              <ChevronDown size={15} className={`transition-transform ${showAdvanced ? 'rotate-180' : ''}`} aria-hidden="true" />
              Advanced settings <span className="text-xs font-normal text-slate-500">(optional)</span>
            </button>
            {showAdvanced && (
              <div className="mt-4 grid gap-5 md:grid-cols-2">
                {ADVANCED_FIELDS.map((field) => (
                  <FormField key={field.name} id={id(field.name)} label={field.label} optional error={errors[field.name]} hint={field.hint}>
                    <input
                      id={id(field.name)}
                      type="text"
                      value={value[field.name]}
                      onChange={set(field.name)}
                      disabled={disabled}
                      placeholder={field.placeholder}
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={Boolean(errors[field.name])}
                      aria-describedby={described(field.name)}
                      className={inputClasses(errors[field.name], 'h-11 font-mono text-xs')}
                    />
                  </FormField>
                ))}
              </div>
            )}
          </div>

          <p className="flex items-start gap-2 text-xs text-slate-400">
            <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-300" aria-hidden="true" />
            Credentials are encrypted on the server, kept only for this project, masked in screenshots and never returned to the
            browser.
          </p>
        </div>
      )}
      {!value.enabled && (
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <KeyRound size={13} aria-hidden="true" /> Turn this on only if the pages to test are behind a sign-in.
        </p>
      )}
    </div>
  );
}
