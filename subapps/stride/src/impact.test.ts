import { describe, expect, it } from 'vitest';
import { defaultWeekPlan, flipBlockedReason, forecastFromRecords, goalImpact, moveSession, restDaysInWeek, setStatus, weatherSwapProposal, type Forecast, type ImpactContext, type PlannedSession } from './impact.ts';

// Week of Mon 2026-12-07: Mon strength, Tue easy, Wed strength, Thu tempo, Fri rest, Sat long run, Sun strength.
const plan = defaultWeekPlan('2026-12-07');
const longRun = plan.find((s) => s.runType === 'long')!;
const strength = plan.find((s) => s.id.startsWith('2026-12-07'))!;
const ctx: ImpactContext = { today: '2026-12-09', historyDays: 40, weeklyPlannedMinutes: 400, weightRateKgPerWeek: -0.5, currentWeightKg: 80, goalWeightKg: 72 };

const BANNED = /missed|overdue|behind|failed|harsh|red\b/i;

describe('goalImpact', () => {
  it('moving within the week is exactly 0 days on Boston 2028', () => {
    for (const type of ['flip', 'swap', 'pick'] as const) {
      const i = goalImpact({ type, to: '2026-12-11' }, longRun, ctx);
      expect(i.sameWeek).toBe(true);
      expect(i.paceDays).toBe(0);
      expect(i.weightWeeks).toBeNull();
      expect(i.text).toBe('0 days impact on Boston 2028. Weekly volume preserved. (Estimate)');
    }
  });

  it('is 0 days even with no history (a same-week move never needs an estimate)', () => {
    expect(goalImpact({ type: 'flip', to: '2026-12-13' }, longRun, { ...ctx, historyDays: 0 }).paceDays).toBe(0);
  });

  it('skipping a long run computes pace days and goal-weight weeks deterministically', () => {
    const a = goalImpact({ type: 'skip' }, longRun, ctx);
    const b = goalImpact({ type: 'skip' }, longRun, ctx);
    expect(a).toEqual(b);
    // 120 of 400 minutes = 30% of the week x 14 = 4.2 -> 4 days.
    expect(a.paceDays).toBe(4);
    // 120 min x 10 kcal = 1200 kcal = 0.156 kg at 0.5 kg/week -> 0.31 -> floor of 0.5 weeks.
    expect(a.weightWeeks).toBe(0.5);
    expect(a.text).toBe('Estimate: about +4 days on aerobic build pace and +0.5 weeks on goal weight pace if intake stays unchanged.');
    expect(a.rows).toEqual([
      { label: 'Pace', value: 'about +4 days' },
      { label: 'Goal weight', value: 'about +0.5 weeks' },
    ]);
  });

  it('shows a pace-only range when there is no weight trend', () => {
    const i = goalImpact({ type: 'skip' }, longRun, { ...ctx, weightRateKgPerWeek: null });
    expect(i.weightWeeks).toBeNull();
    expect(i.rows).toBeNull();
    expect(i.text).toBe('Estimate: about +3-5 days on aerobic build pace.');
  });

  it('gives no goal-weight shift when weight is not moving toward a lower goal', () => {
    expect(goalImpact({ type: 'skip' }, longRun, { ...ctx, weightRateKgPerWeek: 0.3 }).weightWeeks).toBeNull();
    expect(goalImpact({ type: 'skip' }, longRun, { ...ctx, currentWeightKg: 71 }).weightWeeks).toBeNull();
  });

  it('skipping strength shifts the strength block, not the running pace', () => {
    const i = goalImpact({ type: 'skip' }, strength, ctx);
    expect(i.strengthDays).toBe(2);
    expect(i.paceDays).toBe(0);
    expect(i.text).toBe('Estimate: strength block shifts about +2 days. Running pace goal unaffected.');
  });

  it('says there is not enough history under 14 days', () => {
    const i = goalImpact({ type: 'skip' }, longRun, { ...ctx, historyDays: 5 });
    expect(i.paceDays).toBeNull();
    expect(i.text).toBe('Not enough history for an estimate yet. Moving it to another day keeps your week intact.');
  });

  it('a cross-week move shows a labelled estimate', () => {
    const i = goalImpact({ type: 'pick', to: '2026-12-15' }, longRun, ctx);
    expect(i.sameWeek).toBe(false);
    expect(i.paceDays).toBe(2);
    expect(i.text).toMatch(/^Estimate: /);
  });

  it('never uses harsh or red language', () => {
    const texts = [
      goalImpact({ type: 'skip' }, longRun, ctx).text,
      goalImpact({ type: 'skip' }, strength, ctx).text,
      goalImpact({ type: 'skip' }, longRun, { ...ctx, historyDays: 1 }).text,
      goalImpact({ type: 'flip', to: '2026-12-10' }, longRun, ctx).text,
    ];
    for (const t of texts) expect(t).not.toMatch(BANNED);
  });
});

describe('day flipping', () => {
  it('flip swaps with the session on the target day', () => {
    const tue = plan.find((s) => s.date === '2026-12-08')!;
    const moved = moveSession(plan, tue.id, '2026-12-09');
    expect(moved.find((s) => s.id === tue.id)!.date).toBe('2026-12-09');
    expect(moved.find((s) => s.date === '2026-12-08')!.name).toBe('Upper Push/Pull');
  });

  it('moving onto a rest day just moves it and does not mutate the input', () => {
    const before = JSON.stringify(plan);
    const moved = moveSession(plan, longRun.id, '2026-12-11');
    expect(moved.find((s) => s.id === longRun.id)!.date).toBe('2026-12-11');
    expect(moved.filter((s) => s.date === '2026-12-12')).toHaveLength(0);
    expect(JSON.stringify(plan)).toBe(before);
  });

  it('lists this week rest days from today onward', () => {
    expect(restDaysInWeek(plan, longRun, '2026-12-09')).toEqual(['2026-12-11']);
  });

  it('blocks flipping a long run onto a long run only', () => {
    const twoLong: PlannedSession[] = [longRun, { ...longRun, id: 'x', date: '2026-12-13' }];
    expect(flipBlockedReason(twoLong, longRun)).toBe('Tomorrow is also a long run');
    expect(flipBlockedReason(plan, longRun)).toBeNull();
  });

  it('skip marks status without deleting the session', () => {
    const p = setStatus(plan, longRun.id, 'skipped');
    expect(p.find((s) => s.id === longRun.id)!.status).toBe('skipped');
    expect(p).toHaveLength(plan.length);
  });
});

describe('forecastFromRecords', () => {
  it('maps core_forecast records and drops malformed slots', () => {
    const f = forecastFromRecords([
      { issued_at: '2026-12-09T09:00:00-05:00', slots: [{ t: '2026-12-09T17:00-05:00', temp: 34, pop: 70, type: 'rain' }, { t: 'bad', temp: 1, pop: 1 }, null] },
      null,
      { slots: 'nope' },
    ]);
    expect(f).toEqual({ fetched_at: '2026-12-09T09:00:00-05:00', slots: [{ at: '2026-12-09T17:00', precip_pct: 70, temp_f: 34, condition: 'rain' }] });
    expect(forecastFromRecords([])).toBeNull();
  });
});

describe('weatherSwapProposal', () => {
  const run: PlannedSession = { ...plan.find((s) => s.runType === 'easy')!, date: '2026-12-09', hour: 17, minutes: 45 };
  const slot = (over: Partial<Forecast['slots'][number]> = {}) => ({ at: '2026-12-09T17:00', precip_pct: 70, temp_f: 34, condition: 'rain', ...over });
  const fc = (slots = [slot()]): Forecast => ({ fetched_at: '2026-12-09T14:00:00Z', slots });
  const now = '2026-12-09T15:00:00Z';

  it('proposes a calm 1-tap indoor Peloton swap for rain at or above 50 percent', () => {
    const w = weatherSwapProposal(run, fc(), { now })!;
    expect(w.reason).toBe('rain');
    expect(w.replacement).toMatchObject({ sport: 'bike', template: 'peloton-pz', minutes: 45, indoor: true });
    expect(w.body).toBe('Rain 70% and 34 F at 5 PM. Swap Easy Run for a 45 min Peloton Zone 2 ride?');
    expect(w.impactText).toContain('0 days impact on Boston 2028');
  });

  it('triggers on exactly 50 percent but not 49', () => {
    expect(weatherSwapProposal(run, fc([slot({ precip_pct: 50, condition: 'cloudy', temp_f: 50 })]), { now })).not.toBeNull();
    expect(weatherSwapProposal(run, fc([slot({ precip_pct: 49, condition: 'cloudy', temp_f: 50 })]), { now })).toBeNull();
  });

  it('triggers on storms, ice and extreme temperatures', () => {
    expect(weatherSwapProposal(run, fc([slot({ precip_pct: 10, condition: 'thunderstorm' })]), { now })!.reason).toBe('storm');
    expect(weatherSwapProposal(run, fc([slot({ precip_pct: 10, condition: 'freezing rain' })]), { now })!.reason).toBe('ice');
    expect(weatherSwapProposal(run, fc([slot({ precip_pct: 0, condition: 'clear', temp_f: 98 })]), { now })!.reason).toBe('heat');
    expect(weatherSwapProposal(run, fc([slot({ precip_pct: 0, condition: 'clear', temp_f: 10 })]), { now })!.reason).toBe('cold');
  });

  it('stays quiet on a clear day, indoor sessions, a disabled setting and missing or stale forecasts', () => {
    expect(weatherSwapProposal(run, fc([slot({ precip_pct: 5, condition: 'clear', temp_f: 55 })]), { now })).toBeNull();
    expect(weatherSwapProposal({ ...run, outdoor: false }, fc(), { now })).toBeNull();
    expect(weatherSwapProposal({ ...run, world: 'strength' }, fc(), { now })).toBeNull();
    expect(weatherSwapProposal(run, fc(), { now, enabled: false })).toBeNull();
    expect(weatherSwapProposal(run, null, { now })).toBeNull();
    expect(weatherSwapProposal(run, fc(), { now: '2026-12-09T20:00:00Z' })).toBeNull();
  });

  it('ignores slots on other days or far from the session hour', () => {
    expect(weatherSwapProposal(run, fc([slot({ at: '2026-12-10T17:00' })]), { now })).toBeNull();
    expect(weatherSwapProposal(run, fc([slot({ at: '2026-12-09T06:00' })]), { now })).toBeNull();
  });

  it('swaps a long run for a treadmill run instead of a 90 min ride', () => {
    const w = weatherSwapProposal({ ...longRun, date: '2026-12-09', hour: 8 }, fc([slot({ at: '2026-12-09T08:00' })]), { now })!;
    expect(w.replacement).toMatchObject({ sport: 'run', indoor: true, minutes: 120 });
  });

  it('picks the worst slot and never uses red or guilt wording', () => {
    const w = weatherSwapProposal(run, fc([slot({ precip_pct: 60 }), slot({ at: '2026-12-09T18:00', condition: 'thunderstorm', precip_pct: 90 })]), { now })!;
    expect(w.reason).toBe('storm');
    expect(`${w.title} ${w.body}`).not.toMatch(BANNED);
  });
});
