import type {
  NimiLocalAppTextMessage,
  NimiLocalAppTextTurnEvent,
} from '@nimiplatform/sdk/app';
import {
  checkBookingConflict,
  classifyBookings,
  computeWeeklyAvailableHours,
  createId,
  parseTimeToMinutes,
  slugifyTitle,
} from '../cal/engine';
import {
  addDaysToDateStr,
  formatBookingDateRange,
  getDayOfWeekForDateStr,
  getZonedDateKey,
  normalizeTimezoneInput,
  zonedDateTimeToUtcIso,
} from '../cal/timezones';
import {
  LOCATION_META,
  type Booking,
  type CalWorkspace,
  type CustomQuestion,
  type EventType,
  type LocationType,
  type RecurrenceRule,
} from '../cal/types';
import {
  guardNimiRuntime,
  isNimiConnectionRequiredResult,
  registerActiveNimiOperation,
  type RequireRuntimeFn,
} from './runtime';

export const SLOT_SCHEDULER = 'scheduler';

export interface ParsedBookingDraft {
  readonly kind: 'booking';
  readonly title: string;
  readonly eventTypeId: string;
  readonly eventTypeTitle: string;
  readonly attendeeName: string;
  readonly attendeeEmail: string;
  readonly attendeeCompany?: string;
  readonly date: string; // YYYY-MM-DD in `timezone`
  readonly startTime: string; // HH:MM in `timezone`
  readonly durationMinutes: number;
  readonly timezone: string; // IANA
  readonly startIso: string;
  readonly endIso: string;
  readonly locationType: LocationType;
  readonly locationDetail: string;
  readonly notes: string;
  readonly recurrence: RecurrenceRule;
  readonly hasConflict: boolean;
  readonly conflictingBookingTitle: string | null;
}

export interface ParsedEventTypeDraft {
  readonly kind: 'event_type';
  readonly title: string;
  readonly slug: string;
  readonly description: string;
  readonly durationMinutes: number;
  readonly bufferBeforeMinutes: number;
  readonly bufferAfterMinutes: number;
  readonly locationType: LocationType;
  readonly locationDetail: string;
  readonly customQuestions: readonly CustomQuestion[];
}

export type ParsedSchedulingDraft = ParsedBookingDraft | ParsedEventTypeDraft;

export type ParseSchedulingOutcome =
  | { readonly status: 'completed'; readonly draft: ParsedSchedulingDraft; readonly rawText: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly message: string };

export type AgendaPrepOutcome =
  | { readonly status: 'completed'; readonly brief: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly message: string };

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first !== -1 && last > first) {
      try {
        const sliced = JSON.parse(candidate.slice(first, last + 1)) as unknown;
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function normalizeLocationType(raw: unknown): LocationType {
  if (typeof raw !== 'string') return 'video';
  const lowered = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (lowered === 'in_person' || lowered === 'onsite' || lowered === 'office' || lowered === 'person') {
    return 'in_person';
  }
  if (lowered === 'phone' || lowered === 'call' || lowered === 'tel') {
    return 'phone';
  }
  return 'video';
}

function normalizeRecurrence(raw: unknown): RecurrenceRule {
  if (typeof raw !== 'string') return 'none';
  const lowered = raw.trim().toLowerCase();
  if (lowered === 'weekly') return 'weekly';
  if (lowered === 'biweekly' || lowered === 'fortnightly') return 'biweekly';
  if (lowered === 'monthly') return 'monthly';
  return 'none';
}

function clampDuration(raw: unknown, fallback = 30): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(5, Math.min(240, Math.round(n)));
}

function clampBuffer(raw: unknown, fallback = 5): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.max(0, Math.min(60, Math.round(n)));
}

function normalizeTimeHHMM(raw: unknown, fallback = '14:00'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  const h24 = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (h24) {
    const h = Number.parseInt(h24[1], 10);
    const m = Number.parseInt(h24[2], 10);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  const h12 = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/i.exec(trimmed);
  if (h12) {
    let h = Number.parseInt(h12[1], 10);
    const m = h12[2] ? Number.parseInt(h12[2], 10) : 0;
    const ampm = h12[3].toLowerCase();
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }
  return fallback;
}

function resolveNextWeekdayDate(
  referenceDateStr: string,
  targetWeekday: number,
): string {
  const refDow = getDayOfWeekForDateStr(referenceDateStr);
  let delta = (targetWeekday - refDow + 7) % 7;
  if (delta === 0) delta = 7;
  return addDaysToDateStr(referenceDateStr, delta);
}

function inferDateFromText(text: string, referenceDateStr: string): string {
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch) return isoMatch[1];

  const lower = text.toLowerCase();
  if (lower.includes('tomorrow')) {
    return addDaysToDateStr(referenceDateStr, 1);
  }
  const dayNames: readonly [string, number][] = [
    ['sunday', 0],
    ['monday', 1],
    ['tuesday', 2],
    ['wednesday', 3],
    ['thursday', 4],
    ['friday', 5],
    ['saturday', 6],
  ];
  for (const [name, dow] of dayNames) {
    if (lower.includes(name)) {
      return resolveNextWeekdayDate(referenceDateStr, dow);
    }
  }
  return addDaysToDateStr(referenceDateStr, 2);
}

function inferEmailFromNameAndCompany(name: string, company?: string): string {
  const local = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '') || 'guest';
  const domain = company
    ? `${company.toLowerCase().replace(/[^a-z0-9]+/g, '')}.com`
    : 'example.com';
  return `${local}@${domain}`;
}

function matchBestEventType(
  workspace: CalWorkspace,
  requestedId: unknown,
  title: string,
  durationMinutes: number,
): EventType | null {
  if (typeof requestedId === 'string') {
    const exact = workspace.eventTypes.find((e) => e.id === requestedId);
    if (exact) return exact;
  }
  const lowerTitle = title.toLowerCase();
  const byTitle = workspace.eventTypes.find(
    (e) =>
      e.title.toLowerCase() === lowerTitle ||
      lowerTitle.includes(e.slug.replace(/-/g, ' ')),
  );
  if (byTitle) return byTitle;

  const byDuration = workspace.eventTypes.find(
    (e) => e.active && e.durationMinutes === durationMinutes,
  );
  return byDuration ?? workspace.eventTypes[0] ?? null;
}

/**
 * Parses model output (strict JSON) into a validated `ParsedBookingDraft` or `ParsedEventTypeDraft`,
 * computing exact UTC start/end timestamps and live buffer-conflict status against workspace bookings.
 * Returns `null` if the response contains no usable structured JSON or scheduling fields.
 */
export function parseAiSchedulingResponse(
  rawText: string,
  originalPrompt: string,
  workspace: CalWorkspace,
  referenceNowIso: string = new Date().toISOString(),
): ParsedSchedulingDraft | null {
  const obj = extractJsonObject(rawText);
  if (!obj) return null;

  const activeSchedule =
    workspace.schedules.find((s) => s.id === workspace.activeScheduleId) ?? workspace.schedules[0];
  const defaultTz = activeSchedule?.timezone ?? 'America/New_York';
  const referenceDateStr = getZonedDateKey(referenceNowIso, defaultTz);

  const kindRaw = typeof obj.kind === 'string' ? obj.kind.trim().toLowerCase() : 'booking';

  if (kindRaw === 'event_type' || kindRaw === 'eventtype') {
    const title =
      typeof obj.title === 'string' && obj.title.trim()
        ? obj.title.trim()
        : 'New Event Type';
    const durationMinutes = clampDuration(obj.durationMinutes ?? obj.duration, 30);
    const locationType = normalizeLocationType(obj.locationType ?? obj.location);
    const locationDetail =
      typeof obj.locationDetail === 'string' && obj.locationDetail.trim()
        ? obj.locationDetail.trim()
        : LOCATION_META[locationType].defaultDetail;

    const rawQuestions = Array.isArray(obj.customQuestions) ? obj.customQuestions : [];
    const customQuestions: CustomQuestion[] = [];
    for (const item of rawQuestions) {
      if (typeof item === 'string' && item.trim()) {
        customQuestions.push({
          id: createId('q'),
          label: item.trim(),
          type: 'text',
          required: false,
        });
      } else if (item && typeof item === 'object') {
        const q = item as Record<string, unknown>;
        const label = typeof q.label === 'string' && q.label.trim() ? q.label.trim() : '';
        if (!label) continue;
        customQuestions.push({
          id: createId('q'),
          label,
          type: q.type === 'textarea' || q.type === 'select' ? q.type : 'text',
          required: Boolean(q.required),
          ...(typeof q.placeholder === 'string' ? { placeholder: q.placeholder } : {}),
        });
      }
    }

    return {
      kind: 'event_type',
      title,
      slug:
        typeof obj.slug === 'string' && obj.slug.trim()
          ? slugifyTitle(obj.slug)
          : slugifyTitle(title),
      description:
        typeof obj.description === 'string' && obj.description.trim()
          ? obj.description.trim()
          : `Book a ${durationMinutes}-minute ${title} session.`,
      durationMinutes,
      bufferBeforeMinutes: clampBuffer(obj.bufferBeforeMinutes ?? obj.bufferBefore, 5),
      bufferAfterMinutes: clampBuffer(obj.bufferAfterMinutes ?? obj.bufferAfter, 10),
      locationType,
      locationDetail,
      customQuestions: customQuestions.slice(0, 6),
    };
  }

  // Booking draft path
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim()
      : typeof obj.eventTypeTitle === 'string' && obj.eventTypeTitle.trim()
        ? obj.eventTypeTitle.trim()
        : 'Scheduled Meeting';

  const durationMinutes = clampDuration(obj.durationMinutes ?? obj.duration, 30);
  const matchedEvent = matchBestEventType(workspace, obj.eventTypeId, title, durationMinutes);

  const attendeeName =
    typeof obj.attendeeName === 'string' && obj.attendeeName.trim()
      ? obj.attendeeName.trim()
      : typeof obj.attendee === 'string' && obj.attendee.trim()
        ? obj.attendee.trim()
        : 'Guest Attendee';

  const attendeeCompany =
    typeof obj.attendeeCompany === 'string' && obj.attendeeCompany.trim()
      ? obj.attendeeCompany.trim()
      : typeof obj.company === 'string' && obj.company.trim()
        ? obj.company.trim()
        : undefined;

  const emailRaw =
    typeof obj.attendeeEmail === 'string' && obj.attendeeEmail.includes('@')
      ? obj.attendeeEmail.trim()
      : typeof obj.email === 'string' && obj.email.includes('@')
        ? obj.email.trim()
        : inferEmailFromNameAndCompany(attendeeName, attendeeCompany);

  const timezone = normalizeTimezoneInput(
    typeof obj.timezone === 'string' ? obj.timezone : undefined,
    defaultTz,
  );

  const dateRaw =
    typeof obj.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.date.trim())
      ? obj.date.trim()
      : inferDateFromText(originalPrompt, referenceDateStr);

  const startTime = normalizeTimeHHMM(obj.startTime ?? obj.time, '14:00');
  const validatedTime = parseTimeToMinutes(startTime) >= 0 ? startTime : '14:00';

  const startIso = zonedDateTimeToUtcIso(dateRaw, validatedTime, timezone);
  const endIso = new Date(Date.parse(startIso) + durationMinutes * 60_000).toISOString();

  const locationType = normalizeLocationType(
    obj.locationType ?? obj.location ?? matchedEvent?.locationType,
  );
  const locationDetail =
    typeof obj.locationDetail === 'string' && obj.locationDetail.trim()
      ? obj.locationDetail.trim()
      : matchedEvent?.locationDetail ?? LOCATION_META[locationType].defaultDetail;

  const bufferBefore = matchedEvent?.bufferBeforeMinutes ?? 5;
  const bufferAfter = matchedEvent?.bufferAfterMinutes ?? 10;

  const conflict = checkBookingConflict({
    startIso,
    endIso,
    bufferBeforeMinutes: bufferBefore,
    bufferAfterMinutes: bufferAfter,
    bookings: workspace.bookings,
  });

  const notes =
    typeof obj.notes === 'string' && obj.notes.trim()
      ? obj.notes.trim()
      : typeof obj.topic === 'string' && obj.topic.trim()
        ? obj.topic.trim()
        : originalPrompt.trim();

  return {
    kind: 'booking',
    title,
    eventTypeId: matchedEvent?.id ?? 'evt_custom',
    eventTypeTitle: title,
    attendeeName,
    attendeeEmail: emailRaw,
    ...(attendeeCompany ? { attendeeCompany } : {}),
    date: dateRaw,
    startTime: validatedTime,
    durationMinutes,
    timezone,
    startIso,
    endIso,
    locationType,
    locationDetail,
    notes,
    recurrence: normalizeRecurrence(obj.recurrence),
    hasConflict: conflict.hasConflict,
    conflictingBookingTitle: conflict.conflictingBooking
      ? `${conflict.conflictingBooking.eventTypeTitle} with ${conflict.conflictingBooking.attendeeName}`
      : null,
  };
}

export function materializeBookingFromDraft(
  draft: ParsedBookingDraft,
  workspace: CalWorkspace,
  nowIso: string = new Date().toISOString(),
): Booking {
  const matchedEvent = workspace.eventTypes.find((e) => e.id === draft.eventTypeId);
  const id = createId('bk');
  return {
    id,
    uid: `${id}@cal.diy`,
    eventTypeId: matchedEvent?.id ?? draft.eventTypeId,
    eventTypeTitle: draft.title,
    durationMinutes: draft.durationMinutes,
    bufferBeforeMinutes: matchedEvent?.bufferBeforeMinutes ?? 5,
    bufferAfterMinutes: matchedEvent?.bufferAfterMinutes ?? 10,
    startIso: draft.startIso,
    endIso: draft.endIso,
    timezone: draft.timezone,
    locationType: draft.locationType,
    locationDetail: draft.locationDetail,
    attendeeName: draft.attendeeName,
    attendeeEmail: draft.attendeeEmail,
    ...(draft.attendeeCompany ? { attendeeCompany: draft.attendeeCompany } : {}),
    notes: draft.notes,
    status: 'confirmed',
    recurrence: draft.recurrence,
    ...(draft.recurrence !== 'none' ? { recurrenceCount: 4 } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function materializeEventTypeFromDraft(
  draft: ParsedEventTypeDraft,
  nowIso: string = new Date().toISOString(),
): EventType {
  return {
    id: createId('evt'),
    title: draft.title,
    slug: draft.slug,
    description: draft.description,
    durationMinutes: draft.durationMinutes,
    bufferBeforeMinutes: draft.bufferBeforeMinutes,
    bufferAfterMinutes: draft.bufferAfterMinutes,
    locationType: draft.locationType,
    locationDetail: draft.locationDetail,
    active: true,
    customQuestions: draft.customQuestions,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function buildSchedulingParseMessages(
  noteText: string,
  workspace: CalWorkspace,
  referenceNowIso: string = new Date().toISOString(),
): readonly NimiLocalAppTextMessage[] {
  const activeSchedule =
    workspace.schedules.find((s) => s.id === workspace.activeScheduleId) ?? workspace.schedules[0];
  const hostTz = activeSchedule?.timezone ?? 'America/New_York';
  const todayDate = getZonedDateKey(referenceNowIso, hostTz);
  const existingTypes = workspace.eventTypes.map((e) => ({
    id: e.id,
    title: e.title,
    durationMinutes: e.durationMinutes,
    locationType: e.locationType,
  }));

  return [
    {
      role: 'system',
      text:
        'You are Cal.diy AI Scheduling Assistant. Parse the user\'s email or scheduling note into ONLY a strict JSON object (no surrounding markdown prose). ' +
        'If the user wants to schedule a specific meeting with an attendee, return kind="booking":\n' +
        '{\n' +
        '  "kind": "booking",\n' +
        '  "title": "Meeting title (e.g. Technical Discovery Call)",\n' +
        '  "eventTypeId": "optional matching existing eventType id",\n' +
        '  "attendeeName": "Full Name",\n' +
        '  "attendeeEmail": "email@company.com",\n' +
        '  "attendeeCompany": "Company Name",\n' +
        '  "date": "YYYY-MM-DD",\n' +
        '  "startTime": "HH:MM (24-hour)",\n' +
        '  "durationMinutes": 45,\n' +
        '  "timezone": "Valid IANA timezone e.g. America/New_York",\n' +
        '  "locationType": "video | in_person | phone",\n' +
        '  "notes": "Concise agenda/context",\n' +
        '  "recurrence": "none | weekly | biweekly | monthly"\n' +
        '}\n' +
        'If the user is asking to create a reusable booking template / event type instead of a concrete attendee booking, return kind="event_type":\n' +
        '{\n' +
        '  "kind": "event_type",\n' +
        '  "title": "Event Type Title",\n' +
        '  "slug": "url-slug",\n' +
        '  "description": "Concise description",\n' +
        '  "durationMinutes": 30,\n' +
        '  "bufferBeforeMinutes": 5,\n' +
        '  "bufferAfterMinutes": 10,\n' +
        '  "locationType": "video | in_person | phone",\n' +
        '  "customQuestions": [{ "label": "Question text", "type": "text", "required": true }]\n' +
        '}',
    },
    {
      role: 'user',
      text:
        `Reference today (${hostTz}): ${todayDate} (ISO: ${referenceNowIso})\n` +
        `Host: ${workspace.host.name} (${workspace.host.email})\n` +
        `Existing Event Types: ${JSON.stringify(existingTypes)}\n\n` +
        `User note to parse:\n${noteText.trim()}`,
    },
  ];
}

export function buildAgendaPrepMessages(
  workspace: CalWorkspace,
  focusPrompt?: string,
  referenceNowIso: string = new Date().toISOString(),
): readonly NimiLocalAppTextMessage[] {
  const activeSchedule =
    workspace.schedules.find((s) => s.id === workspace.activeScheduleId) ?? workspace.schedules[0];
  const tz = activeSchedule?.timezone ?? 'America/New_York';
  const { upcoming } = classifyBookings(workspace.bookings, referenceNowIso);
  const weeklyHours = activeSchedule ? computeWeeklyAvailableHours(activeSchedule) : 35;

  const upcomingRows = upcoming.slice(0, 12).map((b) => {
    const formatted = formatBookingDateRange(b.startIso, b.endIso, tz, workspace.preferences.timeFormat);
    return {
      title: b.eventTypeTitle,
      when: `${formatted.dateLabel} · ${formatted.timeRange} ${formatted.tzShort}`,
      durationMinutes: b.durationMinutes,
      buffers: `${b.bufferBeforeMinutes}m before / ${b.bufferAfterMinutes}m after`,
      attendee: `${b.attendeeName}${b.attendeeCompany ? ` (${b.attendeeCompany})` : ''}`,
      recurrence: b.recurrence,
      notes: b.notes ?? '',
      customAnswers: b.customAnswers ?? {},
    };
  });

  return [
    {
      role: 'system',
      text:
        'You are Cal.diy AI Scheduling Strategist. Review the host\'s upcoming bookings and availability settings, then produce a crisp, practical executive brief with two sections:\n' +
        '1. **Upcoming Meeting Prep**: Concise, tailored prep bullet points for each upcoming meeting grounded in attendee notes and custom question answers.\n' +
        '2. **Time-Protection & Focus-Block Recommendations**: Actionable suggestions for deep-work blocks, buffer adjustments, or date overrides based on meeting clustering and weekly available hours.\n' +
        'Ground every item strictly in the provided bookings and schedule. Do not fabricate attendees or times.',
    },
    {
      role: 'user',
      text:
        `Host: ${workspace.host.name} (${workspace.host.title})\n` +
        `Schedule: ${activeSchedule?.name ?? 'Working Hours'} (${tz}, ${weeklyHours}h/week open)\n` +
        `Date Overrides: ${JSON.stringify(activeSchedule?.overrides ?? [])}\n` +
        (focusPrompt?.trim() ? `Host focus: ${focusPrompt.trim()}\n` : '') +
        `\nUpcoming Bookings (${upcomingRows.length}):\n${JSON.stringify(upcomingRows, null, 2)}`,
    },
  ];
}

async function streamSchedulerTurn(options: {
  readonly feature: string;
  readonly messages: readonly NimiLocalAppTextMessage[];
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<
  | { readonly status: 'completed'; readonly text: string }
  | { readonly status: 'connection-required' }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed'; readonly message: string }
> {
  const guardFn = options.requireRuntimeFn ?? guardNimiRuntime;
  const runtime = await guardFn({
    feature: options.feature,
    action: 'ai',
    slotId: SLOT_SCHEDULER,
    signal: options.signal,
  });

  if (isNimiConnectionRequiredResult(runtime) || !runtime.ok) {
    return { status: 'connection-required' };
  }

  const { scope } = runtime;
  if (options.signal?.aborted || scope.signal.aborted) {
    return { status: 'cancelled' };
  }

  let fullText = '';
  let aborted = false;

  const stream = await scope.client.ai.text.streamTurn({
    selection: { slotId: SLOT_SCHEDULER },
    messages: options.messages,
  });

  const cancelStream = () => {
    aborted = true;
    void Promise.resolve(stream.cancel()).catch(() => undefined);
  };

  const unregister = registerActiveNimiOperation(cancelStream);
  options.signal?.addEventListener('abort', cancelStream, { once: true });
  scope.signal.addEventListener('abort', cancelStream, { once: true });

  try {
    for await (const event of stream as AsyncIterable<NimiLocalAppTextTurnEvent>) {
      if (aborted || options.signal?.aborted || scope.signal.aborted) {
        return { status: 'cancelled' };
      }
      if (event.type === 'delta' && event.text) {
        fullText += event.text;
        options.onDelta?.(event.text, fullText);
      } else if (event.type === 'failed') {
        const hint = event.actionHint ? ` (${event.actionHint})` : '';
        return {
          status: 'failed',
          message: `${event.reasonCode || 'AI scheduling request failed'}${hint}`,
        };
      } else if (event.type === 'completed') {
        return { status: 'completed', text: fullText };
      }
    }
    return aborted ? { status: 'cancelled' } : { status: 'completed', text: fullText };
  } catch (error) {
    if (aborted || options.signal?.aborted || scope.signal.aborted) {
      return { status: 'cancelled' };
    }
    return {
      status: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  } finally {
    unregister();
    options.signal?.removeEventListener('abort', cancelStream);
    scope.signal.removeEventListener('abort', cancelStream);
  }
}

export async function streamParseSchedulingRequest(options: {
  readonly noteText: string;
  readonly workspace: CalWorkspace;
  readonly referenceNowIso?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<ParseSchedulingOutcome> {
  if (!options.noteText.trim()) {
    return {
      status: 'failed',
      message: 'Paste an email or scheduling note before parsing.',
    };
  }

  const nowIso = options.referenceNowIso ?? new Date().toISOString();
  const messages = buildSchedulingParseMessages(options.noteText, options.workspace, nowIso);
  const result = await streamSchedulerTurn({
    feature: 'Parse Scheduling Request',
    messages,
    signal: options.signal,
    onDelta: options.onDelta,
    requireRuntimeFn: options.requireRuntimeFn,
  });

  if (result.status !== 'completed') {
    return result;
  }

  const draft = parseAiSchedulingResponse(
    result.text,
    options.noteText,
    options.workspace,
    nowIso,
  );

  if (!draft) {
    return {
      status: 'failed',
      message: 'The model did not return a valid structured booking JSON. Try rephrasing or retrying.',
    };
  }

  return { status: 'completed', draft, rawText: result.text };
}

export async function streamAgendaPrepBrief(options: {
  readonly workspace: CalWorkspace;
  readonly focusPrompt?: string;
  readonly referenceNowIso?: string;
  readonly signal?: AbortSignal;
  readonly onDelta?: (delta: string, accumulated: string) => void;
  readonly requireRuntimeFn?: RequireRuntimeFn;
}): Promise<AgendaPrepOutcome> {
  const nowIso = options.referenceNowIso ?? new Date().toISOString();
  const { upcoming } = classifyBookings(options.workspace.bookings, nowIso);
  if (upcoming.length === 0) {
    return {
      status: 'failed',
      message: 'No upcoming confirmed bookings found to prepare an agenda brief.',
    };
  }

  const messages = buildAgendaPrepMessages(options.workspace, options.focusPrompt, nowIso);
  const result = await streamSchedulerTurn({
    feature: 'Agenda Prep & Time-Protection Brief',
    messages,
    signal: options.signal,
    onDelta: options.onDelta,
    requireRuntimeFn: options.requireRuntimeFn,
  });

  if (result.status !== 'completed') {
    return result;
  }

  return { status: 'completed', brief: result.text.trim() };
}
