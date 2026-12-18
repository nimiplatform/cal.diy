import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Globe,
  MapPin,
  Phone,
  Video,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  computeAvailableSlots,
  createId,
  getMonthAvailableDates,
  type AvailableSlot,
} from '../cal/engine';
import { downloadBookingIcs } from '../cal/ics';
import {
  formatBookingDateRange,
  formatSlotTime,
  formatTimezoneOffsetLabel,
  getZonedDateKey,
  IANA_TIMEZONES,
} from '../cal/timezones';
import {
  LOCATION_META,
  type AvailabilitySchedule,
  type Booking,
  type EventType,
  type HostProfile,
  type LocationType,
} from '../cal/types';

export interface BookingPreviewViewProps {
  readonly host: HostProfile;
  readonly eventTypes: readonly EventType[];
  readonly selectedEventTypeId: string;
  readonly activeSchedule: AvailabilitySchedule;
  readonly bookings: readonly Booking[];
  readonly viewerTimezone: string;
  readonly timeFormat: '12h' | '24h';
  readonly onSelectEventType: (id: string) => void;
  readonly onChangeViewerTimezone: (tz: string) => void;
  readonly onToggleTimeFormat: () => void;
  readonly onConfirmBooking: (booking: Booking) => void;
  readonly onOpenBookings: () => void;
}

const WEEKDAY_HEADERS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

function LocationGlyph({ type }: { readonly type: LocationType }) {
  if (type === 'in_person') return <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  if (type === 'phone') return <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
  return <Video className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />;
}

export function BookingPreviewView({
  host,
  eventTypes,
  selectedEventTypeId,
  activeSchedule,
  bookings,
  viewerTimezone,
  timeFormat,
  onSelectEventType,
  onChangeViewerTimezone,
  onToggleTimeFormat,
  onConfirmBooking,
  onOpenBookings,
}: BookingPreviewViewProps) {
  const activeEventTypes = useMemo(
    () => eventTypes.filter((et) => et.active),
    [eventTypes],
  );

  const selectedEvent = useMemo(
    () =>
      activeEventTypes.find((et) => et.id === selectedEventTypeId) ??
      activeEventTypes[0] ??
      null,
    [activeEventTypes, selectedEventTypeId],
  );

  const todayKey = useMemo(
    () => getZonedDateKey(new Date().toISOString(), viewerTimezone),
    [viewerTimezone],
  );

  const [viewYear, setViewYear] = useState(() => Number.parseInt(todayKey.slice(0, 4), 10));
  const [viewMonth, setViewMonth] = useState(() => Number.parseInt(todayKey.slice(5, 7), 10) - 1);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [selectedSlot, setSelectedSlot] = useState<AvailableSlot | null>(null);

  // Booking form fields
  const [attendeeName, setAttendeeName] = useState('');
  const [attendeeEmail, setAttendeeEmail] = useState('');
  const [attendeeCompany, setAttendeeCompany] = useState('');
  const [notes, setNotes] = useState('');
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [confirmedBooking, setConfirmedBooking] = useState<Booking | null>(null);

  const availableDates = useMemo(() => {
    if (!selectedEvent) return new Set<string>();
    return getMonthAvailableDates({
      year: viewYear,
      monthIndex: viewMonth,
      eventType: selectedEvent,
      schedule: activeSchedule,
      bookings,
      viewerTimezone,
    });
  }, [viewYear, viewMonth, selectedEvent, activeSchedule, bookings, viewerTimezone]);

  // Auto-select first available date in the viewed month when needed
  useEffect(() => {
    if (selectedDate && availableDates.has(selectedDate)) return;
    const sorted = [...availableDates].sort();
    if (sorted.length > 0) {
      setSelectedDate(sorted[0]);
      setSelectedSlot(null);
    } else {
      setSelectedDate('');
      setSelectedSlot(null);
    }
  }, [availableDates, selectedDate]);

  const slotsForDate = useMemo(() => {
    if (!selectedEvent || !selectedDate) return [];
    return computeAvailableSlots({
      eventType: selectedEvent,
      schedule: activeSchedule,
      bookings,
      dateStr: selectedDate,
      viewerTimezone,
    });
  }, [selectedEvent, selectedDate, activeSchedule, bookings, viewerTimezone]);

  const calendarCells = useMemo(() => {
    const firstDow = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const mm = String(viewMonth + 1).padStart(2, '0');
    const cells: ({ readonly dateStr: string; readonly dayNum: number } | null)[] = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateStr: `${String(viewYear).padStart(4, '0')}-${mm}-${String(d).padStart(2, '0')}`,
        dayNum: d,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const monthHeading = useMemo(
    () =>
      new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(Date.UTC(viewYear, viewMonth, 15))),
    [viewYear, viewMonth],
  );

  const selectedDateHeading = useMemo(() => {
    if (!selectedDate) return 'Select a date';
    const [y, m, d] = selectedDate.split('-').map((n) => Number.parseInt(n, 10));
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(Date.UTC(y, m - 1, d, 12)));
  }, [selectedDate]);

  const shiftMonth = (delta: number) => {
    const next = new Date(Date.UTC(viewYear, viewMonth + delta, 1));
    setViewYear(next.getUTCFullYear());
    setViewMonth(next.getUTCMonth());
    setSelectedDate('');
    setSelectedSlot(null);
  };

  const handleConfirmSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEvent || !selectedSlot) return;
    setFormError('');

    if (!attendeeName.trim() || !attendeeEmail.trim() || !attendeeEmail.includes('@')) {
      setFormError('Please enter your name and a valid email address.');
      return;
    }

    const answerMap: Record<string, string> = {};
    for (const q of selectedEvent.customQuestions) {
      const val = (customAnswers[q.id] ?? '').trim();
      if (q.required && !val) {
        setFormError(`Please answer the required question: "${q.label}".`);
        return;
      }
      if (val) {
        answerMap[q.label] = val;
      }
    }

    const now = new Date().toISOString();
    const id = createId('bk');
    const created: Booking = {
      id,
      uid: `${id}@cal.diy`,
      eventTypeId: selectedEvent.id,
      eventTypeTitle: selectedEvent.title,
      durationMinutes: selectedEvent.durationMinutes,
      bufferBeforeMinutes: selectedEvent.bufferBeforeMinutes,
      bufferAfterMinutes: selectedEvent.bufferAfterMinutes,
      startIso: selectedSlot.startIso,
      endIso: selectedSlot.endIso,
      timezone: viewerTimezone,
      locationType: selectedEvent.locationType,
      locationDetail: selectedEvent.locationDetail,
      attendeeName: attendeeName.trim(),
      attendeeEmail: attendeeEmail.trim(),
      ...(attendeeCompany.trim() ? { attendeeCompany: attendeeCompany.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      ...(Object.keys(answerMap).length > 0 ? { customAnswers: answerMap } : {}),
      status: 'confirmed',
      recurrence: 'none',
      createdAt: now,
      updatedAt: now,
    };

    onConfirmBooking(created);
    setConfirmedBooking(created);
    setSelectedSlot(null);
    setAttendeeName('');
    setAttendeeEmail('');
    setAttendeeCompany('');
    setNotes('');
    setCustomAnswers({});
  };

  if (!selectedEvent) {
    return (
      <div className="mx-auto max-w-4xl">
        <div className="cal-card p-10 text-center">
          <Calendar className="mx-auto h-7 w-7 text-[var(--cal-text-muted)]" aria-hidden="true" />
          <h2 className="mt-3 text-sm font-bold text-[var(--cal-text-emphasis)]">
            No Active Event Types
          </h2>
          <p className="mt-1 text-xs text-[var(--cal-text-subtle)]">
            Enable at least one event type in Event Types Studio to preview your live booking page.
          </p>
        </div>
      </div>
    );
  }

  const initials = host.name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Header + Event Type Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--cal-text-emphasis)]">
            Live Booking Page Preview
          </h1>
          <p className="mt-1 text-sm text-[var(--cal-text-subtle)]">
            Interactive invitee booker powered by your live availability, date overrides, buffers, and timezone conversion.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {activeEventTypes.map((et) => {
            const active = et.id === selectedEvent.id;
            return (
              <button
                key={et.id}
                type="button"
                onClick={() => {
                  onSelectEventType(et.id);
                  setSelectedSlot(null);
                  setConfirmedBooking(null);
                }}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[var(--cal-brand)] bg-[var(--cal-brand)] text-[var(--cal-brand-text)]'
                    : 'border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] text-[var(--cal-text)] hover:border-[var(--cal-border)]'
                }`}
              >
                {et.title}
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Confirmed Confirmation Card */}
      {confirmedBooking && (
        <div
          data-testid="cal-preview-confirmed-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--cal-success-border)] bg-[var(--cal-success-bg)] px-5 py-4 text-xs text-[var(--cal-success-text)]"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-bold">
                Booking Confirmed — {confirmedBooking.eventTypeTitle} with {confirmedBooking.attendeeName}
              </p>
              <p className="mt-0.5 opacity-90">
                {(() => {
                  const fmt = formatBookingDateRange(
                    confirmedBooking.startIso,
                    confirmedBooking.endIso,
                    viewerTimezone,
                    timeFormat,
                  );
                  return `${fmt.dateLabel} · ${fmt.timeRange} ${fmt.tzShort}`;
                })()}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadBookingIcs(confirmedBooking, host)}
              className="inline-flex items-center gap-1 rounded-lg border border-current/30 bg-[var(--cal-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--cal-text-emphasis)]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download .ics
            </button>
            <button
              type="button"
              onClick={onOpenBookings}
              className="rounded-lg bg-[var(--cal-brand)] px-3 py-1.5 text-xs font-semibold text-[var(--cal-brand-text)]"
            >
              View in Bookings
            </button>
          </div>
        </div>
      )}

      {/* Authentic Cal.com 3-Column Booker Card */}
      <div className="cal-card overflow-hidden shadow-sm">
        <div className="grid divide-y divide-[var(--cal-border-subtle)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Column 1: Host & Event Metadata */}
          <div className="space-y-4 p-6 lg:col-span-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--cal-brand)] text-xs font-bold text-[var(--cal-brand-text)]">
                {initials}
              </div>
              <div>
                <div className="text-xs font-semibold text-[var(--cal-text-subtle)]">
                  {host.name}
                </div>
                <div className="font-mono text-[11px] text-[var(--cal-text-muted)]">
                  cal.diy/{host.username}/{selectedEvent.slug}
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-lg font-bold tracking-tight text-[var(--cal-text-emphasis)]">
                {selectedEvent.title}
              </h2>
              {selectedEvent.description && (
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--cal-text-subtle)]">
                  {selectedEvent.description}
                </p>
              )}
            </div>

            <div className="space-y-2.5 border-t border-[var(--cal-border-subtle)] pt-4 text-xs text-[var(--cal-text)]">
              <div className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 shrink-0 text-[var(--cal-text-subtle)]" aria-hidden="true" />
                <span>
                  {selectedEvent.durationMinutes} minutes
                  {(selectedEvent.bufferBeforeMinutes > 0 || selectedEvent.bufferAfterMinutes > 0) && (
                    <span className="ml-1 text-[var(--cal-text-subtle)]">
                      ({selectedEvent.bufferBeforeMinutes}m / {selectedEvent.bufferAfterMinutes}m buffer)
                    </span>
                  )}
                </span>
              </div>

              <div className="flex items-start gap-2">
                <span className="mt-0.5 text-[var(--cal-text-subtle)]">
                  <LocationGlyph type={selectedEvent.locationType} />
                </span>
                <div>
                  <div className="font-medium">{LOCATION_META[selectedEvent.locationType].label}</div>
                  <div className="break-all text-[11px] text-[var(--cal-text-subtle)]">
                    {selectedEvent.locationDetail}
                  </div>
                </div>
              </div>

              {/* Interactive Viewer Timezone Picker */}
              <div className="pt-1">
                <label
                  htmlFor="booker-timezone"
                  className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--cal-text-subtle)]"
                >
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Viewer Timezone (live conversion)</span>
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    id="booker-timezone"
                    data-testid="cal-preview-timezone-select"
                    value={viewerTimezone}
                    onChange={(e) => {
                      onChangeViewerTimezone(e.target.value);
                      setSelectedSlot(null);
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs text-[var(--cal-text-emphasis)]"
                  >
                    {IANA_TIMEZONES.map((tz) => (
                      <option key={tz.id} value={tz.id}>
                        {tz.id} ({formatTimezoneOffsetLabel(tz.id)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={onToggleTimeFormat}
                    className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2 py-1.5 font-mono text-[11px] font-semibold text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
                  >
                    {timeFormat}
                  </button>
                </div>
                <p className="mt-1 text-[10px] text-[var(--cal-text-muted)]">
                  Schedule base: {activeSchedule.name} ({activeSchedule.timezone})
                </p>
              </div>
            </div>
          </div>

          {/* Columns 2 & 3: Either Calendar + Slots OR Confirm Booking Form */}
          {selectedSlot ? (
            <div className="p-6 lg:col-span-8">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cal-border-subtle)] pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedSlot(null);
                    setFormError('');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--cal-text-subtle)] hover:text-[var(--cal-text-emphasis)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  Back to time slots
                </button>
                <span className="font-mono text-xs font-semibold text-[var(--cal-text-emphasis)]">
                  {(() => {
                    const fmt = formatBookingDateRange(
                      selectedSlot.startIso,
                      selectedSlot.endIso,
                      viewerTimezone,
                      timeFormat,
                    );
                    return `${fmt.dateLabel} · ${fmt.timeRange} ${fmt.tzShort}`;
                  })()}
                </span>
              </div>

              <form onSubmit={handleConfirmSubmit} className="space-y-4 text-xs">
                {formError && (
                  <div className="rounded-lg border border-[var(--cal-error-border)] bg-[var(--cal-error-bg)] px-3 py-2 font-medium text-[var(--cal-error-text)]">
                    {formError}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="bk-name" className="mb-1 block font-semibold text-[var(--cal-text)]">
                      Your Name *
                    </label>
                    <input
                      id="bk-name"
                      data-testid="cal-preview-name-input"
                      type="text"
                      required
                      value={attendeeName}
                      onChange={(e) => setAttendeeName(e.target.value)}
                      placeholder="e.g. Clara Lin"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="bk-email" className="mb-1 block font-semibold text-[var(--cal-text)]">
                      Email Address *
                    </label>
                    <input
                      id="bk-email"
                      data-testid="cal-preview-email-input"
                      type="email"
                      required
                      value={attendeeEmail}
                      onChange={(e) => setAttendeeEmail(e.target.value)}
                      placeholder="clara@company.com"
                      className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="bk-company" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    Company / Organization
                  </label>
                  <input
                    id="bk-company"
                    type="text"
                    value={attendeeCompany}
                    onChange={(e) => setAttendeeCompany(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                  />
                </div>

                {selectedEvent.customQuestions.map((q) => (
                  <div key={q.id}>
                    <label htmlFor={`bk-q-${q.id}`} className="mb-1 block font-semibold text-[var(--cal-text)]">
                      {q.label} {q.required && <span className="text-[var(--cal-error-text)]">*</span>}
                    </label>
                    {q.type === 'textarea' ? (
                      <textarea
                        id={`bk-q-${q.id}`}
                        rows={2}
                        required={q.required}
                        value={customAnswers[q.id] ?? ''}
                        onChange={(e) =>
                          setCustomAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder={q.placeholder}
                        className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                      />
                    ) : (
                      <input
                        id={`bk-q-${q.id}`}
                        type="text"
                        required={q.required}
                        value={customAnswers[q.id] ?? ''}
                        onChange={(e) =>
                          setCustomAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                        }
                        placeholder={q.placeholder}
                        className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                      />
                    )}
                  </div>
                ))}

                <div>
                  <label htmlFor="bk-notes" className="mb-1 block font-semibold text-[var(--cal-text)]">
                    Additional Notes
                  </label>
                  <textarea
                    id="bk-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Share anything that will help prepare for our meeting..."
                    className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSlot(null)}
                    className="rounded-lg border border-[var(--cal-border)] px-3.5 py-2 text-xs font-semibold text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    data-testid="cal-preview-confirm-btn"
                    className="cal-shadow-button rounded-lg bg-[var(--cal-brand)] px-4 py-2 text-xs font-semibold text-[var(--cal-brand-text)] hover:bg-[var(--cal-brand-hover)]"
                  >
                    Confirm Booking
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <>
              {/* Column 2: Interactive Monthly Calendar */}
              <div className="p-6 lg:col-span-5">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-[var(--cal-text-emphasis)]">
                    {monthHeading}
                  </h3>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => shiftMonth(-1)}
                      aria-label="Previous month"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--cal-border-subtle)] text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => shiftMonth(1)}
                      aria-label="Next month"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--cal-border-subtle)] text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-7 gap-1 text-center">
                  {WEEKDAY_HEADERS.map((h) => (
                    <div
                      key={h}
                      className="py-1 text-[10px] font-semibold tracking-wider text-[var(--cal-text-muted)]"
                    >
                      {h}
                    </div>
                  ))}
                  {calendarCells.map((cell, idx) => {
                    if (!cell) {
                      return <div key={`empty-${idx}`} className="h-10" />;
                    }
                    const isAvailable = availableDates.has(cell.dateStr);
                    const isSelected = cell.dateStr === selectedDate;
                    const isToday = cell.dateStr === todayKey;

                    return (
                      <button
                        key={cell.dateStr}
                        type="button"
                        disabled={!isAvailable}
                        data-testid={`cal-day-${cell.dateStr}`}
                        onClick={() => {
                          setSelectedDate(cell.dateStr);
                          setSelectedSlot(null);
                          setConfirmedBooking(null);
                        }}
                        className={`relative flex h-10 flex-col items-center justify-center rounded-lg text-xs font-semibold transition-colors ${
                          isSelected
                            ? 'bg-[var(--cal-brand)] text-[var(--cal-brand-text)]'
                            : isAvailable
                              ? 'bg-[var(--cal-bg-subtle)] text-[var(--cal-text-emphasis)] hover:bg-[var(--cal-bg-emphasis)]'
                              : 'cursor-not-allowed text-[var(--cal-text-muted)] opacity-45'
                        }`}
                      >
                        <span>{cell.dayNum}</span>
                        {isToday && (
                          <span
                            className={`mt-0.5 h-1 w-1 rounded-full ${
                              isSelected ? 'bg-[var(--cal-brand-text)]' : 'bg-[var(--cal-brand)]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Column 3: Available Time Slots */}
              <div className="flex flex-col p-6 lg:col-span-3">
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-bold text-[var(--cal-text-emphasis)]">
                    {selectedDateHeading}
                  </h3>
                  <span className="text-[11px] text-[var(--cal-text-subtle)]">
                    {slotsForDate.length} open
                  </span>
                </div>

                {slotsForDate.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[var(--cal-border)] p-4 text-center text-xs text-[var(--cal-text-subtle)]">
                    No available slots on this date. Pick a highlighted day on the calendar.
                  </div>
                ) : (
                  <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                    {slotsForDate.map((slot) => (
                      <button
                        key={slot.startIso}
                        type="button"
                        data-testid="cal-preview-slot-btn"
                        onClick={() => {
                          setSelectedSlot(slot);
                          setFormError('');
                          setConfirmedBooking(null);
                        }}
                        className="flex w-full items-center justify-center rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] py-2 font-mono text-xs font-semibold text-[var(--cal-text-emphasis)] transition-colors hover:border-[var(--cal-brand)] hover:bg-[var(--cal-brand)] hover:text-[var(--cal-brand-text)]"
                      >
                        {formatSlotTime(slot.startIso, viewerTimezone, timeFormat)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
