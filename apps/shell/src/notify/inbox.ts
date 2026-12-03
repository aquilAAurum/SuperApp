/**
 * Notification inbox (SA-2026-005 §5.4, M5-24..M5-26; T-72). Every accepted subapp `notify.post`
 * also writes one `core_notifications` row through the ordinary sync path (mirror + outbox →
 * POST /api/sa/ops); the shell's own notifications and server pushes do not (Q-4 (a)). The row id
 * is derived from owner + app id + notification id, so a repost updates the same row and marks it
 * unread (ADR-015 #4), and `notify.cancel` removes it. Rows expire 30 days after posting, read or
 * not (Q-5 (a)): the server purges them (owner.pb.js) and the inbox hides anything older meanwhile.
 * Logs carry app ids and counts only, never the text.
 */
import type { Logger } from '../core/logger.ts';
import type { SyncRecord } from '../sync/store.ts';
import type { Channel } from './policy.ts';

export const INBOX_COLLECTION = 'core_notifications';
export const INBOX_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** `core_notifications` field limits (M1 migration). */
const MAX_TITLE = 120;
const MAX_BODY = 1000;
const MAX_LINK = 512;

export interface InboxItem {
  id: string;
  appId: string;
  title: string;
  body: string;
  deepLink: string | null;
  /** Delivery time (after quiet hours); hidden until then. */
  at: Date;
  channel: Channel | '';
  read: boolean;
}

/** The part of DataService the inbox uses (the shell writes as app id `shell`). */
export interface InboxData {
  create(appId: string, collection: string, data: Record<string, unknown>, id?: string): Promise<unknown>;
  update(appId: string, collection: string, id: string, data: Record<string, unknown>): Promise<unknown>;
  delete(appId: string, collection: string, id: string): Promise<unknown>;
  restore(appId: string, collection: string, id: string, data: Record<string, unknown>): Promise<unknown>;
  /** Raw mirror entry, deleted or not. */
  entry(collection: string, id: string): Promise<{ record: SyncRecord } | undefined>;
  list(collection: string): Promise<SyncRecord[]>;
}

export interface InboxDeps {
  data: InboxData;
  /** Signed-in user id (part of the row id); no user → nothing is written. */
  owner: () => string | null;
  deviceId: () => string | null;
  logger: Logger;
  now?: () => number;
}

export interface PostedNotification {
  title: string;
  body: string;
  deepLink: string | null;
  at: Date;
  channel: Channel;
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Deterministic PocketBase record id (15 × a-z0-9) for one app's notification id. */
export async function inboxRecordId(owner: string, appId: string, id: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${owner}|notify|${appId}|${id}`)));
  return [...digest.subarray(0, 15)].map((b) => ALPHABET[b % 36]).join('');
}

/** PocketBase returns `2026-12-03 10:00:00.000Z`; the mirror may hold ISO strings. */
export function parseServerDate(v: unknown): Date | null {
  if (typeof v !== 'string' || v === '') return null;
  const d = new Date(v.includes('T') ? v : v.replace(' ', 'T'));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Rows the inbox shows: delivered, not older than 30 days, newest first. */
export function visibleItems(records: readonly SyncRecord[], now: number): InboxItem[] {
  const out: InboxItem[] = [];
  for (const r of records) {
    if (r.deleted || typeof r.appId !== 'string') continue;
    const at = parseServerDate(r.at) ?? parseServerDate(r.created);
    if (!at || at.getTime() > now || now - at.getTime() > INBOX_RETENTION_MS) continue;
    out.push({
      id: r.id,
      appId: r.appId,
      title: String(r.title ?? ''),
      body: String(r.body ?? ''),
      deepLink: typeof r.deepLink === 'string' && r.deepLink ? r.deepLink : null,
      at,
      channel: (typeof r.channel === 'string' ? r.channel : '') as Channel | '',
      read: parseServerDate(r.readAt) !== null,
    });
  }
  return out.sort((a, b) => b.at.getTime() - a.at.getTime() || a.id.localeCompare(b.id));
}

export class NotificationInbox {
  private readonly now: () => number;

  constructor(private readonly deps: InboxDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  /** An accepted `notify.post`: create the row, or update it (unread again) on a repost. */
  async posted(appId: string, id: string, n: PostedNotification): Promise<void> {
    const owner = this.deps.owner();
    if (!owner) return;
    const rid = await inboxRecordId(owner, appId, id);
    const device = this.deps.deviceId();
    const fields: Record<string, unknown> = {
      appId,
      title: n.title.slice(0, MAX_TITLE),
      body: n.body.slice(0, MAX_BODY),
      deepLink: (n.deepLink ?? '').slice(0, MAX_LINK),
      at: n.at.toISOString(),
      channel: n.channel,
      readAt: '',
      ...(device ? { targetDevice: device } : {}),
    };
    const e = await this.deps.data.entry(INBOX_COLLECTION, rid);
    if (!e) await this.deps.data.create('shell', INBOX_COLLECTION, fields, rid);
    else if (e.record.deleted) await this.deps.data.restore('shell', INBOX_COLLECTION, rid, fields);
    else await this.deps.data.update('shell', INBOX_COLLECTION, rid, fields);
    this.deps.logger.info('inbox.written', { appId, channel: n.channel, repost: Boolean(e && !e.record.deleted) });
  }

  /** `notify.cancel`: the row goes too. */
  async cancelled(appId: string, id: string): Promise<void> {
    const owner = this.deps.owner();
    if (!owner) return;
    const rid = await inboxRecordId(owner, appId, id);
    const e = await this.deps.data.entry(INBOX_COLLECTION, rid);
    if (!e || e.record.deleted) return;
    await this.deps.data.delete('shell', INBOX_COLLECTION, rid);
    this.deps.logger.info('inbox.removed', { appId });
  }

  async items(): Promise<InboxItem[]> {
    return visibleItems(await this.deps.data.list(INBOX_COLLECTION), this.now());
  }

  async markRead(recordId: string): Promise<boolean> {
    const e = await this.deps.data.entry(INBOX_COLLECTION, recordId);
    if (!e || e.record.deleted || parseServerDate(e.record.readAt)) return false;
    await this.deps.data.update('shell', INBOX_COLLECTION, recordId, { readAt: new Date(this.now()).toISOString() });
    return true;
  }

  /** The Android notification for this app's notification id was tapped. */
  async markReadFor(appId: string, id: string): Promise<boolean> {
    const owner = this.deps.owner();
    if (!owner) return false;
    return this.markRead(await inboxRecordId(owner, appId, id));
  }

  async markAllRead(): Promise<number> {
    let n = 0;
    for (const i of await this.items()) if (!i.read && (await this.markRead(i.id))) n++;
    this.deps.logger.info('inbox.marked_read', { count: n });
    return n;
  }
}
