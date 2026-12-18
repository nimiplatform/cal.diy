import { describe, expect, it } from 'vitest';
import { escapeIcsText, foldIcsLine, formatIcsUtcDate, generateBookingIcs } from '../ics';
import { DEFAULT_HOST } from '../starterData';
import type { Booking } from '../types';

const SAMPLE_BOOKING: Booking = {
  id: 'bk_ics_test',
  uid: 'bk_ics_test@cal.diy',
  eventTypeId: 'evt_arch_review',
  eventTypeTitle: '45 Min Architecture Review',
  durationMinutes: 45,
  bufferBeforeMinutes: 10,
  bufferAfterMinutes: 10,
  startIso: '2026-06-18T18:00:00.000Z',
  endIso: '2026-06-18T18:45:00.000Z',
  timezone: 'America/New_York',
  locationType: 'video',
  locationDetail: 'https://cal.diy/video/alex-architecture-review',
  attendeeName: 'Maya Lin',
  attendeeEmail: 'maya@horizonlabs.io',
  attendeeCompany: 'Horizon Labs, Inc.',
  notes: 'Discuss API v2; webhook retries, and sync\\conflict handling\nSecond line note.',
  customAnswers: {
    'Primary Tech Stack': 'TypeScript, Postgres',
  },
  status: 'confirmed',
  recurrence: 'none',
  createdAt: '2026-06-15T10:00:00.000Z',
  updatedAt: '2026-06-15T10:00:00.000Z',
};

describe('RFC 5545 .ics calendar generator', () => {
  it('generates valid VCALENDAR with CRLF endings, UTC timestamps, organizer, and attendee', () => {
    const ics = generateBookingIcs(
      SAMPLE_BOOKING,
      DEFAULT_HOST,
      '2026-06-15T12:00:00.000Z',
    );

    expect(ics.endsWith('\r\n')).toBe(true);
    const lines = ics.split('\r\n');
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines).toContain('VERSION:2.0');
    expect(lines).toContain('CALSCALE:GREGORIAN');
    expect(lines).toContain('METHOD:REQUEST');
    expect(lines).toContain('BEGIN:VEVENT');
    expect(lines).toContain('UID:bk_ics_test@cal.diy');
    expect(lines).toContain('DTSTAMP:20260615T120000Z');
    expect(lines).toContain('DTSTART:20260618T180000Z');
    expect(lines).toContain('DTEND:20260618T184500Z');
    expect(lines).toContain('STATUS:CONFIRMED');
    expect(ics).toContain('ORGANIZER;CN="Alex Rivera":mailto:alex@cal.diy');
    expect(ics).toContain('mailto:maya@horizonlabs.io');
    expect(lines[lines.length - 2]).toBe('END:VCALENDAR');
  });

  it('escapes RFC 5545 text characters and folds lines longer than 75 octets', () => {
    expect(escapeIcsText('a\\b;c,d\ne')).toBe('a\\\\b\\;c\\,d\\ne');

    const longLine = `DESCRIPTION:${'A'.repeat(160)}`;
    const folded = foldIcsLine(longLine);
    const segments = folded.split('\r\n');
    expect(segments.length).toBeGreaterThan(2);
    for (const seg of segments) {
      expect(new TextEncoder().encode(seg).length).toBeLessThanOrEqual(75);
    }
    expect(segments[1].startsWith(' ')).toBe(true);
    expect(segments.map((s, idx) => (idx === 0 ? s : s.slice(1))).join('')).toBe(longLine);
  });

  it('emits RRULE for recurring bookings and CANCEL method/status for cancelled bookings', () => {
    const recurringIcs = generateBookingIcs(
      { ...SAMPLE_BOOKING, recurrence: 'biweekly', recurrenceCount: 6 },
      DEFAULT_HOST,
      '2026-06-15T12:00:00.000Z',
    );
    expect(recurringIcs).toContain('RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=6');

    const cancelledIcs = generateBookingIcs(
      {
        ...SAMPLE_BOOKING,
        status: 'cancelled',
        cancellationReason: 'Rescheduled to next month',
      },
      DEFAULT_HOST,
      '2026-06-15T12:00:00.000Z',
    );
    expect(cancelledIcs).toContain('METHOD:CANCEL');
    expect(cancelledIcs).toContain('STATUS:CANCELLED');
    expect(cancelledIcs).toContain('SEQUENCE:1');
    expect(formatIcsUtcDate('2026-06-18T18:00:00.000Z')).toBe('20260618T180000Z');
  });
});
