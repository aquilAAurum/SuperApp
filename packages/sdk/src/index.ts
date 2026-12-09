import type { Capabilities } from '@superapp/contracts/capabilities';
import type { WelcomeMessage } from '@superapp/contracts/envelope';
import type { AppContext, NavigateEvent } from '@superapp/contracts/links';
import type { FoodLookupResult, FoodSearchResult } from '@superapp/contracts/food';
import type { RecipeImportResult } from '@superapp/contracts/recipes';
import type { BusEvent } from '@superapp/contracts/bus';
import type { HealthReadMetric, HealthReadResult, HealthStatus, HealthWriteRecord, HealthWriteResult, HealthWriteType } from '@superapp/contracts/health';
import { FILE_MAX_BASE64, FILE_TOO_LARGE } from '@superapp/contracts/files';
import { BridgeClient, BridgeError, PortTransport, type CallOptions, type HostWindow, type Transport } from './client.ts';
import { StandaloneTransport } from './standalone.ts';

export { BridgeClient, BridgeError, PortTransport, SDK_VERSION, type CallOptions, type Transport } from './client.ts';
export { StandaloneTransport } from './standalone.ts';
export type { AppContext, Capabilities, NavigateEvent, WelcomeMessage };
export type { FoodLookupResult, FoodProduct, FoodSearchResult } from '@superapp/contracts/food';
export type { RecipeDraft, RecipeDraftIngredient, RecipeDraftStep, RecipeImportResult } from '@superapp/contracts/recipes';
export type { BusEvent } from '@superapp/contracts/bus';
export type { HealthBucket, HealthReadMetric, HealthReadResult, HealthStatus, HealthWriteRecord, HealthWriteResult, HealthWriteType, HealthMealType } from '@superapp/contracts/health';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface ConnectOptions {
  appId: string;
  /** Override the transport (tests). Defaults to the shell port when framed, else standalone mock. */
  transport?: Transport;
  /** Forward uncaught errors and unhandled rejections via sys.log (default true). */
  captureErrors?: boolean;
}

export interface PickedFile {
  name: string;
  mime: string;
  size: number;
  dataBase64: string;
}

export interface SharedContent {
  text?: string;
  subject?: string;
  files: PickedFile[];
}

export interface NotifyInput {
  title: string;
  body?: string;
  /** `superapp://<this app>/...`: opened when the notification is tapped. */
  deepLink?: string;
  channel?: 'alerts' | 'nudges' | 'briefs' | 'status';
  /** Stable id: posting again with the same id replaces the earlier notification. */
  id?: string;
  /** Local date-time to show it (`YYYY-MM-DDTHH:MM`); omitted = now. */
  at?: string;
  actions?: { id: string; label: string }[];
}

export interface NotifyResult {
  id: string;
  /** When it will show (quiet hours may move a nudge or brief later). */
  at: string;
  held: boolean;
}

export interface SuperApp {
  readonly isHosted: boolean;
  readonly ready: Promise<WelcomeMessage>;
  readonly context: WelcomeMessage | null;
  call<T = unknown>(method: string, params?: Record<string, unknown>, opts?: CallOptions): Promise<T>;
  on(topic: string, handler: (payload: unknown) => void): () => void;
  app: {
    ready(): Promise<void>;
    setTitle(title: string): Promise<void>;
    close(): Promise<void>;
    /**
     * The route the app was opened on, and (API 1.6) `openedBy`: the app id that called `nav.open`,
     * `shell` or `android`; absent on a plain launch. Treat route values as untrusted text, and never
     * write, send or launch anything just because a route was opened (THREAT_MODEL T-66, T-68).
     */
    getContext(): Promise<AppContext>;
    /** API 1.6: a link opened this app while it was running (`{ route, openedBy }`). */
    onNavigate(handler: (e: NavigateEvent) => void): () => void;
    /**
     * API 1.2. Ask for Android Back while the app has its own screen to go back to (`true`), and
     * give it back to the shell at the app's first screen (`false`), so Back there still leaves the app.
     */
    handleBack(enabled: boolean): Promise<void>;
    /** Called for each Android Back press while handleBack(true) is in effect. */
    onBack(handler: () => void): () => void;
  };
  sys: {
    capabilities(): Promise<Capabilities>;
    log(level: LogLevel, msg: string, fields?: Record<string, unknown>): Promise<void>;
  };
  data: {
    list<T = Record<string, unknown>>(collection: string, q?: { filter?: string; sort?: string; page?: number; perPage?: number }): Promise<{ items: T[]; pending: boolean }>;
    get<T = Record<string, unknown>>(collection: string, id: string): Promise<T | null>;
    create<T = Record<string, unknown>>(collection: string, data: Record<string, unknown>, id?: string): Promise<{ record: T; pending: boolean }>;
    update<T = Record<string, unknown>>(collection: string, id: string, data: Record<string, unknown>, baseVersion?: number): Promise<{ record: T; pending: boolean }>;
    delete(collection: string, id: string): Promise<{ pending: boolean }>;
    /**
     * Local results immediately, then again whenever the collection changes (server confirmation,
     * catch-up, realtime, or another app's write). Returns an unsubscribe function.
     */
    subscribe<T = Record<string, unknown>>(collection: string, onItems: (items: T[]) => void, q?: { filter?: string; sort?: string }): Promise<() => void>;
    /** A write from this app was dead-lettered or conflicted; the owner resolves it in the Sync centre. */
    onSyncFailed(handler: (e: { collection: string; recordId: string; status: 'dead' | 'conflict'; error: string | null }) => void): () => void;
  };
  /**
   * API 1.3 (ADR-015). Declare `notify.post` (and `notify.alerts` for the `alerts` channel) in
   * app.json. The shell adds the app's name, holds nudges and briefs during quiet hours, limits
   * nudges to one per 3 hours, and hides the text on the lock screen.
   */
  /** API 1.4 (SA-2026-004 S4). Declare files.read / files.write; each asks for consent once. */
  files: {
    /**
     * Opens the phone's picker (photo picker or files). Up to 10 files, 25 MB (26,214,400 bytes) each.
     * Larger files are held back and Supra tells the owner the file is too big; `skipped` counts every file left out.
     */
    /** `capture: 'environment'` opens the camera for a new photo (API 1.5). */
    pick(opts?: { accept?: string[]; multiple?: boolean; capture?: 'environment' | 'user' }): Promise<{ files: PickedFile[]; skipped?: number }>;
    /**
     * Stores a file on your server: 25 MB max (26,214,400 bytes, i.e. 34,952,536 base64 characters).
     * A larger file is refused with INVALID_PARAMS before it is sent. Apps only ever see their own files.
     */
    upload(f: { name: string; mime: string; dataBase64: string; tags?: string[] }): Promise<{ id: string; name: string; mime: string; size: number }>;
    get(id: string): Promise<PickedFile & { id: string }>;
    /** A short-lived signed link (for sharing or opening outside Supra). */
    getUrl(id: string): Promise<{ url: string; expiresAt: string }>;
  };
  nav: {
    /**
     * API 1.6: open another app on a route it declares in `deepLinks`, e.g.
     * `superapp://eatwell/add?name=Toast&kcal=120`. Needs the `nav.open` scope. Rejects with
     * NOT_FOUND (unknown app or undeclared path), INVALID_PARAMS (bad or undeclared value),
     * UNAVAILABLE (safe mode or the app is disabled) or RATE_LIMITED (same target within 2 s).
     */
    open(link: string): Promise<void>;
    /** Android's share sheet (needs nav.open). */
    share(s: { title?: string; text?: string; url?: string }): Promise<{ shared: boolean }>;
  };
  /** Something was shared to this app from Android (declare intents: [{ action: "share.receive", types }]). */
  onShare(handler: (s: SharedContent) => void): () => void;
  /** Packaged foods via your server (Open Food Facts, cached there). Declare `food.lookup` (API 1.5). */
  food: {
    lookup(barcode: string): Promise<FoodLookupResult>;
    search(query: string): Promise<FoodSearchResult>;
  };
  /**
   * API 1.8 (ADR-024): import a recipe from a web page or YouTube link through your server. Declare the
   * `recipes.import` scope. Returns a DRAFT (plain text only; render it with text nodes); nothing is saved.
   * Rejects with INVALID_PARAMS (not https), RATE_LIMITED, NOT_FOUND (no recipe on the page) or UNAVAILABLE (offline).
   */
  recipes: {
    importUrl(url: string): Promise<RecipeImportResult>;
  };
  /**
   * API 1.8 (ADR-024, T-101): a durable bus over your server's `core_events`. Declare the topics in
   * app.json `events.emits` (they must start with `<yourapp>.`) and `events.listens`. Delivery is
   * at-least-once, so dedupe by `transferId`; a closed receiver catches up with `poll()` on open.
   */
  bus: {
    /** `transferId` makes a retry idempotent (default: a fresh random id). `duplicate` is true when it was already sent. */
    emit(topic: string, payload: Record<string, unknown>, opts?: { transferId?: string; targetApp?: string }): Promise<{ id: string; transferId: string; duplicate: boolean }>;
    /** Un-acked events for `topic` (or every topic in `events.listens`), oldest first. */
    poll(topic?: string, limit?: number): Promise<{ events: BusEvent[] }>;
    /** Marks an event handled so it is not returned again. */
    ack(id: string): Promise<{ acked: boolean }>;
    /** Live events while the app runs (pending ones are sent as soon as you subscribe). Returns an unsubscribe function. */
    on(topic: string, handler: (e: BusEvent) => void): Promise<() => void>;
  };
  notify: {
    post(n: NotifyInput): Promise<NotifyResult>;
    cancel(id: string): Promise<void>;
    /** An inline action was tapped (`{ id, action }`) while the app was running. */
    onAction(handler: (e: { id: string; action: string }) => void): () => void;
  };
  device: {
    haptics(style?: 'light' | 'medium' | 'heavy'): Promise<void>;
    /** Health Connect through the shell (ADR-010). Declare device.health.read / .write in app.json. */
    health: {
      /** Availability and the Health Connect permissions the shell holds. No consent sheet. */
      status(): Promise<HealthStatus>;
      /** Shows the shell consent sheet (first time) and then Health Connect's permission dialog. */
      request(q: { read?: HealthReadMetric[]; write?: HealthWriteType[] }): Promise<HealthStatus>;
      /** Aggregates per local day (bucket 'day', default) or over the whole range ('none'). */
      read(metrics: HealthReadMetric[], start: Date | string, end: Date | string, bucket?: 'day' | 'none'): Promise<HealthReadResult>;
      /** Upserts by clientId (use the app's record id, so edits replace instead of duplicating). */
      write(records: HealthWriteRecord[]): Promise<HealthWriteResult>;
      delete(type: HealthWriteType, clientIds: string[]): Promise<{ deleted: number }>;
    };
  };
}

/** ISO instant with the local offset, so day buckets follow the owner's clock, not UTC. */
export function isoLocal(d: Date): string {
  const p = (n: number) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${off >= 0 ? '+' : '-'}${p(Math.trunc(off / 60))}:${p(off % 60)}`;
}

function isFramed(): boolean {
  try {
    return typeof window !== 'undefined' && window.parent !== window;
  } catch {
    return true;
  }
}

export function connect(opts: ConnectOptions): SuperApp {
  const transport =
    opts.transport ?? (isFramed() ? new PortTransport(opts.appId, window as unknown as HostWindow) : new StandaloneTransport(opts.appId));
  const client = new BridgeClient(transport);
  const call = client.call.bind(client);
  const done = async (p: Promise<unknown>) => {
    await p;
  };

  const sa: SuperApp = {
    get isHosted() {
      return client.isHosted;
    },
    ready: client.ready,
    get context() {
      return client.context;
    },
    call,
    on: (topic, handler) => client.onEvent(topic, handler),
    app: {
      ready: () => done(call('app.ready')),
      setTitle: (title) => done(call('app.setTitle', { title })),
      close: () => done(call('app.close')),
      getContext: () => call('app.getContext'),
      onNavigate: (handler) => client.onEvent('app.navigate', (p) => handler(p as NavigateEvent)),
      handleBack: (enabled) => done(call('app.handleBack', { enabled })),
      onBack: (handler) => client.onEvent('app.back', () => handler()),
    },
    sys: {
      capabilities: () => call('sys.capabilities'),
      log: (level, msg, fields) => done(call('sys.log', fields ? { level, msg, fields } : { level, msg })),
    },
    data: {
      list: (collection, q = {}) => call('data.list', { collection, ...q }),
      get: (collection, id) => call('data.get', { collection, id }),
      create: (collection, data, id) => call('data.create', id ? { collection, data, id } : { collection, data }),
      update: (collection, id, data, baseVersion) => call('data.update', baseVersion ? { collection, id, data, baseVersion } : { collection, id, data }),
      delete: (collection, id) => call('data.delete', { collection, id }),
      subscribe: async <T,>(collection: string, onItems: (items: T[]) => void, q: { filter?: string; sort?: string } = {}) => {
        const load = async () => onItems((await call<{ items: T[] }>('data.list', { collection, ...q, perPage: 500 })).items);
        // Coalesce bursts of change events (e.g. 100 writes) into one reload.
        let timer: ReturnType<typeof setTimeout> | null = null;
        const off = client.onEvent('data.changed', (p) => {
          if ((p as { collection?: string }).collection !== collection) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            timer = null;
            void load().catch(() => undefined);
          }, 50);
        });
        const { subscriptionId } = await call<{ subscriptionId: string }>('data.subscribe', { collection });
        await load();
        return () => {
          if (timer) clearTimeout(timer);
          off();
          void call('data.unsubscribe', { subscriptionId }).catch(() => undefined);
        };
      },
      onSyncFailed: (handler) => client.onEvent('data.sync_failed', (p) => handler(p as Parameters<typeof handler>[0])),
    },
    files: {
      pick: (opts = {}) => call('files.pick', { ...opts }, { timeoutMs: 120_000 }),
      // Refuse an oversized file here, with the shell's message, instead of posting ~35 MB to be refused.
      upload: (f) =>
        typeof f.dataBase64 === 'string' && f.dataBase64.length > FILE_MAX_BASE64
          ? Promise.reject(new BridgeError({ code: 'INVALID_PARAMS', message: FILE_TOO_LARGE, retryable: false }))
          : call('files.upload', { ...f }, { timeoutMs: 120_000 }),
      get: (id) => call('files.get', { id }, { timeoutMs: 60_000 }),
      getUrl: (id) => call('files.getUrl', { id }),
    },
    nav: {
      open: (link) => done(call('nav.open', { link })),
      share: (s) => call('nav.share', { ...s }, { timeoutMs: 120_000 }),
    },
    onShare: (handler) => client.onEvent('share.received', (p) => handler(p as SharedContent)),
    food: {
      lookup: (barcode) => call('food.lookup', { barcode }, { timeoutMs: 20_000 }),
      search: (query) => call('food.search', { query }, { timeoutMs: 20_000 }),
    },
    recipes: {
      importUrl: (url) => call('recipes.importUrl', { url }, { timeoutMs: 30_000 }),
    },
    bus: {
      emit: (topic, payload, o = {}) => call('bus.emit', { topic, payload, transferId: o.transferId ?? crypto.randomUUID(), ...(o.targetApp ? { targetApp: o.targetApp } : {}) }),
      poll: (topic, limit) => call('bus.poll', { ...(topic ? { topic } : {}), ...(limit ? { limit } : {}) }),
      ack: (id) => call('bus.ack', { id }),
      on: async (topic, handler) => {
        const off = client.onEvent(topic, (p) => handler(p as BusEvent));
        try {
          await call('bus.on', { topic });
        } catch (e) {
          off();
          throw e;
        }
        return () => {
          off();
          void call('bus.off', { topic }).catch(() => undefined);
        };
      },
    },
    notify: {
      post: (n) => call('notify.post', { ...n }),
      cancel: (id) => done(call('notify.cancel', { id })),
      onAction: (handler) => client.onEvent('notify.action', (p) => handler(p as { id: string; action: string })),
    },
    device: {
      haptics: (style = 'light') => done(call('device.haptics', { style })),
      health: {
        status: () => call('device.health.status'),
        request: (q) => call('device.health.request', q),
        read: (metrics, start, end, bucket = 'day') =>
          call('device.health.read', { metrics, start: typeof start === 'string' ? start : isoLocal(start), end: typeof end === 'string' ? end : isoLocal(end), bucket }),
        write: (records) => call('device.health.write', { records }),
        delete: (type, clientIds) => call('device.health.delete', { type, clientIds }),
      },
    },
  };

  if (opts.captureErrors !== false && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    const forward = (msg: string, fields: Record<string, unknown>) => {
      sa.sys.log('error', msg.slice(0, 200), fields).catch(() => undefined);
    };
    window.addEventListener('error', (e) => forward('uncaught_error', { message: String(e.message).slice(0, 500) }));
    window.addEventListener('unhandledrejection', (e) => forward('unhandled_rejection', { reason: String((e as PromiseRejectionEvent).reason).slice(0, 500) }));
  }

  return sa;
}
