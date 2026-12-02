/**
 * Daily reach-out reminder (Refresh R3 S4, ADR-015). Opt-in (Settings → Notifications). One
 * shell-owned nudge, re-aimed whenever Today loads: "Reach out to Ben O." for whoever has waited
 * longest, with two actions: **Logged it** logs the touch with no further steps, **Message** opens
 * the contact sheet. Quiet hours apply (nudges channel). Pure; the shell schedules it.
 */
import { shortName, type ReachPiles } from '../today/agenda.ts';
import { personIdOf } from '../today/people.ts';
import { deliveryTime, type QuietHours } from './policy.ts';

export const REACH_ID = 'reach-daily';
export const PREF_REACH = 'notify.reach';

export interface ReachSetting {
  on: boolean;
  /** `HH:MM`, local. */
  time: string;
}

export const DEFAULT_REACH: ReachSetting = { on: false, time: '10:00' };

export function validReach(raw: unknown): ReachSetting {
  const r = (raw ?? {}) as Partial<ReachSetting>;
  return { on: r.on === true, time: typeof r.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time) ? r.time : DEFAULT_REACH.time };
}

export interface ReachNudge {
  personId: string;
  name: string;
  at: Date;
  title: string;
  body: string;
  deepLink: string;
  actions: { id: string; label: string }[];
}

/** The next reminder: the longest-waiting person, at the next `time` (today if still ahead), outside quiet hours. */
export function reachNudge(piles: ReachPiles, setting: ReachSetting, now: Date, quiet: QuietHours): ReachNudge | null {
  if (!setting.on) return null;
  const e = [...piles.stale, ...piles.aging][0];
  const personId = e ? personIdOf(e.item) : null;
  if (!e || !personId) return null;
  const [h, m] = setting.time.split(':').map(Number) as [number, number];
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m);
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 1);
  const full = e.item.title.replace(/^Reach out to /, '');
  const name = shortName(full);
  const waiting = [...piles.stale, ...piles.aging].length;
  return {
    personId,
    name: full,
    at: deliveryTime('nudges', at, quiet).at,
    title: `Supra: Reach out to ${name}`,
    body: `${e.neverTouched ? 'No touch logged yet' : `${e.daysOverdue} day${e.daysOverdue === 1 ? '' : 's'} overdue`}${waiting > 1 ? ` · ${waiting - 1} more waiting` : ''}.`,
    deepLink: `superapp://shell/person/${personId}`,
    actions: [
      { id: 'logged', label: 'Logged it' },
      { id: 'message', label: 'Message' },
    ],
  };
}

/** `superapp://shell/person/<id>` → the person id. */
export const reachPersonOf = (link: string | null | undefined) => /^superapp:\/\/shell\/person\/([a-z0-9]{15})$/.exec(link ?? '')?.[1] ?? null;
