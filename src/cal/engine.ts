import {
  addDaysToDateStr,
  getDayOfWeekForDateStr,
  getZonedDateKey,
  zonedDateTimeToUtcIso,
} from './timezones';
import type {
  AvailabilitySchedule,
  Booking,
  EventType,
  TimeInterval,
} from './types';

export interface AvailableSlot {
  readonly startIso: string;
  readonly endIso: string;
  readonly dateKey: string;
}

export interface BookingConflictResult {
  readonly hasConflict: boolean;
  readonly conflictingBooking: Booking | null;
}

export interface ClassifiedBookings {
  readonly upcoming: readonly Booking[];
  readonly recurring: readonly Booking[];
  readonly past: readonly Booking[];
  readonly cancelled: readonly Booking[];
}

export function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36).slice(-5);
  return `${prefix}_${ts}${rand}`;
}

export function slugifyTitle(title: string): string {
  const cleaned = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'event';
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return -1;
  const h = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Normalizes and sorts valid non-empty time intervals for a day.
 */
export function normalizeIntervals(intervals: readonly TimeInterval[]): readonly TimeInterval[] {
  return [...intervals]
    .filter((iv) => {
      const s = parseTimeToMinutes(iv.start);
      const e = parseTimeToMinutes(iv.end);
      return s >= 0 && e > s;
    })
    .sort((a, b) => parseTimeToMinutes(a.start) - parseTimeToMinutes(b.start));
}

/**
 * Resolves the effective working windows for a calendar date in the schedule's timezone.
 * Explicit Date Overrides take precedence over the weekly grid.
 */
export function getEffectiveDayWindows(
  schedule: AvailabilitySchedule,
  hostDateStr: string,
): readonly TimeInterval[] {
  const override = schedule.overrides.find((ov) => ov.date === hostDateStr);
  if (override) {
    if (override.unavailable) return [];
    return normalizeIntervals(override.intervals);
  }
  const dow = getDayOfWeekForDateStr(hostDateStr);
  const day = schedule.weekly[dow];
  if (!day || !day.enabled) return [];
  return normalizeIntervals(day.intervals);
}

/**
 * Checks whether a candidate booking window (including its before/after buffers)
 * conflicts with any existing confirmed booking (and that booking's before/after buffers).
 */
export function checkBookingConflict(params: {
  readonly startIso: string;
  readonly endIso: string;
  readonly bufferBeforeMinutes?: number;
  readonly bufferAfterMinutes?: number;
  readonly bookings: readonly Booking[];
  readonly excludeBookingId?: string;
}): BookingConflictResult {
  const candStart = Date.parse(params.startIso);
  const candEnd = Date.parse(params.endIso);
  if (!Number.isFinite(candStart) || !Number.isFinite(candEnd) || candEnd <= candStart) {
    return { hasConflict: false, conflictingBooking: null };
  }

  const candBeforeMs = Math.max(0, params.bufferBeforeMinutes ?? 0) * 60_000;
  const candAfterMs = Math.max(0, params.bufferAfterMinutes ?? 0) * 60_000;

  for (const existing of params.bookings) {
    if (existing.status !== 'confirmed') continue;
    if (params.excludeBookingId && existing.id === params.excludeBookingId) continue;

    const existStart = Date.parse(existing.startIso);
    const existEnd = Date.parse(existing.endIso);
    if (!Number.isFinite(existStart) || !Number.isFinite(existEnd)) continue;

    const existBeforeMs = Math.max(0, existing.bufferBeforeMinutes) * 60_000;
    const existAfterMs = Math.max(0, existing.bufferAfterMinutes) * 60_000;

    // Candidate cannot encroach on existing + existing buffers,
    // and existing cannot encroach on candidate + candidate buffers.
    const requiredGapBeforeExisting = Math.max(existBeforeMs, candAfterMs);
    const requiredGapAfterExisting = Math.max(existAfterMs, candBeforeMs);

    if (
      candStart < existEnd + requiredGapAfterExisting &&
      candEnd > existStart - requiredGapBeforeExisting
    ) {
      return { hasConflict: true, conflictingBooking: existing };
    }
  }

  return { hasConflict: false, conflictingBooking: null };
}

/**
 * Computes real non-overlapping available slots for `dateStr` (YYYY-MM-DD in `viewerTimezone`),
 * honoring host weekly availability, date overrides, timezone conversion, existing confirmed bookings,
 * and before/after buffers.
 */
export function computeAvailableSlots(params: {
  readonly eventType: EventType;
  readonly schedule: AvailabilitySchedule;
  readonly bookings: readonly Booking[];
  readonly dateStr: string;
  readonly viewerTimezone?: string;
  readonly nowIso?: string;
  readonly excludeBookingId?: string;
  readonly stepMinutes?: number;
}): readonly AvailableSlot[] {
  const { eventType, schedule, bookings, dateStr } = params;
  if (!eventType.active || eventType.durationMinutes <= 0) return [];

  const viewerTz = params.viewerTimezone ?? schedule.timezone;
  const nowMs = Date.parse(params.nowIso ?? new Date().toISOString());
  const durationMs = eventType.durationMinutes * 60_000;
  const stepMin =
    params.stepMinutes ??
    (eventType.durationMinutes % 30 === 0
      ? 30
      : eventType.durationMinutes % 15 === 0
        ? 15
        : Math.min(30, eventType.durationMinutes));
  const stepMs = Math.max(5, stepMin) * 60_000;

  // Check host dates spanning yesterday/today/tomorrow to capture cross-timezone overlaps cleanly.
  const hostDatesToInspect =
    viewerTz === schedule.timezone
      ? [dateStr]
      : [addDaysToDateStr(dateStr, -1), dateStr, addDaysToDateStr(dateStr, 1)];

  const seenStartMs = new Set<number>();
  const slots: AvailableSlot[] = [];

  for (const hostDate of hostDatesToInspect) {
    const windows = getEffectiveDayWindows(schedule, hostDate);
    for (const window of windows) {
      const windowStartIso = zonedDateTimeToUtcIso(hostDate, window.start, schedule.timezone);
      const windowEndIso = zonedDateTimeToUtcIso(hostDate, window.end, schedule.timezone);
      const windowStartMs = Date.parse(windowStartIso);
      const windowEndMs = Date.parse(windowEndIso);

      for (
        let slotStartMs = windowStartMs;
        slotStartMs + durationMs <= windowEndMs;
        slotStartMs += stepMs
      ) {
        if (seenStartMs.has(slotStartMs)) continue;
        if (Number.isFinite(nowMs) && slotStartMs < nowMs) continue;

        const startIso = new Date(slotStartMs).toISOString();
        const viewerDateKey = getZonedDateKey(startIso, viewerTz);
        if (viewerDateKey !== dateStr) continue;

        const endIso = new Date(slotStartMs + durationMs).toISOString();
        const conflict = checkBookingConflict({
          startIso,
          endIso,
          bufferBeforeMinutes: eventType.bufferBeforeMinutes,
          bufferAfterMinutes: eventType.bufferAfterMinutes,
          bookings,
          excludeBookingId: params.excludeBookingId,
        });

        if (!conflict.hasConflict) {
          seenStartMs.add(slotStartMs);
          slots.push({
            startIso,
            endIso,
            dateKey: viewerDateKey,
          });
        }
      }
    }
  }

  slots.sort((a, b) => Date.parse(a.startIso) - Date.parse(b.startIso));
  return slots;
}

/**
 * Returns the set of YYYY-MM-DD dates in the given month (monthIndex 0-11)
 * that have at least one available slot in `viewerTimezone`.
 */
export function getMonthAvailableDates(params: {
  readonly year: number;
  readonly monthIndex: number;
  readonly eventType: EventType;
  readonly schedule: AvailabilitySchedule;
  readonly bookings: readonly Booking[];
  readonly viewerTimezone: string;
  readonly nowIso?: string;
  readonly excludeBookingId?: string;
}): ReadonlySet<string> {
  const daysInMonth = new Date(Date.UTC(params.year, params.monthIndex + 1, 0)).getUTCDate();
  const available = new Set<string>();
  const mm = String(params.monthIndex + 1).padStart(2, '0');

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${String(params.year).padStart(4, '0')}-${mm}-${String(day).padStart(2, '0')}`;
    const slots = computeAvailableSlots({
      eventType: params.eventType,
      schedule: params.schedule,
      bookings: params.bookings,
      dateStr,
      viewerTimezone: params.viewerTimezone,
      nowIso: params.nowIso,
      excludeBookingId: params.excludeBookingId,
    });
    if (slots.length > 0) {
      available.add(dateStr);
    }
  }

  return available;
}

export function classifyBookings(
  bookings: readonly Booking[],
  nowIso: string = new Date().toISOString(),
): ClassifiedBookings {
  const nowMs = Date.parse(nowIso);
  const upcoming: Booking[] = [];
  const recurring: Booking[] = [];
  const past: Booking[] = [];
  const cancelled: Booking[] = [];

  for (const booking of bookings) {
    if (booking.status === 'cancelled') {
      cancelled.push(booking);
      continue;
    }
    const endMs = Date.parse(booking.endIso);
    if (booking.recurrence !== 'none') {
      recurring.push(booking);
    }
    if (endMs >= nowMs) {
      upcoming.push(booking);
    } else {
      past.push(booking);
    }
  }

  upcoming.sort((a, b) => Date.parse(a.startIso) - Date.parse(b.startIso));
  recurring.sort((a, b) => Date.parse(a.startIso) - Date.parse(b.startIso));
  past.sort((a, b) => Date.parse(b.startIso) - Date.parse(a.startIso));
  cancelled.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  return { upcoming, recurring, past, cancelled };
}

export function computeWeeklyAvailableHours(schedule: AvailabilitySchedule): number {
  let totalMinutes = 0;
  for (const dayKey of Object.keys(schedule.weekly)) {
    const day = schedule.weekly[Number(dayKey) as keyof AvailabilitySchedule['weekly']];
    if (!day.enabled) continue;
    for (const iv of normalizeIntervals(day.intervals)) {
      totalMinutes += parseTimeToMinutes(iv.end) - parseTimeToMinutes(iv.start);
    }
  }
  return Math.round((totalMinutes / 60) * 10) / 10;
}
