import { useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, Link2, ShieldCheck, AlertTriangle } from 'lucide-react';
import type { CalConnectionInfo, CalConnectionTestResult, CalReconnectHint } from '../cal/types';
import { CalLogoMark } from './CalLogo';

interface ConnectCalViewProps {
  readonly reconnectHint: CalReconnectHint | null;
  readonly onConnected: (connection: CalConnectionInfo) => void;
}

export function ConnectCalView({ reconnectHint, onConnected }: ConnectCalViewProps) {
  const [serverUrl, setServerUrl] = useState(reconnectHint?.serverUrl ?? 'https://api.cal.com');
  const [apiKey, setApiKey] = useState('');
  const [label, setLabel] = useState(reconnectHint?.label ?? '');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<CalConnectionTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const host = window.caldiyNimiHost;

  const handleTest = async () => {
    if (!host) {
      setError('Native Electron host bridge is unavailable.');
      return;
    }
    setError(null);
    setTestResult(null);
    setTesting(true);
    try {
      const res = await host.testConnection({ serverUrl: serverUrl.trim(), apiKey: apiKey.trim() });
      setTestResult(res);
      if (!res.ok) setError(res.error ?? 'Connection test failed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setTesting(false);
    }
  };

  const handleConnect = async (event: FormEvent) => {
    event.preventDefault();
    if (!host) {
      setError('Native Electron host bridge is unavailable.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const verified = await host.testConnection({ serverUrl: serverUrl.trim(), apiKey: apiKey.trim() });
      setTestResult(verified);
      if (!verified.ok) {
        setError(verified.error ?? 'Unable to verify Cal.diy API v2 credentials.');
        return;
      }
      const saved = await host.saveConnection({
        serverUrl: verified.serverUrl ?? serverUrl.trim(),
        apiKey: apiKey.trim(),
        label: label.trim() || verified.profile?.name || undefined,
      });
      setApiKey('');
      onConnected(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save connection.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-full flex items-center justify-center p-6">
      <div className="w-full max-w-xl cal-card p-6 space-y-5 shadow-sm">
        <div className="flex items-center gap-3">
          <CalLogoMark className="h-10 w-10 shrink-0" />
          <div>
            <h1 className="text-xl font-semibold text-[var(--cal-text-emphasis)]">
              Connect to Cal.com or Self-Hosted Cal.diy
            </h1>
            <p className="text-sm text-[var(--cal-text-subtle)]">
              Honest native API v2 companion — no simulated bookings are shown until connected.
            </p>
          </div>
        </div>

        {reconnectHint && (
          <div className="rounded-lg border border-[var(--cal-warn-border)] bg-[var(--cal-warn-bg)] px-3.5 py-2.5 text-sm text-[var(--cal-warn-text)] flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Re-enter your Cal.diy API key for <strong>{reconnectHint.serverUrl}</strong> (
              {reconnectHint.reason}).
            </span>
          </div>
        )}

        <form onSubmit={handleConnect} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="cal-server-url" className="text-sm font-medium flex items-center gap-1.5">
              <Link2 className="h-4 w-4 text-[var(--cal-text-subtle)]" />
              API v2 Server URL
            </label>
            <input
              id="cal-server-url"
              type="url"
              required
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="https://api.cal.com or http://localhost:5555"
              className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-sm"
            />
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setServerUrl('https://api.cal.com')}
                className="text-xs px-2.5 py-1 rounded border border-[var(--cal-border-subtle)] hover:bg-[var(--cal-bg-subtle)]"
              >
                Cal.com Cloud (api.cal.com)
              </button>
              <button
                type="button"
                onClick={() => setServerUrl('http://127.0.0.1:5555')}
                className="text-xs px-2.5 py-1 rounded border border-[var(--cal-border-subtle)] hover:bg-[var(--cal-bg-subtle)]"
              >
                Local Self-Hosted (:5555)
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cal-api-key" className="text-sm font-medium flex items-center gap-1.5">
              <KeyRound className="h-4 w-4 text-[var(--cal-text-subtle)]" />
              API Key (<code>cal_live_...</code>)
            </label>
            <input
              id="cal-api-key"
              type="password"
              required
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Paste your Cal.com / Cal.diy API v2 key"
              className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-sm"
            />
            <p className="text-xs text-[var(--cal-text-subtle)]">
              Create a key in Cal.com / Cal.diy under Settings → Developer → API keys. Stored encrypted via
              OS <code>safeStorage</code> inside the Electron main process.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cal-label" className="text-sm font-medium">
              Workspace Label (optional)
            </label>
            <input
              id="cal-label"
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Work Cal.diy"
              className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-sm"
            />
          </div>

          {testResult?.ok && testResult.profile && (
            <div className="rounded-lg border border-[var(--cal-success-border)] bg-[var(--cal-success-bg)] px-3.5 py-2.5 text-sm text-[var(--cal-success-text)] flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                Verified <code>GET /v2/me</code>: <strong>{testResult.profile.name}</strong> (
                {testResult.profile.email || testResult.profile.username}, {testResult.profile.timeZone})
              </span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-[var(--cal-error-border)] bg-[var(--cal-error-bg)] px-3.5 py-2.5 text-sm text-[var(--cal-error-text)]">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || saving || !serverUrl.trim() || !apiKey.trim()}
              className="px-4 py-2 rounded-lg border border-[var(--cal-border)] text-sm font-medium hover:bg-[var(--cal-bg-subtle)] disabled:opacity-50"
            >
              {testing ? 'Testing /v2/me...' : 'Test Connection'}
            </button>
            <button
              type="submit"
              disabled={saving || testing || !serverUrl.trim() || !apiKey.trim()}
              className="px-4 py-2 rounded-lg bg-[var(--cal-brand)] text-[var(--cal-brand-text)] text-sm font-medium hover:bg-[var(--cal-brand-hover)] disabled:opacity-50"
            >
              {saving ? 'Connecting...' : 'Verify & Connect'}
            </button>
          </div>
        </form>

        <div className="pt-3 border-t border-[var(--cal-border-subtle)] text-xs text-[var(--cal-text-subtle)] flex items-start gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
          <span>
            Your API key is never stored in browser <code>localStorage</code>. All booking mutations
            (create, confirm, decline, reschedule, cancel) require explicit confirmation.
          </span>
        </div>
      </div>
    </div>
  );
}
