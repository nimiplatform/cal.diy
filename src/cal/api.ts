import type {
  CalBooking,
  CalEventType,
  CalLiveSnapshot,
  CalMeProfile,
  CalSchedule,
} from './types';

export const CAL_API_VERSION_EVENT_TYPES = '2024-06-14';
export const CAL_API_VERSION_BOOKINGS = '2024-08-13';
export const CAL_API_VERSION_SCHEDULES = '2024-06-11';
export const CAL_API_VERSION_SLOTS = '2024-09-04';
export const CALDIY_USER_CONFIRMED_HEADER = 'x-caldiy-user-confirmed';

export class CalApiError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode: number) {
    super(message);
    this.name = 'CalApiError';
    this.statusCode = statusCode;
  }
}

async function requestJson<T>(
  proxyBaseUrl: string,
  endpointPath: string,
  options: {
    readonly method?: 'GET' | 'POST' | 'PATCH';
    readonly apiVersion?: string;
    readonly body?: unknown;
    readonly userConfirmed?: boolean;
    readonly signal?: AbortSignal;
    readonly fetchImpl?: typeof fetch;
  } = {},
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const headers: Record<string, string> = {
    accept: 'application/json',
  };
  if (options.apiVersion) {
    headers['cal-api-version'] = options.apiVersion;
  }
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  if (options.userConfirmed) {
    headers[CALDIY_USER_CONFIRMED_HEADER] = 'true';
  }

  const base = proxyBaseUrl.replace(/\/+$/u, '');
  const res = await fetchImpl(`${base}${endpointPath}`, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    signal: options.signal,
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => null)) as {
      error?: { message?: unknown } | string;
      message?: unknown;
    } | null;
    const message =
      typeof errBody?.error === 'string'
        ? errBody.error
        : typeof errBody?.error?.message === 'string'
          ? errBody.error.message
          : typeof errBody?.message === 'string'
            ? errBody.message
            : `Cal.diy API returned HTTP ${res.status}`;
    throw new CalApiError(message, res.status);
  }

  return (await res.json()) as T;
}

function parseMe(raw: Record<string, unknown>): CalMeProfile {
  return {
    id: typeof raw.id === 'number' ? raw.id : 0,
    username: typeof raw.username === 'string' ? raw.username : null,
    email: typeof raw.email === 'string' ? raw.email : '',
    name: typeof raw.name === 'string' ? raw.name : typeof raw.username === 'string' ? raw.username : 'Host',
    timeZone: typeof raw.timeZone === 'string' ? raw.timeZone : 'UTC',
    defaultScheduleId: typeof raw.defaultScheduleId === 'number' ? raw.defaultScheduleId : null,
  };
}

function parseEventType(raw: Record<string, unknown>): CalEventType {
  return {
    id: typeof raw.id === 'number' ? raw.id : 0,
    title: typeof raw.title === 'string' ? raw.title : 'Untitled Event Type',
    slug: typeof raw.slug === 'string' ? raw.slug : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    lengthInMinutes:
      typeof raw.lengthInMinutes === 'number'
        ? raw.lengthInMinutes
        : typeof raw.length === 'number'
          ? raw.length
          : 30,
    hidden: typeof raw.hidden === 'boolean' ? raw.hidden : false,
    scheduleId: typeof raw.scheduleId === 'number' ? raw.scheduleId : null,
    locations: Array.isArray(raw.locations) ? (raw.locations as CalEventType['locations']) : [],
  };
}

function parseBooking(raw: Record<string, unknown>): CalBooking {
  const attendeesRaw = Array.isArray(raw.attendees) ? raw.attendees : [];
  const attendees = attendeesRaw
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a) => ({
      name: typeof a.name === 'string' ? a.name : 'Attendee',
      email: typeof a.email === 'string' ? a.email : '',
      timeZone: typeof a.timeZone === 'string' ? a.timeZone : undefined,
    }));

  const hostsRaw = Array.isArray(raw.hosts) ? raw.hosts : [];
  const hosts = hostsRaw
    .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
    .map((h) => ({
      name: typeof h.name === 'string' ? h.name : 'Host',
      email: typeof h.email === 'string' ? h.email : '',
      timeZone: typeof h.timeZone === 'string' ? h.timeZone : undefined,
    }));

  return {
    id: typeof raw.id === 'number' ? raw.id : undefined,
    uid: typeof raw.uid === 'string' ? raw.uid : String(raw.id ?? ''),
    title: typeof raw.title === 'string' ? raw.title : 'Booking',
    description: typeof raw.description === 'string' ? raw.description : undefined,
    status: typeof raw.status === 'string' ? raw.status : 'accepted',
    start: typeof raw.start === 'string' ? raw.start : typeof raw.startTime === 'string' ? raw.startTime : '',
    end: typeof raw.end === 'string' ? raw.end : typeof raw.endTime === 'string' ? raw.endTime : '',
    duration: typeof raw.duration === 'number' ? raw.duration : undefined,
    eventTypeId: typeof raw.eventTypeId === 'number' ? raw.eventTypeId : undefined,
    location: typeof raw.location === 'string' ? raw.location : undefined,
    meetingUrl: typeof raw.meetingUrl === 'string' ? raw.meetingUrl : undefined,
    attendees,
    hosts,
    cancellationReason: typeof raw.cancellationReason === 'string' ? raw.cancellationReason : undefined,
  };
}

function parseSchedule(raw: Record<string, unknown>): CalSchedule {
  const availability = Array.isArray(raw.availability)
    ? raw.availability
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          days: Array.isArray(item.days) ? item.days.filter((d): d is string => typeof d === 'string') : [],
          startTime: typeof item.startTime === 'string' ? item.startTime : '09:00',
          endTime: typeof item.endTime === 'string' ? item.endTime : '17:00',
        }))
    : [];
  const overrides = Array.isArray(raw.overrides)
    ? raw.overrides
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          date: typeof item.date === 'string' ? item.date : '',
          startTime: typeof item.startTime === 'string' ? item.startTime : '',
          endTime: typeof item.endTime === 'string' ? item.endTime : '',
        }))
    : [];

  return {
    id: typeof raw.id === 'number' ? raw.id : 0,
    name: typeof raw.name === 'string' ? raw.name : 'Default Schedule',
    timeZone: typeof raw.timeZone === 'string' ? raw.timeZone : 'UTC',
    isDefault: Boolean(raw.isDefault),
    availability,
    overrides,
  };
}

export async function fetchCalLiveSnapshot(
  proxyBaseUrl: string,
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch } = {},
): Promise<CalLiveSnapshot> {
  const [meRes, eventTypesRes, bookingsRes, schedulesRes] = await Promise.all([
    requestJson<{ data?: Record<string, unknown> }>(proxyBaseUrl, '/v2/me', options),
    requestJson<{ data?: unknown }>(proxyBaseUrl, '/v2/event-types', {
      ...options,
      apiVersion: CAL_API_VERSION_EVENT_TYPES,
    }),
    requestJson<{ data?: unknown }>(proxyBaseUrl, '/v2/bookings?take=50', {
      ...options,
      apiVersion: CAL_API_VERSION_BOOKINGS,
    }),
    requestJson<{ data?: unknown }>(proxyBaseUrl, '/v2/schedules', {
      ...options,
      apiVersion: CAL_API_VERSION_SCHEDULES,
    }),
  ]);

  const rawEventTypes = Array.isArray(eventTypesRes.data)
    ? eventTypesRes.data
    : Array.isArray((eventTypesRes.data as { eventTypeGroups?: Array<{ eventTypes?: unknown[] }> } | undefined)?.eventTypeGroups)
      ? ((eventTypesRes.data as { eventTypeGroups: Array<{ eventTypes?: unknown[] }> }).eventTypeGroups.flatMap(
          (g) => g.eventTypes ?? [],
        ))
      : [];

  const rawBookings = Array.isArray(bookingsRes.data) ? bookingsRes.data : [];
  const rawSchedules = Array.isArray(schedulesRes.data) ? schedulesRes.data : [];

  return {
    fetchedAt: new Date().toISOString(),
    me: parseMe((meRes.data ?? {}) as Record<string, unknown>),
    eventTypes: rawEventTypes
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map(parseEventType),
    bookings: rawBookings
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map(parseBooking),
    schedules: rawSchedules
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map(parseSchedule),
  };
}

export async function fetchAvailableSlots(
  proxyBaseUrl: string,
  params: {
    readonly eventTypeId: number;
    readonly start: string;
    readonly end: string;
    readonly timeZone?: string;
  },
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch } = {},
): Promise<Record<string, readonly { readonly start: string }[]>> {
  const query = new URLSearchParams({
    eventTypeId: String(params.eventTypeId),
    start: params.start,
    end: params.end,
    ...(params.timeZone ? { timeZone: params.timeZone } : {}),
  });
  const res = await requestJson<{ data?: Record<string, Array<{ start?: string }>> }>(
    proxyBaseUrl,
    `/v2/slots?${query.toString()}`,
    { ...options, apiVersion: CAL_API_VERSION_SLOTS },
  );
  const out: Record<string, { start: string }[]> = {};
  if (res.data && typeof res.data === 'object') {
    for (const [dateKey, list] of Object.entries(res.data)) {
      if (Array.isArray(list)) {
        out[dateKey] = list
          .filter((slot): slot is { start: string } => typeof slot?.start === 'string')
          .map((slot) => ({ start: slot.start }));
      }
    }
  }
  return out;
}

export async function createConfirmedBooking(
  proxyBaseUrl: string,
  input: {
    readonly eventTypeId: number;
    readonly start: string;
    readonly attendee: { readonly name: string; readonly email: string; readonly timeZone: string };
    readonly lengthInMinutes?: number;
  },
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch } = {},
): Promise<CalBooking> {
  const res = await requestJson<{ data?: Record<string, unknown> }>(proxyBaseUrl, '/v2/bookings', {
    ...options,
    method: 'POST',
    apiVersion: CAL_API_VERSION_BOOKINGS,
    userConfirmed: true,
    body: input,
  });
  return parseBooking((res.data ?? {}) as Record<string, unknown>);
}

export async function confirmBooking(
  proxyBaseUrl: string,
  bookingUid: string,
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch } = {},
): Promise<CalBooking> {
  const res = await requestJson<{ data?: Record<string, unknown> }>(
    proxyBaseUrl,
    `/v2/bookings/${encodeURIComponent(bookingUid)}/confirm`,
    { ...options, method: 'POST', apiVersion: CAL_API_VERSION_BOOKINGS, userConfirmed: true, body: {} },
  );
  return parseBooking((res.data ?? {}) as Record<string, unknown>);
}

export async function declineBooking(
  proxyBaseUrl: string,
  bookingUid: string,
  reason: string,
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch } = {},
): Promise<CalBooking> {
  const res = await requestJson<{ data?: Record<string, unknown> }>(
    proxyBaseUrl,
    `/v2/bookings/${encodeURIComponent(bookingUid)}/decline`,
    {
      ...options,
      method: 'POST',
      apiVersion: CAL_API_VERSION_BOOKINGS,
      userConfirmed: true,
      body: { reason: reason.trim() || 'Declined via Cal.diy Companion' },
    },
  );
  return parseBooking((res.data ?? {}) as Record<string, unknown>);
}

export async function rescheduleBooking(
  proxyBaseUrl: string,
  bookingUid: string,
  input: { readonly start: string; readonly reschedulingReason?: string },
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch } = {},
): Promise<CalBooking> {
  const res = await requestJson<{ data?: Record<string, unknown> }>(
    proxyBaseUrl,
    `/v2/bookings/${encodeURIComponent(bookingUid)}/reschedule`,
    {
      ...options,
      method: 'POST',
      apiVersion: CAL_API_VERSION_BOOKINGS,
      userConfirmed: true,
      body: input,
    },
  );
  return parseBooking((res.data ?? {}) as Record<string, unknown>);
}

export async function cancelBooking(
  proxyBaseUrl: string,
  bookingUid: string,
  cancellationReason: string,
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch } = {},
): Promise<CalBooking> {
  const res = await requestJson<{ data?: Record<string, unknown> }>(
    proxyBaseUrl,
    `/v2/bookings/${encodeURIComponent(bookingUid)}/cancel`,
    {
      ...options,
      method: 'POST',
      apiVersion: CAL_API_VERSION_BOOKINGS,
      userConfirmed: true,
      body: { cancellationReason: cancellationReason.trim() || 'Cancelled via Cal.diy Companion' },
    },
  );
  return parseBooking((res.data ?? {}) as Record<string, unknown>);
}

export async function createConfirmedEventType(
  proxyBaseUrl: string,
  input: {
    readonly title: string;
    readonly slug: string;
    readonly lengthInMinutes: number;
    readonly description?: string;
  },
  options: { readonly signal?: AbortSignal; readonly fetchImpl?: typeof fetch } = {},
): Promise<CalEventType> {
  const res = await requestJson<{ data?: Record<string, unknown> }>(proxyBaseUrl, '/v2/event-types', {
    ...options,
    method: 'POST',
    apiVersion: CAL_API_VERSION_EVENT_TYPES,
    userConfirmed: true,
    body: input,
  });
  return parseEventType((res.data ?? {}) as Record<string, unknown>);
}
