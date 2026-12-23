import type { CalBooking, CalMeProfile } from './types';

export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function escapeIcsParam(value: string): string {
  return value.replace(/[\r\n"]/g, ' ').trim();
}

export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const segments: string[] = [];
  let current = '';
  let currentBytes = 0;
  for (const char of line) {
    const charBytes = encoder.encode(char).length;
    if (currentBytes + charBytes > 75 && current.length > 0) {
      segments.push(current);
      current = ` ${char}`;
      currentBytes = 1 + charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }
  if (current.length > 0) segments.push(current);
  return segments.join('\r\n');
}

export function formatIcsUtcDate(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid ISO timestamp for ICS: ${isoString}`);
  }
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return (
    `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

export function generateBookingIcs(
  booking: CalBooking,
  host: CalMeProfile,
  dtstampIso: string = new Date().toISOString(),
): string {
  const isCancelled = booking.status.toLowerCase() === 'cancelled' || booking.status.toLowerCase() === 'rejected';
  const method = isCancelled ? 'CANCEL' : 'REQUEST';
  const status = isCancelled ? 'CANCELLED' : 'CONFIRMED';
  const primaryAttendee = booking.attendees[0];

  const descriptionParts: string[] = [
    `Booking: ${booking.title}`,
    `UID: ${booking.uid}`,
    `Status: ${booking.status}`,
    `Host: ${host.name} <${host.email}>`,
  ];
  if (primaryAttendee) {
    descriptionParts.push(`Attendee: ${primaryAttendee.name} <${primaryAttendee.email}>`);
  }
  if (booking.meetingUrl) {
    descriptionParts.push(`Meeting URL: ${booking.meetingUrl}`);
  }
  if (booking.description?.trim()) {
    descriptionParts.push('', booking.description.trim());
  }
  if (booking.cancellationReason?.trim()) {
    descriptionParts.push('', `Cancellation Reason: ${booking.cancellationReason.trim()}`);
  }

  const rawLines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cal.diy//Nimi Scheduling Companion//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${method}`,
    'BEGIN:VEVENT',
    `UID:${booking.uid}@cal.diy`,
    `DTSTAMP:${formatIcsUtcDate(dtstampIso)}`,
    `DTSTART:${formatIcsUtcDate(booking.start)}`,
    `DTEND:${formatIcsUtcDate(booking.end)}`,
    `SUMMARY:${escapeIcsText(booking.title)}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`,
    `LOCATION:${escapeIcsText(booking.meetingUrl || booking.location || 'Online')}`,
    `ORGANIZER;CN="${escapeIcsParam(host.name)}":mailto:${host.email || 'host@cal.diy'}`,
    ...booking.attendees.map(
      (att) =>
        `ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE;CN="${escapeIcsParam(att.name)}":mailto:${att.email}`,
    ),
    `STATUS:${status}`,
    `SEQUENCE:${isCancelled ? 1 : 0}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${rawLines.map(foldIcsLine).join('\r\n')}\r\n`;
}

export function downloadBookingIcs(booking: CalBooking, host: CalMeProfile): void {
  const icsContent = generateBookingIcs(booking, host);
  const safeUid = booking.uid.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 48);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `cal-booking-${safeUid}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
