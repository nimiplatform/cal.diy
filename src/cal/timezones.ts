import type { DayOfWeek } from './types';

export interface IanaTimezoneOption {
  readonly id: string;
  readonly label: string;
  readonly region: string;
}

export const IANA_TIMEZONES: readonly IanaTimezoneOption[] = [
  { id: 'America/Los_Angeles', label: 'Pacific Time — Los Angeles', region: 'Americas' },
  { id: 'America/Denver', label: 'Mountain Time — Denver', region: 'Americas' },
  { id: 'America/Chicago', label: 'Central Time — Chicago', region: 'Americas' },
  { id: 'America/New_York', label: 'Eastern Time — New York', region: 'Americas' },
  { id: 'America/Toronto', label: 'Eastern Time — Toronto', region: 'Americas' },
  { id: 'America/Sao_Paulo', label: 'Brasilia Time — São Paulo', region: 'Americas' },
  { id: 'UTC', label: 'UTC — Coordinated Universal Time', region: 'UTC' },
  { id: 'Europe/London', label: 'GMT / BST — London', region: 'Europe' },
  { id: 'Europe/Paris', label: 'CET / CEST — Paris', region: 'Europe' },
  { id: 'Europe/Berlin', label: 'CET / CEST — Berlin', region: 'Europe' },
  { id: 'Europe/Zurich', label: 'CET / CEST — Zurich', region: 'Europe' },
  { id: 'Asia/Dubai', label: 'GST — Dubai', region: 'Asia' },
  { id: 'Asia/Kolkata', label: 'IST — Mumbai / Bengaluru', region: 'Asia' },
  { id: 'Asia/Singapore', label: 'SGT — Singapore', region: 'Asia' },
  { id: 'Asia/Shanghai', label: 'CST — Shanghai / Beijing', region: 'Asia' },
  { id: 'Asia/Tokyo', label: 'JST — Tokyo', region: 'Asia' },
  { id: 'Asia/Seoul', label: 'KST — Seoul', region: 'Asia' },
  { id: 'Australia/Sydney', label: 'AEST / AEDT — Sydney', region: 'Pacific' },
  { id: 'Pacific/Auckland', label: 'NZST / NZDT — Auckland', region: 'Pacific' },
];

const ABBR_TO_IANA: Readonly<Record<string, string>> = {
  EST: 'America/New_York',
  EDT: 'America/New_York',
  ET: 'America/New_York',
  CST: 'America/Chicago',
  CDT: 'America/Chicago',
  CT: 'America/Chicago',
  MST: 'America/Denver',
  MDT: 'America/Denver',
  MT: 'America/Denver',
  PST: 'America/Los_Angeles',
  PDT: 'America/Los_Angeles',
  PT: 'America/Los_Angeles',
  GMT: 'Europe/London',
  BST: 'Europe/London',
  UTC: 'UTC',
  CET: 'Europe/Berlin',
  CEST: 'Europe/Berlin',
  IST: 'Asia/Kolkata',
  SGT: 'Asia/Singapore',
  JST: 'Asia/Tokyo',
  KST: 'Asia/Seoul',
  AEST: 'Australia/Sydney',
  AEDT: 'Australia/Sydney',
};

export function isValidIanaTimezone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimezoneInput(
  raw: string | undefined | null,
  fallback = 'America/New_York',
): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const upper = trimmed.toUpperCase();
  if (ABBR_TO_IANA[upper]) return ABBR_TO_IANA[upper];
  if (isValidIanaTimezone(trimmed)) return trimmed;
  return fallback;
}

export function detectBrowserTimezone(fallback = 'America/New_York'): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (resolved && isValidIanaTimezone(resolved)) {
      return resolved;
    }
  } catch {
    // Fall back safely in constrained environments
  }
  return fallback;
}

function getZonedDateParts(utcDate: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(utcDate);
  const lookup = (type: Intl.DateTimeFormatPartTypes): number => {
    const val = parts.find((p) => p.type === type)?.value ?? '0';
    return Number.parseInt(val, 10);
  };
  const hour = lookup('hour');
  return {
    year: lookup('year'),
    month: lookup('month'),
    day: lookup('day'),
    hour: hour === 24 ? 0 : hour,
    minute: lookup('minute'),
    second: lookup('second'),
  };
}

/**
 * Returns the offset in minutes such that `localTime = utcTime + offsetMinutes`.
 * For example, America/New_York in winter (UTC-5) returns `-300`; Asia/Tokyo (UTC+9) returns `+540`.
 */
export function getTimeZoneOffsetMinutes(utcDate: Date, timeZone: string): number {
  const tz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';
  const zoned = getZonedDateParts(utcDate, tz);
  const asUtcMs = Date.UTC(
    zoned.year,
    zoned.month - 1,
    zoned.day,
    zoned.hour,
    zoned.minute,
    zoned.second,
  );
  // Strip sub-second jitter from utcDate before diffing
  const utcRoundedMs = Math.floor(utcDate.getTime() / 1000) * 1000;
  return Math.round((asUtcMs - utcRoundedMs) / 60_000);
}

export function formatTimezoneOffsetLabel(timeZone: string, atDate: Date = new Date()): string {
  const offset = getTimeZoneOffsetMinutes(atDate, timeZone);
  const sign = offset >= 0 ? '+' : '-';
  const abs = Math.abs(offset);
  const hours = String(Math.floor(abs / 60)).padStart(2, '0');
  const mins = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hours}:${mins}`;
}

/**
 * Converts a wall-clock date ("YYYY-MM-DD") and time ("HH:MM") in an IANA timezone
 * into its exact UTC ISO-8601 timestamp using two-pass DST refinement.
 */
export function zonedDateTimeToUtcIso(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): string {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) {
    throw new Error(`Invalid date/time: ${dateStr} ${timeStr}`);
  }
  const year = Number.parseInt(dateMatch[1], 10);
  const month = Number.parseInt(dateMatch[2], 10);
  const day = Number.parseInt(dateMatch[3], 10);
  const hour = Number.parseInt(timeMatch[1], 10);
  const minute = Number.parseInt(timeMatch[2], 10);
  const tz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';

  const wallAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const firstOffset = getTimeZoneOffsetMinutes(new Date(wallAsUtcMs), tz);
  let candidateMs = wallAsUtcMs - firstOffset * 60_000;
  const refinedOffset = getTimeZoneOffsetMinutes(new Date(candidateMs), tz);
  if (refinedOffset !== firstOffset) {
    candidateMs = wallAsUtcMs - refinedOffset * 60_000;
  }
  return new Date(candidateMs).toISOString();
}

export function getZonedDateKey(isoString: string, timeZone: string): string {
  const tz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';
  const parts = getZonedDateParts(new Date(isoString), tz);
  return `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

export function getZonedTimeHHMM(isoString: string, timeZone: string): string {
  const tz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';
  const parts = getZonedDateParts(new Date(isoString), tz);
  return `${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}`;
}

export function getDayOfWeekForDateStr(dateStr: string): DayOfWeek {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return 1;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay() as DayOfWeek;
}

export function addDaysToDateStr(dateStr: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!match) return dateStr;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const d = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
  return `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function formatSlotTime(
  isoString: string,
  timeZone: string,
  timeFormat: '12h' | '24h' = '12h',
): string {
  const tz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: timeFormat === '24h' ? '2-digit' : 'numeric',
    minute: '2-digit',
    hour12: timeFormat === '12h',
    ...(timeFormat === '24h' ? { hourCycle: 'h23' as const } : {}),
  }).format(new Date(isoString));
}

export function formatBookingDateRange(
  startIso: string,
  endIso: string,
  timeZone: string,
  timeFormat: '12h' | '24h' = '12h',
): { readonly dateLabel: string; readonly timeRange: string; readonly tzShort: string } {
  const tz = isValidIanaTimezone(timeZone) ? timeZone : 'UTC';
  const start = new Date(startIso);
  const dateLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(start);

  const startTime = formatSlotTime(startIso, tz, timeFormat);
  const endTime = formatSlotTime(endIso, tz, timeFormat);

  let tzShort = tz;
  try {
    const tzParts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(start);
    tzShort = tzParts.find((p) => p.type === 'timeZoneName')?.value ?? tz;
  } catch {
    tzShort = tz;
  }

  return {
    dateLabel,
    timeRange: `${startTime} – ${endTime}`,
    tzShort,
  };
}
