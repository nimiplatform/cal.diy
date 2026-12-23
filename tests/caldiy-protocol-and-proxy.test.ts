// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CalDiyConnectionStore,
  CalDiyOriginAllowlist,
  CALDIY_USER_CONFIRMED_HEADER,
  encodeCalDiyProxyBaseUrl,
  handleCalDiyProxyRequest,
  testCalDiyConnection,
  type CalDiySecretCipher,
} from '../src-electron/caldiy-proxy';
import {
  cancelBooking,
  confirmBooking,
  createConfirmedBooking,
  fetchAvailableSlots,
  fetchCalLiveSnapshot,
  rescheduleBooking,
} from '../src/cal/api';
import { startCalDiyTestServer, type CalDiyTestServerHandle } from './caldiy-test-server';

const RENDERER_ORIGIN = 'https://cal-diy.invalid';

function createMockCipher(available = true): CalDiySecretCipher {
  return {
    isAvailable: () => available,
    encrypt: (plaintext) => `ENC:${Buffer.from(plaintext, 'utf8').toString('base64')}`,
    decrypt: (ciphertext) => {
      if (!ciphertext.startsWith('ENC:')) throw new Error('Invalid ciphertext');
      return Buffer.from(ciphertext.slice(4), 'base64').toString('utf8');
    },
  };
}

describe('Cal.diy API v2 protocol, safeStorage custody, and proxy safety guards', () => {
  const servers: CalDiyTestServerHandle[] = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (servers.length > 0) await servers.pop()!.close();
    while (tempDirs.length > 0) await rm(tempDirs.pop()!, { recursive: true, force: true });
  });

  it('verifies GET /v2/me, fetches real snapshot, and executes confirmed booking mutations over loopback HTTP', async () => {
    const server = await startCalDiyTestServer();
    servers.push(server);

    const testResult = await testCalDiyConnection({
      serverUrl: server.baseUrl,
      apiKey: server.apiKey,
    });
    expect(testResult.ok).toBe(true);
    expect(testResult.profile?.name).toBe('Jordan RealHost');

    const badTest = await testCalDiyConnection({
      serverUrl: server.baseUrl,
      apiKey: 'cal_live_wrong',
    });
    expect(badTest.ok).toBe(false);
    expect(badTest.statusCode).toBe(401);

    const allowlist = new CalDiyOriginAllowlist(null, [server.baseUrl]);
    const store = new CalDiyConnectionStore(null, allowlist, createMockCipher(true));
    await store.save({ serverUrl: server.baseUrl, apiKey: server.apiKey, label: 'Test Cal' });

    const proxyBase = encodeCalDiyProxyBaseUrl(server.baseUrl, RENDERER_ORIGIN);
    const proxyFetch: typeof fetch = (input, init) => {
      const req = new Request(input, init);
      req.headers.set('origin', RENDERER_ORIGIN);
      return handleCalDiyProxyRequest(req, {
        allowlist,
        activeServerUrl: store.get()?.serverUrl ?? null,
        getActiveAuthHeaders: (origin) => store.getAuthHeadersForOrigin(origin),
        getActiveServerBasePath: (origin) => store.getBasePathnameForOrigin(origin),
        rendererOrigin: RENDERER_ORIGIN,
      });
    };

    const snapshot = await fetchCalLiveSnapshot(proxyBase, { fetchImpl: proxyFetch });
    expect(snapshot.me.email).toBe('host@example.org');
    expect(snapshot.eventTypes).toHaveLength(1);
    expect(snapshot.bookings).toHaveLength(1);
    expect(snapshot.schedules).toHaveLength(1);

    const bookingReq = server.requests.find((r) => r.url.startsWith('/v2/bookings'));
    expect(bookingReq?.apiVersion).toBe('2024-08-13');
    expect(bookingReq?.authorization).toBe(`Bearer ${server.apiKey}`);

    const slots = await fetchAvailableSlots(
      proxyBase,
      { eventTypeId: 11, start: '2026-12-28T00:00:00Z', end: '2026-12-29T00:00:00Z' },
      { fetchImpl: proxyFetch },
    );
    expect(slots['2026-12-28']).toHaveLength(2);

    const confirmed = await confirmBooking(proxyBase, 'bk_arch_001', { fetchImpl: proxyFetch });
    expect(confirmed.status).toBe('accepted');

    const rescheduled = await rescheduleBooking(
      proxyBase,
      'bk_arch_001',
      { start: '2026-12-30T18:00:00.000Z', reschedulingReason: 'Conflict' },
      { fetchImpl: proxyFetch },
    );
    expect(rescheduled.start).toBe('2026-12-30T18:00:00.000Z');

    const created = await createConfirmedBooking(
      proxyBase,
      {
        eventTypeId: 11,
        start: '2026-12-31T10:00:00.000Z',
        attendee: { name: 'Sam', email: 'sam@example.com', timeZone: 'UTC' },
      },
      { fetchImpl: proxyFetch },
    );
    expect(created.uid).toMatch(/^bk_created_/);

    const cancelled = await cancelBooking(proxyBase, 'bk_arch_001', 'Done', { fetchImpl: proxyFetch });
    expect(cancelled.status).toBe('cancelled');
  });

  it('enforces explicit user confirmation on mutations and blocks destructive DELETE & SSRF/redirect leaks', async () => {
    const evilServer = await startCalDiyTestServer({ apiKey: 'other' });
    const mainServer = await startCalDiyTestServer({ redirectTarget: `${evilServer.baseUrl}/v2/me` });
    servers.push(evilServer, mainServer);

    const allowlist = new CalDiyOriginAllowlist(null, [mainServer.baseUrl]);
    const store = new CalDiyConnectionStore(null, allowlist, createMockCipher(true));
    await store.save({ serverUrl: mainServer.baseUrl, apiKey: mainServer.apiKey });

    const proxyBase = encodeCalDiyProxyBaseUrl(mainServer.baseUrl, RENDERER_ORIGIN);
    const callProxy = (urlPath: string, init: RequestInit = {}) =>
      handleCalDiyProxyRequest(
        new Request(`${proxyBase}${urlPath}`, {
          ...init,
          headers: { origin: RENDERER_ORIGIN, ...(init.headers as Record<string, string>) },
        }),
        {
          allowlist,
          activeServerUrl: store.get()?.serverUrl ?? null,
          getActiveAuthHeaders: (origin) => store.getAuthHeadersForOrigin(origin),
          getActiveServerBasePath: (origin) => store.getBasePathnameForOrigin(origin),
          rendererOrigin: RENDERER_ORIGIN,
        },
      );

    // Unconfirmed mutation MUST fail closed with 403
    const unconfirmedRes = await callProxy('/v2/bookings/bk_arch_001/cancel', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'cal-api-version': '2024-08-13' },
      body: JSON.stringify({ cancellationReason: 'unauthorized' }),
    });
    expect(unconfirmedRes.status).toBe(403);

    // Destructive DELETE MUST be blocked
    const deleteRes = await callProxy('/v2/event-types/11', {
      method: 'DELETE',
      headers: { [CALDIY_USER_CONFIRMED_HEADER]: 'true' },
    });
    expect(deleteRes.status).toBe(405);

    // Redirect to unallowlisted host MUST be blocked without leaking credentials
    const redirectRes = await callProxy('/v2/me?redirect=1');
    expect(redirectRes.status).toBe(403);
    expect(evilServer.requests).toHaveLength(0);

    // Metadata IP / SSRF MUST fail closed
    const metaTest = await testCalDiyConnection({
      serverUrl: 'http://169.254.169.254',
      apiKey: 'cal_live_test',
    });
    expect(metaTest.ok).toBe(false);
    expect(metaTest.statusCode).toBe(403);
  });

  it('encrypts API key via safeStorage, purges legacy plaintext on load, and falls back to session-only when unavailable', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'caldiy-store-'));
    tempDirs.push(dir);
    const connFile = path.join(dir, 'connection.json');
    const allowFile = path.join(dir, 'allowlist.json');

    const allowlist = new CalDiyOriginAllowlist(allowFile);
    const store = new CalDiyConnectionStore(connFile, allowlist, createMockCipher(true));
    await store.save({ serverUrl: 'https://api.cal.com', apiKey: 'cal_live_top_secret_abc' });

    const onDisk = await readFile(connFile, 'utf8');
    expect(onDisk).not.toContain('cal_live_top_secret_abc');
    expect(onDisk).toContain('apiKeyEncrypted');

    // Legacy plaintext file is purged fail-closed on reload
    await writeFile(
      connFile,
      JSON.stringify({ serverUrl: 'https://api.cal.com', apiKey: 'cal_live_plaintext_leak' }),
      'utf8',
    );
    const reloadStore = new CalDiyConnectionStore(connFile, allowlist, createMockCipher(true));
    expect(await reloadStore.load()).toBeNull();
    expect(reloadStore.getReconnectHint()?.reason).toBe('legacy-plaintext-purged');
    expect(await readFile(connFile, 'utf8')).not.toContain('cal_live_plaintext_leak');

    // Encryption unavailable -> session-only memory, zero secret on disk
    const sessionOnlyStore = new CalDiyConnectionStore(connFile, allowlist, createMockCipher(false));
    const saved = await sessionOnlyStore.save({
      serverUrl: 'https://api.cal.com',
      apiKey: 'cal_live_mem_only',
    });
    expect(saved.sessionOnly).toBe(true);
    expect(await readFile(connFile, 'utf8')).not.toContain('cal_live_mem_only');
  });
});
