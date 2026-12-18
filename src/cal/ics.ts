import { slugifyTitle } from './engine';
import type { Booking, HostProfile, RecurrenceRule } from './types';

/**
 * Escapes TEXT property values per RFC 5545 §3.3.11.
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Escapes quoted parameter values (such as CN="...") per RFC 5545 §3.2.
 */
function escapeIcsParam(value: string): string {
  return value.replace(/[\r\n"]/g, ' ').trim();
}

/**
 * Folds an iCalendar content line at 75 UTF-8 octets using CRLF + single space
 * per RFC 5545 §3.1.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) {
    return line;
  }

  const segments: string[] = [];
  let current = '';
  let currentBytes = 0;
  let maxBytes = 75;

  for (const char of line) {
    const charBytes = encoder.encode(char).length;
    if (currentBytes + charBytes > maxBytes && current.length > 0) {
      segments.push(current);
      current = ` ${char}`;
      currentBytes = 1 + charBytes;
      maxBytes = 75;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    segments.push(current);
  }
  return segments.join('\r\n');
}

/**
 * Formats an ISO timestamp into UTC iCalendar DATE-TIME (`YYYYMMDDTHHMMSSZ`).
 */
export function formatIcsUtcDate(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid ISO timestamp for ICS: ${isoString}`);
  }
  const yyyy = String(d.getUTCFullYear()).padStart(4, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  const sec = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${min}${sec}Z`;
}

function buildRrule(recurrence: RecurrenceRule, count?: number): string | null {
  const countSuffix = count && count > 1 ? `;COUNT=${Math.round(count)}` : '';
  switch (recurrence) {
    case 'weekly':
      return `RRULE:FREQ=WEEKLY${countSuffix}`;
    case 'biweekly':
      return `RRULE:FREQ=WEEKLY;INTERVAL=2${countSuffix}`;
    case 'monthly':
      return `RRULE:FREQ=MONTHLY${countSuffix}`;
    default:
      return null;
  }
}

/**
 * Generates an RFC 5545-compliant iCalendar (`.ics`) document for a Cal.diy booking.
 */
export function generateBookingIcs(
  booking: Booking,
  host: HostProfile,
  dtstampIso: string = new Date().toISOString(),
): string {
  const method = booking.status === 'cancelled' ? 'CANCEL' : 'REQUEST';
  const status = booking.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED';

  const summary = `${booking.eventTypeTitle} — ${host.name} & ${booking.attendeeName}`;
  const descriptionParts: string[] = [
    `Event: ${booking.eventTypeTitle} (${booking.durationMinutes} min)`,
    `Host: ${host.name} <${host.email}>`,
    `Attendee: ${booking.attendeeName} <${booking.attendeeEmail}>`,
  ];
  if (booking.attendeeCompany) {
    descriptionParts.push(`Organization: ${booking.attendeeCompany}`);
  }
  if (booking.locationDetail) {
    descriptionParts.push(`Location: ${booking.locationDetail}`);
  }
  if (booking.notes?.trim()) {
    descriptionParts.push('', `Notes: ${booking.notes.trim()}`);
  }
  if (booking.customAnswers && Object.keys(booking.customAnswers).length > 0) {
    descriptionParts.push('', 'Booking Responses:');
    for (const [question, answer] of Object.entries(booking.customAnswers)) {
      if (answer.trim()) {
        descriptionParts.push(`- ${question}: ${answer.trim()}`);
      }
    }
  }
  if (booking.status === 'cancelled' && booking.cancellationReason?.trim()) {
    descriptionParts.push('', `Cancellation Reason: ${booking.cancellationReason.trim()}`);
  }
  descriptionParts.push('', 'Generated locally by Cal.diy for Nimi');

  const rawLines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cal.diy//Nimi Local-First Scheduler//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${booking.uid}`,
    `DTSTAMP:${formatIcsUtcDate(dtstampIso)}`,
    `DTSTART:${formatIcsUtcDate(booking.startIso)}`,
    `DTEND:${formatIcsUtcDate(booking.endIso)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`,
    `LOCATION:${escapeIcsText(booking.locationDetail || booking.locationType)}`,
    `ORGANIZER;CN="${escapeIcsParam(host.name)}":mailto:${host.email}`,
    `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN="${escapeIcsParam(booking.attendeeName)}":mailto:${booking.attendeeEmail}`,
    `STATUS:${status}`,
    `SEQUENCE:${booking.status === 'cancelled' ? 1 : 0}`,
  ];

  const rrule = buildRrule(booking.recurrence, booking.recurrenceCount);
  if (rrule) {
    rawLines.push(rrule);
  }

  rawLines.push('END:VEVENT', 'END:VCALENDAR');

  return `${rawLines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export function buildBookingIcsFilename(booking: Booking): string {
  const datePart = booking.startIso.slice(0, 10);
  const slug = slugifyTitle(`${booking.eventTypeTitle}-${booking.attendeeName}`);
  return `cal-diy-${slug}-${datePart}.ics`;
}

export function downloadBookingIcs(booking: Booking, host: HostProfile): void {
  const icsContent = generateBookingIcs(booking, host);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = buildBookingIcsFilename(booking);
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
