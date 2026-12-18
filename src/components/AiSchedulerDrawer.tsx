import {
  AlertTriangle,
  CalendarPlus,
  Check,
  ClipboardCopy,
  FileText,
  PlusCircle,
  Sparkles,
  Square,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatBookingDateRange } from '../cal/timezones';
import {
  LOCATION_META,
  type Booking,
  type CalWorkspace,
  type EventType,
} from '../cal/types';
import {
  materializeBookingFromDraft,
  materializeEventTypeFromDraft,
  SLOT_SCHEDULER,
  streamAgendaPrepBrief,
  streamParseSchedulingRequest,
  type ParsedSchedulingDraft,
} from '../nimi/scheduler';

export type AiSchedulerTab = 'composer' | 'brief';

export interface AiSchedulerDrawerProps {
  readonly open: boolean;
  readonly workspace: CalWorkspace;
  readonly onClose: () => void;
  readonly onAddBooking: (booking: Booking) => void;
  readonly onAddEventType: (eventType: EventType) => void;
}

export const SAMPLE_BOOKING_NOTE =
  'Set up a 45-min Technical Discovery Call with Maya Lin (maya@horizonlabs.io) from Horizon Labs next Tuesday at 2pm EST about API integration';

const SAMPLE_EVENT_TYPE_NOTE =
  'Create a reusable 25-minute Onboarding Kickoff event type over video with 5m buffer before and 10m buffer after, asking for Team Size and Target Launch Date';

export function AiSchedulerDrawer({
  open,
  workspace,
  onClose,
  onAddBooking,
  onAddEventType,
}: AiSchedulerDrawerProps) {
  const [tab, setTab] = useState<AiSchedulerTab>('composer');

  // Tab 1: Natural-Language Composer
  const [noteInput, setNoteInput] = useState('');
  const [parseBusy, setParseBusy] = useState(false);
  const [rawStream, setRawStream] = useState('');
  const [draft, setDraft] = useState<ParsedSchedulingDraft | null>(null);

  // Tab 2: Agenda Prep & Time-Protection Brief
  const [briefFocus, setBriefFocus] = useState('');
  const [briefBusy, setBriefBusy] = useState(false);
  const [briefOutput, setBriefOutput] = useState('');
  const [copiedBrief, setCopiedBrief] = useState(false);

  const [errorMessage, setErrorMessage] = useState('');
  const abortRef = useRef<AbortController | null>(null);

  const anyBusy = parseBusy || briefBusy;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (document.activeElement?.tagName.toUpperCase() === 'NIMI-SHELL') return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const stopActive = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  if (!open) return null;

  const handleParse = async () => {
    if (!noteInput.trim()) return;
    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setParseBusy(true);
    setErrorMessage('');
    setRawStream('');
    setDraft(null);

    const outcome = await streamParseSchedulingRequest({
      noteText: noteInput,
      workspace,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => setRawStream(accumulated),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setParseBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'cancelled') {
      return;
    }
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }
    setDraft(outcome.draft);
  };

  const handleSaveDraft = () => {
    if (!draft) return;
    if (draft.kind === 'booking') {
      const booking = materializeBookingFromDraft(draft, workspace);
      onAddBooking(booking);
    } else {
      const eventType = materializeEventTypeFromDraft(draft);
      onAddEventType(eventType);
    }
    setDraft(null);
    setNoteInput('');
    onClose();
  };

  const handleGenerateBrief = async () => {
    stopActive();
    const controller = new AbortController();
    abortRef.current = controller;
    setBriefBusy(true);
    setErrorMessage('');
    setBriefOutput('');
    setCopiedBrief(false);

    const outcome = await streamAgendaPrepBrief({
      workspace,
      focusPrompt: briefFocus.trim() || undefined,
      signal: controller.signal,
      onDelta: (_delta, accumulated) => setBriefOutput(accumulated),
    });

    if (abortRef.current === controller) abortRef.current = null;
    setBriefBusy(false);

    if (outcome.status === 'connection-required' || outcome.status === 'cancelled') {
      return;
    }
    if (outcome.status === 'failed') {
      setErrorMessage(outcome.message);
      return;
    }
    setBriefOutput(outcome.brief);
  };

  const handleCopyBrief = async () => {
    if (!briefOutput) return;
    try {
      await navigator.clipboard.writeText(briefOutput);
      setCopiedBrief(true);
      window.setTimeout(() => setCopiedBrief(false), 1800);
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cal-ai-drawer-title"
        data-testid="cal-ai-drawer"
        className="flex h-full w-full max-w-xl flex-col border-l border-[var(--cal-border)] bg-[var(--cal-bg)] shadow-2xl"
      >
        {/* Header — ONLY location mounting <nimi-model-pill slot-id="scheduler"> */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cal-border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--cal-text-emphasis)]" aria-hidden="true" />
            <h2 id="cal-ai-drawer-title" className="text-sm font-bold text-[var(--cal-text-emphasis)]">
              AI Scheduling Assistant
            </h2>
          </div>

          <div className="flex items-center gap-2">
            <nimi-model-pill slot-id={SLOT_SCHEDULER} />
            <button
              type="button"
              onClick={() => {
                stopActive();
                onClose();
              }}
              aria-label="Close AI Scheduling Assistant"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--cal-text-subtle)] hover:bg-[var(--cal-bg-subtle)] hover:text-[var(--cal-text-emphasis)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Drawer Tabs */}
        <div className="flex border-b border-[var(--cal-border-subtle)] px-4 pt-2">
          <button
            type="button"
            data-testid="cal-ai-tab-composer"
            onClick={() => {
              setErrorMessage('');
              setTab('composer');
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              tab === 'composer'
                ? 'border-[var(--cal-brand)] text-[var(--cal-text-emphasis)]'
                : 'border-transparent text-[var(--cal-text-subtle)] hover:text-[var(--cal-text-emphasis)]'
            }`}
          >
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Booking &amp; Event Composer</span>
          </button>
          <button
            type="button"
            data-testid="cal-ai-tab-brief"
            onClick={() => {
              setErrorMessage('');
              setTab('brief');
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              tab === 'brief'
                ? 'border-[var(--cal-brand)] text-[var(--cal-text-emphasis)]'
                : 'border-transparent text-[var(--cal-text-subtle)] hover:text-[var(--cal-text-emphasis)]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Agenda Prep &amp; Time Protection</span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-xs">
          <p className="rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg-muted)] px-3 py-2 text-[11px] text-[var(--cal-text-subtle)]">
            Runs on demand via your selected Nimi Runtime model (`scheduler` slot). Review parsed times and agenda notes before saving.
          </p>

          {errorMessage && (
            <div
              role="alert"
              data-testid="cal-ai-error"
              className="rounded-lg border border-[var(--cal-error-border)] bg-[var(--cal-error-bg)] px-3 py-2 font-medium text-[var(--cal-error-text)]"
            >
              {errorMessage}
            </div>
          )}

          {tab === 'composer' && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="cal-ai-note"
                    className="font-semibold text-[var(--cal-text)]"
                  >
                    Paste an email, Slack message, or scheduling note
                  </label>
                  <button
                    type="button"
                    data-testid="cal-ai-sample-btn"
                    onClick={() => {
                      setNoteInput(SAMPLE_BOOKING_NOTE);
                      setErrorMessage('');
                    }}
                    className="rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
                  >
                    Use sample email
                  </button>
                </div>

                <textarea
                  id="cal-ai-note"
                  data-testid="cal-ai-input"
                  rows={4}
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder='e.g. "Set up a 45-min Technical Discovery Call with Maya Lin from Horizon Labs next Tuesday at 2pm EST about API integration"'
                  className="w-full rounded-xl border border-[var(--cal-border)] bg-[var(--cal-bg-muted)] p-3 text-xs leading-relaxed text-[var(--cal-text-emphasis)] placeholder:text-[var(--cal-text-muted)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                />

                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNoteInput(SAMPLE_EVENT_TYPE_NOTE);
                      setErrorMessage('');
                    }}
                    className="rounded-full border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] px-2.5 py-1 text-[11px] text-[var(--cal-text-subtle)] hover:border-[var(--cal-border)] hover:text-[var(--cal-text-emphasis)]"
                  >
                    Sample: Draft a 25-min Onboarding Event Type
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="cal-ai-parse-btn"
                  disabled={anyBusy || !noteInput.trim()}
                  onClick={() => void handleParse()}
                  className="cal-shadow-button inline-flex items-center gap-1.5 rounded-lg bg-[var(--cal-brand)] px-4 py-2 text-xs font-semibold text-[var(--cal-brand-text)] hover:bg-[var(--cal-brand-hover)] disabled:opacity-45"
                >
                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{parseBusy ? 'Parsing note...' : 'Parse into Schedule'}</span>
                </button>

                {parseBusy && (
                  <button
                    type="button"
                    onClick={stopActive}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--cal-error-text)] px-3 py-2 text-xs font-semibold text-white"
                  >
                    <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                    Stop
                  </button>
                )}
              </div>

              {parseBusy && rawStream && (
                <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--cal-border-subtle)] bg-[var(--cal-bg-muted)] p-3 font-mono text-[11px] text-[var(--cal-text-subtle)]">
                  {rawStream}
                </pre>
              )}

              {/* Parsed Booking Preview */}
              {draft && draft.kind === 'booking' && (
                <div
                  data-testid="cal-ai-booking-preview"
                  className="space-y-3 rounded-xl border border-[var(--cal-border)] bg-[var(--cal-bg-muted)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--cal-text-subtle)]">
                        Parsed Booking Draft
                      </span>
                      <h3 className="mt-0.5 text-sm font-bold text-[var(--cal-text-emphasis)]">
                        {draft.title}
                      </h3>
                    </div>
                    <button
                      type="button"
                      data-testid="cal-ai-save-booking-btn"
                      onClick={handleSaveDraft}
                      className="cal-shadow-button inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--cal-brand)] px-3.5 py-2 text-xs font-semibold text-[var(--cal-brand-text)] hover:bg-[var(--cal-brand-hover)]"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add Booking</span>
                    </button>
                  </div>

                  {draft.hasConflict && (
                    <div className="flex items-start gap-2 rounded-lg border border-[var(--cal-warn-border)] bg-[var(--cal-warn-bg)] px-3 py-2 text-[11px] text-[var(--cal-warn-text)]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Slot overlaps buffer or time of existing booking:{' '}
                        <strong>{draft.conflictingBookingTitle}</strong>. You can still add and reschedule in Bookings.
                      </span>
                    </div>
                  )}

                  <dl className="grid grid-cols-2 gap-2.5 rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] p-3 text-[11px]">
                    <div>
                      <dt className="text-[var(--cal-text-muted)]">Attendee</dt>
                      <dd className="font-semibold text-[var(--cal-text-emphasis)]">
                        {draft.attendeeName}
                        {draft.attendeeCompany ? ` · ${draft.attendeeCompany}` : ''}
                      </dd>
                      <dd className="text-[var(--cal-text-subtle)]">{draft.attendeeEmail}</dd>
                    </div>
                    <div>
                      <dt className="text-[var(--cal-text-muted)]">Date &amp; Time</dt>
                      <dd className="font-mono font-semibold text-[var(--cal-text-emphasis)]">
                        {(() => {
                          const fmt = formatBookingDateRange(
                            draft.startIso,
                            draft.endIso,
                            draft.timezone,
                            workspace.preferences.timeFormat,
                          );
                          return `${fmt.dateLabel} · ${fmt.timeRange} ${fmt.tzShort}`;
                        })()}
                      </dd>
                      <dd className="text-[var(--cal-text-subtle)]">
                        {draft.durationMinutes} min · {draft.timezone}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--cal-text-muted)]">Location</dt>
                      <dd className="font-medium text-[var(--cal-text)]">
                        {LOCATION_META[draft.locationType].label}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--cal-text-muted)]">Notes</dt>
                      <dd className="text-[var(--cal-text-subtle)]">{draft.notes}</dd>
                    </div>
                  </dl>
                </div>
              )}

              {/* Parsed Event Type Preview */}
              {draft && draft.kind === 'event_type' && (
                <div className="space-y-3 rounded-xl border border-[var(--cal-border)] bg-[var(--cal-bg-muted)] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--cal-text-subtle)]">
                        Parsed Event Type Draft
                      </span>
                      <h3 className="mt-0.5 text-sm font-bold text-[var(--cal-text-emphasis)]">
                        {draft.title}
                      </h3>
                      <p className="font-mono text-[11px] text-[var(--cal-text-subtle)]">
                        /{workspace.host.username}/{draft.slug}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-testid="cal-ai-save-booking-btn"
                      onClick={handleSaveDraft}
                      className="cal-shadow-button inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--cal-brand)] px-3.5 py-2 text-xs font-semibold text-[var(--cal-brand-text)] hover:bg-[var(--cal-brand-hover)]"
                    >
                      <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Add Event Type</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-[var(--cal-text-subtle)]">{draft.description}</p>
                  <div className="flex flex-wrap gap-2 text-[11px] text-[var(--cal-text)]">
                    <span className="rounded bg-[var(--cal-bg)] px-2 py-0.5 font-medium ring-1 ring-[var(--cal-border-subtle)]">
                      {draft.durationMinutes} min
                    </span>
                    <span className="rounded bg-[var(--cal-bg)] px-2 py-0.5 font-medium ring-1 ring-[var(--cal-border-subtle)]">
                      Buffers: {draft.bufferBeforeMinutes}m / {draft.bufferAfterMinutes}m
                    </span>
                    <span className="rounded bg-[var(--cal-bg)] px-2 py-0.5 font-medium ring-1 ring-[var(--cal-border-subtle)]">
                      {LOCATION_META[draft.locationType].label}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'brief' && (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="cal-ai-brief-focus"
                  className="mb-1.5 block font-semibold text-[var(--cal-text)]"
                >
                  Optional scheduling focus
                </label>
                <input
                  id="cal-ai-brief-focus"
                  type="text"
                  value={briefFocus}
                  onChange={(e) => setBriefFocus(e.target.value)}
                  placeholder="e.g. Protect two 2-hour morning deep-work blocks and flag demo prep"
                  className="w-full rounded-lg border border-[var(--cal-border)] bg-[var(--cal-bg-muted)] px-3 py-2 text-xs text-[var(--cal-text-emphasis)] placeholder:text-[var(--cal-text-muted)] focus:border-[var(--cal-text-emphasis)] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="cal-ai-brief-btn"
                  disabled={anyBusy}
                  onClick={() => void handleGenerateBrief()}
                  className="cal-shadow-button inline-flex items-center gap-1.5 rounded-lg bg-[var(--cal-brand)] px-4 py-2 text-xs font-semibold text-[var(--cal-brand-text)] hover:bg-[var(--cal-brand-hover)] disabled:opacity-45"
                >
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{briefBusy ? 'Preparing brief...' : 'Generate Agenda & Focus Brief'}</span>
                </button>
                {briefBusy && (
                  <button
                    type="button"
                    onClick={stopActive}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--cal-error-text)] px-3 py-2 text-xs font-semibold text-white"
                  >
                    <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                    Stop
                  </button>
                )}
              </div>

              {briefOutput && (
                <div className="space-y-2 rounded-xl border border-[var(--cal-border-subtle)] bg-[var(--cal-bg-muted)] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--cal-text-subtle)]">
                      Agenda Prep &amp; Time-Protection Brief
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyBrief()}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--cal-border)] bg-[var(--cal-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--cal-text)] hover:bg-[var(--cal-bg-subtle)]"
                    >
                      {copiedBrief ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--cal-success-text)]" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <ClipboardCopy className="h-3 w-3" aria-hidden="true" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                  <div
                    data-testid="cal-ai-brief-output"
                    className="max-h-[420px] overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--cal-border-subtle)] bg-[var(--cal-bg)] p-3.5 text-xs leading-relaxed text-[var(--cal-text-emphasis)]"
                  >
                    {briefOutput}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
