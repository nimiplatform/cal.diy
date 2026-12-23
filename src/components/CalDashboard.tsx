import { useState } from 'react';
import {
  Calendar,
  Clock,
  Download,
  ListChecks,
  LogOut,
  Plus,
  RefreshCw,
  Sparkles,
  Check,
  XCircle,
  CalendarClock,
} from 'lucide-react';
import {
  cancelBooking,
  confirmBooking,
  createConfirmedBooking,
  createConfirmedEventType,
  declineBooking,
  rescheduleBooking,
} from '../cal/api';
import { downloadBookingIcs } from '../cal/ics';
import type { CalBooking, CalConnectionInfo, CalLiveSnapshot } from '../cal/types';
import { CalLogoMark } from './CalLogo';

type TabId = 'bookings' | 'event-types' | 'schedules';

interface PendingAction {
  readonly kind: 'confirm' | 'decline' | 'cancel' | 'reschedule';
  readonly booking: CalBooking;
}

interface CalDashboardProps {
  readonly connection: CalConnectionInfo;
  readonly snapshot: CalLiveSnapshot | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly onRefresh: () => Promise<void>;
  readonly onDisconnect: () => Promise<void>;
  readonly onOpenAi: () => void;
}

export function CalDashboard({
  connection,
  snapshot,
  loading,
  error,
  onRefresh,
  onDisconnect,
  onOpenAi,
}: CalDashboardProps) {
  const [tab, setTab] = useState<TabId>('bookings');
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [rescheduleStart, setRescheduleStart] = useState('');
  const [mutating, setMutating] = useState(false);
  const [mutationError, setMutationError] = useState<string | null>(null);

  // New Booking Draft Modal (explicitly confirmed before POST)
  const [showNewBooking, setShowNewBooking] = useState(false);
  const [newBookingEventTypeId, setNewBookingEventTypeId] = useState('');
  const [newBookingStart, setNewBookingStart] = useState('');
  const [newAttendeeName, setNewAttendeeName] = useState('');
  const [newAttendeeEmail, setNewAttendeeEmail] = useState('');

  // New Event Type Draft Modal (explicitly confirmed before POST)
  const [showNewEventType, setShowNewEventType] = useState(false);
  const [etTitle, setEtTitle] = useState('');
  const [etSlug, setEtSlug] = useState('');
  const [etDuration, setEtDuration] = useState('30');
  const [etDescription, setEtDescription] = useState('');

  const executeConfirmedAction = async () => {
    if (!pendingAction) return;
    setMutating(true);
    setMutationError(null);
    try {
      const { kind, booking } = pendingAction;
      if (kind === 'confirm') {
        await confirmBooking(connection.proxyBaseUrl, booking.uid);
      } else if (kind === 'decline') {
        await declineBooking(connection.proxyBaseUrl, booking.uid, actionReason);
      } else if (kind === 'cancel') {
        await cancelBooking(connection.proxyBaseUrl, booking.uid, actionReason);
      } else if (kind === 'reschedule') {
        if (!rescheduleStart.trim()) throw new Error('Please enter a new ISO start time.');
        await rescheduleBooking(connection.proxyBaseUrl, booking.uid, {
          start: new Date(rescheduleStart).toISOString(),
          reschedulingReason: actionReason.trim() || undefined,
        });
      }
      setPendingAction(null);
      setActionReason('');
      setRescheduleStart('');
      await onRefresh();
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : 'Booking update failed.');
    } finally {
      setMutating(false);
    }
  };

  const handleCreateBooking = async () => {
    setMutating(true);
    setMutationError(null);
    try {
      const eventTypeId = Number(newBookingEventTypeId || snapshot?.eventTypes[0]?.id || 0);
      if (!eventTypeId) throw new Error('Select a valid Event Type.');
      await createConfirmedBooking(connection.proxyBaseUrl, {
        eventTypeId,
        start: new Date(newBookingStart).toISOString(),
        attendee: {
          name: newAttendeeName.trim(),
          email: newAttendeeEmail.trim(),
          timeZone: snapshot?.me.timeZone || 'UTC',
        },
      });
      setShowNewBooking(false);
      setNewAttendeeName('');
      setNewAttendeeEmail('');
      setNewBookingStart('');
      await onRefresh();
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : 'Failed to create booking.');
    } finally {
      setMutating(false);
    }
  };

  const handleCreateEventType = async () => {
    setMutating(true);
    setMutationError(null);
    try {
      await createConfirmedEventType(connection.proxyBaseUrl, {
        title: etTitle.trim(),
        slug: etSlug.trim() || etTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        lengthInMinutes: Math.max(5, Number(etDuration) || 30),
        description: etDescription.trim() || undefined,
      });
      setShowNewEventType(false);
      setEtTitle('');
      setEtSlug('');
      setEtDescription('');
      await onRefresh();
    } catch (err) {
      setMutationError(err instanceof Error ? err.message : 'Failed to create event type.');
    } finally {
      setMutating(false);
    }
  };

  return (
    <div className="min-h-full flex flex-col">
      <header className="bg-[var(--cal-bg)] border-b border-[var(--cal-border-subtle)] px-5 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <CalLogoMark className="h-8 w-8 shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-sm truncate">
              {snapshot?.me.name || connection.label} · Cal.diy API v2
            </div>
            <div className="text-xs text-[var(--cal-text-subtle)] truncate">
              {connection.serverOrigin}
              {snapshot?.me.timeZone ? ` · ${snapshot.me.timeZone}` : ''}
              {connection.sessionOnly ? ' · Session-only key' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--cal-border)] text-xs font-medium hover:bg-[var(--cal-bg-subtle)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onOpenAi}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--cal-brand)] text-[var(--cal-brand-text)] text-xs font-medium hover:bg-[var(--cal-brand-hover)]"
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Scheduler
          </button>
          <button
            type="button"
            onClick={() => void onDisconnect()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--cal-border)] text-xs font-medium hover:bg-[var(--cal-bg-subtle)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Disconnect
          </button>
        </div>
      </header>

      <nav className="bg-[var(--cal-bg)] border-b border-[var(--cal-border-subtle)] px-5 flex items-center gap-4 text-sm">
        {(
          [
            ['bookings', 'Bookings', Calendar, snapshot?.bookings.length ?? 0],
            ['event-types', 'Event Types', ListChecks, snapshot?.eventTypes.length ?? 0],
            ['schedules', 'Availability', Clock, snapshot?.schedules.length ?? 0],
          ] as const
        ).map(([id, title, Icon, count]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`py-2.5 inline-flex items-center gap-2 border-b-2 font-medium ${
              tab === id
                ? 'border-[var(--cal-brand)] text-[var(--cal-text-emphasis)]'
                : 'border-transparent text-[var(--cal-text-subtle)] hover:text-[var(--cal-text)]'
            }`}
          >
            <Icon className="h-4 w-4" />
            {title}
            <span className="text-xs px-1.5 py-0.5 rounded bg-[var(--cal-bg-subtle)]">{count}</span>
          </button>
        ))}
      </nav>

      <main className="flex-1 p-5 max-w-5xl w-full mx-auto space-y-4">
        {(error || mutationError) && (
          <div className="rounded-lg border border-[var(--cal-error-border)] bg-[var(--cal-error-bg)] px-4 py-3 text-sm text-[var(--cal-error-text)]">
            {error || mutationError}
          </div>
        )}

        {tab === 'bookings' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Live Bookings</h2>
              <button
                type="button"
                onClick={() => {
                  setNewBookingEventTypeId(String(snapshot?.eventTypes[0]?.id ?? ''));
                  setShowNewBooking(true);
                }}
                disabled={!snapshot || snapshot.eventTypes.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--cal-brand)] text-[var(--cal-brand-text)] text-xs font-medium disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                New Booking
              </button>
            </div>

            {!snapshot || snapshot.bookings.length === 0 ? (
              <div className="cal-card p-8 text-center text-sm text-[var(--cal-text-subtle)]">
                {loading ? 'Loading live bookings from Cal.diy API v2...' : 'No bookings returned by your Cal.diy server.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {snapshot.bookings.map((booking) => (
                  <div key={booking.uid} className="cal-card p-4 flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-sm">{booking.title}</span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--cal-bg-subtle)] uppercase">
                          {booking.status}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--cal-text-subtle)]">
                        {booking.start} → {booking.end}
                      </div>
                      {booking.attendees.length > 0 && (
                        <div className="text-xs text-[var(--cal-text)]">
                          Attendees: {booking.attendees.map((a) => `${a.name} <${a.email}>`).join(', ')}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => snapshot && downloadBookingIcs(booking, snapshot.me)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--cal-border)] text-xs hover:bg-[var(--cal-bg-subtle)]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        .ics
                      </button>
                      {booking.status.toLowerCase() === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setPendingAction({ kind: 'confirm', booking })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-emerald-600 text-emerald-700 text-xs"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingAction({ kind: 'decline', booking })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-600 text-amber-700 text-xs"
                          >
                            Decline
                          </button>
                        </>
                      )}
                      {booking.status.toLowerCase() !== 'cancelled' && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setRescheduleStart(booking.start.slice(0, 16));
                              setPendingAction({ kind: 'reschedule', booking });
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--cal-border)] text-xs hover:bg-[var(--cal-bg-subtle)]"
                          >
                            <CalendarClock className="h-3.5 w-3.5" />
                            Reschedule
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingAction({ kind: 'cancel', booking })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-red-400 text-red-700 text-xs"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === 'event-types' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Event Types</h2>
              <button
                type="button"
                onClick={() => setShowNewEventType(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--cal-brand)] text-[var(--cal-brand-text)] text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                New Event Type
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(snapshot?.eventTypes ?? []).map((et) => (
                <div key={et.id} className="cal-card p-4 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm">{et.title}</span>
                    <span className="text-xs px-2 py-0.5 rounded bg-[var(--cal-bg-subtle)]">
                      {et.lengthInMinutes} min
                    </span>
                  </div>
                  <div className="text-xs text-[var(--cal-text-subtle)]">/{et.slug}</div>
                  {et.description && <p className="text-xs text-[var(--cal-text)]">{et.description}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'schedules' && (
          <section className="space-y-3">
            <h2 className="text-base font-semibold">Availability Schedules</h2>
            <div className="space-y-3">
              {(snapshot?.schedules ?? []).map((sched) => (
                <div key={sched.id} className="cal-card p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm">
                      {sched.name} {sched.isDefault ? '(Default)' : ''}
                    </span>
                    <span className="text-xs text-[var(--cal-text-subtle)]">{sched.timeZone}</span>
                  </div>
                  <div className="space-y-1 text-xs">
                    {sched.availability.map((av, idx) => (
                      <div key={idx} className="flex items-center justify-between border-t border-[var(--cal-border-subtle)] pt-1">
                        <span>{av.days.join(', ')}</span>
                        <span>
                          {av.startTime} – {av.endTime}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {pendingAction && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="cal-card max-w-md w-full p-5 space-y-4">
            <h3 className="font-semibold text-base capitalize">
              Confirm {pendingAction.kind}: {pendingAction.booking.title}
            </h3>
            <p className="text-xs text-[var(--cal-text-subtle)]">
              This will send a live API v2 mutation to <strong>{connection.serverOrigin}</strong> and may
              notify external attendees.
            </p>
            {pendingAction.kind === 'reschedule' && (
              <div className="space-y-1">
                <label className="text-xs font-medium">New Start Date & Time</label>
                <input
                  type="datetime-local"
                  value={rescheduleStart}
                  onChange={(e) => setRescheduleStart(e.target.value)}
                  className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
                />
              </div>
            )}
            {pendingAction.kind !== 'confirm' && (
              <div className="space-y-1">
                <label className="text-xs font-medium">Reason (optional)</label>
                <input
                  type="text"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-3 py-1.5 rounded border border-[var(--cal-border)] text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating}
                onClick={() => void executeConfirmedAction()}
                className="px-3 py-1.5 rounded bg-[var(--cal-brand)] text-[var(--cal-brand-text)] text-xs font-medium"
              >
                {mutating ? 'Sending...' : `Confirm ${pendingAction.kind}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {showNewBooking && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="cal-card max-w-md w-full p-5 space-y-3">
            <h3 className="font-semibold text-base">Create Live Booking (Confirmed)</h3>
            <select
              value={newBookingEventTypeId}
              onChange={(e) => setNewBookingEventTypeId(e.target.value)}
              className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
            >
              {(snapshot?.eventTypes ?? []).map((et) => (
                <option key={et.id} value={et.id}>
                  {et.title} ({et.lengthInMinutes} min)
                </option>
              ))}
            </select>
            <input
              type="datetime-local"
              value={newBookingStart}
              onChange={(e) => setNewBookingStart(e.target.value)}
              className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              placeholder="Attendee name"
              value={newAttendeeName}
              onChange={(e) => setNewAttendeeName(e.target.value)}
              className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
            />
            <input
              type="email"
              placeholder="Attendee email"
              value={newAttendeeEmail}
              onChange={(e) => setNewAttendeeEmail(e.target.value)}
              className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewBooking(false)}
                className="px-3 py-1.5 rounded border border-[var(--cal-border)] text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating || !newBookingStart || !newAttendeeName.trim() || !newAttendeeEmail.trim()}
                onClick={() => void handleCreateBooking()}
                className="px-3 py-1.5 rounded bg-[var(--cal-brand)] text-[var(--cal-brand-text)] text-xs font-medium disabled:opacity-50"
              >
                {mutating ? 'Creating...' : 'Confirm & Create'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showNewEventType && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="cal-card max-w-md w-full p-5 space-y-3">
            <h3 className="font-semibold text-base">Create Event Type (Confirmed)</h3>
            <input
              type="text"
              placeholder="Title (e.g. Architecture Review)"
              value={etTitle}
              onChange={(e) => setEtTitle(e.target.value)}
              className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              placeholder="Slug (e.g. architecture-review)"
              value={etSlug}
              onChange={(e) => setEtSlug(e.target.value)}
              className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
            />
            <input
              type="number"
              min={5}
              max={480}
              value={etDuration}
              onChange={(e) => setEtDuration(e.target.value)}
              className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
            />
            <textarea
              rows={2}
              placeholder="Description (optional)"
              value={etDescription}
              onChange={(e) => setEtDescription(e.target.value)}
              className="w-full rounded border border-[var(--cal-border)] px-3 py-1.5 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewEventType(false)}
                className="px-3 py-1.5 rounded border border-[var(--cal-border)] text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={mutating || !etTitle.trim()}
                onClick={() => void handleCreateEventType()}
                className="px-3 py-1.5 rounded bg-[var(--cal-brand)] text-[var(--cal-brand-text)] text-xs font-medium disabled:opacity-50"
              >
                {mutating ? 'Creating...' : 'Confirm & Create'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
