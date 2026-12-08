/**
 * Departure alerts (ADR-020 #4-#9, T-88, T-89). Pure planning: which events get an alarm in the next
 * 48 h, and exactly what the native `DepartureAlarm` plugin is told. The plugin (not Capacitor Local
 * Notifications) posts the notification so it can set a public version and a timeout. Nothing here is
 * logged with titles or places; the payload carries only the title (<= 80 chars), the fixed-time body
 * and the event key. Place and attendees never enter it: Navigate reads the location in the shell.
 */
import { navigateTargets } from '../launcher/external.ts';
import { describeTimes, fmtLeaveClock, leaveTime, totalMinutes, type LeaveTimes } from '../today/leave.ts';
import { nativeId, type Channel } from './policy.ts';

export const DEPARTURE_WINDOW_MS = 48 * 3600 * 1000;
export const DEPARTURE_CHANNEL = 'alerts' satisfies Channel;
export const DEPARTURE_PUBLIC_TITLE = 'Time to leave';
export const DEPARTURE_TITLE_MAX = 80;
const KEY_RE = /^[A-Za-z0-9_.:-]{1,64}$/;

export interface DepartureEvent {
  /** Stable per event instance: the Supra item id or the calendar eventId (+ begin for recurring instances). */
  key: string;
  title: string;
  startMs: number;
  /** Used only to decide whether Navigate is offered; never copied into the payload. */
  location?: string | null;
}

/** What the native plugin receives. No place, attendee or note fields exist on it (T-89). */
export interface DeparturePayload {
  key: string;
  nid: number;
  channel: 'alerts';
  fireMs: number;
  startMs: number;
  /** `startMs - fireMs`: the notification removes itself at the event's start (ADR-020 #6). */
  timeoutAfterMs: number;
  title: string;
  body: string;
  /** Lock-screen text, exactly `Time to leave` (VISIBILITY_PRIVATE + public version). */
  publicTitle: typeof DEPARTURE_PUBLIC_TITLE;
  openLink: string;
  navigateLink: string | null;
  /** The shell's reading of `canScheduleExactAlarms()`; false means `setAndAllowWhileIdle`. */
  exact: boolean;
}

export interface DeparturePort {
  canScheduleExactAlarms(): Promise<boolean>;
  /** Resolves with whether the alarm was set exact (false = inexact `allowWhileIdle`). */
  scheduleDeparture(p: DeparturePayload): Promise<{ exact: boolean }>;
  cancelDeparture(key: string): Promise<void>;
}

export const departureNid = (key: string) => nativeId('shell', `leave:${key}`);

/** One alert, or null: no times set, bad key, start already reached, leave time passed or beyond 48 h. */
export function buildDeparture(ev: DepartureEvent, times: LeaveTimes, nowMs: number): DeparturePayload | null {
  if (!KEY_RE.test(ev.key) || !Number.isFinite(ev.startMs) || nowMs >= ev.startMs) return null;
  const total = totalMinutes(times);
  const fireMs = leaveTime(ev.startMs, times.driveMin, times.prepMin);
  if (total === null || fireMs === null) return null;
  if (fireMs <= nowMs || fireMs > nowMs + DEPARTURE_WINDOW_MS) return null;
  const drive = Math.min(times.driveMin, 240);
  const prep = Math.min(times.prepMin, 240);
  const open = `superapp://today/leave/${encodeURIComponent(ev.key)}`;
  const hasPlace = typeof ev.location === 'string' && navigateTargets(ev.location) !== null;
  return {
    key: ev.key,
    nid: departureNid(ev.key),
    channel: DEPARTURE_CHANNEL,
    fireMs,
    startMs: ev.startMs,
    timeoutAfterMs: ev.startMs - fireMs,
    // Stripped of control characters; the system truncates visually, the plugin cuts at 80.
    // eslint-disable-next-line no-control-regex
    title: (ev.title.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim() || 'Event').slice(0, DEPARTURE_TITLE_MAX),
    body: `Leave by ${fmtLeaveClock(fireMs, ev.startMs)} · ${describeTimes({ driveMin: drive, prepMin: prep })}`,
    publicTitle: DEPARTURE_PUBLIC_TITLE,
    openLink: open,
    navigateLink: hasPlace ? `${open}?go=navigate` : null,
    exact: false,
  };
}

export interface DepartureSyncResult {
  scheduled: number;
  cancelled: number;
  /** True when at least one alert fell back to inexact timing: the shell shows the "may arrive up to 10 minutes late" notice (ADR-020 #8). */
  inexact: boolean;
  failed: number;
}

/**
 * (Re)schedules alerts for the next 48 h and cancels the ones that no longer apply (event moved, drive
 * time removed, calendar hidden, start reached). `previous` is the key set from the last sync. Exact
 * support is checked on every call, so a revoked permission degrades to inexact rather than failing.
 */
export async function syncDepartures(
  port: DeparturePort,
  items: readonly { event: DepartureEvent; times: LeaveTimes | null }[],
  previous: Iterable<string>,
  nowMs: number,
): Promise<DepartureSyncResult & { keys: string[] }> {
  const wanted = new Map<string, DeparturePayload>();
  for (const { event, times } of items) {
    const p = times ? buildDeparture(event, times, nowMs) : null;
    if (p) wanted.set(p.key, p);
  }
  let cancelled = 0;
  let failed = 0;
  for (const key of previous) {
    if (wanted.has(key)) continue;
    try {
      await port.cancelDeparture(key);
      cancelled++;
    } catch {
      failed++;
    }
  }
  const exactOk =
    wanted.size > 0 &&
    (await port.canScheduleExactAlarms().then(
      (v) => v,
      () => false,
    ));
  let inexact = false;
  const keys: string[] = [];
  let scheduled = 0;
  for (const p of wanted.values()) {
    try {
      // The plugin re-checks canScheduleExactAlarms() itself; `exact` is the shell's view of it.
      const r = await port.scheduleDeparture({ ...p, exact: exactOk });
      scheduled++;
      keys.push(p.key);
      if (!r.exact) inexact = true;
    } catch {
      failed++;
    }
  }
  return { scheduled, cancelled, inexact, failed, keys };
}
