/**
 * All server calls live in src/server/ (spec implementation note 2; enforced by ESLint). The
 * PocketBase SDK uses an in-memory auth store; the token is persisted only via the broker's
 * Keystore-backed secret storage.
 */
import PocketBase, { BaseAuthStore, ClientResponseError } from 'pocketbase';
import type { Capabilities, FoodLookupResult, FoodSearchResult, FormFactor, RecipeImportResult } from '@superapp/contracts';
import type { Logger } from '../core/logger.ts';
import type { OutboxRow, SyncRecord } from '../sync/store.ts';
import type { SendResult } from '../sync/worker.ts';
import { validateServerUrl } from '../core/url-policy.ts';
import { RETRY_PROBE_MS, type Reachability } from '../core/reachability.ts';
import type { SubappRecord } from '../host/updates.ts';
import type { GrantsServer } from '../bridge/grants-mirror.ts';

export const SECRET_TOKEN = 'superapp.server.token';
export const SECRET_DEVICE = 'superapp.device.id';
/** The signed-in identity (id, name, email), kept with the token so the app starts without a round trip. */
export const SECRET_USER = 'superapp.server.user';

export interface SecretStore {
  getSecret(key: string): Promise<string | null>;
  setSecret(key: string, value: string): Promise<void>;
  removeSecret(key: string): Promise<void>;
}

export interface SignedInUser {
  id: string;
  name: string;
  email: string;
}

export type { Reachability } from '../core/reachability.ts';

export interface DeviceRegistration {
  name: string;
  kind: FormFactor;
  formFactor: FormFactor;
  shellVersion: string;
  capabilities: Capabilities['device'];
}

export class ServerClient {
  private pb: PocketBase | null = null;
  private baseUrl: string | null = null;

  constructor(
    private readonly secrets: SecretStore,
    private readonly logger: Logger,
    private readonly fetchImpl: typeof fetch = (...a) => fetch(...a),
  ) {}

  get url(): string | null {
    return this.baseUrl;
  }

  configure(rawUrl: string): void {
    const res = validateServerUrl(rawUrl);
    if (!res.ok) throw new Error(res.error);
    this.baseUrl = res.url;
    this.pb = new PocketBase(res.url, new BaseAuthStore());
    this.pb.autoCancellation(false);
    this.pb.beforeSend = (url, options) => ({ url, options: { ...options, fetch: this.fetchImpl } });
  }

  private client(): PocketBase {
    if (!this.pb) throw new Error('Server URL is not configured.');
    return this.pb;
  }

  get user(): SignedInUser | null {
    const r = this.pb?.authStore.record;
    if (!r || !this.pb?.authStore.isValid) return null;
    return { id: r.id, name: String(r.name ?? ''), email: String(r.email ?? '') };
  }

  /** One /api/health probe. A probe cut off by `timeoutMs` says so (`reason: 'timeout'`), so the caller can retry patiently. */
  async health(timeoutMs = RETRY_PROBE_MS): Promise<Reachability> {
    if (!this.baseUrl) return { state: 'offline' };
    const started = performance.now();
    const ctrl = new AbortController();
    let timedOut = false;
    const t = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/health`, { signal: ctrl.signal });
      if (!res.ok) return { state: 'error', message: `HTTP ${res.status}` };
      return { state: 'online', ms: Math.round(performance.now() - started) };
    } catch {
      return { state: 'offline', reason: timedOut ? 'timeout' : 'unreachable' };
    } finally {
      clearTimeout(t);
    }
  }

  async signIn(email: string, password: string): Promise<SignedInUser> {
    try {
      await this.client().collection('users').authWithPassword(email, password);
    } catch (err) {
      const status = err instanceof ClientResponseError ? err.status : 0;
      this.logger.warn('auth.sign_in_failed', { status });
      throw new Error(status === 400 ? 'Email or password is incorrect.' : status === 0 ? 'Server is unreachable.' : `Sign-in failed (HTTP ${status}).`, { cause: err });
    }
    await this.secrets.setSecret(SECRET_TOKEN, this.client().authStore.token);
    await this.rememberUser();
    this.logger.info('auth.signed_in', { userId: this.user?.id });
    return this.user!;
  }

  private async rememberUser(): Promise<void> {
    const u = this.user;
    if (u) await this.secrets.setSecret(SECRET_USER, JSON.stringify(u));
  }

  /**
   * Start-up sign-in (R3 S2). With a stored token and identity, the app starts at once and offline,
   * and refreshAuth() confirms the session in the background. Only an install from before the
   * identity was stored waits for the server once; offline it reads the user id from the token.
   * Returns null when the owner must sign in.
   */
  async restore(): Promise<SignedInUser | null> {
    const token = await this.secrets.getSecret(SECRET_TOKEN);
    if (!token || !this.pb) return null;
    let cached: SignedInUser | null = null;
    try {
      const raw = JSON.parse((await this.secrets.getSecret(SECRET_USER)) ?? 'null') as SignedInUser | null;
      if (raw && typeof raw.id === 'string' && /^[a-z0-9]{15}$/.test(raw.id)) cached = { id: raw.id, name: String(raw.name ?? ''), email: String(raw.email ?? '') };
    } catch {
      cached = null;
    }
    this.pb.authStore.save(token, cached ? ({ ...cached, collectionName: 'users' } as never) : null);
    if (cached) return cached;
    const r = await this.refreshAuth();
    if (r === 'ok') return this.user;
    if (r === 'expired') return null;
    const id = tokenUserId(token);
    return id ? { id, name: '', email: '' } : null;
  }

  /**
   * Confirms the stored session with the server. `expired` (401/403/404) signs out locally; any
   * other failure is `offline` and keeps the session, so the app keeps working without the server.
   */
  async refreshAuth(): Promise<'ok' | 'expired' | 'offline'> {
    if (!this.pb || !this.pb.authStore.token) return 'expired';
    try {
      await this.pb.collection('users').authRefresh();
      await this.secrets.setSecret(SECRET_TOKEN, this.pb.authStore.token);
      await this.rememberUser();
      return 'ok';
    } catch (err) {
      const status = err instanceof ClientResponseError ? err.status : 0;
      if (status === 401 || status === 403 || status === 404) {
        await this.signOut();
        return 'expired';
      }
      this.logger.warn('auth.refresh_deferred', { status });
      return 'offline';
    }
  }

  async signOut(): Promise<void> {
    this.pb?.authStore.clear();
    await this.secrets.removeSecret(SECRET_TOKEN);
    await this.secrets.removeSecret(SECRET_USER);
  }

  /** Registers this shell install as a `core_devices` row (first run) and returns its id. */
  async registerDevice(reg: DeviceRegistration): Promise<string> {
    const existing = await this.secrets.getSecret(SECRET_DEVICE);
    const pb = this.client();
    const owner = this.user?.id;
    if (!owner) throw new Error('Sign in first.');
    const body = { ...reg, owner, lastSeen: new Date().toISOString() };
    if (existing) {
      try {
        await pb.collection('core_devices').update(existing, body);
        return existing;
      } catch (err) {
        if (!(err instanceof ClientResponseError) || err.status !== 404) throw err;
      }
    }
    const rec = await pb.collection('core_devices').create(body);
    await this.secrets.setSecret(SECRET_DEVICE, rec.id);
    this.logger.info('device.registered', { deviceId: rec.id, kind: reg.kind });
    return rec.id;
  }

  /** The server `grants` collection, mirrored one-way from the phone (SA-2026-004 §4.1, T-45). */
  grantsServer(): GrantsServer {
    const col = () => this.client().collection('grants');
    const owner = () => {
      const id = this.user?.id;
      if (!id) throw new Error('Sign in first.');
      return id;
    };
    return {
      list: async (deviceId) =>
        (await col().getFullList({ filter: this.client().filter('device = {:d}', { d: deviceId }), fields: 'id,appId,scope,decision', batch: 500 })).map((r) => ({
          id: String(r.id),
          appId: String(r.appId),
          scope: String(r.scope),
          decision: String(r.decision),
        })),
      create: async (deviceId, g, decidedAt) => {
        await col().create({ device: deviceId, appId: g.appId, scope: g.scope, decision: g.decision, decidedAt, owner: owner() });
      },
      update: async (id, g, decidedAt) => {
        await col().update(id, { decision: g.decision, decidedAt });
      },
      remove: async (id) => {
        await col().delete(id);
      },
    };
  }

  // --- files (SA-2026-004 S4) ---

  /** Uploads through the owner-only /api/sa/files route; the shell stamps the calling app's id. */
  async uploadFile(appId: string, f: { name: string; mime: string; dataBase64: string; tags: string[] }): Promise<{ id: string; name: string; mime: string; size: number }> {
    const bytes = Uint8Array.from(atob(f.dataBase64.replace(/\s/g, '')), (c) => c.charCodeAt(0));
    const form = new FormData();
    form.append('app', appId);
    form.append('name', f.name);
    form.append('mime', f.mime);
    form.append('tags', JSON.stringify(f.tags));
    form.append('file', new Blob([bytes], { type: f.mime }), f.name);
    return this.client().send('/api/sa/files', { method: 'POST', body: form });
  }

  async fileRecord(id: string): Promise<{ id: string; name: string; mime: string; size: number; sourceApp: string; file: string } | null> {
    try {
      const r = await this.client().collection('core_files').getOne(id);
      if (r.deleted) return null;
      return { id: r.id, name: String(r.name ?? r.file), mime: String(r.mime ?? ''), size: Number(r.size ?? 0), sourceApp: String(r.sourceApp ?? ''), file: String(r.file ?? '') };
    } catch (err) {
      if (err instanceof ClientResponseError && err.status === 404) return null;
      throw err;
    }
  }

  /** Protected files need a short-lived file token (PocketBase default: about 2 minutes). */
  async signedFileUrl(rec: { id: string; file: string }): Promise<{ url: string; expiresAt: string }> {
    const pb = this.client();
    const token = await pb.files.getToken();
    const url = pb.files.getURL({ id: rec.id, collectionId: 'core_files', collectionName: 'core_files' }, rec.file, { token });
    return { url, expiresAt: new Date(Date.now() + 110_000).toISOString() };
  }

  async downloadFile(rec: { id: string; file: string }): Promise<string> {
    const { url } = await this.signedFileUrl(rec);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(bin);
  }

  /**
   * Log export (SA-2026-005 M5-28): one owner-only `diagnostics` record with the redacted zip. The
   * collection's create rule requires the owner field to be the caller; nothing can update it.
   */
  async uploadDiagnostics(deviceId: string, zip: Uint8Array, summary: string): Promise<{ id: string }> {
    const owner = this.user?.id;
    if (!owner) throw new Error('Sign in first.');
    const form = new FormData();
    form.append('owner', owner);
    form.append('device', deviceId);
    form.append('summary', summary.slice(0, 5000));
    form.append('file', new Blob([zip as BlobPart], { type: 'application/zip' }), `supra-diagnostics-${new Date().toISOString().slice(0, 10)}.zip`);
    const r = await this.client().collection('diagnostics').create(form);
    return { id: r.id };
  }

  /** ADR-015 #8: this device's ntfy subscription address (null until the server has a public ntfy URL). */
  async notifySubscription(deviceId: string): Promise<{ topic: string; url: string | null; configured: boolean }> {
    return this.client().send(`/api/sa/notify/subscription?device=${encodeURIComponent(deviceId)}`, { method: 'GET' });
  }

  /** ADR-012 #3: Today's "Log touch". Idempotent per opId, so a retry never logs twice. */
  async logTouch(t: { opId: string; person: string; kind: string; note: string; day: string; source?: 'supra-meeting' }): Promise<{ id: string; duplicate: boolean }> {
    return this.client().send('/api/sa/contacts/touch', { method: 'POST', body: t });
  }

  // --- News digest (ADR-014): the owner's sources live on the server; the mini PC fetches them.
  async digestSources(): Promise<DigestSource[]> {
    return (await this.client().collection('digest_sources').getFullList({ sort: 'sort,created' })) as unknown as DigestSource[];
  }

  async addDigestSource(s: { name: string; kind: 'feed' | 'youtube'; input: string; sort: number }): Promise<DigestSource> {
    const owner = this.client().authStore.record?.id ?? '';
    return (await this.client().collection('digest_sources').create({ ...s, owner, status: 'pending' })) as unknown as DigestSource;
  }

  async removeDigestSource(id: string): Promise<void> {
    await this.client().collection('digest_sources').delete(id);
  }

  async digestStarters(): Promise<{ added: number }> {
    return this.client().send('/api/sa/digest/starters', { method: 'POST' });
  }

  async digestRefresh(): Promise<{ sources: number; working: number }> {
    return this.client().send('/api/sa/digest/refresh', { method: 'POST' });
  }

  // --- Packaged-food lookup (ADR-017): the mini PC asks Open Food Facts and caches.
  async foodBarcode(code: string): Promise<FoodLookupResult> {
    return this.client().send(`/api/sa/food/barcode/${encodeURIComponent(code)}`, { method: 'GET', requestKey: null });
  }

  async foodSearch(q: string): Promise<FoodSearchResult> {
    return this.client().send('/api/sa/food/search', { method: 'GET', query: { q }, requestKey: null });
  }

  // --- Recipe import (ADR-024 #1): the mini PC fetches and parses the page; the answer is a draft, nothing is saved.
  async importRecipeUrl(url: string): Promise<RecipeImportResult> {
    return this.client().send('/api/sa/recipes/import', { method: 'POST', body: { url }, requestKey: null });
  }

  /** Asks the server to push a test notification to every device of this user. */
  async sendTestPush(): Promise<{ devices: number; sent: number; error?: string; limited?: boolean }> {
    return this.client().send('/api/sa/notify/test', { method: 'POST' });
  }

  async heartbeat(deviceId: string): Promise<void> {
    try {
      await this.client().collection('core_devices').update(deviceId, { lastSeen: new Date().toISOString() });
    } catch (err) {
      this.logger.warn('device.heartbeat_failed', { status: err instanceof ClientResponseError ? err.status : 0 });
    }
  }

  async deviceId(): Promise<string | null> {
    return this.secrets.getSecret(SECRET_DEVICE);
  }

  /** Highest schema version this shell understands (spec: banner + paused writes above it). */
  static readonly SUPPORTED_SCHEMA = 1;

  async schemaVersion(): Promise<number | null> {
    try {
      const r = await this.client().collection('schema_info').getFirstListItem('', { sort: '-version' });
      return Number(r.version);
    } catch {
      return null;
    }
  }

  /** POST /api/sa/ops for one outbox row (spec §Sync write path step 4). */
  async sendOp(row: OutboxRow, deviceId: string | null, timeoutMs = 15_000): Promise<SendResult> {
    if (!this.pb || !this.baseUrl) return { kind: 'offline' };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/api/sa/ops`, {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'content-type': 'application/json',
          authorization: this.pb.authStore.token,
          ...(deviceId ? { 'x-superapp-device': deviceId } : {}),
        },
        body: JSON.stringify({ opId: row.opId, collection: row.collection, recordId: row.recordId, op: row.op, payload: row.payload, ...(row.baseVersion !== null ? { baseVersion: row.baseVersion } : {}) }),
      });
      const text = await res.text();
      let body: Record<string, unknown> = {};
      try {
        body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        body = { message: text.slice(0, 200) };
      }
      return { kind: 'http', status: res.status, body };
    } catch (err) {
      return (err as Error).name === 'AbortError' ? { kind: 'timeout' } : { kind: 'offline' };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Catch-up query: records changed since `since` (spec §Read path). */
  async listSince(collection: string, since: string | null, filter?: string): Promise<SyncRecord[]> {
    // `>=` not `>`: records updated in the same millisecond as `since` must not be missed. The mirror
    // ignores versions it already has, so re-reading the boundary record is harmless.
    const parts = [since ? `updated >= "${since.replace(/"/g, '')}"` : '', filter ? `(${filter})` : ''].filter(Boolean);
    const items = await this.client().collection(collection).getFullList({ filter: parts.join(' && '), sort: 'updated', batch: 200 });
    return items as unknown as SyncRecord[];
  }

  /** id + version only, for the daily integrity check (spec §Integrity). */
  async listVersions(collection: string): Promise<{ id: string; version: number }[]> {
    const items = await this.client().collection(collection).getFullList({ fields: 'id,version', batch: 500 });
    return items.map((r) => ({ id: String(r.id), version: Number((r as { version?: unknown }).version ?? 0) }));
  }

  /** Full records by id, 50 per request (integrity repairs). */
  async getMany(collection: string, ids: string[]): Promise<SyncRecord[]> {
    const out: SyncRecord[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const filter = ids
        .slice(i, i + 50)
        .map((id) => `id="${id.replace(/[^A-Za-z0-9_-]/g, '')}"`)
        .join(' || ');
      out.push(...((await this.client().collection(collection).getFullList({ filter, batch: 50 })) as unknown as SyncRecord[]));
    }
    return out;
  }

  async getRecord(collection: string, id: string): Promise<SyncRecord | null> {
    try {
      return (await this.client().collection(collection).getOne(id)) as unknown as SyncRecord;
    } catch (err) {
      if (err instanceof ClientResponseError && err.status === 404) return null;
      throw err;
    }
  }

  /** Published subapp bundles (ADR-009). The phone pulls; the server never pushes code. */
  async listSubapps(): Promise<SubappRecord[]> {
    const items = await this.client().collection('subapps').getFullList({ sort: 'appId,version', batch: 200, fields: 'id,collectionId,collectionName,appId,version,sha256,bundle' });
    return items.map((r) => ({ id: r.id, appId: String(r.appId), version: String(r.version), sha256: String(r.sha256), bundle: String(r.bundle) }));
  }

  /** Downloads a bundle zip. The `bundle` file field is protected, so the URL carries a short-lived file token. */
  async downloadSubapp(rec: SubappRecord, timeoutMs = 60_000): Promise<Uint8Array> {
    const pb = this.client();
    const token = await pb.files.getToken();
    const url = pb.files.getURL({ id: rec.id, collectionName: 'subapps', collectionId: 'subapps' }, rec.bundle, { token });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await this.fetchImpl(url, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${rec.appId}@${rec.version}`);
      return new Uint8Array(await res.arrayBuffer());
    } finally {
      clearTimeout(timer);
    }
  }

  /** PocketBase realtime while in the foreground. Returns an unsubscribe function. */
  async subscribe(collection: string, onRecord: (r: SyncRecord) => void): Promise<() => Promise<void>> {
    const unsub = await this.client().collection(collection).subscribe('*', (e) => onRecord(e.record as unknown as SyncRecord));
    return unsub;
  }
}

export interface DigestSource {
  id: string;
  name: string;
  kind: 'feed' | 'youtube';
  input: string;
  feed_url?: string;
  status?: 'pending' | 'working' | 'no_feed' | 'failing' | '';
  last_error?: string;
  last_checked?: string;
  items?: number;
  sort?: number;
}

/** The user id inside a PocketBase auth token (not verified here; the server verifies it). */
export function tokenUserId(token: string): string | null {
  try {
    const part = token.split('.')[1] ?? '';
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='))) as { id?: unknown };
    return typeof json.id === 'string' && /^[a-z0-9]{15}$/.test(json.id) ? json.id : null;
  } catch {
    return null;
  }
}
