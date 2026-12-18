import { describe, expect, it } from 'vitest';
import {
  checkBookingConflict,
  classifyBookings,
  computeAvailableSlots,
  getEffectiveDayWindows,
} from '../engine';
import { createStarterWorkspace } from '../starterData';
import { formatSlotTime, zonedDateTimeToUtcIso } from '../timezones';
import type { AvailabilitySchedule, Booking, EventType } from '../types';

function makeSchedule(overrides: AvailabilitySchedule['overrides'] = []): AvailabilitySchedule {
  return {
    id: 'sched_test',
    name: 'Test Hours',
    timezone: 'America/New_York',
    isDefault: true,
    weekly: {
      0: { enabled: false, intervals: [] },
      1: {
        enabled: true,
        intervals: [
          { start: '09:00', end: '12:00' },
          { start: '13:00', end: '17:00' },
        ],
      },
      2: { enabled: true, intervals: [{ start: '09:00', end: '12:00' }] },
      3: { enabled: true, intervals: [{ start: '09:00', end: '12:00' }] },
      4: { enabled: true, intervals: [{ start: '09:00', end: '12:00' }] },
      5: { enabled: true, intervals: [{ start: '09:00', end: '12:00' }] },
      6: { enabled: false, intervals: [] },
    },
    overrides,
  };
}

function makeEventType(patch: Partial<EventType> = {}): EventType {
  return {
    id: 'evt_30',
    title: '30 Min Demo',
    slug: '30-min-demo',
    description: 'Demo',
    durationMinutes: 30,
    bufferBeforeMinutes: 5,
    bufferAfterMinutes: 10,
    locationType: 'video',
    locationDetail: 'https://cal.diy/video/demo',
    active: true,
    customQuestions: [],
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    ...patch,
  };
}

function makeBooking(
  startDate: string,
  startHHMM: string,
  durationMinutes: number,
  patch: Partial<Booking> = {},
): Booking {
  const startIso = zonedDateTimeToUtcIso(startDate, startHHMM, 'America/New_York');
  const endIso = new Date(Date.parse(startIso) + durationMinutes * 60_000).toISOString();
  return {
    id: 'bk_1',
    uid: 'bk_1@cal.diy',
    eventTypeId: 'evt_30',
    eventTypeTitle: '30 Min Demo',
    durationMinutes,
    bufferBeforeMinutes: 5,
    bufferAfterMinutes: 10,
    startIso,
    endIso,
    timezone: 'America/New_York',
    locationType: 'video',
    locationDetail: 'https://cal.diy/video/demo',
    attendeeName: 'Alex Guest',
    attendeeEmail: 'guest@example.com',
    status: 'confirmed',
    recurrence: 'none',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    ...patch,
  };
}

describe('Cal.diy scheduling slot engine', () => {
  it('computes non-overlapping slots across multi-shift working hours', () => {
    // 2026-06-15 is a Monday
    const slots = computeAvailableSlots({
      eventType: makeEventType({ bufferBeforeMinutes: 0, bufferAfterMinutes: 0 }),
      schedule: makeSchedule(),
      bookings: [],
      dateStr: '2026-06-15',
      viewerTimezone: 'America/New_York',
      nowIso: '2026-06-14T00:00:00.000Z',
    });

    const times = slots.map((s) => formatSlotTime(s.startIso, 'America/New_York', '24h'));
    expect(times).toContain('09:00');
    expect(times).toContain('11:30');
    expect(times).not.toContain('12:00'); // Lunch gap between shifts
    expect(times).not.toContain('12:30');
    expect(times).toContain('13:00');
    expect(times).toContain('16:30');
    expect(times).toHaveLength(14); // 6 morning + 8 afternoon
  });

  it('enforces before/after buffer conflicts against existing confirmed bookings', () => {
    // Existing booking 10:00–10:30 with 5m before, 10m after => blocks 09:55–10:40
    // Candidate 30m event with 15m step & 10m before / 10m after:
    // - 09:30–10:00 conflicts because candidate bufferAfter (10m) encroaches on 10:00!
    // - 09:15–09:45 is clear (09:45 + 10m = 09:55 <= 10:00).
    // - 10:30–11:00 conflicts because existing bufferAfter (10m) extends to 10:40.
    // - 10:45–11:15 is clear (10:30 + max(10,10) = 10:40 <= 10:45).
    const existing = makeBooking('2026-06-16', '10:00', 30, {
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
    });
    const eventType = makeEventType({
      durationMinutes: 30,
      bufferBeforeMinutes: 10,
      bufferAfterMinutes: 10,
    });

    const slots = computeAvailableSlots({
      eventType,
      schedule: makeSchedule(),
      bookings: [existing],
      dateStr: '2026-06-16', // Tuesday 09:00–12:00
      viewerTimezone: 'America/New_York',
      nowIso: '2026-06-15T00:00:00.000Z',
      stepMinutes: 15,
    });

    const times = slots.map((s) => formatSlotTime(s.startIso, 'America/New_York', '24h'));
    expect(times).toContain('09:00');
    expect(times).toContain('09:15');
    expect(times).not.toContain('09:30');
    expect(times).not.toContain('09:45');
    expect(times).not.toContain('10:00');
    expect(times).not.toContain('10:15');
    expect(times).not.toContain('10:30');
    expect(times).toContain('10:45');
    expect(times).toContain('11:00');
  });

  it('ignores cancelled bookings and respects excludeBookingId during rescheduling', () => {
    const cancelled = makeBooking('2026-06-16', '10:00', 30, {
      id: 'bk_cancelled',
      status: 'cancelled',
    });
    const active = makeBooking('2026-06-16', '10:00', 30, {
      id: 'bk_active',
      status: 'confirmed',
    });

    const startIso = zonedDateTimeToUtcIso('2026-06-16', '10:00', 'America/New_York');
    const endIso = zonedDateTimeToUtcIso('2026-06-16', '10:30', 'America/New_York');

    expect(
      checkBookingConflict({ startIso, endIso, bookings: [cancelled] }).hasConflict,
    ).toBe(false);
    expect(
      checkBookingConflict({ startIso, endIso, bookings: [active] }).hasConflict,
    ).toBe(true);
    expect(
      checkBookingConflict({
        startIso,
        endIso,
        bookings: [active],
        excludeBookingId: 'bk_active',
      }).hasConflict,
    ).toBe(false);
  });

  it('honors Date Overrides for blocked holidays and custom hours', () => {
    const schedule = makeSchedule([
      {
        id: 'ovr_block',
        date: '2026-06-16',
        unavailable: true,
        intervals: [],
        label: 'Company Holiday',
      },
      {
        id: 'ovr_custom',
        date: '2026-06-17',
        unavailable: false,
        intervals: [{ start: '14:00', end: '15:30' }],
        label: 'Afternoon Only',
      },
    ]);

    expect(getEffectiveDayWindows(schedule, '2026-06-16')).toEqual([]);
    const blockedSlots = computeAvailableSlots({
      eventType: makeEventType(),
      schedule,
      bookings: [],
      dateStr: '2026-06-16',
      nowIso: '2026-06-15T00:00:00.000Z',
    });
    expect(blockedSlots).toHaveLength(0);

    const customSlots = computeAvailableSlots({
      eventType: makeEventType({ durationMinutes: 30 }),
      schedule,
      bookings: [],
      dateStr: '2026-06-17',
      viewerTimezone: 'America/New_York',
      nowIso: '2026-06-15T00:00:00.000Z',
    });
    const times = customSlots.map((s) => formatSlotTime(s.startIso, 'America/New_York', '24h'));
    expect(times).toEqual(['14:00', '14:30', '15:00']);
  });

  it('converts available slots live across IANA timezones (America/New_York -> Europe/London)', () => {
    // June 16, 2026: New York is EDT (UTC-4), London is BST (UTC+1) => +5h difference.
    // Host 09:00–12:00 EDT == 14:00–17:00 BST in London.
    const slots = computeAvailableSlots({
      eventType: makeEventType({ durationMinutes: 60 }),
      schedule: makeSchedule(),
      bookings: [],
      dateStr: '2026-06-16',
      viewerTimezone: 'Europe/London',
      nowIso: '2026-06-15T00:00:00.000Z',
      stepMinutes: 60,
    });

    const londonTimes = slots.map((s) => formatSlotTime(s.startIso, 'Europe/London', '24h'));
    expect(londonTimes).toEqual(['14:00', '15:00', '16:00']);
  });

  it('classifies starter workspace bookings into upcoming, recurring, past, and cancelled', () => {
    const fixedNow = '2026-06-15T12:00:00.000Z';
    const ws = createStarterWorkspace(fixedNow);
    const classified = classifyBookings(ws.bookings, fixedNow);

    expect(classified.upcoming.length).toBeGreaterThanOrEqual(4);
    expect(classified.recurring.length).toBeGreaterThanOrEqual(2);
    expect(classified.past.length).toBeGreaterThanOrEqual(1);
    expect(classified.cancelled.length).toBeGreaterThanOrEqual(1);
    expect(classified.upcoming.every((b) => b.status === 'confirmed')).toBe(true);
    expect(classified.cancelled.every((b) => b.status === 'cancelled')).toBe(true);
  });
});
