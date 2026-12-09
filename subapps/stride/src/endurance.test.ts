import { describe, expect, it } from 'vitest';
import {
  BOSTON_EVENT,
  MARATHON_M,
  METERS_PER_MILE,
  QUICK_LOG_TEMPLATES,
  assessCadence,
  bestVdot,
  decoupling,
  decouplingFromSamples,
  detectCadenceDrop,
  formatDuration,
  formatPace,
  marathonOutlook,
  quickLogDraft,
  raceTimeFromVdot,
  runFormCue,
  shoeAlerts,
  shoeMiles,
  shoeWear,
  vdotFromRace,
  vo2maxFromHr,
  weeklySplit,
  zoneOfHr,
} from './endurance.ts';

describe('quick-log templates and run form cues', () => {
  it('ships the seven 2-tap templates with a one-line cue each', () => {
    expect(QUICK_LOG_TEMPLATES.map((t) => t.label)).toEqual(['Easy Run', 'Long Run', 'Tempo / Threshold', 'Intervals', 'Peloton PZ Ride', 'Peloton Recovery Ride', 'Core & Mobility']);
    for (const t of QUICK_LOG_TEMPLATES) expect(t.cue, t.id).toMatch(/^[^\n]{15,120}$/);
    expect(runFormCue('easy')).toBe('Conversational pace, tall posture, quick light steps.');
    expect(runFormCue('long')).toBe('Practice fueling every 35-40 min, relax shoulders late.');
  });

  it('tap 1 prefills sport, zone and the last-used distance, duration and shoe for that template', () => {
    const history = [
      { sport: 'run', start: '2026-12-01T07:00:00Z', distance_m: 5000, duration_s: 1800, shoe_id: 'old', template: 'easy' as const },
      { sport: 'run', start: '2026-12-05T07:00:00Z', distance_m: 8000, duration_s: 2900, shoe_id: 'new', template: 'easy' as const },
      { sport: 'run', start: '2026-12-06T07:00:00Z', distance_m: 20000, duration_s: 7200, shoe_id: 'long', template: 'long' as const },
    ];
    expect(quickLogDraft('easy', history)).toMatchObject({ sport: 'run', category: 'cardio', zone: 2, distance_m: 8000, duration_s: 2900, shoe_id: 'new' });
    expect(quickLogDraft('peloton-pz', history)).toMatchObject({ sport: 'bike', indoor: true, shoe_id: null, distance_m: null });
    expect(quickLogDraft('core-mobility')).toMatchObject({ category: 'mobility', zone: null });
  });
});

describe('cadence', () => {
  it('classifies against the 170-185 spm guidance', () => {
    expect(assessCadence(172).status).toBe('in-range');
    expect(assessCadence(170).status).toBe('in-range');
    expect(assessCadence(185).status).toBe('in-range');
    expect(assessCadence(162)).toMatchObject({ status: 'below' });
    expect(assessCadence(190).status).toBe('above');
    expect(assessCadence(null).status).toBe('unknown');
    expect(assessCadence(12).status).toBe('unknown');
  });

  it('notes a late-run drop of 4 spm or more over the last 3 miles', () => {
    const d = detectCadenceDrop([176, 176, 177, 176, 175, 170, 170, 170]);
    expect(d).toMatchObject({ detected: true, drop_spm: 6, note: 'Cadence eased about 6 spm in the last 3 mi.' });
    expect(detectCadenceDrop([176, 176, 177, 176, 175, 175, 174, 175]).detected).toBe(false);
    expect(detectCadenceDrop([170, 160]).detected).toBe(false);
  });
});

describe('VDOT and the Boston Marathon 2028 outlook', () => {
  it('matches published Daniels values', () => {
    // 5K in 20:00 is VDOT ~49.8; 50 predicts a marathon near 3:10:49.
    expect(vdotFromRace(5000, 1200)).toBeCloseTo(49.8, 0);
    const marathon = raceTimeFromVdot(50, MARATHON_M)!;
    expect(marathon).toBeGreaterThan(3 * 3600 + 9 * 60);
    expect(marathon).toBeLessThan(3 * 3600 + 12 * 60);
  });

  it('rejects efforts that are too short or implausible', () => {
    expect(vdotFromRace(500, 120)).toBeNull();
    expect(vdotFromRace(5000, 60)).toBeNull();
    expect(vdotFromRace(Number.NaN, 1200)).toBeNull();
    expect(raceTimeFromVdot(5, MARATHON_M)).toBeNull();
  });

  it('is monotone: faster races give a higher VDOT, and the model round-trips', () => {
    expect(vdotFromRace(10000, 2400)!).toBeGreaterThan(vdotFromRace(10000, 2700)!);
    const t = raceTimeFromVdot(45, 10000)!;
    expect(vdotFromRace(10000, t)!).toBeCloseTo(45, 0);
  });

  it('gives the marathon-pace equivalent and the gap to the Boston target', () => {
    const o = marathonOutlook(50, 3 * 3600)!;
    expect(o.event).toBe(BOSTON_EVENT);
    expect(o.predicted_pace_s_per_mi).toBeGreaterThan(o.target_pace_s_per_mi!);
    expect(o.gap_s_per_mi).toBe(o.predicted_pace_s_per_mi - o.target_pace_s_per_mi!);
    expect(o.gap_s_per_mi!).toBeGreaterThan(0);
    expect(o.summary).toContain('Gap to Boston Marathon 2028 target pace');
    expect(o.summary).toContain('(estimate)');
    expect(o.required_vdot!).toBeGreaterThan(50);
    const ahead = marathonOutlook(50, 3 * 3600 + 30 * 60)!;
    expect(ahead.gap_s_per_mi!).toBeLessThan(0);
    expect(ahead.summary).toContain('At or ahead of');
    expect(marathonOutlook(50)!.gap_s_per_mi).toBeNull();
    expect(marathonOutlook(null)).toBeNull();
  });

  it('formats pace and duration, and picks the best VDOT from logged efforts', () => {
    expect(formatPace(7 * 60 + 9.6)).toBe('7:10');
    expect(formatDuration(3 * 3600 + 5 * 60 + 9)).toBe('3:05:09');
    expect(bestVdot([{ distance_m: 5000, duration_s: 1500 }, { vdot_est: 47.5 }, { distance_m: 400, duration_s: 90 }])).toBeCloseTo(47.5, 1);
    expect(bestVdot([])).toBeNull();
    expect(vo2maxFromHr(190, 50)).toBe(58.1);
    expect(vo2maxFromHr(190, 5)).toBeNull();
    expect(Math.round(METERS_PER_MILE)).toBe(1609);
  });
});

describe('aerobic efficiency (Pa:Hr decoupling)', () => {
  const half = (pace: number, hr: number) => ({ distance_m: 3600 / pace * 1000, duration_s: 3600, hr_avg: hr });
  it('reads under 5% as a strong aerobic base', () => {
    const d = decoupling({ distance_m: 9000, duration_s: 3600, hr_avg: 140 }, { distance_m: 8950, duration_s: 3600, hr_avg: 144 })!;
    expect(d.reading).toBe('strong');
    expect(d.pct).toBeLessThan(5);
  });
  it('reads 5% and over as still building', () => {
    const d = decoupling({ distance_m: 9000, duration_s: 3600, hr_avg: 140 }, { distance_m: 8600, duration_s: 3600, hr_avg: 150 })!;
    expect(d.reading).toBe('building');
    expect(d.pct).toBeGreaterThanOrEqual(5);
    expect(d.note).toContain('second half');
    expect(half(6, 140).distance_m).toBeGreaterThan(0);
  });
  it('needs a run of 60 minutes or more and valid heart rate', () => {
    expect(decoupling({ distance_m: 3000, duration_s: 1200, hr_avg: 140 }, { distance_m: 3000, duration_s: 1200, hr_avg: 145 })).toBeNull();
    expect(decoupling({ distance_m: 9000, duration_s: 3600, hr_avg: 0 }, { distance_m: 9000, duration_s: 3600, hr_avg: 140 })).toBeNull();
  });
  it('splits samples into equal-time halves', () => {
    const samples = Array.from({ length: 80 }, (_, i) => (i < 40 ? { dt_s: 60, dist_m: 160, hr: 140 } : { dt_s: 60, dist_m: 160, hr: 147 }));
    const d = decouplingFromSamples(samples)!;
    expect(d.pct).toBe(4.8);
    expect(decouplingFromSamples(samples.slice(0, 20))).toBeNull();
  });
});

describe('weekly 80/20 split', () => {
  const run = (start: string, zones: number[]) => ({ start, hr_zones: zones });
  it('sums Z1-Z2 against Z3-Z5 over the 7-day window only', () => {
    const w = weeklySplit(
      [run('2026-12-07T07:00:00Z', [1800, 1200, 300, 0, 0]), run('2026-12-10T07:00:00Z', [600, 1800, 600, 300, 300]), run('2026-12-14T07:00:00Z', [0, 0, 0, 0, 9999]), run('2026-12-06T07:00:00Z', [0, 0, 0, 0, 9999])],
      '2026-12-07',
    )!;
    expect(w.zones_s).toEqual([2400, 3000, 900, 300, 300]);
    expect(w.easy_pct).toBe(78);
    expect(w.hard_pct).toBe(22);
    expect(w.headline).toBe('78% easy / 22% hard');
    expect(w.note).toBe('');
  });
  it('adds a calm suggestion when hard exceeds 25% and returns null with no zone data', () => {
    const w = weeklySplit([run('2026-12-08T07:00:00Z', [600, 600, 900, 600, 300])], '2026-12-07')!;
    expect(w.hard_pct).toBeGreaterThan(25);
    expect(w.note).toBe('A bit more easy running would protect your base. (Suggestion)');
    expect(weeklySplit([{ start: '2026-12-08T07:00:00Z' }], '2026-12-07')).toBeNull();
    expect(weeklySplit([], '2026-12-07')).toBeNull();
  });
  it('maps heart rate to zones by percent of max', () => {
    expect([100, 120, 140, 160, 180].map((hr) => zoneOfHr(hr, 190))).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('shoe mileage', () => {
  const acts = (miles: number, shoe = 'a') => [{ shoe_id: shoe, distance_m: miles * METERS_PER_MILE }];
  const shoe = { id: 'a', name: 'Daily trainer', miles: 100 };
  it('adds logged runs to the starting miles for that pair only', () => {
    expect(shoeMiles(shoe, [...acts(50), ...acts(30, 'b')])).toBe(150);
  });
  it('is ok under 350 mi, approaching from 350, replace at 450 (or the owner limit)', () => {
    expect(shoeWear(shoe, acts(240)).status).toBe('ok');
    expect(shoeWear(shoe, acts(250))).toMatchObject({ status: 'approaching', miles: 350, note: 'Approaching typical wear. Consider rotating a new pair.' });
    expect(shoeWear(shoe, acts(349)).status).toBe('approaching'); // 449 mi
    expect(shoeWear(shoe, acts(350)).status).toBe('replace'); // 450 mi
    expect(shoeWear({ ...shoe, maxMiles: 500 }, acts(350)).status).toBe('approaching');
    expect(shoeWear({ ...shoe, maxMiles: 300 }, acts(200)).status).toBe('replace');
  });
  it('skips retired pairs', () => {
    expect(shoeAlerts([shoe, { id: 'r', name: 'Old', miles: 500, retired: true }], [])).toHaveLength(1);
  });
});
