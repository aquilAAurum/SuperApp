// Pure planning helpers shared by the screens (HD-1, HD-2, HD-5). No DOM, no SDK, no clock.
import { targetDay } from './engine.ts';
import { addDays, thisWeekend, weekday, type HomeTask, type Ymd } from './model.ts';
import type { StarterRule } from './starter-kit.ts';

export type UpcomingGroup = 'tomorrow' | 'this_week' | 'this_weekend' | 'next_week' | 'this_month' | 'later';

export const GROUPS: readonly { id: UpcomingGroup; label: string }[] = [
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_weekend', label: 'This Weekend' },
  { id: 'next_week', label: 'Next Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'later', label: 'Later' },
];

/** The Sunday that ends the current Mon-Sun week (today when it is Sunday). */
export function weekEnd(today: Ymd): Ymd {
  const w = weekday(today);
  return w === 0 ? today : addDays(today, 7 - w);
}

/** The Monday that starts the current Mon-Sun week. */
export function weekStart(today: Ymd): Ymd {
  const w = weekday(today);
  return addDays(today, w === 0 ? -6 : 1 - w);
}

export function upcomingGroup(t: HomeTask, today: Ymd): UpcomingGroup {
  const day = targetDay(t, today);
  if (day) {
    if (day === addDays(today, 1)) return 'tomorrow';
    const we = weekEnd(today);
    const w = weekday(day);
    if ((w === 6 || w === 0) && day >= thisWeekend(today) && day <= we) return 'this_weekend';
    if (day <= we) return 'this_week';
    if (day <= addDays(we, 7)) return 'next_week';
    if (day.slice(0, 7) === today.slice(0, 7)) return 'this_month';
    return 'later';
  }
  if (t.soft_window === 'this_week') return 'this_week';
  if (t.soft_window === 'this_weekend') return 'this_weekend';
  if (t.soft_window === 'this_month') return 'this_month';
  return 'later';
}

/** Moves a task to a loose window ("This Week") with no specific day. Never touches hard_due_on. */
export function moveToWindow(t: HomeTask, window: 'this_week' | 'this_weekend' | 'this_month'): HomeTask {
  const next: HomeTask = { ...t, soft_window: window };
  delete next.planned_day;
  if (next.status === 'scheduled' && !next.scheduled_start) next.status = 'open';
  return next;
}

export function nextDays(today: Ymd, n: number): Ymd[] {
  return Array.from({ length: n }, (_, i) => addDays(today, i));
}

/** Where the first instance of a starter rule lands: this month if in season (or floating), else the first of its next season month. */
export function firstDue(rule: Pick<StarterRule, 'recurrence_mode' | 'season_months'>, today: Ymd): Pick<HomeTask, 'soft_window' | 'planned_day'> {
  const m = Number(today.slice(5, 7));
  if (rule.recurrence_mode === 'fixed' && rule.season_months.length > 0) {
    if (rule.season_months.includes(m)) return { soft_window: 'this_month' };
    const months = [...rule.season_months].sort((a, b) => a - b);
    const nextM = months.find((x) => x > m) ?? months[0]!;
    const year = Number(today.slice(0, 4)) + (nextM > m ? 0 : 1);
    return { soft_window: 'planned', planned_day: `${year}-${String(nextM).padStart(2, '0')}-01` };
  }
  return { soft_window: 'this_month' };
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Plain-words cadence for the Starter Kit rows. */
export function cadenceText(rule: Pick<StarterRule, 'recurrence_mode' | 'season_months' | 'interval_days'>): string {
  if (rule.recurrence_mode === 'fixed' && rule.season_months.length > 0) return `Each year in ${rule.season_months.map((m) => MONTH_NAMES[m - 1]).join(' and ')}`;
  const d = rule.interval_days;
  if (d === 7) return 'Every week after you finish';
  if (d >= 360) return 'Every year after you finish';
  if (d >= 175 && d <= 190) return 'Every 6 months after you finish';
  return `Every ${d} days after you finish`;
}

/** Today's ordering: out-of-service issues, then hard deadlines, then scheduled work, then everything else by owner and title. */
export function sortToday(tasks: readonly HomeTask[], today: Ymd): HomeTask[] {
  const rank = (t: HomeTask): number => {
    if (t.kind === 'issue' && t.impact === 'out_of_service') return 0;
    if (t.hard_due_on && t.hard_due_on <= today) return 1;
    if (t.status === 'scheduled') return 2;
    return 3;
  };
  return [...tasks].sort((a, b) => rank(a) - rank(b) || (a.assignee ?? '').localeCompare(b.assignee ?? '') || a.title.localeCompare(b.title));
}
