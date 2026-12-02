/**
 * Notification policy (ADR-015). Pure rules the notify.* handlers apply before anything reaches
 * Android: channels, quiet hours, the nudge budget, the app-name prefix and the lock-screen public
 * version. Time is passed in, so every rule is unit-tested.
 */
export type Channel = 'alerts' | 'nudges' | 'briefs' | 'status';

export const CHANNELS: readonly { id: Channel; name: string; description: string; importance: 1 | 2 | 3 | 4 }[] = [
  { id: 'alerts', name: 'Urgent alerts', description: 'Time-critical: departures, severe weather warnings.', importance: 4 },
  { id: 'nudges', name: 'Nudges', description: 'Check-ins and reminders you can act on.', importance: 3 },
  { id: 'briefs', name: 'Briefs', description: 'The evening brief and daily digests.', importance: 2 },
  { id: 'status', name: 'Status', description: 'Silent status updates.', importance: 1 },
];

export interface QuietHours {
  /** `HH:MM`, local. */
  start: string;
  end: string;
}

export const DEFAULT_QUIET_HOURS: QuietHours = { start: '22:00', end: '07:00' };
/** ADR-015 #4: one nudge per app per 3 hours. */
export const NUDGE_INTERVAL_MS = 3 * 60 * 60 * 1000;

const toMin = (hhmm: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) throw new Error(`Bad time ${hhmm}`);
  return Number(m[1]) * 60 + Number(m[2]);
};

export function validQuietHours(q: Partial<QuietHours> | null | undefined): QuietHours {
  try {
    if (q?.start && q.end) {
      toMin(q.start);
      toMin(q.end);
      return { start: q.start, end: q.end };
    }
  } catch {
    // fall through to the default
  }
  return DEFAULT_QUIET_HOURS;
}

/** Whether a local time falls inside quiet hours (they may wrap past midnight). Equal start and end = off. */
export function inQuietHours(d: Date, q: QuietHours): boolean {
  const s = toMin(q.start);
  const e = toMin(q.end);
  if (s === e) return false;
  const m = d.getHours() * 60 + d.getMinutes();
  return s < e ? m >= s && m < e : m >= s || m < e;
}

/** The first moment at or after `d` when quiet hours end. */
export function quietHoursEnd(d: Date, q: QuietHours): Date {
  const e = toMin(q.end);
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate(), Math.floor(e / 60), e % 60, 0, 0);
  if (out.getTime() <= d.getTime()) out.setDate(out.getDate() + 1);
  return out;
}

/**
 * ADR-015 #3: during quiet hours only `alerts` interrupt; `nudges` and `briefs` are held until quiet
 * hours end; `status` is silent anyway and shows as asked.
 */
export function deliveryTime(channel: Channel, wanted: Date, q: QuietHours): { at: Date; held: boolean } {
  if ((channel === 'nudges' || channel === 'briefs') && inQuietHours(wanted, q)) return { at: quietHoursEnd(wanted, q), held: true };
  return { at: wanted, held: false };
}

/** ADR-015 #4: per app, one new nudge per 3 hours; reposting the same id (a replacement) is always allowed. */
export class NudgeBudget {
  private last = new Map<string, { id: string; at: number }>();

  allow(appId: string, channel: Channel, id: string, now: number): boolean {
    if (channel !== 'nudges') return true;
    const prev = this.last.get(appId);
    if (prev && prev.id !== id && now - prev.at < NUDGE_INTERVAL_MS) return false;
    this.last.set(appId, { id, at: prev && prev.id === id ? prev.at : now });
    return true;
  }
}

/**
 * ADR-015 #5 and T-48: the shell prefixes the app's name, so an app cannot pass itself off as another
 * app or the shell; the lock screen shows only the public version until the phone is unlocked.
 */
export function compose(appName: string, title: string, body: string | undefined): { title: string; body: string; publicTitle: string; publicBody: string } {
  const t = title.trim();
  return {
    title: `${appName}: ${t}`.slice(0, 160),
    body: (body ?? '').trim().slice(0, 1000),
    publicTitle: appName,
    publicBody: 'New update. Unlock to see it.',
  };
}

/** Android notification ids are 32-bit ints; derive a stable one from app id + notification id. */
export function nativeId(appId: string, id: string): number {
  let h = 2166136261;
  for (const ch of `${appId}\u0000${id}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 1) || 1;
}

/** `YYYY-MM-DDTHH:MM[...]` local → Date; invalid or past (beyond 1 min) → null. */
export function parseLocalAt(at: string | undefined, now: Date): Date | null {
  if (!at) return now;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(at);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  if (Number.isNaN(d.getTime()) || d.getTime() < now.getTime() - 60_000) return null;
  return d;
}
