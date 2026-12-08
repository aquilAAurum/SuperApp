import { describe, expect, it } from 'vitest';
import { routeOfLink, appOfLink, categoryOf, fmtClock, fmtClock24, isFyi, matchesFilter, fmtDuration, glanceProgress, initialsOf, NEVER_TOUCHED_NOTE, nowNext, openSummary, parseWhen, planDay, mealSlots, reachPiles, shortName, weekOf, categoriesOf, extrasOf, peopleOf, withExtras, upcomingMeetingMap, scheduledLabel, type AgendaItem } from './agenda.ts';

const at = (h: number, m = 0) => new Date(2026, 10, 28, h, m); // Sat 28 Nov 2026
const item = (p: Partial<AgendaItem> & Pick<AgendaItem, 'start'>): AgendaItem => ({ id: p.title ?? p.start, kind: 'event', title: 'x', source_app: 'shell', status: 'open', ...p });

const day = [
  item({ title: 'Standup', start: '2026-11-28T09:00', end: '2026-11-28T09:30' }),
  item({ title: 'Lunch', start: '2026-11-28T12:30', end: '2026-11-28T13:30' }),
  item({ title: 'Drink water', kind: 'reminder', start: '2026-11-28T15:00' }),
  item({ title: 'Birthday: Ada', kind: 'date', start: '2026-11-28', all_day: true, source_app: 'contacts' }),
  item({ title: 'Reach out to Ben', kind: 'task', start: '2026-11-25', all_day: true, source_app: 'contacts' }),
  item({ title: 'Done task', kind: 'task', start: '2026-11-20', status: 'done' }),
  item({ title: 'Gone', start: '2026-11-28T10:00', deleted: true }),
  item({ title: 'Tomorrow', start: '2026-11-29T10:00' }),
];

describe('planDay', () => {
  it('splits all-day, overdue and timed items, with free gaps from now on', () => {
    const plan = planDay(day, '2026-11-28', at(10, 2));
    expect(plan.allDay.map((i) => i.title)).toEqual(['Birthday: Ada']);
    expect(plan.overdue.map((i) => i.title)).toEqual(['Reach out to Ben']);
    const shape = plan.timeline.map((e) => (e.type === 'item' ? e.item.title : e.type === 'free' ? `free ${e.startMin}-${e.endMin}` : e.type === 'now' ? `now ${e.min}` : e.type));
    expect(shape).toEqual(['Standup', 'now 602', 'free 602-750', 'Lunch', 'free 810-1260', 'Drink water']);
    expect(plan.freeMinutes).toBe(148 + 450);
  });

  it('plans another day from the day start, without overdue or now-line', () => {
    const plan = planDay(day, '2026-11-29', at(10));
    expect(plan.overdue).toEqual([]);
    expect(plan.timeline.some((e) => e.type === 'now')).toBe(false);
    expect(plan.timeline.filter((e) => e.type === 'free').map((e) => e.type === 'free' && [e.startMin, e.endMin])).toEqual([[480, 600], [660, 1260]]);
  });

  it('ignores gaps shorter than the minimum', () => {
    const plan = planDay([item({ start: '2026-11-28T09:00', end: '2026-11-28T09:50' }), item({ start: '2026-11-28T10:10', end: '2026-11-28T11:00' })], '2026-11-28', at(7), { dayEndMin: 11 * 60 });
    expect(plan.timeline.filter((e) => e.type === 'free').map((e) => e.type === 'free' && e.startMin)).toEqual([480]);
  });
});

describe('nowNext', () => {
  it('reports the current item and the next one', () => {
    const r = nowNext(planDay(day, '2026-11-28', at(9, 10)), at(9, 10));
    expect(r.current?.item.title).toBe('Standup');
    expect(r.next?.item.title).toBe('Lunch');
    expect(r.focusWindow).toBeNull();
  });

  it('offers a focus window in free time, rounded up to 5 minutes', () => {
    const r = nowNext(planDay(day, '2026-11-28', at(10, 2)), at(10, 2));
    expect(r.current).toBeNull();
    expect(r.focusWindow).toEqual({ startMin: 605, endMin: 750 });
  });

  it('suggests the next free window when the current gap is too short', () => {
    const r = nowNext(planDay(day, '2026-11-28', at(12, 10)), at(12, 10));
    expect(r.focusWindow).toEqual({ startMin: 810, endMin: 1260 });
  });

  it('no focus window while something is happening', () => {
    expect(nowNext(planDay(day, '2026-11-28', at(12, 45)), at(12, 45)).focusWindow).toBeNull();
  });
});

describe('weekOf', () => {
  it('is Monday-first with counts and focus minutes', () => {
    const items = [...day, item({ title: 'Deep work', kind: 'focus', start: '2026-11-26T14:00', end: '2026-11-26T15:30' })];
    const w = weekOf(items, '2026-11-28', at(10));
    expect(w.map((d) => d.day)).toEqual(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']);
    expect(w[5]).toMatchObject({ isToday: true, count: 4 });
    expect(w[3]).toMatchObject({ focusMinutes: 90 });
  });
});

describe('helpers', () => {
  it('parse, format, link and progress', () => {
    expect(parseWhen('2026-11-28T09:05:00Z')).toEqual({ day: '2026-11-28', min: 545 });
    expect(parseWhen('2026-11-28')).toEqual({ day: '2026-11-28', min: null });
    expect(parseWhen('nope')).toBeNull();
    expect(fmtDuration(150)).toBe('2 h 30 min');
    expect([7 * 60, 12 * 60, 14 * 60, 0, 12 * 60 + 5, 23 * 60 + 59].map(fmtClock)).toEqual(['7:00 AM', '12:00 PM', '2:00 PM', '12:00 AM', '12:05 PM', '11:59 PM']);
    expect(fmtClock24(14 * 60 + 5)).toBe('14:05'); // ISO timestamps only
    expect(appOfLink('superapp://contacts/person/abc')).toBe('contacts');
    expect(appOfLink('https://x')).toBeNull();
    expect(glanceProgress({ id: 'g', app_id: 'eatwell', key: 'intake', date: 'd', title: 't', value: 1500, target: 2000 })).toBe(0.75);
    expect(glanceProgress({ id: 'g', app_id: 'eatwell', key: 'intake', date: 'd', title: 't', value: 1500 })).toBeNull();
  });
});

describe('people to reach (ADR-012 #8)', () => {
  const now = new Date(2026, 10, 28, 9, 0);
  const reach = (id: string, name: string, start: string, extra: Partial<AgendaItem> = {}): AgendaItem => ({ id, kind: 'task', title: `Reach out to ${name}`, start, all_day: true, source_app: 'contacts', person: `p-${id}`, status: 'open', ...extra });

  it('formats names as First L. without mid-word truncation', () => {
    expect(shortName('Reach out to Stacy Boudreau')).toBe('Stacy B.');
    expect(shortName('Joey Li')).toBe('Joey L.');
    expect(shortName('Dr. Craig Mendez')).toBe('Dr. Craig');
    expect(shortName('Jonathan van der Berg')).toBe('Jonathan B.');
    expect(shortName('Cher')).toBe('Cher');
    expect(initialsOf('Dr. Craig Mendez')).toBe('CM');
    expect(initialsOf('Reach out to Santiago Silva')).toBe('SS');
  });

  it('splits due reach-outs into Aging (≤ 7 days) and Stale (> 7 days), oldest first', () => {
    const piles = reachPiles(
      [
        reach('a', 'Ava T', '2026-11-28', { notes: NEVER_TOUCHED_NOTE }),
        reach('b', 'Ben O', '2026-11-21'), // exactly 7 days: still Aging
        reach('c', 'Cleo P', '2026-11-20'), // 8 days: Stale
        reach('d', 'Dev R', '2026-11-01'),
        reach('e', 'Eli S', '2026-11-30'), // not due yet
        reach('f', 'Fay G', '2026-11-25', { status: 'done' }),
        reach('g', 'Gus H', '2026-11-25', { deleted: true }),
        { ...reach('h', 'Hal I', '2026-11-25'), person: null },
      ],
      now,
    );
    expect(piles.aging.map((e) => [e.item.id, e.daysOverdue, e.neverTouched])).toEqual([
      ['b', 7, false],
      ['a', 0, true],
    ]);
    expect(piles.stale.map((e) => [e.item.id, e.daysOverdue])).toEqual([
      ['d', 27],
      ['c', 8],
    ]);
  });

  it('summarises open hours as one bar', () => {
    const plan = planDay([], '2026-11-28', new Date(2026, 10, 28, 8, 45));
    expect(openSummary(plan)).toEqual({ startMin: 525, endMin: 1260, minutes: 735 });
    const busy = planDay([{ id: 'x', kind: 'event', title: 'All day long', start: '2026-11-28T08:00', end: '2026-11-28T21:00', source_app: 'shell' }], '2026-11-28', new Date(2026, 10, 28, 8, 45));
    expect(openSummary(busy)).toBeNull();
  });
});

describe('categories and filters (ADR-013 #1)', () => {
  const it_ = (p: Partial<AgendaItem>): AgendaItem => ({ id: 'x', kind: 'event', title: 'x', start: '2026-11-28T10:00', source_app: 'shell', ...p });
  it('defaults to You / hard commitment and filters Family, Kids and FYI', () => {
    expect(categoryOf(it_({}))).toBe('you');
    expect(categoryOf(it_({ category: '' }))).toBe('you');
    expect(isFyi(it_({ commitment: 'fyi' }))).toBe(true);
    expect(isFyi(it_({ category: 'fyi' }))).toBe(true);
    expect(isFyi(it_({}))).toBe(false);
    expect(matchesFilter(it_({ category: 'partner' }), 'family')).toBe(true);
    expect(matchesFilter(it_({ category: 'family' }), 'family')).toBe(true);
    expect(matchesFilter(it_({ category: 'kid2' }), 'kids')).toBe(true);
    expect(matchesFilter(it_({ category: 'kid2' }), 'family')).toBe(false);
    expect(matchesFilter(it_({}), 'fyi')).toBe(false);
    expect(matchesFilter(it_({}), 'all')).toBe(true);
  });
});

describe('deep link routes', () => {
  it('turns a superapp link into the route the app starts on', () => {
    expect(routeOfLink('superapp://contacts/person/abc123')).toBe('/person/abc123');
    expect(routeOfLink('superapp://eatwell/')).toBe('/');
    expect(routeOfLink('superapp://eatwell')).toBe('/');
    expect(routeOfLink('https://evil.example/x')).toBe('/');
    expect(routeOfLink(null)).toBe('/');
  });
});

describe('drive blocking (CA-1)', () => {
  const dentist = item({ id: 'd1', title: 'Dentist', start: '2026-11-28T14:35', end: '2026-11-28T15:30' });
  const driveFor = (i: AgendaItem) => (i.id === 'd1' ? { driveMin: 25, prepMin: 0 } : null);

  it('projects a Drive segment directly ahead of the event and deducts it from free time', () => {
    const plan = planDay([dentist], '2026-11-28', at(9), { driveFor });
    const shape = plan.timeline.map((e) => (e.type === 'drive' ? `drive ${e.startMin}-${e.endMin}` : e.type === 'item' ? e.item.title : e.type === 'free' ? `free ${e.startMin}-${e.endMin}` : e.type));
    expect(shape).toEqual(['now', 'free 540-850', 'drive 850-875', 'Dentist', 'free 930-1260']);
    expect(plan.freeMinutes).toBe(310 + 330);
    expect(nowNext(plan, at(9)).focusWindow).toEqual({ startMin: 540, endMin: 850 });
  });

  it('adds prep to the window and removes the segment once the event has started', () => {
    const withPrep = planDay([dentist], '2026-11-28', at(9), { driveFor: () => ({ driveMin: 25, prepMin: 15 }) });
    expect(withPrep.timeline.find((e) => e.type === 'drive')).toMatchObject({ startMin: 835, endMin: 875, prepMin: 15 });
    const started = planDay([dentist], '2026-11-28', at(14, 40), { driveFor });
    expect(started.timeline.some((e) => e.type === 'drive')).toBe(false);
  });

  it('flags an overlap with the previous event and adds no segment without drive time', () => {
    const standup = item({ id: 's', title: 'Standup', start: '2026-11-28T14:00', end: '2026-11-28T14:10' });
    const plan = planDay([standup, dentist], '2026-11-28', at(9), { driveFor });
    expect(plan.timeline.find((e) => e.type === 'drive')).toMatchObject({ overlaps: null });
    const tightStandup = item({ id: 's', title: 'Standup', start: '2026-11-28T14:00', end: '2026-11-28T14:30' });
    const tight = planDay([tightStandup, dentist], '2026-11-28', at(9), { driveFor });
    expect(tight.timeline.find((e) => e.type === 'drive')).toMatchObject({ overlaps: 'Standup' });
    expect(planDay([dentist], '2026-11-28', at(9)).timeline.some((e) => e.type === 'drive')).toBe(false);
  });
});

describe('meal slots (CA-3)', () => {
  const g = (key: string, title: string, detail: string) => ({ id: key, app_id: 'eatwell', key, date: '2026-11-28', title, detail });
  const noon = item({ title: 'Noon call', start: '2026-11-28T12:00', end: '2026-11-28T12:30' });

  it('resolves one slot per meal: logged, planned, else suggested', () => {
    const slots = mealSlots([g('meal:breakfast', 'Oatmeal', 'logged'), g('meal:dinner', 'Salmon', 'planned')], '2026-11-28');
    expect(slots).toEqual({ breakfast: { state: 'logged', name: 'Oatmeal' }, lunch: { state: 'suggested', name: '' }, dinner: { state: 'planned', name: 'Salmon' } });
    expect(mealSlots([g('meal:lunch', 'Soup', 'planned')], '2026-11-29').lunch.state).toBe('suggested');
  });

  it('inserts 7:00 AM, 12:00 PM and 6:00 PM chronologically and never blocks free time', () => {
    const plan = planDay([noon], '2026-11-28', at(6), { meals: mealSlots([], '2026-11-28') });
    const meals = plan.timeline.flatMap((e) => (e.type === 'meal' ? [e.startMin] : []));
    expect(meals).toEqual([420, 720, 1080]);
    const names = plan.timeline.map((e) => (e.type === 'item' ? e.item.title : e.type === 'meal' ? e.label : ''));
    expect(names.indexOf('Noon call')).toBeLessThan(names.indexOf('Lunch'));
    expect(plan.freeMinutes).toBe(planDay([noon], '2026-11-28', at(6)).freeMinutes);
    expect(planDay([], '2026-11-28', at(6)).timeline.some((e) => e.type === 'meal')).toBe(false);
  });
});

describe('CA-9/CA-10 extras', () => {
  const A = 'a'.repeat(15);
  const B = 'b'.repeat(15);
  it('round-trips extra categories and people through the hidden notes tag', () => {
    const notes = withExtras('keep me', ['partner', 'kid1'], [A, B]);
    expect(notes.startsWith('keep me')).toBe(true);
    expect(extrasOf({ notes })).toEqual({ categories: ['partner', 'kid1'], people: [A, B] });
    expect(withExtras(notes, [], [])).toBe('keep me');
  });
  it('lists primary category first then extras, and every linked person once', () => {
    const i = item({ title: 'Dinner', start: '2026-11-28T18:00', category: 'you', person: A, notes: withExtras('', ['partner'], [A, B]) });
    expect(categoriesOf(i)).toEqual(['you', 'partner']);
    expect(peopleOf(i)).toEqual([A, B]);
  });
  it('rejects malformed ids', () => {
    expect(extrasOf({ notes: '⟦x cat:nope,family ppl:short⟧' })).toEqual({ categories: ['family'], people: [] });
  });
});

describe('CA-14c scheduled meetings', () => {
  const P = 'p'.repeat(15);
  const meeting = (over: Partial<AgendaItem> = {}) => item({ title: 'Sync', start: '2026-11-28T16:00', end: '2026-11-28T17:00', ...over });
  it('maps people to their soonest future meeting and ignores past, all-day and non-open events', () => {
    const m = upcomingMeetingMap([meeting(), meeting({ id: 'later', start: '2026-11-29T09:00' }), meeting({ id: 'past', start: '2026-11-28T08:00' }), meeting({ id: 'ad', all_day: true }), meeting({ id: 'sk', status: 'skipped' })], () => [P], at(10).getTime());
    expect(m.size).toBe(1);
    expect(m.get(P)?.startMs).toBe(new Date(2026, 10, 28, 16, 0).getTime());
  });
  it('removes a scheduled contact from aging and stale', () => {
    const task = (p: string, start: string) => item({ title: `Reach out to ${p}`, kind: 'task', person: p.repeat(15), start });
    const piles = reachPiles([task('a', '2026-11-27'), task('b', '2026-11-01')], at(10), 7, new Map([['a'.repeat(15), {}], ['b'.repeat(15), {}]]));
    expect(piles.aging).toEqual([]);
    expect(piles.stale).toEqual([]);
    expect(reachPiles([task('a', '2026-11-27')], at(10)).aging).toHaveLength(1);
  });
  it('words the label as Scheduled · Day Time', () => {
    expect(scheduledLabel(new Date(2026, 10, 30, 14, 30).getTime())).toBe('Scheduled · Mon 2:30 PM');
  });
});
