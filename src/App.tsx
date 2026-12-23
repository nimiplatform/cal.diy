import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchCalLiveSnapshot } from './cal/api';
import type { CalConnectionInfo, CalLiveSnapshot, CalReconnectHint } from './cal/types';
import { AiSchedulerDrawer } from './components/AiSchedulerDrawer';
import { CalDashboard } from './components/CalDashboard';
import { ConnectCalView } from './components/ConnectCalView';
import { createPassiveNimiLifecycleController, getAccountEpoch } from './nimi/runtime';

export function App() {
  const [connection, setConnection] = useState<CalConnectionInfo | null>(null);
  const [reconnectHint, setReconnectHint] = useState<CalReconnectHint | null>(null);
  const [snapshot, setSnapshot] = useState<CalLiveSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(true);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const loadSnapshot = useCallback(async (conn: CalConnectionInfo) => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const startEpoch = getAccountEpoch();
    setLoading(true);
    setError(null);
    try {
      const next = await fetchCalLiveSnapshot(conn.proxyBaseUrl, { signal: controller.signal });
      if (controller.signal.aborted || startEpoch !== getAccountEpoch()) return;
      setSnapshot(next);
    } catch (err) {
      if (controller.signal.aborted || startEpoch !== getAccountEpoch()) return;
      setError(err instanceof Error ? err.message : 'Failed to load Cal.diy data.');
    } finally {
      if (!controller.signal.aborted && startEpoch === getAccountEpoch()) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const lifecycle = createPassiveNimiLifecycleController({
      onAbortInFlightWork: () => {
        fetchAbortRef.current?.abort();
      },
      onAccountSessionCleared: () => {
        fetchAbortRef.current?.abort();
        setSnapshot(null);
        setConnection(null);
        setAiOpen(false);
        void window.caldiyNimiHost?.disconnect().catch(() => undefined);
      },
    });
    return () => {
      lifecycle.dispose();
      fetchAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const host = window.caldiyNimiHost;
        if (!host) return;
        const [conn, hint] = await Promise.all([host.getConnection(), host.getReconnectHint()]);
        if (!active) return;
        setReconnectHint(hint);
        if (conn) {
          setConnection(conn);
          await loadSnapshot(conn);
        }
      } finally {
        if (active) setBootstrapping(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadSnapshot]);

  const handleConnected = (conn: CalConnectionInfo) => {
    setReconnectHint(null);
    setConnection(conn);
    void loadSnapshot(conn);
  };

  const handleDisconnect = async () => {
    fetchAbortRef.current?.abort();
    setSnapshot(null);
    setConnection(null);
    setAiOpen(false);
    await window.caldiyNimiHost?.disconnect();
  };

  if (bootstrapping) {
    return (
      <div className="min-h-full flex items-center justify-center text-sm text-[var(--cal-text-subtle)]">
        Initializing Cal.diy Companion...
      </div>
    );
  }

  return (
    <>
      {!connection ? (
        <ConnectCalView reconnectHint={reconnectHint} onConnected={handleConnected} />
      ) : (
        <CalDashboard
          connection={connection}
          snapshot={snapshot}
          loading={loading}
          error={error}
          onRefresh={() => loadSnapshot(connection)}
          onDisconnect={handleDisconnect}
          onOpenAi={() => setAiOpen(true)}
        />
      )}

      <AiSchedulerDrawer
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        snapshot={snapshot}
        serverOrigin={connection?.serverOrigin ?? null}
      />
    </>
  );
}

export default App;
