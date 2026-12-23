import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const CALDIY_PROXY_PREFIX = '/_caldiy_proxy';
export const CALDIY_USER_CONFIRMED_HEADER = 'x-caldiy-user-confirmed';
export const DEFAULT_CALCOM_API_URL = 'https://api.cal.com';

const MAX_REDIRECT_HOPS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'POST', 'PATCH']);

const CREDENTIAL_REQUEST_HEADERS = ['authorization', 'cookie', 'x-api-key'] as const;
const METHOD_OVERRIDE_HEADERS = [
  'x-http-method-override',
  'x-http-method',
  'x-method-override',
] as const;
const METHOD_OVERRIDE_QUERY_KEYS = new Set(['_method', 'method']);

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'cache-control',
  'cal-api-version',
  'content-type',
  'if-modified-since',
  'if-none-match',
] as const;

const CREDENTIAL_QUERY_KEYS = new Set([
  'access_token',
  'api_key',
  'apikey',
  'auth',
  'key',
  'password',
  'secret',
  'session',
  'token',
]);

const STRIPPED_RESPONSE_HEADERS = new Set([
  'clear-site-data',
  'connection',
  'content-security-policy',
  'content-security-policy-report-only',
  'keep-alive',
  'location',
  'proxy-authenticate',
  'proxy-authorization',
  'set-cookie',
  'set-cookie2',
  'strict-transport-security',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

const BLOCKED_METADATA_HOSTS = new Set([
  '0.0.0.0',
  '100.100.100.200',
  '169.254.169.254',
  '169.254.170.2',
  '::',
  '[::]',
  '[::ffff:169.254.169.254]',
  '[::ffff:a9fe:a9fe]',
  '[::ffff:a9fe:aa02]',
  '[fd00:ec2::254]',
  'fd00:ec2::254',
  'instance-data',
  'metadata',
  'metadata.google.internal',
  'cal-diy.invalid',
]);

const ALLOWED_BOOKING_ACTIONS = new Set(['reschedule', 'cancel', 'confirm', 'decline']);

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function isBlockedHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) return true;
  if (BLOCKED_METADATA_HOSTS.has(normalized)) return true;
  if (normalized.endsWith('.invalid')) return true;
  if (normalized.startsWith('169.254.')) return true;
  if (
    normalized.startsWith('[fe80:') ||
    normalized.startsWith('fe80:') ||
    normalized.startsWith('[::ffff:a9fe:')
  ) {
    return true;
  }
  return false;
}

async function writeFileAtomic(filePath: string, content: string): Promise<void> {
  const dir = path.dirname(filePath);
  await mkdir(dir, { mode: 0o700, recursive: true });
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  const tempPath = `${filePath}.tmp-${suffix}`;
  try {
    await writeFile(tempPath, content, { encoding: 'utf8', mode: 0o600 });
    await rename(tempPath, filePath);
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

export class CalDiyProxyValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'CalDiyProxyValidationError';
    this.statusCode = statusCode;
  }
}

export interface CalDiySecretCipher {
  readonly isAvailable: () => boolean;
  readonly encrypt: (plaintext: string) => string;
  readonly decrypt: (ciphertext: string) => string;
}

export type CalDiyReconnectReason =
  | 'legacy-plaintext-purged'
  | 'encryption-unavailable'
  | 'session-only-reconnect';

export interface CalDiyReconnectHint {
  readonly serverUrl: string;
  readonly label: string;
  readonly reason: CalDiyReconnectReason;
}

export interface CalDiyConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly apiKey: string;
  readonly label: string;
  readonly updatedAt: string;
  readonly sessionOnly: boolean;
}

export interface CalDiyPublicConnectionProfile {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly label: string;
  readonly hasApiKey: true;
  readonly updatedAt: string;
  readonly sessionOnly: boolean;
}

export interface CalDiyMeProfile {
  readonly id: number;
  readonly username: string | null;
  readonly email: string;
  readonly name: string;
  readonly timeZone: string;
  readonly defaultScheduleId: number | null;
}

export interface CalDiyConnectionTestResult {
  readonly ok: boolean;
  readonly statusCode: number;
  readonly serverUrl?: string;
  readonly serverOrigin?: string;
  readonly profile?: CalDiyMeProfile;
  readonly error?: string;
}

export interface ParsedCalDiyProxyTarget {
  readonly targetOrigin: string;
  readonly targetUrl: URL;
  readonly canonicalPathSegments: readonly string[];
  readonly canonicalPathname: string;
  readonly rawRestPathname: string;
}

export interface CalDiyProxyHandlerOptions {
  readonly allowlist: CalDiyOriginAllowlist;
  readonly activeServerUrl?: string | null;
  readonly getActiveAuthHeaders?: (origin: string) => Record<string, string> | null;
  readonly getActiveServerBasePath?: (origin: string) => string | null;
  readonly fetchImpl?: typeof fetch;
  readonly rendererOrigin: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export function isCalDiyProxyPathname(pathname: string): boolean {
  return pathname === CALDIY_PROXY_PREFIX || pathname.startsWith(`${CALDIY_PROXY_PREFIX}/`);
}

export function parseCanonicalPathSegments(rawPathname: string): readonly string[] {
  if (typeof rawPathname !== 'string' || hasControlChars(rawPathname)) {
    throw new CalDiyProxyValidationError('Proxy target path contains control characters.', 400);
  }
  if (rawPathname.includes('\\')) {
    throw new CalDiyProxyValidationError('Proxy target path contains forbidden characters.', 400);
  }

  const trimmedStart = rawPathname.startsWith('/') ? rawPathname.slice(1) : rawPathname;
  if (trimmedStart === '') return [];

  const rawSegments = trimmedStart.split('/');
  const canonical: string[] = [];
  for (let i = 0; i < rawSegments.length; i += 1) {
    const rawSegment = rawSegments[i] ?? '';
    if (rawSegment === '') {
      if (i === rawSegments.length - 1) continue;
      throw new CalDiyProxyValidationError('Proxy target path contains empty segments.', 400);
    }
    if (/%2f|%5c|%00/iu.test(rawSegment)) {
      throw new CalDiyProxyValidationError(
        'Proxy target path contains encoded separators or NUL bytes.',
        400,
      );
    }
    let decoded: string;
    try {
      decoded = decodeURIComponent(rawSegment);
    } catch {
      throw new CalDiyProxyValidationError('Proxy target path has invalid percent-encoding.', 400);
    }
    if (decoded.includes('\0') || hasControlChars(decoded) || decoded.includes('/') || decoded.includes('\\')) {
      throw new CalDiyProxyValidationError('Proxy target path segment contains forbidden characters.', 400);
    }
    if (decoded === '.' || decoded === '..' || /%2f|%5c|%00|%2e/iu.test(decoded)) {
      throw new CalDiyProxyValidationError('Proxy target path traversal is forbidden.', 400);
    }
    canonical.push(decoded);
  }
  return canonical;
}

function buildCanonicalPathname(segments: readonly string[]): string {
  if (segments.length === 0) return '/';
  return `/${segments.map((s) => encodeURIComponent(s)).join('/')}`;
}

export function validateCalDiyServerOrigin(rawUrl: string): string {
  if (typeof rawUrl !== 'string') {
    throw new CalDiyProxyValidationError('Cal.diy server URL must be a string.');
  }
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || hasControlChars(trimmed)) {
    throw new CalDiyProxyValidationError('Cal.diy server URL is empty or invalid.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CalDiyProxyValidationError('Cal.diy server URL must be a valid http:// or https:// URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new CalDiyProxyValidationError('Only http:// and https:// Cal.diy URLs are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new CalDiyProxyValidationError('Server URL must not embed credentials; enter your API key separately.');
  }
  if (isBlockedHostname(parsed.hostname)) {
    throw new CalDiyProxyValidationError(`Host "${parsed.hostname}" is blocked by security policy.`, 403);
  }
  if (isCalDiyProxyPathname(parsed.pathname)) {
    throw new CalDiyProxyValidationError('Server URL cannot target the local proxy path.');
  }
  return parsed.origin;
}

export function normalizeCalDiyServerUrl(rawUrl: string): string {
  const origin = validateCalDiyServerOrigin(rawUrl);
  const parsed = new URL(rawUrl.trim());
  if (parsed.search || parsed.hash) {
    throw new CalDiyProxyValidationError('Server URL must not contain query parameters or hash fragments.');
  }
  const canonicalSegments = parseCanonicalPathSegments(parsed.pathname);
  const subpath = canonicalSegments.length > 0 ? buildCanonicalPathname(canonicalSegments) : '';
  return `${origin}${subpath}`;
}

export function validateCalDiyApiKey(rawKey: unknown): string {
  if (typeof rawKey !== 'string') {
    throw new CalDiyProxyValidationError('Cal.com / Cal.diy API key is required.');
  }
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 512 || hasControlChars(trimmed)) {
    throw new CalDiyProxyValidationError('API key must be non-empty and free of control characters.');
  }
  return trimmed;
}

export function toPublicConnectionProfile(profile: CalDiyConnectionProfile): CalDiyPublicConnectionProfile {
  return {
    serverUrl: profile.serverUrl,
    serverOrigin: profile.serverOrigin,
    label: profile.label,
    hasApiKey: true,
    updatedAt: profile.updatedAt,
    sessionOnly: profile.sessionOnly,
  };
}

export class CalDiyOriginAllowlist {
  private readonly origins = new Set<string>();
  private readonly storageFilePath: string | null;

  constructor(storageFilePath: string | null = null, initialUrls: readonly string[] = []) {
    this.storageFilePath = storageFilePath;
    for (const rawUrl of initialUrls) {
      try {
        this.origins.add(validateCalDiyServerOrigin(rawUrl));
      } catch {
        // Skip invalid entries.
      }
    }
  }

  isAllowed(origin: string): boolean {
    try {
      return this.origins.has(validateCalDiyServerOrigin(origin));
    } catch {
      return false;
    }
  }

  list(): readonly string[] {
    return [...this.origins].sort();
  }

  async load(): Promise<void> {
    if (!this.storageFilePath) return;
    try {
      const raw = await readFile(this.storageFilePath, 'utf8');
      const parsed = JSON.parse(raw) as { origins?: unknown };
      this.origins.clear();
      if (Array.isArray(parsed?.origins)) {
        for (const item of parsed.origins) {
          if (typeof item === 'string') {
            try {
              this.origins.add(validateCalDiyServerOrigin(item));
            } catch {
              // Skip invalid entries.
            }
          }
        }
      }
    } catch {
      this.origins.clear();
    }
  }

  async syncOrigins(rawUrls: readonly string[]): Promise<readonly string[]> {
    const next = new Set<string>();
    for (const item of rawUrls) {
      if (typeof item === 'string' && item.trim()) {
        next.add(validateCalDiyServerOrigin(item));
      }
    }
    this.origins.clear();
    for (const origin of next) this.origins.add(origin);
    await this.persist();
    return this.list();
  }

  async clear(): Promise<void> {
    this.origins.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true }).catch(() => undefined);
    }
  }

  private async persist(): Promise<void> {
    if (!this.storageFilePath) return;
    await writeFileAtomic(this.storageFilePath, `${JSON.stringify({ origins: this.list() }, null, 2)}\n`);
  }
}

interface StoredConnectionFilePayload {
  readonly serverUrl?: unknown;
  readonly serverOrigin?: unknown;
  readonly label?: unknown;
  readonly apiKey?: unknown;
  readonly apiKeyEncrypted?: unknown;
  readonly updatedAt?: unknown;
}

export class CalDiyConnectionStore {
  private profile: CalDiyConnectionProfile | null = null;
  private reconnectHint: CalDiyReconnectHint | null = null;
  private readonly storageFilePath: string | null;
  private readonly allowlist: CalDiyOriginAllowlist;
  private readonly cipher?: CalDiySecretCipher;

  constructor(
    storageFilePath: string | null,
    allowlist: CalDiyOriginAllowlist,
    cipher?: CalDiySecretCipher,
  ) {
    this.storageFilePath = storageFilePath;
    this.allowlist = allowlist;
    this.cipher = cipher;
  }

  private async writeDiskPayload(payload: Record<string, unknown>): Promise<void> {
    if (!this.storageFilePath) return;
    await writeFileAtomic(this.storageFilePath, `${JSON.stringify(payload, null, 2)}\n`);
  }

  async load(): Promise<CalDiyConnectionProfile | null> {
    if (!this.storageFilePath) {
      await this.allowlist.syncOrigins(this.profile ? [this.profile.serverOrigin] : []);
      return this.profile;
    }

    let raw: string;
    try {
      raw = await readFile(this.storageFilePath, 'utf8');
    } catch {
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.syncOrigins([]);
      return null;
    }

    try {
      const parsed = JSON.parse(raw) as StoredConnectionFilePayload | null;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid Cal.diy connection payload.');
      }
      const serverUrl = normalizeCalDiyServerUrl(typeof parsed.serverUrl === 'string' ? parsed.serverUrl : '');
      const serverOrigin = new URL(serverUrl).origin;
      const rawLabel = typeof parsed.label === 'string' ? parsed.label.trim() : '';
      const label = rawLabel && !hasControlChars(rawLabel) ? rawLabel.slice(0, 80) : new URL(serverUrl).host;
      const updatedAt =
        typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()
          ? parsed.updatedAt.trim()
          : new Date().toISOString();

      const hasLegacyPlaintext = typeof parsed.apiKey === 'string' && parsed.apiKey.trim().length > 0;
      const hasEncryptedField =
        typeof parsed.apiKeyEncrypted === 'string' && parsed.apiKeyEncrypted.trim().length > 0;

      let apiKey: string | null = null;
      if (hasEncryptedField && this.cipher?.isAvailable()) {
        try {
          apiKey = validateCalDiyApiKey(this.cipher.decrypt((parsed.apiKeyEncrypted as string).trim()));
        } catch {
          apiKey = null;
        }
      }

      if (apiKey) {
        if (hasLegacyPlaintext || 'apiKey' in parsed) {
          await this.writeDiskPayload({
            serverUrl,
            serverOrigin,
            label,
            apiKeyEncrypted: (parsed.apiKeyEncrypted as string).trim(),
            updatedAt,
          });
        }
        this.profile = { serverUrl, serverOrigin, apiKey, label, updatedAt, sessionOnly: false };
        this.reconnectHint = null;
        await this.allowlist.syncOrigins([serverOrigin]);
        return this.profile;
      }

      this.profile = null;
      if (hasLegacyPlaintext || 'apiKey' in parsed) {
        await this.writeDiskPayload({ serverUrl, serverOrigin, label, updatedAt });
        this.reconnectHint = { serverUrl, label, reason: 'legacy-plaintext-purged' };
      } else if (hasEncryptedField) {
        this.reconnectHint = { serverUrl, label, reason: 'encryption-unavailable' };
      } else {
        this.reconnectHint = { serverUrl, label, reason: 'session-only-reconnect' };
      }
      await this.allowlist.syncOrigins([]);
      return null;
    } catch {
      if (raw.includes('apiKey')) {
        await rm(this.storageFilePath, { force: true }).catch(() => undefined);
      }
      this.profile = null;
      this.reconnectHint = null;
      await this.allowlist.syncOrigins([]);
      return null;
    }
  }

  get(): CalDiyConnectionProfile | null {
    return this.profile;
  }

  getPublicProfile(): CalDiyPublicConnectionProfile | null {
    return this.profile ? toPublicConnectionProfile(this.profile) : null;
  }

  getReconnectHint(): CalDiyReconnectHint | null {
    return this.reconnectHint;
  }

  getBasePathnameForOrigin(origin: string): string | null {
    if (!this.profile) return null;
    try {
      if (validateCalDiyServerOrigin(origin) !== this.profile.serverOrigin) return null;
      return new URL(this.profile.serverUrl).pathname;
    } catch {
      return null;
    }
  }

  getAuthHeadersForOrigin(origin: string): Record<string, string> | null {
    if (!this.profile) return null;
    try {
      if (validateCalDiyServerOrigin(origin) !== this.profile.serverOrigin) return null;
    } catch {
      return null;
    }
    return {
      authorization: `Bearer ${this.profile.apiKey}`,
    };
  }

  async save(input: {
    readonly serverUrl: string;
    readonly apiKey: string;
    readonly label?: string;
  }): Promise<CalDiyConnectionProfile> {
    const serverUrl = normalizeCalDiyServerUrl(input.serverUrl);
    const serverOrigin = new URL(serverUrl).origin;
    const apiKey = validateCalDiyApiKey(input.apiKey);
    const rawLabel = typeof input.label === 'string' ? input.label.trim() : '';
    const label = rawLabel && !hasControlChars(rawLabel) ? rawLabel.slice(0, 80) : new URL(serverUrl).host;

    let encryptedKey: string | null = null;
    if (this.cipher?.isAvailable()) {
      try {
        const candidate = this.cipher.encrypt(apiKey);
        if (typeof candidate === 'string' && candidate.trim()) {
          encryptedKey = candidate.trim();
        }
      } catch {
        encryptedKey = null;
      }
    }
    const sessionOnly = encryptedKey === null;

    const next: CalDiyConnectionProfile = {
      serverUrl,
      serverOrigin,
      apiKey,
      label,
      updatedAt: new Date().toISOString(),
      sessionOnly,
    };

    this.profile = next;
    this.reconnectHint = null;
    try {
      if (this.storageFilePath) {
        await this.writeDiskPayload({
          serverUrl: next.serverUrl,
          serverOrigin: next.serverOrigin,
          label: next.label,
          ...(encryptedKey ? { apiKeyEncrypted: encryptedKey } : {}),
          updatedAt: next.updatedAt,
        });
      }
      await this.allowlist.syncOrigins([serverOrigin]);
    } catch (error) {
      this.profile = null;
      await this.allowlist.clear().catch(() => undefined);
      throw error;
    }
    return next;
  }

  async clear(): Promise<void> {
    this.profile = null;
    this.reconnectHint = null;
    await this.allowlist.clear();
    if (this.storageFilePath) {
      await rm(this.storageFilePath, { force: true }).catch(() => undefined);
    }
  }
}

export function encodeCalDiyProxyBaseUrl(rawServerUrl: string, proxyOrigin: string): string {
  const trimmed = rawServerUrl.trim();
  const normalizedProxyOrigin = new URL(proxyOrigin).origin;
  const existingPrefix = `${normalizedProxyOrigin}${CALDIY_PROXY_PREFIX}/`;
  if (trimmed.startsWith(existingPrefix)) return trimmed.replace(/\/+$/u, '');

  const normalizedServerUrl = normalizeCalDiyServerUrl(trimmed);
  const parsed = new URL(normalizedServerUrl);
  const scheme = parsed.protocol === 'https:' ? 'https' : 'http';
  const hostSegment = parsed.hostname.includes(':') ? encodeURIComponent(parsed.host) : parsed.host;
  const cleanSubpath = parsed.pathname.replace(/\/+$/u, '');
  const subpath = cleanSubpath === '/' ? '' : cleanSubpath;
  return `${normalizedProxyOrigin}${CALDIY_PROXY_PREFIX}/${scheme}/${hostSegment}${subpath}`;
}

export function parseCalDiyProxyRequestUrl(
  requestUrl: URL,
  activeServerUrl?: string | null,
): ParsedCalDiyProxyTarget {
  if (hasControlChars(requestUrl.href)) {
    throw new CalDiyProxyValidationError('Proxy request URL contains control characters.');
  }
  const prefixWithSlash = `${CALDIY_PROXY_PREFIX}/`;
  if (!requestUrl.pathname.startsWith(prefixWithSlash)) {
    throw new CalDiyProxyValidationError('Invalid Cal.diy proxy path prefix.');
  }
  const remainder = requestUrl.pathname.slice(prefixWithSlash.length);

  if (remainder.startsWith('v2/')) {
    if (!activeServerUrl) {
      throw new CalDiyProxyValidationError('No Cal.diy server is currently configured.', 403);
    }
    const normalizedBase = normalizeCalDiyServerUrl(activeServerUrl);
    const baseParsed = new URL(normalizedBase);
    const baseSegments = parseCanonicalPathSegments(baseParsed.pathname);
    const rawRestPathname = `/${remainder}`;
    const restSegments = parseCanonicalPathSegments(rawRestPathname);
    const canonicalPathSegments = [...baseSegments, ...restSegments];
    const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);
    const targetUrl = new URL(baseParsed.origin);
    targetUrl.pathname = canonicalPathname;
    targetUrl.search = requestUrl.search;
    return {
      targetOrigin: baseParsed.origin,
      targetUrl,
      canonicalPathSegments,
      canonicalPathname,
      rawRestPathname:
        baseSegments.length > 0 ? `${buildCanonicalPathname(baseSegments)}${rawRestPathname}` : rawRestPathname,
    };
  }

  const segments = remainder.split('/');
  const schemeSegment = segments[0] ?? '';
  const rawHostSegment = segments[1] ?? '';
  if (schemeSegment !== 'http' && schemeSegment !== 'https') {
    throw new CalDiyProxyValidationError('Proxy scheme segment must be http or https.');
  }
  if (!rawHostSegment) {
    throw new CalDiyProxyValidationError('Proxy target host segment is missing.');
  }
  let decodedHost: string;
  try {
    decodedHost = decodeURIComponent(rawHostSegment);
  } catch {
    throw new CalDiyProxyValidationError('Proxy host segment has invalid percent-encoding.');
  }
  if (!decodedHost || hasControlChars(decodedHost) || /[\\/?#@\s]/u.test(decodedHost)) {
    throw new CalDiyProxyValidationError('Proxy host segment contains forbidden characters.');
  }
  let candidateBase: URL;
  try {
    candidateBase = new URL(`${schemeSegment}://${decodedHost}`);
  } catch {
    throw new CalDiyProxyValidationError('Proxy host is not a valid origin.');
  }
  if (candidateBase.host.toLowerCase() !== decodedHost.toLowerCase() || candidateBase.pathname !== '/') {
    throw new CalDiyProxyValidationError('Proxy host failed canonical verification.');
  }

  const targetOrigin = validateCalDiyServerOrigin(candidateBase.origin);
  const restSegments = segments.slice(2);
  const rawRestPathname = restSegments.length > 0 ? `/${restSegments.join('/')}` : '/';
  const canonicalPathSegments = parseCanonicalPathSegments(rawRestPathname);
  const canonicalPathname = buildCanonicalPathname(canonicalPathSegments);
  const targetUrl = new URL(targetOrigin);
  targetUrl.pathname = canonicalPathname;
  targetUrl.search = requestUrl.search;
  if (targetUrl.origin !== targetOrigin) {
    throw new CalDiyProxyValidationError('Resolved target URL escaped target origin.', 403);
  }
  return { targetOrigin, targetUrl, canonicalPathSegments, canonicalPathname, rawRestPathname };
}

function assertNoMethodOverrideSmuggling(headers: Headers, url: URL): void {
  for (const headerName of METHOD_OVERRIDE_HEADERS) {
    if (headers.has(headerName)) {
      throw new CalDiyProxyValidationError(
        `HTTP method override header "${headerName}" is forbidden.`,
        403,
      );
    }
  }
  for (const key of url.searchParams.keys()) {
    if (METHOD_OVERRIDE_QUERY_KEYS.has(key.trim().toLowerCase())) {
      throw new CalDiyProxyValidationError(
        `HTTP method override query parameter "${key}" is forbidden.`,
        403,
      );
    }
  }
}

/**
 * Enforces Cal.com / Cal.diy API v2 companion policy:
 * - Strictly allowlists `/v2/me`, `/v2/event-types`, `/v2/bookings`, `/v2/schedules`, `/v2/slots`.
 * - Requires explicit user confirmation header (`x-caldiy-user-confirmed: true`) on all
 *   mutating `POST` and `PATCH` operations (creating/updating event types, updating schedules,
 *   and creating/confirming/declining/rescheduling/cancelling bookings).
 * - Blocks destructive `DELETE` operations from the companion proxy.
 */
export function enforceCalDiyApiPolicy(
  method: string,
  rawOrCanonicalPathname: string,
  headers: Headers,
  configuredBasePathname = '/',
): void {
  const normalizedMethod = method.toUpperCase();
  const segments = parseCanonicalPathSegments(rawOrCanonicalPathname);
  const baseSegments = parseCanonicalPathSegments(configuredBasePathname);

  const matchesBase =
    segments.length >= baseSegments.length && baseSegments.every((seg, i) => segments[i] === seg);
  if (!matchesBase) {
    throw new CalDiyProxyValidationError('Request path is outside the configured Cal.diy server base path.', 403);
  }

  const rel = segments.slice(baseSegments.length);
  const [s0, s1, s2, s3] = rel;

  if (s0 !== 'v2') {
    throw new CalDiyProxyValidationError(
      `Only Cal.com / Cal.diy API v2 endpoints (/v2/*) are permitted; blocked "${buildCanonicalPathname(rel)}".`,
      403,
    );
  }

  if (normalizedMethod === 'GET' || normalizedMethod === 'HEAD') {
    const isMe = rel.length === 2 && s1 === 'me';
    const isEventTypes = s1 === 'event-types' && (rel.length === 2 || rel.length === 3);
    const isBookings =
      s1 === 'bookings' && (rel.length === 2 || rel.length === 3 || (rel.length === 4 && s3 === 'calendar-links'));
    const isSchedules = s1 === 'schedules' && (rel.length === 2 || rel.length === 3);
    const isSlots = rel.length === 2 && s1 === 'slots';

    if (isMe || isEventTypes || isBookings || isSchedules || isSlots) {
      return;
    }
    throw new CalDiyProxyValidationError(
      `Cal.diy GET endpoint "${buildCanonicalPathname(rel)}" is not permitted by companion security policy.`,
      403,
    );
  }

  if (normalizedMethod === 'POST' || normalizedMethod === 'PATCH') {
    const isCreateEventType = normalizedMethod === 'POST' && rel.length === 2 && s1 === 'event-types';
    const isUpdateEventType = normalizedMethod === 'PATCH' && rel.length === 3 && s1 === 'event-types' && Boolean(s2);
    const isCreateBooking = normalizedMethod === 'POST' && rel.length === 2 && s1 === 'bookings';
    const isBookingAction =
      normalizedMethod === 'POST' &&
      rel.length === 4 &&
      s1 === 'bookings' &&
      Boolean(s2) &&
      Boolean(s3 && ALLOWED_BOOKING_ACTIONS.has(s3));
    const isUpdateSchedule = normalizedMethod === 'PATCH' && rel.length === 3 && s1 === 'schedules' && Boolean(s2);

    if (!isCreateEventType && !isUpdateEventType && !isCreateBooking && !isBookingAction && !isUpdateSchedule) {
      throw new CalDiyProxyValidationError(
        `Cal.diy ${normalizedMethod} "${buildCanonicalPathname(rel)}" is not permitted by companion security policy.`,
        403,
      );
    }

    if (headers.get(CALDIY_USER_CONFIRMED_HEADER) !== 'true') {
      throw new CalDiyProxyValidationError(
        'Mutating Cal.diy scheduling actions require explicit user confirmation.',
        403,
      );
    }
    return;
  }

  throw new CalDiyProxyValidationError(
    `HTTP method ${normalizedMethod} is not permitted by Cal.diy companion policy.`,
    405,
  );
}

function stripCrossOriginQueryCredentials(
  sourceUrl: URL,
  targetUrl: URL,
  activeSecrets: readonly string[],
): void {
  const keysToDelete = new Set<string>();
  for (const [key, value] of targetUrl.searchParams.entries()) {
    const lower = key.toLowerCase();
    const isKnown = CREDENTIAL_QUERY_KEYS.has(lower);
    const leaksSecret = activeSecrets.some((secret) => secret.length > 0 && value.includes(secret));
    const echoedCredential =
      CREDENTIAL_QUERY_KEYS.has(lower) && sourceUrl.searchParams.getAll(key).includes(value);
    if (isKnown || leaksSecret || echoedCredential) {
      keysToDelete.add(key);
    }
  }
  for (const key of keysToDelete) targetUrl.searchParams.delete(key);
}

export async function handleCalDiyProxyRequest(
  request: Request,
  options: CalDiyProxyHandlerOptions,
): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const secFetchSite = request.headers.get('sec-fetch-site');
  const requestOrigin = request.headers.get('origin');
  if (secFetchSite === 'cross-site' || (requestOrigin !== null && requestOrigin !== options.rendererOrigin)) {
    return Response.json({ error: 'Cross-origin access to Cal.diy proxy is forbidden.' }, { status: 403 });
  }

  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204 });
  if (!ALLOWED_METHODS.has(method)) {
    return Response.json({ error: `Unsupported HTTP method: ${method}` }, { status: 405 });
  }

  const requestUrl = new URL(request.url);
  try {
    assertNoMethodOverrideSmuggling(request.headers, requestUrl);
  } catch (error) {
    const status = error instanceof CalDiyProxyValidationError ? error.statusCode : 403;
    return Response.json({ error: error instanceof Error ? error.message : 'Forbidden request.' }, { status });
  }

  let parsedTarget: ParsedCalDiyProxyTarget;
  try {
    parsedTarget = parseCalDiyProxyRequestUrl(requestUrl, options.activeServerUrl);
  } catch (error) {
    const status = error instanceof CalDiyProxyValidationError ? error.statusCode : 400;
    return Response.json({ error: error instanceof Error ? error.message : 'Invalid proxy URL.' }, { status });
  }

  if (!options.allowlist.isAllowed(parsedTarget.targetOrigin)) {
    return Response.json({ error: 'Target Cal.diy host origin is not authorized.' }, { status: 403 });
  }

  let configuredBasePathname = '/';
  if (options.activeServerUrl !== undefined) {
    if (!options.activeServerUrl) {
      return Response.json({ error: 'No Cal.diy server is currently connected.' }, { status: 403 });
    }
    const parsedActive = new URL(normalizeCalDiyServerUrl(options.activeServerUrl));
    if (parsedActive.origin !== parsedTarget.targetOrigin) {
      return Response.json({ error: 'Target origin does not match the active Cal.diy server.' }, { status: 403 });
    }
    configuredBasePathname = parsedActive.pathname;
  } else if (options.getActiveServerBasePath) {
    const bp = options.getActiveServerBasePath(parsedTarget.targetOrigin);
    if (bp === null) {
      return Response.json({ error: 'Target origin does not match the active Cal.diy server.' }, { status: 403 });
    }
    configuredBasePathname = bp;
  }

  const mainProcessAuthHeaders = options.getActiveAuthHeaders?.(parsedTarget.targetOrigin) ?? null;
  if (!mainProcessAuthHeaders) {
    return Response.json(
      { error: 'No active Cal.diy API credentials available for this origin. Connect first.' },
      { status: 401 },
    );
  }

  try {
    enforceCalDiyApiPolicy(method, parsedTarget.rawRestPathname, request.headers, configuredBasePathname);
  } catch (error) {
    const status = error instanceof CalDiyProxyValidationError ? error.statusCode : 403;
    return Response.json({ error: error instanceof Error ? error.message : 'Forbidden Cal.diy request.' }, { status });
  }

  const forwardedHeaders = new Headers();
  for (const headerName of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(headerName);
    if (value && !hasControlChars(value)) {
      forwardedHeaders.set(headerName, value);
    }
  }
  forwardedHeaders.set('accept-encoding', 'identity');

  const activeSecrets: string[] = [];
  for (const [key, value] of Object.entries(mainProcessAuthHeaders)) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed && !hasControlChars(trimmed)) {
      forwardedHeaders.set(key, trimmed);
      activeSecrets.push(trimmed.replace(/^Bearer\s+/iu, ''));
    }
  }

  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bufferedBody = hasBody && request.body ? await request.arrayBuffer() : undefined;

  const signals: AbortSignal[] = [request.signal];
  if (options.signal) signals.push(options.signal);
  if (options.timeoutMs && options.timeoutMs > 0) signals.push(AbortSignal.timeout(options.timeoutMs));
  const combinedSignal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);

  let currentUrl = parsedTarget.targetUrl;
  let currentMethod = method;
  let currentBody = bufferedBody;
  let upstream: Response | undefined;

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
      upstream = await fetchImpl(currentUrl, {
        headers: forwardedHeaders,
        method: currentMethod,
        ...(currentBody !== undefined && currentMethod !== 'GET' && currentMethod !== 'HEAD'
          ? { body: currentBody }
          : {}),
        redirect: 'manual',
        signal: combinedSignal,
      });

      if (!REDIRECT_STATUSES.has(upstream.status)) break;

      const locationHeader = upstream.headers.get('location');
      void upstream.body?.cancel().catch(() => undefined);
      if (!locationHeader || hop === MAX_REDIRECT_HOPS) {
        return Response.json({ error: 'Upstream server returned an invalid or excessive redirect.' }, { status: 502 });
      }

      let nextUrl: URL;
      let rawNextPathname: string;
      try {
        nextUrl = new URL(locationHeader, currentUrl);
        validateCalDiyServerOrigin(nextUrl.origin);
        rawNextPathname = nextUrl.pathname;
        nextUrl.pathname = buildCanonicalPathname(parseCanonicalPathSegments(rawNextPathname));
      } catch (error) {
        const status = error instanceof CalDiyProxyValidationError ? error.statusCode : 403;
        return Response.json({ error: 'Upstream redirect target was blocked by security policy.' }, { status });
      }

      if (!options.allowlist.isAllowed(nextUrl.origin)) {
        return Response.json({ error: 'Upstream redirect to an unconfigured origin is forbidden.' }, { status: 403 });
      }

      if (
        upstream.status === 303 ||
        ((upstream.status === 301 || upstream.status === 302) && currentMethod === 'POST')
      ) {
        currentMethod = 'GET';
        currentBody = undefined;
        forwardedHeaders.delete('content-type');
      }

      if (nextUrl.origin !== currentUrl.origin) {
        if (currentBody !== undefined || (currentMethod !== 'GET' && currentMethod !== 'HEAD')) {
          return Response.json({ error: 'Cross-origin redirect with request body is forbidden.' }, { status: 403 });
        }
        for (const headerName of CREDENTIAL_REQUEST_HEADERS) forwardedHeaders.delete(headerName);
        stripCrossOriginQueryCredentials(currentUrl, nextUrl, activeSecrets);
      }

      try {
        assertNoMethodOverrideSmuggling(new Headers(), nextUrl);
        enforceCalDiyApiPolicy(
          currentMethod,
          rawNextPathname,
          request.headers,
          nextUrl.origin === parsedTarget.targetOrigin ? configuredBasePathname : '/',
        );
      } catch (error) {
        const status = error instanceof CalDiyProxyValidationError ? error.statusCode : 403;
        return Response.json(
          { error: error instanceof Error ? error.message : 'Redirect target blocked by policy.' },
          { status },
        );
      }
      currentUrl = nextUrl;
    }
  } catch (error) {
    if (combinedSignal?.aborted) return new Response(null, { status: 499 });
    return Response.json(
      { error: error instanceof Error ? `Unable to reach Cal.diy host: ${error.message}` : 'Unable to reach host.' },
      { status: 502 },
    );
  }

  if (!upstream) {
    return Response.json({ error: 'No response from Cal.diy host.' }, { status: 502 });
  }

  const hadContentEncoding = upstream.headers.has('content-encoding');
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (STRIPPED_RESPONSE_HEADERS.has(lower) || lower.startsWith('access-control-')) return;
    if (hadContentEncoding && (lower === 'content-encoding' || lower === 'content-length')) return;
    responseHeaders.set(key, value);
  });
  responseHeaders.set('x-content-type-options', 'nosniff');
  responseHeaders.set('content-security-policy', "sandbox; default-src 'none'");

  const statusWithoutBody = upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
  return new Response(statusWithoutBody ? null : upstream.body, {
    headers: responseHeaders,
    status: upstream.status,
  });
}

export async function testCalDiyConnection(input: {
  readonly serverUrl: string;
  readonly apiKey: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}): Promise<CalDiyConnectionTestResult> {
  let normalizedServerUrl: string;
  let apiKey: string;
  try {
    normalizedServerUrl = normalizeCalDiyServerUrl(input.serverUrl || DEFAULT_CALCOM_API_URL);
    apiKey = validateCalDiyApiKey(input.apiKey);
  } catch (error) {
    return {
      ok: false,
      statusCode: error instanceof CalDiyProxyValidationError ? error.statusCode : 400,
      error: error instanceof Error ? error.message : 'Invalid Cal.diy connection settings.',
    };
  }

  const serverOrigin = new URL(normalizedServerUrl).origin;
  const rendererOrigin = 'https://cal-diy.invalid';
  const tempAllowlist = new CalDiyOriginAllowlist(null, [serverOrigin]);
  const proxyBase = encodeCalDiyProxyBaseUrl(normalizedServerUrl, rendererOrigin);

  const meRes = await handleCalDiyProxyRequest(
    new Request(`${proxyBase}/v2/me`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        origin: rendererOrigin,
      },
    }),
    {
      allowlist: tempAllowlist,
      activeServerUrl: normalizedServerUrl,
      getActiveAuthHeaders: (origin) =>
        origin === serverOrigin ? { authorization: `Bearer ${apiKey}` } : null,
      fetchImpl: input.fetchImpl,
      rendererOrigin,
      signal: input.signal,
      timeoutMs: input.timeoutMs ?? 8000,
    },
  );

  if (meRes.status === 401 || meRes.status === 403) {
    return {
      ok: false,
      statusCode: meRes.status,
      error: `Cal.diy rejected the API key (HTTP ${meRes.status}). Check Settings → Developer → API keys.`,
    };
  }

  if (!meRes.ok) {
    const errPayload = (await meRes.json().catch(() => null)) as { error?: unknown; message?: unknown } | null;
    const msg =
      typeof errPayload?.error === 'string'
        ? errPayload.error
        : typeof errPayload?.message === 'string'
          ? errPayload.message
          : `Unable to reach Cal.diy GET /v2/me (HTTP ${meRes.status}).`;
    return { ok: false, statusCode: meRes.status, error: msg };
  }

  let parsed: { status?: unknown; data?: Record<string, unknown> } | null = null;
  try {
    parsed = (await meRes.json()) as { status?: unknown; data?: Record<string, unknown> };
  } catch {
    return { ok: false, statusCode: 502, error: 'Host responded to /v2/me without valid JSON.' };
  }

  const data = parsed?.data;
  if (!data || typeof data !== 'object') {
    return { ok: false, statusCode: 502, error: 'Host /v2/me response did not include a Cal.com v2 data profile.' };
  }

  const profile: CalDiyMeProfile = {
    id: typeof data.id === 'number' ? data.id : 0,
    username: typeof data.username === 'string' ? data.username : null,
    email: typeof data.email === 'string' ? data.email : '',
    name: typeof data.name === 'string' ? data.name : typeof data.username === 'string' ? data.username : 'Host',
    timeZone: typeof data.timeZone === 'string' ? data.timeZone : 'UTC',
    defaultScheduleId: typeof data.defaultScheduleId === 'number' ? data.defaultScheduleId : null,
  };

  return {
    ok: true,
    statusCode: 200,
    serverUrl: normalizedServerUrl,
    serverOrigin,
    profile,
  };
}
