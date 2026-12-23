import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

export interface CalDiyTestServerHandle {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly requests: Array<{
    readonly method: string;
    readonly url: string;
    readonly authorization: string | undefined;
    readonly apiVersion: string | undefined;
    readonly body: unknown;
  }>;
  readonly close: () => Promise<void>;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export async function startCalDiyTestServer(options: {
  readonly apiKey?: string;
  readonly redirectTarget?: string;
} = {}): Promise<CalDiyTestServerHandle> {
  const apiKey = options.apiKey ?? 'cal_live_test_secret_987654';
  const requests: CalDiyTestServerHandle['requests'] = [];

  const bookings: Array<Record<string, unknown>> = [
    {
      id: 101,
      uid: 'bk_arch_001',
      title: 'Architecture Review',
      status: 'pending',
      start: '2026-12-28T15:00:00.000Z',
      end: '2026-12-28T15:45:00.000Z',
      duration: 45,
      eventTypeId: 11,
      location: 'https://meet.example.com/arch-001',
      attendees: [{ name: 'Maya Lin', email: 'maya@example.com', timeZone: 'America/Los_Angeles' }],
    },
  ];

  const eventTypes: Array<Record<string, unknown>> = [
    {
      id: 11,
      title: 'Architecture Review',
      slug: 'architecture-review',
      description: '45-minute technical review',
      lengthInMinutes: 45,
      hidden: false,
      scheduleId: 7,
    },
  ];

  const schedules = [
    {
      id: 7,
      name: 'Working Hours',
      timeZone: 'America/New_York',
      isDefault: true,
      availability: [
        { days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], startTime: '09:00', endTime: '17:00' },
      ],
      overrides: [],
    },
  ];

  const sendJson = (res: ServerResponse, status: number, payload: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(payload));
  };

  const server: Server = createServer(async (req, res) => {
    const method = (req.method ?? 'GET').toUpperCase();
    const urlStr = req.url ?? '/';
    const parsed = new URL(urlStr, 'http://127.0.0.1');
    const body = method !== 'GET' && method !== 'HEAD' ? await readJsonBody(req) : undefined;
    const authorization = req.headers.authorization;
    const apiVersion =
      typeof req.headers['cal-api-version'] === 'string' ? req.headers['cal-api-version'] : undefined;

    requests.push({ method, url: urlStr, authorization, apiVersion, body });

    if (parsed.pathname === '/v2/me' && parsed.searchParams.get('redirect') === '1' && options.redirectTarget) {
      res.writeHead(302, { location: options.redirectTarget });
      res.end();
      return;
    }

    if (authorization !== `Bearer ${apiKey}`) {
      sendJson(res, 401, { status: 'error', error: { message: 'Invalid Cal.com API v2 key' } });
      return;
    }

    if (method === 'GET' && parsed.pathname === '/v2/me') {
      sendJson(res, 200, {
        status: 'success',
        data: {
          id: 42,
          username: 'real-host',
          email: 'host@example.org',
          name: 'Jordan RealHost',
          timeZone: 'America/New_York',
          defaultScheduleId: 7,
        },
      });
      return;
    }

    if (method === 'GET' && parsed.pathname === '/v2/event-types') {
      sendJson(res, 200, { status: 'success', data: eventTypes });
      return;
    }

    if (method === 'POST' && parsed.pathname === '/v2/event-types') {
      const rec = (body ?? {}) as Record<string, unknown>;
      const created = {
        id: eventTypes.length + 11,
        title: String(rec.title ?? 'New Event'),
        slug: String(rec.slug ?? 'new-event'),
        description: String(rec.description ?? ''),
        lengthInMinutes: Number(rec.lengthInMinutes ?? 30),
        hidden: false,
      };
      eventTypes.push(created);
      sendJson(res, 201, { status: 'success', data: created });
      return;
    }

    if (method === 'GET' && parsed.pathname === '/v2/bookings') {
      sendJson(res, 200, { status: 'success', data: bookings });
      return;
    }

    if (method === 'POST' && parsed.pathname === '/v2/bookings') {
      const rec = (body ?? {}) as Record<string, unknown>;
      const att = (rec.attendee ?? {}) as Record<string, unknown>;
      const start = String(rec.start ?? '2026-12-29T16:00:00.000Z');
      const end = new Date(new Date(start).getTime() + 45 * 60_000).toISOString();
      const created = {
        id: bookings.length + 101,
        uid: `bk_created_${bookings.length + 1}`,
        title: 'Architecture Review',
        status: 'accepted',
        start,
        end,
        eventTypeId: Number(rec.eventTypeId ?? 11),
        attendees: [
          {
            name: String(att.name ?? 'Guest'),
            email: String(att.email ?? 'guest@example.com'),
            timeZone: String(att.timeZone ?? 'UTC'),
          },
        ],
      };
      bookings.push(created);
      sendJson(res, 201, { status: 'success', data: created });
      return;
    }

    const actionMatch = parsed.pathname.match(/^\/v2\/bookings\/([^/]+)\/(confirm|decline|cancel|reschedule)$/);
    if (method === 'POST' && actionMatch) {
      const [, uid, action] = actionMatch;
      const target = bookings.find((b) => b.uid === uid);
      if (!target) {
        sendJson(res, 404, { status: 'error', error: { message: 'Booking not found' } });
        return;
      }
      if (action === 'confirm') target.status = 'accepted';
      if (action === 'decline') target.status = 'rejected';
      if (action === 'cancel') {
        target.status = 'cancelled';
        target.cancellationReason = String(((body ?? {}) as Record<string, unknown>).cancellationReason ?? '');
      }
      if (action === 'reschedule') {
        const nextStart = String(((body ?? {}) as Record<string, unknown>).start ?? target.start);
        target.start = nextStart;
        target.end = new Date(new Date(nextStart).getTime() + 45 * 60_000).toISOString();
      }
      sendJson(res, 200, { status: 'success', data: target });
      return;
    }

    if (method === 'GET' && parsed.pathname === '/v2/schedules') {
      sendJson(res, 200, { status: 'success', data: schedules });
      return;
    }

    if (method === 'GET' && parsed.pathname === '/v2/slots') {
      sendJson(res, 200, {
        status: 'success',
        data: { '2026-12-28': [{ start: '2026-12-28T15:00:00.000Z' }, { start: '2026-12-28T16:00:00.000Z' }] },
      });
      return;
    }

    sendJson(res, 404, { status: 'error', error: { message: `Unhandled ${method} ${parsed.pathname}` } });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Failed to bind Cal.diy test server.');

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    apiKey,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}
