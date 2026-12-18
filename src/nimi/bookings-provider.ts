import {
  getNimiShell,
  waitForNimiShell,
  type NimiAppScope,
  type NimiShellElement,
} from '@nimiplatform/app-shell';
import type {
  NimiAppIntegrationProvider,
  NimiIntegrationProviderOperation,
} from '@nimiplatform/sdk/app';
import { classifyBookings } from '../cal/engine';
import { loadWorkspace } from '../cal/storage';
import type { CalWorkspace, LocationType, RecurrenceRule } from '../cal/types';

export const CAL_DIY_BOOKINGS_INTEGRATION_ID = 'io.github.nimiplatform.cal-diy.bookings.v1';
export const CAL_DIY_BOOKINGS_DISPLAY_NAME = 'Cal.diy · Bookings & Event Types';
export const CAL_DIY_LIST_UPCOMING_OP = 'bookings.list_upcoming';
export const CAL_DIY_LIST_EVENT_TYPES_OP = 'bookings.list_event_types';

export interface ListUpcomingBookingsInput {
  readonly limit?: number;
  readonly withinDays?: number;
  readonly eventTypeId?: string;
  readonly includeRecurring?: boolean;
}

export interface ExportedUpcomingBooking {
  readonly bookingId: string;
  readonly uid: string;
  readonly eventTypeId: string;
  readonly eventTypeTitle: string;
  readonly startIso: string;
  readonly endIso: string;
  readonly durationMinutes: number;
  readonly timezone: string;
  readonly locationType: LocationType;
  readonly locationDetail: string;
  readonly attendeeName: string;
  readonly attendeeEmail: string;
  readonly attendeeCompany: string | null;
  readonly recurrence: RecurrenceRule;
  readonly notes: string;
}

export interface ListUpcomingBookingsOutput {
  readonly asOf: string;
  readonly hostName: string;
  readonly hostTimezone: string;
  readonly totalUpcoming: number;
  readonly returnedCount: number;
  readonly bookings: readonly ExportedUpcomingBooking[];
}

export interface ListEventTypesInput {
  readonly activeOnly?: boolean;
}

export interface ExportedEventType {
  readonly eventTypeId: string;
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly durationMinutes: number;
  readonly bufferBeforeMinutes: number;
  readonly bufferAfterMinutes: number;
  readonly locationType: LocationType;
  readonly locationDetail: string;
  readonly active: boolean;
  readonly customQuestionCount: number;
  readonly upcomingBookingCount: number;
}

export interface ListEventTypesOutput {
  readonly asOf: string;
  readonly hostName: string;
  readonly hostUsername: string;
  readonly hostTimezone: string;
  readonly totalEventTypes: number;
  readonly activeCount: number;
  readonly eventTypes: readonly ExportedEventType[];
}

const LIST_UPCOMING_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    limit: { type: 'integer', minimum: 1, maximum: 50 },
    withinDays: { type: 'integer', minimum: 1, maximum: 365 },
    eventTypeId: { type: 'string', maxLength: 64 },
    includeRecurring: { type: 'boolean' },
  },
});

const LIST_UPCOMING_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    asOf: { type: 'string' },
    hostName: { type: 'string' },
    hostTimezone: { type: 'string' },
    totalUpcoming: { type: 'integer' },
    returnedCount: { type: 'integer' },
    bookings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          bookingId: { type: 'string' },
          uid: { type: 'string' },
          eventTypeId: { type: 'string' },
          eventTypeTitle: { type: 'string' },
          startIso: { type: 'string' },
          endIso: { type: 'string' },
          durationMinutes: { type: 'integer' },
          timezone: { type: 'string' },
          locationType: { type: 'string', enum: ['video', 'in_person', 'phone'] },
          locationDetail: { type: 'string' },
          attendeeName: { type: 'string' },
          attendeeEmail: { type: 'string' },
          attendeeCompany: { type: ['string', 'null'] },
          recurrence: { type: 'string', enum: ['none', 'weekly', 'biweekly', 'monthly'] },
          notes: { type: 'string' },
        },
        required: [
          'bookingId',
          'uid',
          'eventTypeId',
          'eventTypeTitle',
          'startIso',
          'endIso',
          'durationMinutes',
          'timezone',
          'locationType',
          'locationDetail',
          'attendeeName',
          'attendeeEmail',
          'attendeeCompany',
          'recurrence',
          'notes',
        ],
      },
    },
  },
  required: ['asOf', 'hostName', 'hostTimezone', 'totalUpcoming', 'returnedCount', 'bookings'],
});

const LIST_EVENT_TYPES_INPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    activeOnly: { type: 'boolean' },
  },
});

const LIST_EVENT_TYPES_OUTPUT_SCHEMA = JSON.stringify({
  type: 'object',
  additionalProperties: false,
  properties: {
    asOf: { type: 'string' },
    hostName: { type: 'string' },
    hostUsername: { type: 'string' },
    hostTimezone: { type: 'string' },
    totalEventTypes: { type: 'integer' },
    activeCount: { type: 'integer' },
    eventTypes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          eventTypeId: { type: 'string' },
          slug: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          durationMinutes: { type: 'integer' },
          bufferBeforeMinutes: { type: 'integer' },
          bufferAfterMinutes: { type: 'integer' },
          locationType: { type: 'string', enum: ['video', 'in_person', 'phone'] },
          locationDetail: { type: 'string' },
          active: { type: 'boolean' },
          customQuestionCount: { type: 'integer' },
          upcomingBookingCount: { type: 'integer' },
        },
        required: [
          'eventTypeId',
          'slug',
          'title',
          'description',
          'durationMinutes',
          'bufferBeforeMinutes',
          'bufferAfterMinutes',
          'locationType',
          'locationDetail',
          'active',
          'customQuestionCount',
          'upcomingBookingCount',
        ],
      },
    },
  },
  required: [
    'asOf',
    'hostName',
    'hostUsername',
    'hostTimezone',
    'totalEventTypes',
    'activeCount',
    'eventTypes',
  ],
});

export const CAL_DIY_BOOKINGS_OPERATIONS: readonly NimiIntegrationProviderOperation[] =
  Object.freeze([
    {
      name: CAL_DIY_LIST_UPCOMING_OP,
      displayName: 'List upcoming confirmed bookings',
      description:
        'Return upcoming confirmed Cal.diy bookings with attendee details, timestamps, timezone, location, and recurrence.',
      inputSchemaJson: LIST_UPCOMING_INPUT_SCHEMA,
      outputSchemaJson: LIST_UPCOMING_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
    {
      name: CAL_DIY_LIST_EVENT_TYPES_OP,
      displayName: 'List configured booking event types',
      description:
        'Return configured Cal.diy event types with durations, before/after buffers, location metadata, and active status.',
      inputSchemaJson: LIST_EVENT_TYPES_INPUT_SCHEMA,
      outputSchemaJson: LIST_EVENT_TYPES_OUTPUT_SCHEMA,
      effect: 'read',
      supportsCancel: false,
      retryPolicy: 'none',
    },
  ]);

function getActiveHostTimezone(workspace: CalWorkspace): string {
  const active =
    workspace.schedules.find((s) => s.id === workspace.activeScheduleId) ?? workspace.schedules[0];
  return active?.timezone ?? 'America/New_York';
}

export function selectUpcomingBookingsSnapshot(
  workspace: CalWorkspace,
  input: ListUpcomingBookingsInput = {},
  nowIso: string = new Date().toISOString(),
): ListUpcomingBookingsOutput {
  const { upcoming } = classifyBookings(workspace.bookings, nowIso);
  const nowMs = Date.parse(nowIso);
  const limit = Math.min(50, Math.max(1, Math.round(input.limit ?? 20)));
  const includeRecurring = input.includeRecurring ?? true;
  const horizonMs =
    typeof input.withinDays === 'number' && Number.isFinite(input.withinDays) && input.withinDays > 0
      ? nowMs + input.withinDays * 86_400_000
      : null;

  const filtered = upcoming.filter((b) => {
    if (input.eventTypeId && b.eventTypeId !== input.eventTypeId) return false;
    if (!includeRecurring && b.recurrence !== 'none') return false;
    if (horizonMs !== null && Date.parse(b.startIso) > horizonMs) return false;
    return true;
  });

  const sliced = filtered.slice(0, limit);

  return {
    asOf: nowIso,
    hostName: workspace.host.name,
    hostTimezone: getActiveHostTimezone(workspace),
    totalUpcoming: upcoming.length,
    returnedCount: sliced.length,
    bookings: sliced.map((b) => ({
      bookingId: b.id,
      uid: b.uid,
      eventTypeId: b.eventTypeId,
      eventTypeTitle: b.eventTypeTitle,
      startIso: b.startIso,
      endIso: b.endIso,
      durationMinutes: b.durationMinutes,
      timezone: b.timezone,
      locationType: b.locationType,
      locationDetail: b.locationDetail,
      attendeeName: b.attendeeName,
      attendeeEmail: b.attendeeEmail,
      attendeeCompany: b.attendeeCompany ?? null,
      recurrence: b.recurrence,
      notes: b.notes ?? '',
    })),
  };
}

export function selectEventTypesSnapshot(
  workspace: CalWorkspace,
  input: ListEventTypesInput = {},
  nowIso: string = new Date().toISOString(),
): ListEventTypesOutput {
  const activeOnly = Boolean(input.activeOnly);
  const { upcoming } = classifyBookings(workspace.bookings, nowIso);
  const upcomingCountByType = new Map<string, number>();
  for (const booking of upcoming) {
    upcomingCountByType.set(
      booking.eventTypeId,
      (upcomingCountByType.get(booking.eventTypeId) ?? 0) + 1,
    );
  }

  const matching = activeOnly
    ? workspace.eventTypes.filter((et) => et.active)
    : workspace.eventTypes;

  return {
    asOf: nowIso,
    hostName: workspace.host.name,
    hostUsername: workspace.host.username,
    hostTimezone: getActiveHostTimezone(workspace),
    totalEventTypes: workspace.eventTypes.length,
    activeCount: workspace.eventTypes.filter((et) => et.active).length,
    eventTypes: matching.map((et) => ({
      eventTypeId: et.id,
      slug: et.slug,
      title: et.title,
      description: et.description,
      durationMinutes: et.durationMinutes,
      bufferBeforeMinutes: et.bufferBeforeMinutes,
      bufferAfterMinutes: et.bufferAfterMinutes,
      locationType: et.locationType,
      locationDetail: et.locationDetail,
      active: et.active,
      customQuestionCount: et.customQuestions.length,
      upcomingBookingCount: upcomingCountByType.get(et.id) ?? 0,
    })),
  };
}

export function dispatchCalDiyBookingsOperation(
  readWorkspace: () => CalWorkspace,
  operation: string,
  inputJson: string,
  nowIso: string = new Date().toISOString(),
): unknown {
  let parsed: unknown = {};
  if (inputJson && inputJson.trim()) {
    try {
      parsed = JSON.parse(inputJson) as unknown;
    } catch {
      throw new Error('CALDIY_INVALID_INPUT');
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('CALDIY_INVALID_INPUT');
  }
  const obj = parsed as Record<string, unknown>;

  if (operation === CAL_DIY_LIST_UPCOMING_OP) {
    return selectUpcomingBookingsSnapshot(
      readWorkspace(),
      {
        limit:
          typeof obj.limit === 'number' && Number.isFinite(obj.limit) ? obj.limit : undefined,
        withinDays:
          typeof obj.withinDays === 'number' && Number.isFinite(obj.withinDays)
            ? obj.withinDays
            : undefined,
        eventTypeId: typeof obj.eventTypeId === 'string' ? obj.eventTypeId : undefined,
        includeRecurring:
          typeof obj.includeRecurring === 'boolean' ? obj.includeRecurring : undefined,
      },
      nowIso,
    );
  }

  if (operation === CAL_DIY_LIST_EVENT_TYPES_OP) {
    return selectEventTypesSnapshot(
      readWorkspace(),
      {
        activeOnly: typeof obj.activeOnly === 'boolean' ? obj.activeOnly : undefined,
      },
      nowIso,
    );
  }

  throw new Error('CALDIY_UNSUPPORTED_OPERATION');
}

export async function serveCalDiyBookingsScope(
  provider: NimiAppIntegrationProvider,
  readWorkspace: () => CalWorkspace,
  signal: AbortSignal,
  options: { readonly nowIso?: () => string } = {},
): Promise<void> {
  const target = await provider.registerProvider({
    integrationId: CAL_DIY_BOOKINGS_INTEGRATION_ID,
    displayName: CAL_DIY_BOOKINGS_DISPLAY_NAME,
    skill:
      'Query upcoming confirmed Cal.diy bookings and configured scheduling event types with durations and buffers.',
    operations: [...CAL_DIY_BOOKINGS_OPERATIONS],
  });

  try {
    while (!signal.aborted) {
      let batch;
      try {
        batch = await provider.pollProvider({ waitMs: 25_000 });
      } catch {
        if (signal.aborted) break;
        await new Promise((resolve) => setTimeout(resolve, 1500));
        continue;
      }

      for (const call of batch.calls) {
        if (signal.aborted) return;
        let resultJson = '';
        let errorCode = '';
        try {
          if (call.targetRef !== target.targetRef) {
            throw new Error('CALDIY_TARGET_MISMATCH');
          }
          const payload = dispatchCalDiyBookingsOperation(
            readWorkspace,
            call.operation,
            call.inputJson,
            options.nowIso?.() ?? new Date().toISOString(),
          );
          resultJson = JSON.stringify(payload);
        } catch (cause) {
          resultJson = '';
          errorCode =
            cause instanceof Error && /^CALDIY_[A-Z_]+$/.test(cause.message)
              ? cause.message
              : 'CALDIY_OPERATION_FAILED';
        }
        if (!signal.aborted) {
          await provider
            .completeProvider({
              callId: call.callId,
              resultJson,
              errorCode,
            })
            .catch(() => undefined);
        }
      }
    }
  } finally {
    await provider
      .unregisterProvider({ targetRef: target.targetRef })
      .catch(() => undefined);
  }
}

/**
 * Passively attaches to `<nimi-shell>` and registers `io.github.nimiplatform.cal-diy.bookings.v1`
 * over direct `scope.client.integration` whenever a connected Runtime scope is active.
 */
export function attachCalDiyBookingsProvider(
  options: {
    readonly shell?: NimiShellElement | null;
    readonly readWorkspace?: () => CalWorkspace;
  } = {},
): () => void {
  const readWorkspace = options.readWorkspace ?? loadWorkspace;
  let disposed = false;
  let activeController: AbortController | null = null;
  let activeScopeRef: NimiAppScope | null = null;
  let boundShell: NimiShellElement | null = null;

  const stopCurrent = (): void => {
    activeController?.abort();
    activeController = null;
    activeScopeRef = null;
  };

  const startForScope = (scope: NimiAppScope | null | undefined): void => {
    if (disposed) return;
    if (!scope || scope.signal.aborted) {
      stopCurrent();
      return;
    }
    if (activeScopeRef === scope) return;
    stopCurrent();

    const candidate = (
      scope.client as { integration?: Partial<NimiAppIntegrationProvider> }
    ).integration;
    if (
      !candidate ||
      typeof candidate.registerProvider !== 'function' ||
      typeof candidate.pollProvider !== 'function' ||
      typeof candidate.completeProvider !== 'function' ||
      typeof candidate.unregisterProvider !== 'function'
    ) {
      return;
    }
    const provider = candidate as NimiAppIntegrationProvider;

    const controller = new AbortController();
    activeController = controller;
    activeScopeRef = scope;

    const onScopeAbort = () => controller.abort();
    scope.signal.addEventListener('abort', onScopeAbort, { once: true });

    void serveCalDiyBookingsScope(provider, readWorkspace, controller.signal)
      .catch(() => {
        // Provider unavailable or integration.provide not granted on this session.
      })
      .finally(() => {
        scope.signal.removeEventListener('abort', onScopeAbort);
        if (activeController === controller) {
          activeController = null;
          activeScopeRef = null;
        }
      });
  };

  const onScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<{ scope?: NimiAppScope | null }>).detail;
    startForScope(detail?.scope ?? null);
  };

  const onDisconnected = (): void => {
    stopCurrent();
  };

  const onRevoked = (): void => {
    stopCurrent();
  };

  const bind = (shell: NimiShellElement): void => {
    if (disposed || boundShell === shell) return;
    boundShell = shell;
    shell.addEventListener('nimi:scope-change', onScopeChange);
    shell.addEventListener('nimi:disconnected', onDisconnected);
    shell.addEventListener('nimi:revoked', onRevoked);
    startForScope(shell.scope);
  };

  const immediate = options.shell ?? getNimiShell();
  if (immediate) {
    bind(immediate);
  } else if (typeof document !== 'undefined') {
    void waitForNimiShell({ timeoutMs: 15_000 })
      .then((shell) => bind(shell))
      .catch(() => undefined);
  }

  return () => {
    disposed = true;
    stopCurrent();
    if (boundShell) {
      boundShell.removeEventListener('nimi:scope-change', onScopeChange);
      boundShell.removeEventListener('nimi:disconnected', onDisconnected);
      boundShell.removeEventListener('nimi:revoked', onRevoked);
      boundShell = null;
    }
  };
}
