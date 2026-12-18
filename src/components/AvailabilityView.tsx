import {
  CalendarOff,
  Clock,
  Copy,
  Globe,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { computeWeeklyAvailableHours, createId, parseTimeToMinutes } from '../cal/engine';
import { createDefaultWeeklyAvailability } from '../cal/starterData';
import {
  addDaysToDateStr,
  formatTimezoneOffsetLabel,
  getZonedDateKey,
  IANA_TIMEZONES,
} from '../cal/timezones';
import {
  DAY_LABELS,
  DAY_ORDER,
  type AvailabilitySchedule,
  type DateOverride,
  type DayOfWeek,
  type TimeInterval,
} from '../cal/types';

export interface AvailabilityViewProps {
  readonly schedules: readonly AvailabilitySchedule[];
  readonly activeScheduleId: string;
  readonly onSelectSchedule: (id: string) => void;
  readonly onUpdateSchedule: (schedule: AvailabilitySchedule) => void;
  readonly onCreateSchedule: (schedule: AvailabilitySchedule) => void;
  readonly onSetDefaultSchedule: (id: string) => void;
  readonly onDeleteSchedule: (id: string) => void;
}

const TIME_OPTIONS: readonly string[] = Array.from({ length: 48 }, (_, idx) => {
  const h = String(Math.floor(idx / 2)).padStart(2, '0');
  const m = idx % 2 === 0 ? '00' : '30';
  return `${h}:${m}`;
});

export function AvailabilityView({
  schedules,
  activeScheduleId,
  onSelectSchedule,
  onUpdateSchedule,
  onCreateSchedule,
  onSetDefaultSchedule,
  onDeleteSchedule,
}: AvailabilityViewProps) {
  const activeSchedule = useMemo(
    () => schedules.find((s) => s.id === activeScheduleId) ?? schedules[0],
    [schedules, activeScheduleId],
  );

  const [newScheduleName, setNewScheduleName] = useState('');
  const [showNewSchedule, setShowNewSchedule] = useState(false);

  // Date override form state
  const defaultOverrideDate = useMemo(
    () => addDaysToDateStr(getZonedDateKey(new Date().toISOString(), activeSchedule.timezone), 3),
    [activeSchedule.timezone],
  );
  const [ovrDate, setOvrDate] = useState(defaultOverrideDate);
  const [ovrUnavailable, setOvrUnavailable] = useState(true);
  const [ovrStart, setOvrStart] = useState('10:00');
  const [ovrEnd, setOvrEnd] = useState('14:00');
  const [ovrLabel, setOvrLabel] = useState('');
  const [ovrError, setOvrError] = useState('');

  const weeklyHours = useMemo(
    () => computeWeeklyAvailableHours(activeSchedule),
    [activeSchedule],
  );

  const liveClockInTz = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone: activeSchedule.timezone,
        weekday: 'short',
        hour: 'numeric',
        minute: '2-digit',
      }).format(new Date());
    } catch {
      return '';
    }
  }, [activeSchedule.timezone]);

  const toggleDay = (dow: DayOfWeek) => {
    const current = activeSchedule.weekly[dow];
    const nextEnabled = !current.enabled;
    const nextIntervals =
      nextEnabled && current.intervals.length === 0
        ? [{ start: '09:00', end: '17:00' }]
        : current.intervals;

    onUpdateSchedule({
      ...activeSchedule,
      weekly: {
        ...activeSchedule.weekly,
        [dow]: { enabled: nextEnabled, intervals: nextIntervals },
      },
    });
  };

  const updateInterval = (
    dow: DayOfWeek,
    idx: number,
    patch: Partial<TimeInterval>,
  ) => {
    const current = activeSchedule.weekly[dow];
    const nextIntervals = current.intervals.map((iv, i) =>
      i === idx ? { ...iv, ...patch } : iv,
    );
    onUpdateSchedule({
      ...activeSchedule,
      weekly: {
        ...activeSchedule.weekly,
        [dow]: { ...current, intervals: nextIntervals },
      },
    });
  };

  const addShift = (dow: DayOfWeek) => {
    const current = activeSchedule.weekly[dow];
    const lastEnd = current.intervals[current.intervals.length - 1]?.end ?? '12:00';
    const lastMin = parseTimeToMinutes(lastEnd);
    const nextStartMin = Math.min(22 * 60, Math.max(9 * 60, lastMin + 60));
    const nextEndMin = Math.min(23 * 60 + 30, nextStartMin + 180);
    const fmt = (m: number) =>
      `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

    onUpdateSchedule({
      ...activeSchedule,
      weekly: {
        ...activeSchedule.weekly,
        [dow]: {
          enabled: true,
          intervals: [...current.intervals, { start: fmt(nextStartMin), end: fmt(nextEndMin) }],
        },
      },
    });
  };

  const removeShift = (dow: DayOfWeek, idx: number) => {
    const current = activeSchedule.weekly[dow];
    const nextIntervals = current.intervals.filter((_, i) => i !== idx);
    onUpdateSchedule({
      ...activeSchedule,
      weekly: {
        ...activeSchedule.weekly,
        [dow]: {
          enabled: nextIntervals.length > 0 ? current.enabled : false,
          intervals: nextIntervals,
        },
      },
    });
  };

  const copyMondayToWeekdays = () => {
    const monday = activeSchedule.weekly[1];
    onUpdateSchedule({
      ...activeSchedule,
      weekly: {
        ...activeSchedule.weekly,
        2: { enabled: monday.enabled, intervals: monday.intervals.map((iv) => ({ ...iv })) },
        3: { enabled: monday.enabled, intervals: monday.intervals.map((iv) => ({ ...iv })) },
        4: { enabled: monday.enabled, intervals: monday.intervals.map((iv) => ({ ...iv })) },
        5: { enabled: monday.enabled, intervals: monday.intervals.map((iv) => ({ ...iv })) },
      },
    });
  };

  const handleAddOverride = (e: React.FormEvent) => {
    e.preventDefault();
    setOvrError('');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ovrDate)) {
      setOvrError('Choose a valid calendar date.');
      return;
    }
    if (!ovrUnavailable && parseTimeToMinutes(ovrEnd) <= parseTimeToMinutes(ovrStart)) {
      setOvrError('End time must be after start time.');
      return;
    }
    const nextOverride: DateOverride = {
      id: createId('ovr'),
      date: ovrDate,
      unavailable: ovrUnavailable,
      intervals: ovrUnavailable ? [] : [{ start: ovrStart, end: ovrEnd }],
      ...(ovrLabel.trim() ? { label: ovrLabel.trim() } : {}),
    };
    const withoutSameDate = activeSchedule.overrides.filter((o) => o.date !== ovrDate);
    onUpdateSchedule({
      ...activeSchedule,
      overrides: [...withoutSameDate, nextOverride].sort((a, b) => a.date.localeCompare(b.date)),
    });
    setOvrLabel('');
  };

  const handleRemoveOverride = (id: string) => {
    onUpdateSchedule({
      ...activeSchedule,
      overrides: activeSchedule.overrides.filter((o) => o.id !== id),
    });
  };

  const handleCreateSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newScheduleName.trim()) return;
    const created: AvailabilitySchedule = {
      id: createId('sched'),
      name: newScheduleName.trim(),
      timezone: activeSchedule.timezone,
      isDefault: false,
      weekly: createDefaultWeeklyAvailability(),
      overrides: [],
    };
    onCreateSchedule(created);
    setNewScheduleName('');
    setShowNewSchedule(false);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[var(--cal-text-emphasis)]">
            Availability
          </h1>
          <p className="mt-1 text-sm text-[var(--cal-text-subtle)]">
            Define weekly working hours, multi-shift days, IANA timezones, and date-specific overrides.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowNewSchedule((v) => !v)}
          className="cal-shadow-button inline-flex items-center gap-1.5 rounded-lg bg-[var(--cal-brand)] px-3.5 py-2 text-xs font-semibold text-[var(--cal-brand-text)] hover:bg-[var(--cal-brand-hover)]"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>New Schedule</span>
        </button>
      </div>

      {/* Optional New Schedule Bar */}
      {showNewSchedule && (
        <form
          onSubmit={handleCreateSchedule}
          className="cal-card flex flex-wrap items-center gap-2.5 p-3.5"
        >
          <input
            type="text"
            value={newScheduleName}
            onChange={(e) => setNewScheduleName(e.target.value)}
            placeholder="Schedule name (e.g. Evening Coaching Hours)"
            className="min-w-[240px] flex-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-1.5 text-xs text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-[var(--cal-brand)] px-3.5 py-1.5 text-xs font-semibold text-[var(--cal-brand-text)]"
          >
            Create
          </button>
          <button
            type="button"
            onClick={() => setShowNewSchedule(false)}
            className="rounded-lg border border-[var(--cal-border)] px-3 py-1.5 text-xs font-semibold text-[var(--cal-text-subtle)]"
          >
            Cancel
          </button>
        </form>
      )}

      {/* Schedule Selector Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {schedules.map((sched) => {
            const isSelected = sched.id === activeSchedule.id;
            return (
              <button
                key={sched.id}
                type="button"
                onClick={() => onSelectSchedule(sched.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isSelected
                    ? 'border-[var(--cal-brand)] bg-[var(--cal-brand)] text-[var(--cal-brand-text)]'
                    : 'border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] text-[var(--cal-text)] hover:border-[var(--cal-border)]'
                }`}
              >
                <span>{sched.name}</span>
                {sched.isDefault && (
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] ${
                      isSelected
                        ? 'bg-white/20 text-[var(--cal-brand-text)]'
                        : 'bg-[var(--cal-bg-subtle)] text-[var(--cal-text-subtle)]'
                    }`}
                  >
                    Default
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--cal-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--cal-text-subtle)] ring-1 ring-[var(--cal-border-subtle)]">
            <Clock className="h-3 w-3" aria-hidden="true" />
            {weeklyHours}h / week open
          </span>
          {!activeSchedule.isDefault && (
            <button
              type="button"
              onClick={() => onSetDefaultSchedule(activeSchedule.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
            >
              <Star className="h-3 w-3" aria-hidden="true" />
              Set Default
            </button>
          )}
          {schedules.length > 1 && (
            <button
              type="button"
              onClick={() => onDeleteSchedule(activeSchedule.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cal-error-text)] hover:bg-[var(--cal-error-bg)]"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Delete
            </button>
          )}
        </div>
      </div>

      {/* Main Two-Column Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Weekly Working Hours */}
        <div className="cal-card p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[var(--cal-text-emphasis)]">
                Weekly Hours
              </h2>
              <p className="text-xs text-[var(--cal-text-subtle)]">
                Add split shifts (e.g. morning &amp; afternoon blocks) on any enabled day.
              </p>
            </div>
            <button
              type="button"
              onClick={copyMondayToWeekdays}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
            >
              <Copy className="h-3 w-3" aria-hidden="true" />
              Copy Mon to Mon–Fri
            </button>
          </div>

          <div className="divide-y divide-[var(--cal-border-subtle)]">
            {DAY_ORDER.map((dow) => {
              const day = activeSchedule.weekly[dow];
              return (
                <div
                  key={dow}
                  className="flex flex-col gap-2.5 py-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="flex w-36 shrink-0 items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={day.enabled}
                      aria-label={`Toggle ${DAY_LABELS[dow].full} availability`}
                      onClick={() => toggleDay(dow)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                        day.enabled
                          ? 'border-[var(--cal-brand)] bg-[var(--cal-brand)]'
                          : 'border-[var(--cal-border)] bg-[var(--cal-bg-emphasis)]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                          day.enabled
                            ? 'translate-x-4 bg-[var(--cal-brand-text)]'
                            : 'translate-x-0.5 bg-[var(--cal-bg)]'
                        }`}
                      />
                    </button>
                    <span
                      className={`text-xs font-semibold ${
                        day.enabled
                          ? 'text-[var(--cal-text-emphasis)]'
                          : 'text-[var(--cal-text-muted)]'
                      }`}
                    >
                      {DAY_LABELS[dow].full}
                    </span>
                  </div>

                  {!day.enabled ? (
                    <div className="flex-1 pt-1 text-xs text-[var(--cal-text-muted)]">
                      Unavailable
                    </div>
                  ) : (
                    <div className="flex-1 space-y-2">
                      {day.intervals.map((iv, idx) => (
                        <div key={`${dow}-${idx}`} className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`${DAY_LABELS[dow].full} shift ${idx + 1} start`}
                            value={iv.start}
                            onChange={(e) => updateInterval(dow, idx, { start: e.target.value })}
                            className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--cal-text-emphasis)]"
                          >
                            {TIME_OPTIONS.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                          <span className="text-xs text-[var(--cal-text-muted)]">–</span>
                          <select
                            aria-label={`${DAY_LABELS[dow].full} shift ${idx + 1} end`}
                            value={iv.end}
                            onChange={(e) => updateInterval(dow, idx, { end: e.target.value })}
                            className="rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 font-mono text-xs text-[var(--cal-text-emphasis)]"
                          >
                            {TIME_OPTIONS.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={() => addShift(dow)}
                            title="Add another shift"
                            aria-label={`Add shift to ${DAY_LABELS[dow].full}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--cal-border-subtle)] text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          {day.intervals.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeShift(dow, idx)}
                              title="Remove shift"
                              aria-label={`Remove shift ${idx + 1} on ${DAY_LABELS[dow].full}`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--cal-text-subtle)] hover:bg-[var(--cal-error-bg)] hover:text-[var(--cal-error-text)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Sidebar: Timezone & Date Overrides */}
        <div className="space-y-5">
          {/* IANA Timezone Card */}
          <div className="cal-card p-5">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--cal-text-subtle)]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[var(--cal-text-emphasis)]">Timezone</h2>
            </div>
            <p className="mt-1 text-xs text-[var(--cal-text-subtle)]">
              Host schedule timezone used for computing bookable windows.
            </p>
            <select
              aria-label="Schedule IANA timezone"
              data-testid="cal-schedule-timezone-select"
              value={activeSchedule.timezone}
              onChange={(e) =>
                onUpdateSchedule({
                  ...activeSchedule,
                  timezone: e.target.value,
                })
              }
              className="mt-3 w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-3 py-2 text-xs font-medium text-[var(--cal-text-emphasis)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
            >
              {IANA_TIMEZONES.map((tz) => (
                <option key={tz.id} value={tz.id}>
                  {tz.id} ({formatTimezoneOffsetLabel(tz.id)})
                </option>
              ))}
            </select>
            <p className="mt-2 font-mono text-[11px] text-[var(--cal-text-subtle)]">
              Current local time: {liveClockInTz}
            </p>
          </div>

          {/* Date Overrides Card */}
          <div className="cal-card p-5">
            <div className="flex items-center gap-2">
              <CalendarOff className="h-4 w-4 text-[var(--cal-text-subtle)]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-[var(--cal-text-emphasis)]">Date Overrides</h2>
            </div>
            <p className="mt-1 text-xs text-[var(--cal-text-subtle)]">
              Block holidays or set custom working hours for specific dates.
            </p>

            <form onSubmit={handleAddOverride} className="mt-3.5 space-y-2.5 text-xs">
              {ovrError && (
                <div className="rounded-md border border-[var(--cal-error-border)] bg-[var(--cal-error-bg)] px-2.5 py-1.5 text-[11px] text-[var(--cal-error-text)]">
                  {ovrError}
                </div>
              )}

              <div>
                <label htmlFor="ovr-date" className="mb-1 block font-medium text-[var(--cal-text)]">
                  Date
                </label>
                <input
                  id="ovr-date"
                  type="date"
                  value={ovrDate}
                  onChange={(e) => setOvrDate(e.target.value)}
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs text-[var(--cal-text-emphasis)]"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-[var(--cal-text)]">
                <input
                  type="checkbox"
                  checked={ovrUnavailable}
                  onChange={(e) => setOvrUnavailable(e.target.checked)}
                />
                <span>Mark entire day unavailable (Holiday / Blocked)</span>
              </label>

              {!ovrUnavailable && (
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Override start time"
                    value={ovrStart}
                    onChange={(e) => setOvrStart(e.target.value)}
                    className="flex-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2 py-1.5 font-mono text-xs text-[var(--cal-text-emphasis)]"
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <span className="text-[var(--cal-text-muted)]">–</span>
                  <select
                    aria-label="Override end time"
                    value={ovrEnd}
                    onChange={(e) => setOvrEnd(e.target.value)}
                    className="flex-1 rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2 py-1.5 font-mono text-xs text-[var(--cal-text-emphasis)]"
                  >
                    {TIME_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <input
                type="text"
                value={ovrLabel}
                onChange={(e) => setOvrLabel(e.target.value)}
                placeholder="Optional label (e.g. Company Offsite)"
                className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1.5 text-xs text-[var(--cal-text-emphasis)] placeholder:text-[var(--cal-text-muted)]"
              />

              <button
                type="submit"
                className="w-full rounded-lg border border-[var(--cal-brand)] bg-[var(--cal-brand)] py-1.5 text-xs font-semibold text-[var(--cal-brand-text)] hover:bg-[var(--cal-brand-hover)]"
              >
                Add Date Override
              </button>
            </form>

            {/* Existing Overrides List */}
            <div className="mt-4 space-y-2 border-t border-[var(--cal-border-subtle)] pt-3">
              {activeSchedule.overrides.length === 0 ? (
                <p className="text-[11px] text-[var(--cal-text-muted)]">
                  No date overrides configured.
                </p>
              ) : (
                activeSchedule.overrides.map((ov) => (
                  <div
                    key={ov.id}
                    className="flex items-start justify-between gap-2 rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg-muted)] px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-semibold text-[var(--cal-text-emphasis)]">
                        {ov.date}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--cal-text-subtle)]">
                        {ov.unavailable
                          ? 'Unavailable all day'
                          : ov.intervals.map((i) => `${i.start} – ${i.end}`).join(', ')}
                      </div>
                      {ov.label && (
                        <div className="mt-0.5 text-[11px] font-medium text-[var(--cal-text)]">
                          {ov.label}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveOverride(ov.id)}
                      aria-label={`Remove override for ${ov.date}`}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--cal-text-subtle)] hover:bg-[var(--cal-error-bg)] hover:text-[var(--cal-error-text)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
