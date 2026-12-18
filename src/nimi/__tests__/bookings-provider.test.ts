import type { NimiAppIntegrationProvider } from '@nimiplatform/sdk/app';
import { describe, expect, it, vi } from 'vitest';
import { createStarterWorkspace } from '../../cal/starterData';
import {
  CAL_DIY_BOOKINGS_INTEGRATION_ID,
  CAL_DIY_BOOKINGS_OPERATIONS,
  CAL_DIY_LIST_EVENT_TYPES_OP,
  CAL_DIY_LIST_UPCOMING_OP,
  dispatchCalDiyBookingsOperation,
  selectEventTypesSnapshot,
  selectUpcomingBookingsSnapshot,
  serveCalDiyBookingsScope,
} from '../bookings-provider';
import { guardNimiIntegrationRuntime, setRequireRuntimeOverride } from '../runtime';

describe('Cal.diy cross-app bookings integration provider', () => {
  it('declares both read operations with retryPolicy="none" and supportsCancel=false', () => {
    expect(CAL_DIY_BOOKINGS_INTEGRATION_ID).toBe('io.github.nimiplatform.cal-diy.bookings.v1');
    expect(CAL_DIY_BOOKINGS_OPERATIONS.map((o) => o.name)).toEqual([
      CAL_DIY_LIST_UPCOMING_OP,
      CAL_DIY_LIST_EVENT_TYPES_OP,
    ]);
    for (const op of CAL_DIY_BOOKINGS_OPERATIONS) {
      expect(op.effect).toBe('read');
      expect(op.retryPolicy).toBe('none');
      expect(op.supportsCancel).toBe(false);
    }
  });

  it('serves bookings.list_upcoming with limit, recurring, and eventType filters', () => {
    const nowIso = '2026-06-15T12:00:00.000Z';
    const ws = createStarterWorkspace(nowIso);

    const allUpcoming = selectUpcomingBookingsSnapshot(ws, {}, nowIso);
    expect(allUpcoming.totalUpcoming).toBe(5);
    expect(allUpcoming.returnedCount).toBe(5);

    const noRecurring = selectUpcomingBookingsSnapshot(
      ws,
      { includeRecurring: false, limit: 2 },
      nowIso,
    );
    expect(noRecurring.returnedCount).toBe(2);
    expect(noRecurring.bookings.every((b) => b.recurrence === 'none')).toBe(true);

    const demoOnly = selectUpcomingBookingsSnapshot(
      ws,
      { eventTypeId: 'evt_product_demo' },
      nowIso,
    );
    expect(demoOnly.bookings.every((b) => b.eventTypeId === 'evt_product_demo')).toBe(true);
  });

  it('serves bookings.list_event_types with activeOnly filtering and live upcoming counts', () => {
    const nowIso = '2026-06-15T12:00:00.000Z';
    const base = createStarterWorkspace(nowIso);
    const ws = {
      ...base,
      eventTypes: base.eventTypes.map((e, i) => (i === 0 ? { ...e, active: false } : e)),
    };

    const all = selectEventTypesSnapshot(ws, { activeOnly: false }, nowIso);
    expect(all.totalEventTypes).toBe(4);
    expect(all.activeCount).toBe(3);

    const activeOnly = selectEventTypesSnapshot(ws, { activeOnly: true }, nowIso);
    expect(activeOnly.eventTypes).toHaveLength(3);
    expect(activeOnly.eventTypes.every((e) => e.active)).toBe(true);
    const demo = activeOnly.eventTypes.find((e) => e.eventTypeId === 'evt_product_demo');
    expect(demo?.upcomingBookingCount).toBeGreaterThanOrEqual(1);
  });

  it('runs registerProvider -> pollProvider -> completeProvider -> unregisterProvider lifecycle cleanly', async () => {
    const nowIso = '2026-06-15T12:00:00.000Z';
    const ws = createStarterWorkspace(nowIso);
    const controller = new AbortController();

    let pollCount = 0;
    const completedCalls: { callId: string; resultJson: string; errorCode: string }[] = [];

    const mockProvider = {
      registerProvider: vi.fn(async () => ({
        targetRef: 'target_cal_1',
        displayName: 'Cal.diy · Bookings & Event Types',
        integrationId: CAL_DIY_BOOKINGS_INTEGRATION_ID,
      })),
      pollProvider: vi.fn(async () => {
        pollCount += 1;
        if (pollCount === 1) {
          return {
            calls: [
              {
                callId: 'call_1',
                targetRef: 'target_cal_1',
                operation: CAL_DIY_LIST_UPCOMING_OP,
                inputJson: JSON.stringify({ limit: 3 }),
              },
              {
                callId: 'call_2',
                targetRef: 'target_cal_1',
                operation: CAL_DIY_LIST_EVENT_TYPES_OP,
                inputJson: JSON.stringify({ activeOnly: true }),
              },
              {
                callId: 'call_3',
                targetRef: 'target_cal_1',
                operation: 'bookings.unknown_op',
                inputJson: '{}',
              },
            ],
            canceledCallIds: [],
          };
        }
        controller.abort();
        return { calls: [], canceledCallIds: [] };
      }),
      completeProvider: vi.fn(async (req: { callId: string; resultJson: string; errorCode: string }) => {
        completedCalls.push(req);
        return {};
      }),
      unregisterProvider: vi.fn(async () => ({})),
    } as unknown as NimiAppIntegrationProvider;

    await serveCalDiyBookingsScope(mockProvider, () => ws, controller.signal, {
      nowIso: () => nowIso,
    });

    expect(mockProvider.registerProvider).toHaveBeenCalledWith(
      expect.objectContaining({ integrationId: CAL_DIY_BOOKINGS_INTEGRATION_ID }),
    );
    expect(completedCalls).toHaveLength(3);
    expect(completedCalls[0].errorCode).toBe('');
    expect(JSON.parse(completedCalls[0].resultJson).returnedCount).toBe(3);
    expect(completedCalls[1].errorCode).toBe('');
    expect(JSON.parse(completedCalls[1].resultJson).eventTypes).toHaveLength(4);
    expect(completedCalls[2].errorCode).toBe('CALDIY_UNSUPPORTED_OPERATION');
    expect(mockProvider.unregisterProvider).toHaveBeenCalledWith({ targetRef: 'target_cal_1' });
  });

  it('rejects malformed JSON inputs cleanly and omits action in integration runtime guards', async () => {
    const ws = createStarterWorkspace('2026-06-15T12:00:00.000Z');
    expect(() =>
      dispatchCalDiyBookingsOperation(() => ws, CAL_DIY_LIST_UPCOMING_OP, '{bad-json'),
    ).toThrow('CALDIY_INVALID_INPUT');

    const spy = vi.fn(async (_opts?: Record<string, unknown>) => ({
      ok: false as const,
      reason: 'disconnected',
      reasonCode: 'NIMI_CONNECTION_REQUIRED',
      prompted: false,
    }));
    setRequireRuntimeOverride(spy as never);
    try {
      await guardNimiIntegrationRuntime({ feature: 'Sync Partner Bookings' });
      expect(spy).toHaveBeenCalledTimes(1);
      const passedOpts = (spy.mock.calls[0]?.[0] ?? {}) as Record<string, unknown>;
      expect(passedOpts.feature).toBe('Sync Partner Bookings');
      expect('action' in passedOpts).toBe(false);
    } finally {
      setRequireRuntimeOverride(null);
    }
  });
});
