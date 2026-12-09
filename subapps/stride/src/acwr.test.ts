import { describe, expect, it } from 'vitest';
import {
  acwr,
  addDays,
  BOSTON_2028,
  buildPlan,
  capWeeklyBuild,
  CLINICIAN_DISCLAIMER,
  daysBetween,
  horizon,
  needsDisclaimer,
  phaseFor,
  proposeFromOnsets,
  readinessStatus,
  validateTargetEvent,
  weekStartOf,
  type DatedOnset,
} from './acwr.ts';

const run = (date: string, load: number) => ({ start: `${date}T07:00:00Z`, load });
const series = (from: string, n: number, load: number) => Array.from({ length: n }, (_, i) => run(addDays(from, i), load));

describe('dates', () => {
  it('computes week start (Monday) and day gaps', () => {
    expect(weekStartOf('2026-12-09')).toBe('2026-12-07');
    expect(weekStartOf('2026-12-13')).toBe('2026-12-07');
    expect(daysBetween('2026-12-07', '2026-12-09')).toBe(2);
  });
});

describe('fixed 28-day coupled ACWR', () => {
  it('shows Building baseline and no ratio under 21 days of history', () => {
    const r = acwr(series('2026-12-01', 10, 50), '2026-12-10');
    expect(r.status).toBe('building');
    expect(r.label).toBe('Building baseline');
    expect(r.ratio).toBeNull();
    expect(r.band).toBeNull();
    expect(r.note).toBe('Needs 21 days of logging. 10 days so far.');
  });

  it('is steady at 1.0 with level load over 28 days', () => {
    const r = acwr(series('2026-12-01', 28, 50), '2026-12-28');
    expect(r.status).toBe('ready');
    expect(r.ratio).toBe(1);
    expect(r.label).toBe('Steady');
    expect(r.series).toHaveLength(28);
  });

  it('flags High above 1.5 (amber, never red) with the coupled window', () => {
    const acts = [...series('2026-12-01', 21, 20), ...series('2026-12-22', 7, 100)];
    const r = acwr(acts, '2026-12-28');
    expect(r.ratio).toBe(2.5);
    expect(r.band).toBe('high');
    expect(r.label).toBe('High');
    expect(r.note).toContain('above');
  });

  it('falls back to duration x default RPE when no load is stored', () => {
    const r = acwr([{ start: '2026-12-10T07:00:00Z', duration_s: 3600 }], '2026-12-10');
    expect(r.series[27]).toBe(300);
  });
});

describe('Boston Marathon 2028 horizon', () => {
  it('defaults to 2028-04-17 and the base phase', () => {
    expect(BOSTON_2028.event_date).toBe('2028-04-17');
    const h = horizon('2026-12-09');
    expect(h.eventName).toBe('Boston Marathon 2028');
    expect(h.eventDate).toBe('2028-04-17');
    expect(h.weekN).toBe(1);
    expect(h.totalWeeks).toBe(71);
    expect(h.daysToEvent).toBe(495);
    expect(h.phase).toBe('Aerobic Base & Durability');
    expect(h.valueText).toMatch(/^Week 1 of 71, \d+ percent$/);
  });

  it('maps weeks remaining to phases', () => {
    expect(phaseFor(2)).toBe('Taper');
    expect(phaseFor(6)).toBe('Peak');
    expect(phaseFor(20)).toBe('Marathon Build');
    expect(phaseFor(40)).toBe('Stepping-Stone Milestones');
    expect(phaseFor(60)).toBe('Aerobic Base & Durability');
  });

  it('honours an edited target event and ignores a bad date', () => {
    expect(horizon('2026-12-09', { event_name: 'Berlin', event_date: '2027-09-26' }).eventName).toBe('Berlin');
    expect(horizon('2026-12-09', { event_date: 'nope' }).eventDate).toBe('2028-04-17');
  });

  it('validates the 1-tap event editor', () => {
    expect(validateTargetEvent('Boston Marathon 2028', '2028-04-17', '2026-12-09')).toEqual({ ok: true, event_name: 'Boston Marathon 2028', event_date: '2028-04-17' });
    expect(validateTargetEvent('', '2028-04-17', '2026-12-09').ok).toBe(false);
    expect(validateTargetEvent('X', '2028-13-45', '2026-12-09').ok).toBe(false);
    expect(validateTargetEvent('X', '2026-12-01', '2026-12-09').ok).toBe(false);
    const stripped = validateTargetEvent('<b>Race</b>', '2028-04-17', '2026-12-09');
    expect(stripped.ok && stripped.event_name).toBe('bRace/b');
  });
});

describe('base-building guardrails', () => {
  it('caps the weekly build at 10 percent and deloads every 4th week', () => {
    const plan = buildPlan(20, 12);
    for (const w of plan) {
      if (w.deload) expect(w.changePct).toBe(-25);
      else {
        expect(w.changePct).toBeGreaterThanOrEqual(0);
        expect(w.changePct).toBeLessThanOrEqual(10);
      }
    }
    expect(plan.filter((w) => w.deload).map((w) => w.week)).toEqual([4, 8, 12]);
  });

  it('supports a 3-week deload cycle and clamps growth into 5-10 percent', () => {
    expect(buildPlan(20, 6, { deloadEvery: 3 }).filter((w) => w.deload).map((w) => w.week)).toEqual([3, 6]);
    expect(buildPlan(100, 1, { growth: 0.5 })[0]!.miles).toBe(110);
    expect(capWeeklyBuild(20, 30)).toBe(22);
  });
});

const onset = (o: Partial<DatedOnset> & { region: string; date: string }): DatedOnset => ({ kind: 'soreness', severity: 2, ...o });

describe('onset proposal engine', () => {
  const today = '2026-12-09';

  it('mild soreness keeps the session with a warm-up cue', () => {
    const p = proposeFromOnsets([onset({ region: 'calf', date: today, severity: 2 })], { today });
    expect(p.map((x) => x.kind)).toEqual(['warmup']);
    expect(readinessStatus(p)).toBe('Good to go');
  });

  it('moderate soreness proposes an indoor swap for endurance and a flip for strength', () => {
    const o = [onset({ region: 'quad', date: today, severity: 5 })];
    expect(proposeFromOnsets(o, { today, world: 'endurance' })[0]!.kind).toBe('swap-indoor');
    expect(proposeFromOnsets(o, { today, world: 'strength' })[0]!.kind).toBe('flip');
    expect(readinessStatus(proposeFromOnsets(o, { today }))).toBe('Take it easy');
  });

  it('ACWR above 1.5 proposes an easier day', () => {
    expect(proposeFromOnsets([], { today, acwr: 1.6 })[0]!.kind).toBe('swap-indoor');
    expect(proposeFromOnsets([], { today, acwr: 1.2 })).toEqual([]);
  });

  it('recurring onset in the same region (2+ in 14 days) proposes a deload and prehab', () => {
    const p = proposeFromOnsets(
      [
        onset({ region: 'Achilles', side: 'right', kind: 'discomfort', date: '2026-12-01', severity: 3, marker: 5 }),
        onset({ region: 'achilles', side: 'right', kind: 'discomfort', date: '2026-12-07', severity: 3, marker: 5 }),
      ],
      { today },
    );
    const d = p.find((x) => x.kind === 'deload-prehab')!;
    expect(d.body).toContain('2 times in the last 14 days');
    expect(d.body).toContain('around Mile 5');
    expect(d.body).toContain('25%');
    expect(d.disclaimer).toBeUndefined();
  });

  it('does not count onsets older than 14 days', () => {
    const p = proposeFromOnsets([onset({ region: 'knee', date: '2026-11-01' }), onset({ region: 'knee', date: '2026-12-08', severity: 2 })], { today });
    expect(p.some((x) => x.kind === 'deload-prehab')).toBe(false);
  });

  it('soreness of 4+ on 3 recent days proposes an unscheduled deload', () => {
    const p = proposeFromOnsets([onset({ region: 'hamstring', date: '2026-12-05', severity: 4 }), onset({ region: 'hamstring', date: '2026-12-07', severity: 5 }), onset({ region: 'hamstring', date: today, severity: 4 })], { today });
    expect(p.some((x) => x.kind === 'deload-prehab' && x.id === 'deload-prehab:hamstring')).toBe(true);
  });

  it('Pain 7+, Sharp or Joint propose a modification carrying the clinician disclaimer (T-106)', () => {
    for (const extra of [{ kind: 'pain' as const, severity: 7 }, { severity: 3, sharp: true }, { severity: 2, joint: true }]) {
      const p = proposeFromOnsets([onset({ region: 'knee', date: today, ...extra })], { today });
      const m = p.find((x) => x.kind === 'modify')!;
      expect(m.disclaimer).toBe('If pain is sharp or lasts more than a few days, check with a clinician.');
      expect(m.disclaimer).toBe(CLINICIAN_DISCLAIMER);
      expect(m.body).toContain('Stride does not diagnose');
      expect(readinessStatus(p)).toBe('Consider modifying');
    }
  });

  it('modification outranks other proposals and only pain signals carry the disclaimer', () => {
    const p = proposeFromOnsets([onset({ region: 'knee', date: today, kind: 'pain', severity: 8 }), onset({ region: 'calf', date: today, severity: 5 })], { today });
    expect(p[0]!.kind).toBe('modify');
    expect(p.filter((x) => x.disclaimer).map((x) => x.kind)).toEqual(['modify']);
  });

  it('needsDisclaimer mirrors the rule exactly', () => {
    expect(needsDisclaimer({ kind: 'pain', severity: 6 })).toBe(false);
    expect(needsDisclaimer({ kind: 'pain', severity: 7 })).toBe(true);
    expect(needsDisclaimer({ kind: 'discomfort', severity: 1, sharp: true })).toBe(true);
    expect(needsDisclaimer({ kind: 'soreness', severity: 1, joint: true })).toBe(true);
  });

  it('proposal wording never uses guilt language', () => {
    const p = proposeFromOnsets([onset({ region: 'knee', date: today, kind: 'pain', severity: 9 })], { today, acwr: 1.9 });
    for (const x of p) expect(`${x.title} ${x.body}`).not.toMatch(/missed|overdue|behind|failed/i);
  });
});
