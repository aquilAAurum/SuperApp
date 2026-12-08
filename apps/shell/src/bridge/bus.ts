/**
 * The durable inter-app bus (API 1.8, ADR-024 #7-#10, T-101). `bus.emit` writes one owner-only
 * `core_events` row through the sync engine (so it reaches the server and the other devices, and
 * survives a closed receiver); `bus.poll` returns the caller's un-acked events (catch-up on open);
 * `bus.ack` marks one handled. Mounted receivers that called `bus.on` get a live event too.
 *
 * Rules enforced here, on the privileged side (T-101):
 *  - the caller must declare the topic in `events.emits` AND the topic must start with `<appId>.`;
 *  - the shell stamps `source_app` itself, never the payload;
 *  - payload shape and size caps (contracts `busPayloadError`), and a per-app emit rate limit;
 *  - a repeated `transferId` from the same app and topic is the same event (idempotent emit);
 *  - rows read back (a forged or hand-edited row) are re-checked before a subapp sees them.
 * Logs carry the app id, topic and counts, never payload contents (they hold menus and groceries).
 */
import { BUS_EMIT_PER_MINUTE, MAX_BUS_PAYLOAD_BYTES, busPayloadError, canEmit, type BusEvent, type MethodName } from '@superapp/contracts';
import type { Logger } from '../core/logger.ts';
import type { SyncRecord } from '../sync/store.ts';
import { ShellError, type Handler } from './types.ts';
import { SlidingWindow } from './sliding-window.ts';

export const EVENTS_COLLECTION = 'core_events';
export const POLL_DEFAULT = 100;

/** The slice of the sync engine's `data` service the bus uses. */
export interface BusData {
  create(appId: string, collection: string, data: Record<string, unknown>, id?: string): Promise<{ record: SyncRecord }>;
  update(appId: string, collection: string, id: string, data: Record<string, unknown>): Promise<unknown>;
  get(collection: string, id: string): Promise<SyncRecord | null>;
  list(collection: string, q?: { filter?: string; sort?: string; perPage?: number }): Promise<{ items: SyncRecord[] }>;
}

export interface BusDeps {
  data: BusData;
  logger: Logger;
  /** Sends a live event to a mounted app; false when it has no session. */
  deliver: (appId: string, topic: string, payload: BusEvent) => boolean;
  /** Pulls `core_events` from the server (rate-limited by the engine); optional. */
  refresh?: (collection: string) => void;
  now?: () => number;
  maxBytes?: number;
  emitsPerMinute?: number;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export class BusService {
  private readonly now: () => number;
  private readonly limiter: SlidingWindow;
  private readonly subs = new Map<string, Set<string>>(); // topic → apps that called bus.on
  private readonly delivered = new Set<string>(); // `${app}\0${eventId}`
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: BusDeps) {
    this.now = deps.now ?? (() => Date.now());
    this.limiter = new SlidingWindow(deps.emitsPerMinute ?? BUS_EMIT_PER_MINUTE, 60_000, this.now);
  }

  /** Emits run one at a time so two identical `transferId`s can never both pass the duplicate check. */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** The app's session ended: it no longer receives live events. */
  dropApp(appId: string): void {
    for (const set of this.subs.values()) set.delete(appId);
    for (const k of [...this.delivered]) if (k.startsWith(`${appId}\0`)) this.delivered.delete(k);
    this.limiter.forget(appId);
  }

  /** The event as a receiver sees it, or null when the row is not a valid bus event (forged, oversized, wrong prefix). */
  private toEvent(r: SyncRecord): BusEvent | null {
    if (r.deleted) return null;
    const topic = str(r.topic);
    const source = str(r.source_app);
    if (!source || !topic.startsWith(`${source}.`)) return null; // T-101: a row may only carry its own app's topics
    const payload = r.payload_json;
    if (busPayloadError(topic, payload, this.deps.maxBytes ?? MAX_BUS_PAYLOAD_BYTES) !== null) return null;
    return { id: r.id, topic, transferId: str(r.transfer_id), sourceApp: source, payload: payload as Record<string, unknown>, createdAt: str(r.created_at) };
  }

  private forApp(r: SyncRecord, appId: string): boolean {
    const target = str(r.target_app);
    return !r.acked_at && (target === '' || target === appId);
  }

  private async pending(appId: string, topics: string[], limit: number): Promise<BusEvent[]> {
    const { items } = await this.deps.data.list(EVENTS_COLLECTION, { sort: 'created_at', perPage: 500 });
    const out: BusEvent[] = [];
    for (const r of items) {
      if (out.length >= limit) break;
      if (!topics.includes(str(r.topic)) || !this.forApp(r, appId)) continue;
      const ev = this.toEvent(r);
      if (ev) out.push(ev);
    }
    return out;
  }

  /** Sends not-yet-delivered pending events to mounted subscribers (after an emit, a sync, or `bus.on`). */
  async pump(): Promise<void> {
    for (const [topic, apps] of this.subs) {
      if (apps.size === 0) continue;
      for (const appId of apps) {
        const events = await this.pending(appId, [topic], 500);
        for (const ev of events) {
          const key = `${appId}\0${ev.id}`;
          if (this.delivered.has(key)) continue;
          if (this.deps.deliver(appId, topic, ev)) this.delivered.add(key);
        }
      }
    }
  }

  handlers(): Partial<Record<MethodName, Handler>> {
    return {
      'bus.emit': ({ appId, manifest }, p) =>
        this.serial(async () => {
          const topic = String(p.topic);
          const transferId = String(p.transferId);
          // T-101: the declared list and the owner prefix. (The router already holds bus.emit:<topic>.)
          if (!canEmit(appId, topic) || !manifest.events.emits.includes(topic)) throw new ShellError('SCOPE_DENIED', `${appId} may not emit ${topic}.`);
          const bad = busPayloadError(topic, p.payload, this.deps.maxBytes ?? MAX_BUS_PAYLOAD_BYTES);
          if (bad) throw new ShellError('INVALID_PARAMS', bad);
          const dup = (await this.deps.data.list(EVENTS_COLLECTION, { filter: `source_app = "${appId}" && topic = "${topic}" && transfer_id = "${transferId}"`, perPage: 1 })).items[0];
          if (dup) return { id: dup.id, transferId, duplicate: true };
          if (!this.limiter.take(appId)) throw new ShellError('RATE_LIMITED', 'Too many messages to other apps; try again in a minute.');
          const created = await this.deps.data.create(appId, EVENTS_COLLECTION, {
            topic,
            source_app: appId, // stamped here, never from the payload
            target_app: typeof p.targetApp === 'string' ? p.targetApp : '',
            transfer_id: transferId,
            payload_json: p.payload,
            created_at: new Date(this.now()).toISOString(),
          });
          this.deps.logger.info('bus.emit', { appId, topic, bytes: JSON.stringify(p.payload).length });
          void this.pump().catch(() => undefined);
          return { id: created.record.id, transferId, duplicate: false };
        }),

      'bus.on': ({ appId, manifest }, p) => {
        const topic = String(p.topic);
        if (!manifest.events.listens.includes(topic)) throw new ShellError('SCOPE_DENIED', `${appId} did not declare listening to ${topic}.`);
        let set = this.subs.get(topic);
        if (!set) this.subs.set(topic, (set = new Set()));
        set.add(appId);
        this.deps.refresh?.(EVENTS_COLLECTION);
        void this.pump().catch(() => undefined); // catch-up for a receiver that just started listening
        return {};
      },

      'bus.off': ({ appId }, p) => {
        this.subs.get(String(p.topic))?.delete(appId);
        return {};
      },

      'bus.poll': async ({ appId, manifest }, p) => {
        const listens = manifest.events.listens;
        const topics = typeof p.topic === 'string' ? [p.topic] : listens;
        if (topics.some((t) => !listens.includes(t))) throw new ShellError('SCOPE_DENIED', `${appId} did not declare listening to ${String(p.topic)}.`);
        const events = await this.pending(appId, topics, typeof p.limit === 'number' ? p.limit : POLL_DEFAULT);
        this.deps.refresh?.(EVENTS_COLLECTION); // local first, then the server (events that arrived while closed)
        return { events };
      },

      'bus.ack': async ({ appId, manifest }, p) => {
        const r = await this.deps.data.get(EVENTS_COLLECTION, String(p.id));
        const ev = r ? this.toEvent(r) : null;
        if (!r || !ev) throw new ShellError('NOT_FOUND', 'No such event.');
        // Only a declared listener of the topic, and only the addressed app, may ack.
        if (!manifest.events.listens.includes(ev.topic) || !this.forApp({ ...r, acked_at: '' }, appId)) throw new ShellError('SCOPE_DENIED', `${appId} cannot ack this event.`);
        if (r.acked_at) return { acked: true };
        await this.deps.data.update(appId, EVENTS_COLLECTION, r.id, { acked_at: new Date(this.now()).toISOString() });
        return { acked: true };
      },
    };
  }
}
