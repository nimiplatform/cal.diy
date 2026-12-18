import {
  Building2,
  CalendarClock,
  Check,
  Clock,
  Download,
  Globe,
  Mail,
  MapPin,
  Phone,
  Repeat,
  RotateCcw,
  Search,
  Video,
  X,
  XCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { classifyBookings, computeAvailableSlots } from '../cal/engine';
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

export type BookingsTab = 'upcoming' | 'recurring' | 'past' | 'cancelled';

export interface BookingsViewProps {
  readonly host: HostProfile;
  readonly bookings: readonly Booking[];
  readonly eventTypes: readonly EventType[];
  readonly activeSchedule: AvailabilitySchedule;
  readonly viewerTimezone: string;
  readonly timeFormat: '12h' | '24h';
  readonly onChangeViewerTimezone: (tz: string) => void;
  readonly onToggleTimeFormat: () => void;
  readonly onCancelBooking: (bookingId: string, reason: string) => void;
  readonly onRestoreBooking: (bookingId: string) => void;
  readonly onRescheduleBooking: (bookingId: string, startIso: string, endIso: string) => void;
}

function LocationBadgeIcon({ type }: { readonly type: LocationType }) {
  if (type === 'in_person') return <MapPin className="h-3 w-3" aria-hidden="true" />;
  if (type === 'phone') return <Phone className="h-3 w-3" aria-hidden="true" />;
  return <Video className="h-3 w-3" aria-hidden="true" />;
}

export function BookingsView({
  host,
  bookings,
  eventTypes,
  activeSchedule,
  viewerTimezone,
  timeFormat,
  onChangeViewerTimezone,
  onToggleTimeFormat,
  onCancelBooking,
  onRestoreBooking,
  onRescheduleBooking,
}: BookingsViewProps) {
  const [tab, setTab] = useState<BookingsTab>('upcoming');
  const [search, setSearch] = useState('');
  const [downloadedId, setDownloadedId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [rescheduleTarget, setRescheduleTarget] = useState<Booking | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');

  const classified = useMemo(() => classifyBookings(bookings), [bookings]);

  const activeList = useMemo(() => {
    const base = classified[tab];
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (b) =>
        b.attendeeName.toLowerCase().includes(q) ||
        b.attendeeEmail.toLowerCase().includes(q) ||
        (b.attendeeCompany ?? '').toLowerCase().includes(q) ||
        b.eventTypeTitle.toLowerCase().includes(q) ||
        (b.notes ?? '').toLowerCase().includes(q),
    );
  }, [classified, tab, search]);

  const rescheduleSlots = useMemo(() => {
    if (!rescheduleTarget || !rescheduleDate) return [];
    const matchedEt =
      eventTypes.find((e) => e.id === rescheduleTarget.eventTypeId) ??
      ({
        id: rescheduleTarget.eventTypeId,
        title: rescheduleTarget.eventTypeTitle,
        slug: 'reschedule',
        description: '',
        durationMinutes: rescheduleTarget.durationMinutes,
        bufferBeforeMinutes: rescheduleTarget.bufferBeforeMinutes,
        bufferAfterMinutes: rescheduleTarget.bufferAfterMinutes,
        locationType: rescheduleTarget.locationType,
        locationDetail: rescheduleTarget.locationDetail,
        active: true,
        customQuestions: [],
        createdAt: rescheduleTarget.createdAt,
        updatedAt: rescheduleTarget.updatedAt,
      } satisfies EventType);

    return computeAvailableSlots({
      eventType: { ...matchedEt, active: true },
      schedule: activeSchedule,
      bookings,
      dateStr: rescheduleDate,
      viewerTimezone,
      excludeBookingId: rescheduleTarget.id,
    });
  }, [rescheduleTarget, rescheduleDate, eventTypes, activeSchedule, bookings, viewerTimezone]);

  const handleDownloadIcs = (booking: Booking) => {
    downloadBookingIcs(booking, host);
    setDownloadedId(booking.id);
    window.setTimeout(() => setDownloadedId((prev) => (prev === booking.id ? null : prev)), 1800);
  };

  const openReschedule = (booking: Booking) => {
    setRescheduleTarget(booking);
    setRescheduleDate(getZonedDateKey(booking.startIso, viewerTimezone));
  };

  const tabs: readonly { readonly id: BookingsTab; readonly label: string; readonly count: number }[] = [
    { id: 'upcoming', label: 'Upcoming', count: classified.upcoming.length },
    { id: 'recurring', label: 'Recurring', count: classified.recurring.length },
    { id: 'past', label: 'Past', count: classified.past.length },
    { id: 'cancelled', label: 'Cancelled', count: classified.cancelled.length },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--cal-text-emphasis)]">
            Bookings
          </h1>
          <p className="mt-1 text-sm text-[var(--cal-text-subtle)]">
            Track upcoming, recurring, past, and cancelled sessions. Download RFC 5545 `.ics` invites in one click.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs">
            <Globe className="h-3.5 w-3.5 text-[var(--cal-text-subtle)]" aria-hidden="true" />
            <select
              aria-label="Display timezone for bookings"
              value={viewerTimezone}
              onChange={(e) => onChangeViewerTimezone(e.target.value)}
              className="bg-transparent text-xs font-medium text-[var(--cal-text-emphasis)] focus:outline-none"
            >
              {IANA_TIMEZONES.map((tz) => (
                <option key={tz.id} value={tz.id}>
                  {tz.id} ({formatTimezoneOffsetLabel(tz.id)})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={onToggleTimeFormat}
            className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 font-mono text-xs font-semibold text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
          >
            {timeFormat === '12h' ? '12h' : '24h'}
          </button>
        </div>
      </div>

      {/* Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cal-border-subtle)] pb-3">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Booking status tabs">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`cal-bookings-tab-${item.id}`}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[var(--cal-brand)] text-[var(--cal-brand-text)]'
                    : 'text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    active
                      ? 'bg-white/20 text-[var(--cal-brand-text)]'
                      : 'bg-[var(--cal-bg-subtle)] text-[var(--cal-text-subtle)]'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--cal-text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter attendee or topic..."
            aria-label="Filter bookings"
            className="w-56 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] py-1.5 pl-8 pr-3 text-xs text-[var(--cal-text-emphasis)] placeholder:text-[var(--cal-text-muted)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
          />
        </div>
      </div>

      {/* Bookings List */}
      {activeList.length === 0 ? (
        <div className="cal-card p-10 text-center">
          <p className="text-sm font-semibold text-[var(--cal-text-emphasis)]">
            No {tab} bookings
          </p>
          <p className="mt-1 text-xs text-[var(--cal-text-subtle)]">
            Book a slot live from Booking Page Preview or parse an email in the AI Assistant.
          </p>
        </div>
      ) : (
        <div className="cal-card divide-y divide-[var(--cal-border-subtle)] overflow-hidden">
          {activeList.map((booking) => {
            const formatted = formatBookingDateRange(
              booking.startIso,
              booking.endIso,
              viewerTimezone,
              timeFormat,
            );
            const isCancelling = cancellingId === booking.id;

            return (
              <div
                key={booking.id}
                data-testid="cal-booking-row"
                className="flex flex-col gap-4 px-5 py-4 transition-colors hover:bg-[var(--cal-bg-muted)]/60 md:flex-row md:items-start md:justify-between"
              >
                {/* Date & Time Column */}
                <div className="w-full shrink-0 space-y-1 md:w-48">
                  <div className="text-xs font-bold text-[var(--cal-text-emphasis)]">
                    {formatted.dateLabel}
                  </div>
                  <div className="font-mono text-xs text-[var(--cal-text-subtle)]">
                    {formatted.timeRange}{' '}
                    <span className="text-[10px] text-[var(--cal-text-muted)]">
                      {formatted.tzShort}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="inline-flex items-center gap-1 rounded bg-[var(--cal-bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--cal-text-subtle)]">
                      <LocationBadgeIcon type={booking.locationType} />
                      {LOCATION_META[booking.locationType].label}
                    </span>
                    {booking.recurrence !== 'none' && (
                      <span className="inline-flex items-center gap-1 rounded border border-[var(--cal-border)] px-1.5 py-0.5 text-[10px] font-semibold capitalize text-[var(--cal-text)]">
                        <Repeat className="h-2.5 w-2.5" aria-hidden="true" />
                        {booking.recurrence}
                      </span>
                    )}
                  </div>
                </div>

                {/* Details Column */}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3
                      className={`text-sm font-semibold text-[var(--cal-text-emphasis)] ${
                        booking.status === 'cancelled' ? 'line-through opacity-70' : ''
                      }`}
                    >
                      {booking.eventTypeTitle}
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded bg-[var(--cal-bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--cal-text-subtle)]">
                      <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                      {booking.durationMinutes}m
                    </span>
                    {booking.status === 'cancelled' && (
                      <span className="rounded bg-[var(--cal-error-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--cal-error-text)]">
                        Cancelled
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--cal-text)]">
                    <span className="font-medium">{booking.attendeeName}</span>
                    {booking.attendeeCompany && (
                      <span className="inline-flex items-center gap-1 text-[var(--cal-text-subtle)]">
                        <Building2 className="h-3 w-3" aria-hidden="true" />
                        {booking.attendeeCompany}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 text-[var(--cal-text-subtle)]">
                      <Mail className="h-3 w-3" aria-hidden="true" />
                      {booking.attendeeEmail}
                    </span>
                  </div>

                  {booking.notes && (
                    <p className="text-xs leading-relaxed text-[var(--cal-text-subtle)]">
                      {booking.notes}
                    </p>
                  )}

                  {booking.customAnswers && Object.keys(booking.customAnswers).length > 0 && (
                    <div className="mt-1.5 space-y-0.5 rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg-muted)] px-3 py-2 text-[11px]">
                      {Object.entries(booking.customAnswers).map(([q, a]) => (
                        <div key={q}>
                          <span className="font-semibold text-[var(--cal-text)]">{q}:</span>{' '}
                          <span className="text-[var(--cal-text-subtle)]">{a}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {booking.status === 'cancelled' && booking.cancellationReason && (
                    <p className="text-[11px] font-medium text-[var(--cal-error-text)]">
                      Reason: {booking.cancellationReason}
                    </p>
                  )}

                  {isCancelling && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--cal-error-border)] bg-[var(--cal-error-bg)] p-2.5">
                      <input
                        type="text"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Optional cancellation reason..."
                        className="min-w-[180px] flex-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1 text-xs text-[var(--cal-text-emphasis)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onCancelBooking(booking.id, cancelReason.trim());
                          setCancellingId(null);
                          setCancelReason('');
                        }}
                        className="rounded-md bg-[var(--cal-error-text)] px-2.5 py-1 text-xs font-semibold text-white"
                      >
                        Confirm Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingId(null);
                          setCancelReason('');
                        }}
                        className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1 text-xs font-medium text-[var(--cal-text)]"
                      >
                        Keep
                      </button>
                    </div>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid={`cal-download-ics-${booking.id}`}
                    onClick={() => handleDownloadIcs(booking)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cal-text-emphasis)] hover:bg-[var(--cal-bg-subtle)]"
                  >
                    {downloadedId === booking.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[var(--cal-success-text)]" aria-hidden="true" />
                        <span>.ics Saved</span>
                      </>
                    ) : (
                      <>
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>.ics</span>
                      </>
                    )}
                  </button>

                  {booking.status === 'confirmed' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openReschedule(booking)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
                      >
                        <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reschedule</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCancellingId(booking.id);
                          setCancelReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cal-error-text)] hover:bg-[var(--cal-error-bg)]"
                      >
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Cancel</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onRestoreBooking(booking.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs font-semibold text-[var(--cal-text-emphasis)] hover:bg-[var(--cal-bg-subtle)]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Restore</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cal-reschedule-title"
            className="w-full max-w-md rounded-xl border border-[var(--cal-border)] bg-[var(--cal-bg)] p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="cal-reschedule-title" className="text-sm font-bold text-[var(--cal-text-emphasis)]">
                  Reschedule Booking
                </h2>
                <p className="mt-0.5 text-xs text-[var(--cal-text-subtle)]">
                  {rescheduleTarget.eventTypeTitle} with {rescheduleTarget.attendeeName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                aria-label="Close reschedule dialog"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div>
                <label htmlFor="resched-date" className="mb-1 block font-semibold text-[var(--cal-text)]">
                  Pick a new date ({viewerTimezone})
                </label>
                <input
                  id="resched-date"
                  type="date"
                  value={rescheduleDate}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)]"
                />
              </div>

              <div>
                <div className="mb-1.5 font-semibold text-[var(--cal-text)]">
                  Available conflict-free slots ({rescheduleSlots.length})
                </div>
                {rescheduleSlots.length === 0 ? (
                  <p className="rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg-muted)] p-3 text-[11px] text-[var(--cal-text-subtle)]">
                    No open slots on {rescheduleDate}. Choose another weekday or check date overrides.
                  </p>
                ) : (
                  <div className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-1">
                    {rescheduleSlots.map((slot) => (
                      <button
                        key={slot.startIso}
                        type="button"
                        onClick={() => {
                          onRescheduleBooking(rescheduleTarget.id, slot.startIso, slot.endIso);
                          setRescheduleTarget(null);
                        }}
                        className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2 py-2 font-mono text-[11px] font-semibold text-[var(--cal-text-emphasis)] hover:border-[var(--cal-brand)] hover:bg-[var(--cal-brand)] hover:text-[var(--cal-brand-text)]"
                      >
                        {formatSlotTime(slot.startIso, viewerTimezone, timeFormat)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
