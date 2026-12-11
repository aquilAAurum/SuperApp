/**
 * Leave on time (ADR-020 #1-#3, D03 §A). Fixed owner-entered times, no routing provider (Q-4):
 * `leave = start - driveMin - prepMin`, whole minutes, computed on the phone. Pure functions (callers
 * pass `nowMs`), so every rule is unit-tested. Phone-calendar drive times live in `LeaveDriveStore`
 * (phone-local, E-3): never synced, never written to the calendar, never logged.
 */
export const MIN_MINUTES = 1;
export const MAX_MINUTES = 240;
const MIN_MS = 60_000;

export interface LeaveTimes {
  driveMin: number;
  prepMin: number;
}

/** A whole-minute value in 0..240; 0 means "none". Non-integers, negatives and NaN are invalid (null); larger values clamp to 240. */
export function cleanMinutes(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return null;
  return Math.min(v, MAX_MINUTES);
}

/** Total minutes before the start, or null when either value is invalid or both are zero (no leave-by line, no alert). */
export function totalMinutes(l: LeaveTimes): number | null {
  const d = cleanMinutes(l.driveMin);
  const p = cleanMinutes(l.prepMin);
  if (d === null || p === null || d + p === 0) return null;
  return d + p;
}

/** The leave instant (epoch ms) for an event starting at `startMs`; may cross midnight. Null when there is nothing to leave for. */
export function leaveTime(startMs: number, driveMin: number, prepMin: number): number | null {
  if (!Number.isFinite(startMs)) return null;
  const total = totalMinutes({ driveMin, prepMin });
  return total === null ? null : startMs - total * MIN_MS;
}

/** `25m`, `1h 5m`, `2h` (never `65m`, D03 §A.1). */
export function fmtDuration(min: number): string {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

const period = (d: Date) => (d.getHours() < 12 ? 'AM' : 'PM');

/** 12-hour clock `2:35`; ` AM`/` PM` is added only when it differs from the reference time's period (D03 §A.1) or `always`. */
export function fmtLeaveClock(ms: number, refMs?: number, always = false): string {
  const d = new Date(ms);
  const h12 = d.getHours() % 12 || 12;
  const base = `${h12}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (always || refMs === undefined || period(d) !== period(new Date(refMs))) return `${base} ${period(d)}`;
  return base;
}

/** `25m drive` or `25m drive + 15m prep`; prep alone reads `15m prep`. */
export function describeTimes(l: LeaveTimes): string {
  const parts: string[] = [];
  if (l.driveMin > 0) parts.push(`${fmtDuration(l.driveMin)} drive`);
  if (l.prepMin > 0) parts.push(`${fmtDuration(l.prepMin)} prep`);
  return parts.join(' + ');
}

/**
 * The Today leave line (D03 §A.1): `Leave 2:35 · 25m drive (fixed)`, `Leave now · ...` once the leave time
 * has passed and the event has not started. Null once the event has started or when no times are set.
 */
export function formatLeaveLine(item: { startMs: number }, leave: LeaveTimes, nowMs: number): string | null {
  if (nowMs >= item.startMs) return null;
  const total = totalMinutes(leave);
  if (total === null) return null;
  const at = item.startMs - total * MIN_MS;
  const what = describeTimes({ driveMin: cleanMinutes(leave.driveMin)!, prepMin: cleanMinutes(leave.prepMin)! });
  const when = nowMs >= at ? 'now' : fmtLeaveClock(at, item.startMs);
  return `Leave ${when} · ${what} (fixed)`;
}

/** Spoken form for the row's accessible name (D03 §A.1): `Leave at 2:35 PM. 25 minute drive, fixed estimate.` */
export function leaveSpoken(item: { startMs: number }, leave: LeaveTimes, nowMs: number): string | null {
  if (formatLeaveLine(item, leave, nowMs) === null) return null;
  const drive = cleanMinutes(leave.driveMin)!;
  const prep = cleanMinutes(leave.prepMin)!;
  const at = item.startMs - (drive + prep) * MIN_MS;
  const parts: string[] = [];
  if (drive > 0) parts.push(`${drive} minute drive`);
  if (prep > 0) parts.push(`${prep} minute prep`);
  return `${nowMs >= at ? 'Leave now' : `Leave at ${fmtLeaveClock(at, undefined, true)}`}. ${parts.join(' and ')}, fixed estimate.`;
}

/** Owner words for a poor Weather drive verdict (D03 §A.1). Non-ok verdicts with no known cause read `Check the drive`; `ok`/empty → null. */
export function formatDriveVerdict(verdict: { verdict?: string | null; why?: string | null } | string | null | undefined): string | null {
  const v = typeof verdict === 'string' ? { verdict, why: verdict } : (verdict ?? {});
  if (!v.verdict || v.verdict === 'ok') return null;
  const why = v.why ?? '';
  if (/\bice\b|icy|freez/i.test(why)) return 'Icy roads: allow extra time';
  if (/snow|sleet|mix|winter|blizzard/i.test(why)) return 'Snow: allow extra time';
  if (/fog|visib/i.test(why)) return 'Poor visibility: allow extra time';
  return 'Check the drive';
}

// --- phone-local drive times for phone-calendar events (ADR-020 #3, E-3) ---

export const PREF_LEAVE_DRIVE = 'leave.drive.v1';
const PRUNE_AFTER_MS = 30 * 24 * 3600 * 1000;
const MAX_ENTRIES = 2000;

export interface LeaveEntry {
  driveMin: number;
  prepMin: number;
  updatedAt: number;
  /** Event end (epoch ms) used only to prune entries 30 days after the event; holds no title or place. */
  endMs?: number;
}

export interface LeavePrefs {
  getPref(key: string): Promise<string | null>;
  setPref(key: string, value: string): Promise<void>;
}

/** Stored JSON → safe map (drops bad ids, bad minutes and anything unknown). */
export function validLeaveMap(raw: unknown): Record<string, LeaveEntry> {
  const out: Record<string, LeaveEntry> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(id) || !v || typeof v !== 'object') continue;
    const e = v as Record<string, unknown>;
    const driveMin = cleanMinutes(e.driveMin);
    const prepMin = cleanMinutes(e.prepMin);
    if (driveMin === null || prepMin === null || driveMin + prepMin === 0) continue;
    const updatedAt = typeof e.updatedAt === 'number' && Number.isFinite(e.updatedAt) ? e.updatedAt : 0;
    const entry: LeaveEntry = { driveMin, prepMin, updatedAt };
    if (typeof e.endMs === 'number' && Number.isFinite(e.endMs)) entry.endMs = e.endMs;
    out[id] = entry;
    if (Object.keys(out).length >= MAX_ENTRIES) break;
  }
  return out;
}

function parseJson(raw: string | null): unknown {
  try {
    return JSON.parse(raw ?? '{}');
  } catch {
    return {};
  }
}

/** One Preferences key, keyed by calendar eventId. Never synced, never logged (counts only by callers). */
export class LeaveDriveStore {
  private cache: Record<string, LeaveEntry> | null = null;

  constructor(
    private readonly prefs: LeavePrefs,
    private readonly now: () => number = Date.now,
  ) {}

  private async load(): Promise<Record<string, LeaveEntry>> {
    if (this.cache) return this.cache;
    const raw = await this.prefs.getPref(PREF_LEAVE_DRIVE);
    this.cache = validLeaveMap(parseJson(raw));
    return this.cache;
  }

  private async save(map: Record<string, LeaveEntry>): Promise<void> {
    this.cache = map;
    await this.prefs.setPref(PREF_LEAVE_DRIVE, JSON.stringify(map));
  }

  /** Every stored entry's times, for Today to render at once. */
  async all(): Promise<Record<string, LeaveTimes>> {
    return Object.fromEntries(Object.entries(await this.load()).map(([id, e]) => [id, { driveMin: e.driveMin, prepMin: e.prepMin }]));
  }

  async get(eventId: string): Promise<LeaveTimes | null> {
    const e = (await this.load())[eventId];
    return e ? { driveMin: e.driveMin, prepMin: e.prepMin } : null;
  }

  /** Saves (or, with both values 0, removes) one event's times. Returns false for invalid input. */
  async set(eventId: string, times: LeaveTimes, endMs?: number): Promise<boolean> {
    const driveMin = cleanMinutes(times.driveMin);
    const prepMin = cleanMinutes(times.prepMin);
    if (driveMin === null || prepMin === null || !/^[A-Za-z0-9_.:-]{1,64}$/.test(eventId)) return false;
    const map = { ...(await this.load()) };
    if (driveMin + prepMin === 0) delete map[eventId];
    else {
      const entry: LeaveEntry = { driveMin, prepMin, updatedAt: this.now() };
      if (endMs !== undefined && Number.isFinite(endMs)) entry.endMs = endMs;
      map[eventId] = entry;
    }
    await this.save(map);
    return true;
  }

  async remove(eventId: string): Promise<void> {
    const map = { ...(await this.load()) };
    if (!(eventId in map)) return;
    delete map[eventId];
    await this.save(map);
  }

  /** Drops entries whose event ended more than 30 days ago (run when Today loads). Returns how many. */
  async prune(): Promise<number> {
    const map = { ...(await this.load()) };
    const cutoff = this.now() - PRUNE_AFTER_MS;
    let n = 0;
    for (const [id, e] of Object.entries(map)) {
      if (e.endMs !== undefined && e.endMs < cutoff) {
        delete map[id];
        n++;
      }
    }
    if (n) await this.save(map);
    return n;
  }

  /** Sign-out / wipe. */
  async clear(): Promise<void> {
    await this.save({});
  }
}
