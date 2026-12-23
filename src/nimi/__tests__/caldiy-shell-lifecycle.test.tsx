import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NimiAppSessionSnapshot, NimiShellElement } from '@nimiplatform/app-shell';
import { App } from '../../App';
import { generateBookingIcs } from '../../cal/ics';
import {
  advanceAccountEpoch,
  createPassiveNimiLifecycleController,
  getAccountEpoch,
} from '../runtime';
import { streamSchedulerAdvice } from '../scheduler';

function createFakeShell(initial: NimiAppSessionSnapshot): {
  shell: NimiShellElement;
  emit: (next: NimiAppSessionSnapshot) => void;
} {
  const target = new EventTarget();
  let current = initial;
  const shell = {
    get snapshot() {
      return current;
    },
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
  } as unknown as NimiShellElement;

  return {
    shell,
    emit: (next) => {
      current = next;
      target.dispatchEvent(new Event('nimi:state-change'));
    },
  };
}

function makeSnapshot(overrides: Partial<NimiAppSessionSnapshot> = {}): NimiAppSessionSnapshot {
  return {
    identity: { status: 'signed-in', viewKey: 'view-user-a' },
    revoked: false,
    view: {
      viewKey: 'view-user-a',
      scope: { signal: new AbortController().signal } as never,
    },
    ...overrides,
  } as unknown as NimiAppSessionSnapshot;
}

describe('Cal.diy App Shell 0.28.0 lifecycle, ICS export, and honest disconnected startup', () => {
  it('retains state on transient disconnect (view === null) and clears + advances accountEpoch on revocation or account switch', () => {
    const { shell, emit } = createFakeShell(makeSnapshot());
    const onTransientDisconnect = vi.fn();
    const onAccountSessionCleared = vi.fn();
    const onAbortInFlightWork = vi.fn();

    const epochBefore = getAccountEpoch();
    const controller = createPassiveNimiLifecycleController({
      shell,
      onTransientDisconnect,
      onAccountSessionCleared,
      onAbortInFlightWork,
    });

    // Transient disconnect (view === null, revoked === false): MUST NOT clear session or treat as revocation
    emit(makeSnapshot({ view: null, revoked: false }));
    expect(onTransientDisconnect).toHaveBeenCalledTimes(1);
    expect(onAccountSessionCleared).not.toHaveBeenCalled();
    expect(controller.isRevocationLatched()).toBe(false);
    expect(getAccountEpoch()).toBe(epochBefore);

    // Account switch (viewKey changes): MUST advance epoch and clear session
    emit(
      makeSnapshot({
        identity: { status: 'signed-in', viewKey: 'view-user-b' } as never,
        view: { viewKey: 'view-user-b', scope: { signal: new AbortController().signal } as never },
      }),
    );
    expect(onAccountSessionCleared).toHaveBeenCalledWith('account-switch');
    expect(getAccountEpoch()).toBe(epochBefore + 1);

    // Revocation (snapshot.revoked === true): MUST latch revocation, advance epoch, and clear session
    emit(makeSnapshot({ revoked: true, view: null }));
    expect(onAccountSessionCleared).toHaveBeenCalledWith('revoked');
    expect(controller.isRevocationLatched()).toBe(true);
    expect(getAccountEpoch()).toBe(epochBefore + 2);

    controller.dispose();
  });

  it('prevents stale AI Scheduler write-back when accountEpoch advances mid-request', async () => {
    const result = await streamSchedulerAdvice({
      prompt: 'Summarize my schedule',
      snapshot: null,
      requireRuntimeFn: async () => {
        advanceAccountEpoch();
        return {
          ok: true,
          scope: {
            signal: new AbortController().signal,
            client: { ai: { text: { streamTurn: vi.fn() } } },
          },
        } as never;
      },
    });
    expect(result.status).toBe('canceled');
  });

  it('generates RFC 5545 .ics from real Cal.diy booking records', () => {
    const ics = generateBookingIcs(
      {
        uid: 'bk_arch_001',
        title: 'Architecture Review',
        status: 'accepted',
        start: '2026-12-28T15:00:00.000Z',
        end: '2026-12-28T15:45:00.000Z',
        attendees: [{ name: 'Maya Lin', email: 'maya@example.com' }],
      },
      { id: 42, username: 'host', email: 'host@example.org', name: 'Jordan', timeZone: 'UTC', defaultScheduleId: 1 },
      '2026-12-23T00:00:00.000Z',
    );
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('UID:bk_arch_001@cal.diy');
    expect(ics).toContain('DTSTART:20261228T150000Z');
    expect(ics).toContain('SUMMARY:Architecture Review');
  });

  it('starts in an honest disconnected state with zero fake seeded bookings', async () => {
    window.caldiyNimiHost = {
      getConnection: vi.fn().mockResolvedValue(null),
      getReconnectHint: vi.fn().mockResolvedValue(null),
      testConnection: vi.fn(),
      saveConnection: vi.fn(),
      disconnect: vi.fn(),
    };
    render(<App />);
    expect(await screen.findByText(/Connect to Cal\.com or Self-Hosted Cal\.diy/i)).toBeInTheDocument();
    expect(screen.queryByText(/Alex Rivera/i)).not.toBeInTheDocument();
  });
});
