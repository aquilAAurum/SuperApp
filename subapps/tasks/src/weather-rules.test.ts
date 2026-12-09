import { describe, expect, it } from 'vitest';
import type { ForecastDay, HomeAsset, HomeTask, WeatherAlertSummary, WeatherStateRow } from './model.ts';
import { DEEP_FREEZE_TITLE, POST_STORM_TITLE, PRE_STORM_TITLE, WINTERIZE_TITLE, evaluateWeatherProposals, extractForecast, isQuietHours, isRuleEnabled, type WeatherRulesInput } from './weather-rules.ts';

const TODAY = '2026-12-09'; // Wednesday
const day = (date: string, o: Partial<ForecastDay> = {}): ForecastDay => ({ date, hi: 45, lo: 34, pop: 0, qpf: 0, ...o });
const week = (over: Record<string, Partial<ForecastDay>> = {}): ForecastDay[] =>
  ['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15'].map((d) => day(d, { lo: 40, ...(over[d] ?? {}) }));
const task = (o: Partial<HomeTask> = {}): HomeTask => ({ id: 't1', kind: 'task', title: 'Power wash deck', status: 'open', needs_dry: true, soft_window: 'this_weekend', ...o });
const alert = (o: Partial<WeatherAlertSummary> = {}): WeatherAlertSummary => ({ cap_id: 'urn:a1', event: 'High Wind Warning', kind: 'warning', severity: 'Severe', active: true, ...o });
const run = (o: Partial<WeatherRulesInput> = {}) => evaluateWeatherProposals({ today: TODAY, forecast: week(), ...o });
const NOW = Date.parse('2026-12-09T15:00:00Z');

describe('dry_flip (HD-9)', () => {
  const wetSat = week({ '2026-12-12': { pop: 80, qpf: 0.6 } });

  it('flips a this_weekend dry-only task off a rainy Saturday to Friday, the earlier dry day', () => {
    const [p] = run({ forecast: wetSat, tasks: [task()] });
    expect(p).toMatchObject({ rule: 'dry_flip', action: 'flip', taskId: 't1', fromDay: '2026-12-12', toDay: '2026-12-11', dismissKey: 'dry_flip:t1:2026-12-12' });
  });

  it('uses planned_day and also triggers on qpf >= 0.25 alone', () => {
    const f = week({ '2026-12-13': { pop: 20, qpf: 0.3 } });
    const [p] = run({ forecast: f, tasks: [task({ soft_window: 'planned', planned_day: '2026-12-13' })] });
    expect(p).toMatchObject({ fromDay: '2026-12-13', toDay: '2026-12-12' });
  });

  it('prefers the adjacent day with more free calendar time and skips days that cannot fit the task', () => {
    const t = task({ estimated_min: 90 });
    expect(run({ forecast: wetSat, tasks: [t], freeMinByDay: { '2026-12-11': 60, '2026-12-13': 240 } })[0]).toMatchObject({ toDay: '2026-12-13' });
    expect(run({ forecast: wetSat, tasks: [t], freeMinByDay: { '2026-12-11': 120, '2026-12-13': 120 } })[0]).toMatchObject({ toDay: '2026-12-11' });
    expect(run({ forecast: wetSat, tasks: [t], freeMinByDay: { '2026-12-11': 10, '2026-12-13': 10, '2026-12-10': 10, '2026-12-14': 10 } })).toEqual([]);
  });

  it('never moves past hard_due_on and ignores tasks that are not dry-only or not open', () => {
    expect(run({ forecast: wetSat, tasks: [task({ hard_due_on: '2026-12-11' })] })[0]).toMatchObject({ toDay: '2026-12-11' });
    expect(run({ forecast: wetSat, tasks: [task({ hard_due_on: '2026-12-10' })] })[0]).toMatchObject({ toDay: '2026-12-10' });
    expect(run({ forecast: wetSat, tasks: [task({ needs_dry: false }), task({ id: 't2', status: 'done' })] })).toEqual([]);
  });

  it('proposes nothing when the day is dry or no neighbour is dry', () => {
    expect(run({ tasks: [task()] })).toEqual([]);
    const allWet = week({ '2026-12-10': { pop: 60 }, '2026-12-11': { pop: 60 }, '2026-12-12': { pop: 80 }, '2026-12-13': { pop: 60 }, '2026-12-14': { pop: 60 } });
    expect(run({ forecast: allWet, tasks: [task()] })).toEqual([]);
  });

  it('respects dismissal of that exact flip', () => {
    const state: WeatherStateRow[] = [{ key: 'dry_flip:t1:2026-12-12', status: 'dismissed' }];
    expect(run({ forecast: wetSat, tasks: [task()], state })).toEqual([]);
  });
});

describe('freeze (HD-9)', () => {
  const cold = week({ '2026-12-11': { lo: 30 } });

  it('proposes winterizing on the first <= 32F night in Oct-Dec', () => {
    const [p] = run({ forecast: cold });
    expect(p).toMatchObject({ rule: 'freeze', title: WINTERIZE_TITLE, kind: 'pm', criticality: 'protect', hard_due_on: '2026-12-11', suppressKey: 'winterized', seasonYear: 2026, action: 'add' });
  });

  it('stays quiet for the whole season once "Already winterized" is recorded, but not next year', () => {
    const state: WeatherStateRow[] = [{ key: 'winterized', season_year: 2026, status: 'suppressed' }];
    expect(run({ forecast: cold, state })).toEqual([]);
    const old: WeatherStateRow[] = [{ key: 'winterized', season_year: 2025, status: 'suppressed' }];
    expect(run({ forecast: cold, state: old })).toHaveLength(1);
  });

  it('does not duplicate an open winterize task, and ignores freezes outside Oct-Dec or beyond 7 days', () => {
    expect(run({ forecast: cold, tasks: [task({ title: 'Winterize the hoses', needs_dry: false })] })).toEqual([]);
    expect(evaluateWeatherProposals({ today: '2027-02-10', forecast: [day('2027-02-12', { lo: 25 })] })).toEqual([]);
    expect(run({ forecast: [...week(), day('2026-12-16', { lo: 20 })] })).toEqual([]);
  });

  it('proposes a deep-freeze pipe check at <= 15F, also in winter months outside Oct-Dec, and honors dismissal', () => {
    const f = week({ '2026-12-12': { lo: 12 } });
    const titles = run({ forecast: f }).map((p) => p.title);
    expect(titles).toEqual([WINTERIZE_TITLE, DEEP_FREEZE_TITLE]);
    const deep = run({ forecast: f }).find((p) => p.title === DEEP_FREEZE_TITLE);
    expect(deep).toMatchObject({ criticality: 'protect', hard_due_on: '2026-12-12', dismissKey: 'deep_freeze:2026-12-12' });
    expect(evaluateWeatherProposals({ today: '2027-01-20', forecast: [day('2027-01-22', { lo: 5 })] }).map((p) => p.title)).toEqual([DEEP_FREEZE_TITLE]);
    expect(run({ forecast: f, state: [{ key: 'deep_freeze:2026-12-12', status: 'dismissed' }] }).map((p) => p.title)).toEqual([WINTERIZE_TITLE]);
  });

  it('does not treat 16F as a deep freeze', () => {
    expect(run({ forecast: week({ '2026-12-12': { lo: 16 } }) }).map((p) => p.title)).toEqual([WINTERIZE_TITLE]);
  });
});

describe('pre_storm (HD-9, T-112)', () => {
  it('proposes one calm prep tip per cap_id even when the alert repeats', () => {
    const out = run({ alerts: [alert(), alert(), alert({ cap_id: 'urn:a2', event: 'Winter Storm Watch', kind: 'watch' })] });
    expect(out.map((p) => p.dismissKey)).toEqual(['storm:urn:a1', 'storm:urn:a2']);
    expect(out.every((p) => p.title === PRE_STORM_TITLE && p.rule === 'pre_storm')).toBe(true);
  });

  it('ignores non-storm and ended alerts, and respects a dismissed cap_id', () => {
    expect(run({ alerts: [alert({ event: 'Frost Advisory' }), alert({ cap_id: 'u3', active: false })] })).toEqual([]);
    expect(run({ alerts: [alert()], state: [{ key: 'storm:urn:a1', status: 'dismissed' }] })).toEqual([]);
  });

  it('holds non-warnings during quiet hours but lets warnings through', () => {
    const alerts = [alert(), alert({ cap_id: 'urn:w', event: 'Flood Warning Watch Area', kind: 'watch' })];
    expect(run({ alerts, quiet: true }).map((p) => p.capId)).toEqual(['urn:a1']);
    expect(run({ alerts, quiet: false })).toHaveLength(2);
  });

  it('never renders hostile alert text (T-112)', () => {
    const evil = alert({ event: '<img src=x onerror=alert(1)> High Wind <script>', cap_id: 'urn:evil' });
    const [p] = run({ alerts: [evil] });
    const shown = JSON.stringify([p!.title, p!.detail]);
    expect(shown).not.toMatch(/[<>]|script|onerror|img/i);
    expect(p!.detail).toBe('High Wind');
  });
});

describe('post_storm (HD-9)', () => {
  const ended = (o: Partial<WeatherAlertSummary> = {}) => alert({ active: false, ends: '2026-12-09T06:00:00Z', ...o });
  const assets: HomeAsset[] = [
    { id: 'a-roof', name: 'Roof', category: 'exterior' },
    { id: 'a-sump', name: 'Sump pump', category: 'plumbing' },
  ];

  it('proposes a check within 24h of a storm ending, linking the sump pump', () => {
    const [p] = run({ alerts: [ended()], nowMs: NOW, assets });
    expect(p).toMatchObject({ rule: 'post_storm', title: POST_STORM_TITLE, dismissKey: 'post_storm:urn:a1', assetId: 'a-sump' });
  });

  it('falls back to an exterior asset and omits the link when there is none', () => {
    expect(run({ alerts: [ended()], nowMs: NOW, assets: [assets[0]!] })[0]?.assetId).toBe('a-roof');
    expect(run({ alerts: [ended()], nowMs: NOW })[0]).not.toHaveProperty('assetId');
  });

  it('ignores storms that ended over 24h ago, are still active, or are not in the post-storm list', () => {
    expect(run({ alerts: [ended({ ends: '2026-12-08T06:00:00Z' })], nowMs: NOW })).toEqual([]);
    expect(run({ alerts: [ended({ ends: '2026-12-10T06:00:00Z' })], nowMs: NOW })).toEqual([]);
    expect(run({ alerts: [ended({ event: 'Flood Warning' })], nowMs: NOW })).toEqual([]);
  });

  it('dedupes by cap_id and respects dismissal', () => {
    expect(run({ alerts: [ended(), ended()], nowMs: NOW })).toHaveLength(1);
    expect(run({ alerts: [ended()], nowMs: NOW, state: [{ key: 'post_storm:urn:a1', status: 'dismissed' }] })).toEqual([]);
  });

  it('proposes a check after heavy rain (>= 2in) yesterday or today, once per date', () => {
    const f = [day('2026-12-08', { qpf: 2.4 }), ...week({ '2026-12-09': { qpf: 1.9 } })];
    const out = run({ forecast: f });
    expect(out.map((p) => p.dismissKey)).toEqual(['heavy_rain:2026-12-08']);
    expect(run({ forecast: week({ '2026-12-09': { qpf: 2 } }) }).map((p) => p.dismissKey)).toEqual(['heavy_rain:2026-12-09']);
    expect(run({ forecast: f, state: [{ key: 'heavy_rain:2026-12-08', status: 'dismissed' }] })).toEqual([]);
  });
});

describe('Eye-Icon toggles', () => {
  const all = {
    forecast: week({ '2026-12-12': { pop: 80, qpf: 0.6, lo: 20 }, '2026-12-09': { qpf: 3 } }),
    tasks: [task()],
    alerts: [alert(), alert({ cap_id: 'urn:e', active: false, ends: '2026-12-09T08:00:00Z', event: 'Hail' })],
    nowMs: NOW,
  };

  it('is on by default and off only for status suppressed', () => {
    expect(isRuleEnabled('freeze', [])).toBe(true);
    expect(isRuleEnabled('freeze', undefined)).toBe(true);
    expect(isRuleEnabled('freeze', [{ key: 'rule:freeze', status: 'suppressed' }])).toBe(false);
    expect(isRuleEnabled('freeze', [{ key: 'rule:freeze', status: 'suppressed' }, { key: 'rule:freeze', status: 'enabled' }])).toBe(true);
    expect(isRuleEnabled('dry_flip', [{ key: 'rule:freeze', status: 'suppressed' }])).toBe(true);
  });

  it('hides each rule independently', () => {
    const rules = new Set(run(all).map((p) => p.rule));
    expect([...rules].sort()).toEqual(['dry_flip', 'freeze', 'post_storm', 'pre_storm']);
    for (const id of ['dry_flip', 'freeze', 'pre_storm', 'post_storm'] as const) {
      const got = new Set(run({ ...all, state: [{ key: `rule:${id}`, status: 'suppressed' }] }).map((p) => p.rule));
      expect(got.has(id)).toBe(false);
      expect(got.size).toBe(3);
    }
  });
});

describe('extractForecast', () => {
  it('reads daily and alerts, mapping the server `rain` field to qpf', () => {
    const rows = [{ date: TODAY, daily: [{ date: TODAY, hi: 41, lo: 28, pop: 70, rain: 0.8 }, { date: '2026-12-10', hi: 44, lo: 30, pop: 10, qpf: 0 }], alerts: [alert()] }];
    const { days, alerts } = extractForecast(rows);
    expect(days).toEqual([
      { date: TODAY, hi: 41, lo: 28, pop: 70, qpf: 0.8 },
      { date: '2026-12-10', hi: 44, lo: 30, pop: 10, qpf: 0 },
    ]);
    expect(alerts).toHaveLength(1);
  });

  it('derives hi, lo, pop and qpf from slots when daily is absent', () => {
    const slots = [
      { temp: 30, pop: 10, qpf: 0.1 },
      { temp: 41, pop: 60, qpf: 0.25 },
      { temp: 35, pop: 20, qpf: 0 },
    ];
    expect(extractForecast([{ date: '2026-12-10', slots }]).days).toEqual([{ date: '2026-12-10', hi: 41, lo: 30, pop: 60, qpf: 0.35 }]);
  });

  it('prefers daily over slots and tolerates junk rows', () => {
    const rows = [{ date: TODAY, daily: [{ date: TODAY, hi: 50, lo: 40, pop: 0, qpf: 0 }], slots: [{ temp: 1 }] }, null, { date: 'bad', slots: [{ temp: 1 }] }, { date: '2026-12-11' }] as never;
    expect(extractForecast(rows).days).toEqual([{ date: TODAY, hi: 50, lo: 40, pop: 0, qpf: 0 }]);
    expect(extractForecast(null)).toEqual({ days: [], alerts: [] });
  });

  it('sanitizes alert strings and drops entries without a cap_id', () => {
    const { alerts } = extractForecast([{ date: TODAY, alerts: [{ cap_id: 'u1‮', event: 'Wind\u0000', kind: 'warning', active: true }, { event: 'x' }, 'junk'] }]);
    expect(alerts).toEqual([{ cap_id: 'u1', event: 'Wind', kind: 'warning', active: true }]);
  });

  it('feeds the engine end to end', () => {
    const rows = [{ date: TODAY, daily: week({ '2026-12-12': { pop: 90, qpf: 1 } }), alerts: [alert()] }];
    const { days, alerts } = extractForecast(rows);
    expect(run({ forecast: days, alerts, tasks: [task()] }).map((p) => p.rule)).toEqual(['dry_flip', 'pre_storm']);
  });
});

describe('isQuietHours', () => {
  it('wraps past midnight', () => {
    expect(isQuietHours(23 * 60)).toBe(true);
    expect(isQuietHours(3 * 60)).toBe(true);
    expect(isQuietHours(12 * 60)).toBe(false);
    expect(isQuietHours(7 * 60)).toBe(false);
    expect(isQuietHours(60, '01:00', '02:00')).toBe(true);
  });
});
