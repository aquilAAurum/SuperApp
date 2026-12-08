/**
 * Suggested blocks (ADR-012 #5, Refresh R2 S2). Computed on the phone from today's plan, People to
 * reach and glances; never synced. Accept writes an ordinary shell-owned core_agenda item; Dismiss
 * hides the suggestion for the rest of the day. At most two, only in free time still ahead.
 */
import { isOpen, minutesOf, shortName, ymd, type DayPlan, type Glance, type ReachPiles, type TimelineEntry } from './agenda.ts';
import { personIdOf } from './people.ts';

export interface Suggestion {
  /** Stable for the day; Dismiss stores it. */
  key: string;
  title: string;
  kind: 'event' | 'task';
  startMin: number;
  endMin: number;
  /** Why it is suggested, shown under it. */
  reason: string;
  person?: string;
  deepLink?: string;
  /** CA-22: the day a scheduled reach-out suggestion is for (defaults to today). */
  day?: string;
  /** CA-22: the all-day reminder this suggestion would replace when accepted. */
  reminderId?: string;
}

const LUNCH = { from: 12 * 60, to: 13 * 60 + 30, length: 30 };
const CALL_LENGTH = 15;
const LAST_CALL = 20 * 60;
const MAX = 2;

const free = (plan: DayPlan) => plan.timeline.filter((e): e is Extract<TimelineEntry, { type: 'free' }> => e.type === 'free');
const up5 = (m: number) => Math.ceil(m / 5) * 5;

/** The first slot of `length` minutes inside [from, to) that is free, starts after `earliest` and avoids `taken`. */
function slot(plan: DayPlan, length: number, earliest: number, from: number, to: number, taken: { startMin: number; endMin: number }[]): number | null {
  for (const f of free(plan)) {
    let start = up5(Math.max(f.startMin, earliest, from));
    for (const t of taken) if (start < t.endMin && start + length > t.startMin) start = up5(t.endMin);
    if (start + length <= Math.min(f.endMin, to)) return start;
  }
  return null;
}

export function suggestBlocks(plan: DayPlan, piles: ReachPiles, glances: readonly Glance[], now: Date, dismissed: ReadonlySet<string>): Suggestion[] {
  const future = plan.day > ymd(now);
  if (!plan.isToday && !future) return [];
  const earliest = plan.isToday ? minutesOf(now) + 5 : 9 * 60;
  const out: Suggestion[] = [];

  // CA-22: explicit scheduled reach-out reminders surface as free-time call slots (today or a future day).
  for (const i of plan.allDay) {
    if (out.length >= MAX) break;
    const pid = i.source_app === 'shell' && i.kind === 'reminder' && isOpen(i) ? personIdOf(i) : null;
    if (!pid || dismissed.has(`sched:${plan.day}:${i.id}`) || dismissed.has(`sched:${i.id}`)) continue;
    const s = slot(plan, CALL_LENGTH, earliest, 0, LAST_CALL, out);
    if (s === null) break;
    out.push({
      key: `sched:${plan.day}:${i.id}`,
      title: `Call ${shortName(i.title.replace(/^Reach out to /, ''))}`,
      kind: 'task',
      startMin: s,
      endMin: s + CALL_LENGTH,
      day: plan.day,
      reminderId: i.id,
      reason: 'Scheduled reach-out · free slot',
      person: pid,
      deepLink: `superapp://contacts/person/${pid}`,
    });
  }
  if (!plan.isToday) return out.sort((a, b) => a.startMin - b.startMin).slice(0, MAX);

  // Lunch, when EatWell is in use today and lunchtime is still free.
  // Skipped when meal slots are active: the timeline already anchors Lunch, so Today never shows it twice (CA-3).
  const mealSlotsActive = plan.timeline.some((e) => e.type === 'meal');
  if (!mealSlotsActive && glances.some((g) => g.app_id === 'eatwell') && !dismissed.has('lunch')) {
    const s = slot(plan, LUNCH.length, earliest, LUNCH.from, LUNCH.to, out);
    if (s !== null) out.push({ key: 'lunch', title: 'Lunch', kind: 'event', startMin: s, endMin: s + LUNCH.length, reason: 'Lunchtime is free' });
  }

  // A call with whoever has waited longest (Stale first, then Aging).
  const waiting = dismissed.has('reach:*') ? undefined : [...piles.stale, ...piles.aging].find((e) => {
    const id = personIdOf(e.item);
    return id && !dismissed.has(`reach:${id}`) && !out.some((x) => x.person === id);
  });
  if (waiting && out.length < MAX) {
    const id = personIdOf(waiting.item)!;
    const name = waiting.item.title.replace(/^Reach out to /, '');
    const s = slot(plan, CALL_LENGTH, earliest, 0, LAST_CALL, out);
    if (s !== null)
      out.push({
        key: `reach:${id}`,
        title: `Call ${shortName(name)}`,
        kind: 'task',
        startMin: s,
        endMin: s + CALL_LENGTH,
        reason: waiting.neverTouched ? 'No touch logged yet' : `${waiting.daysOverdue} day${waiting.daysOverdue === 1 ? '' : 's'} overdue`,
        person: id,
        deepLink: `superapp://contacts/person/${id}`,
      });
  }
  return out.sort((a, b) => a.startMin - b.startMin).slice(0, MAX);
}
