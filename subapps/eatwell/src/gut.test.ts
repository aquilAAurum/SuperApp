import { describe, expect, it } from 'vitest';
import { addDays, parseYmd, type Entry } from './model.ts';
import { GI_DISCLAIMER, GUT_CONTEXT_TAGS, GUT_MED_TAGS, OPEN_METEO_ATTRIBUTION, SYMPTOM_KINDS, SYMPTOM_LABEL, buildClinicianExport, buildEnvSnapshot, csvCell, eatenAt, estimateGutFlags, findSuspects, findWindowedSuspects, isBad, type Symptom } from './gut.ts';
import type { Recipe } from './plan.ts';

describe('gut flags (ported)', () => {
  it('rates gas, FODMAP and flare safety from ingredients', () => {
    expect(estimateGutFlags({ name: 'Black Bean Burger', ingredients: ['Black Beans', 'Onion'] })).toMatchObject({ gasRisk: 'high', fodmap: 'high', flareSafe: false });
    expect(estimateGutFlags({ name: 'Baked White Fish & Rice', ingredients: ['White Fish', 'White Rice', 'Lemon', 'Olive Oil'] })).toMatchObject({ gasRisk: 'low', fodmap: 'low', flareSafe: true });
    expect(estimateGutFlags({ name: 'Toast', ingredients: ['Sourdough Bread'] }).fodmap).toBe('low');
    expect(estimateGutFlags({ name: 'Broccoli, raw' }).flareSafe).toBe(false);
    expect(estimateGutFlags({ name: 'Chicken breast, roasted, skinless' }).flareSafe).toBe(true);
  });
});

describe('symptom ↔ trigger analysis (ported)', () => {
  const recipes: Recipe[] = [{ id: 'mac', name: 'Mac and cheese', ingredients: [{ name: 'pasta' }, { name: 'cheddar cheese' }, { name: 'milk' }] }];

  it('surfaces dairy when bad days follow dairy meals, using recipe ingredients', () => {
    const entries: Entry[] = [];
    const symptoms: Symptom[] = [];
    for (let i = 0; i < 14; i++) {
      const date = addDays('2026-10-01', i);
      const dairy = i % 2 === 0;
      entries.push(dairy ? { id: `e${i}`, date, meal: 'lunch', name: 'Mac and cheese', food_ref: 'r:mac', kcal: 600 } : { id: `e${i}`, date, meal: 'lunch', name: 'Chicken & rice', kcal: 500 });
      // Check-in the next morning.
      const at = new Date(parseYmd(addDays(date, 1)).getTime() + 9 * 3600_000).toISOString();
      symptoms.push({ id: `s${i}`, date: addDays(date, 1), at, overall: dairy ? 7 : 2 });
    }
    const { suspects } = findSuspects(entries, symptoms, recipes);
    const labels = suspects.map((s) => s.label);
    expect(labels).toContain('Dairy');
    expect(labels).toContain('Lactose');
    expect(labels).not.toContain('Chicken & rice');
    expect(suspects.find((s) => s.label === 'Dairy')!.exposedBad).toBeGreaterThanOrEqual(6);
  });

  it('needs at least 5 check-ins and ignores deleted ones', () => {
    expect(findSuspects([], [], []).suspects).toEqual([]);
    const s = Array.from({ length: 6 }, (_, i): Symptom => ({ id: `s${i}`, date: '2026-10-01', at: '2026-10-01T09:00:00Z', overall: 1, deleted: i > 0 }));
    expect(findSuspects([], s, []).checkins).toBe(1);
  });

  it('times meals by when they were logged, else by the meal', () => {
    expect(eatenAt({ date: '2026-10-01', meal: 'dinner', logged_at: '2026-10-01T20:15:00.000Z' })).toBe(Date.parse('2026-10-01T20:15:00.000Z'));
    expect(eatenAt({ date: '2026-10-01', meal: 'dinner' })).toBe(parseYmd('2026-10-01').getTime() + 18.5 * 3600_000);
  });

  it('counts a check-in as bad from the overall score or any severe symptom', () => {
    expect(isBad({ overall: 5 })).toBe(true);
    expect(isBad({ overall: 2, scores: { pain: 6 } })).toBe(true);
    expect(isBad({ overall: 4, scores: { gas: 5 } })).toBe(false);
  });
});

describe('v2 vocabulary', () => {
  it('adds reflux and the context/med chips', () => {
    expect(SYMPTOM_KINDS).toEqual(['pain', 'bloating', 'gas', 'urgency', 'reflux', 'nausea', 'fatigue']);
    expect(SYMPTOM_LABEL.reflux).toBe('Reflux / heartburn');
    expect(GUT_CONTEXT_TAGS).toEqual(['stress', 'after_run', 'caffeine', 'alcohol']);
    expect(GUT_MED_TAGS).toEqual(['nsaid', 'antacid', 'probiotic', 'enzyme']);
    expect(GI_DISCLAIMER).toMatch(/^Not medical advice — consult a healthcare professional/);
    expect(OPEN_METEO_ATTRIBUTION).toBe('Air quality & pollen: Open-Meteo');
  });
});

describe('buildEnvSnapshot', () => {
  it('stamps only values that exist, rounded', () => {
    expect(
      buildEnvSnapshot({
        aq: { us_aqi: 42, pollen_tree: 12.4, pressure_hpa: 1013.25, pressure_delta_24h: -6.04 },
        forecastDay: { hi: 71, humidity: null },
        trainingDay: { sleep_q: 3 },
        meetingHours: 5.5,
        afterRunMin: 120,
      }),
    ).toEqual({ aqi: 42, pollen_tree: 12, pressure_hpa: 1013.3, pressure_delta_24h: -6, temp_f: 71, sleep_q: 3, after_run_min: 120, meeting_hours: 5.5 });
    expect(buildEnvSnapshot({})).toEqual({});
    expect(buildEnvSnapshot({ aq: { us_aqi: Number.NaN }, trainingDay: { sleep_q: null } })).toEqual({});
  });
});

describe('findWindowedSuspects', () => {
  const at = (date: string, hh: number) => `${date}T${String(hh).padStart(2, '0')}:00:00.000Z`;

  it('finds a flagged polyol drink in the fast window only, and stays backward compatible', () => {
    const entries: Entry[] = [];
    const symptoms: Symptom[] = [];
    for (let i = 0; i < 14; i++) {
      const date = addDays('2026-10-01', i);
      const polyol = i % 2 === 0;
      entries.push({ id: `e${i}`, date, meal: 'lunch', name: polyol ? 'Lyte drink' : 'Chicken & rice', kcal: 100, logged_at: at(date, 12), ...(polyol ? { polyol_flag: true } : {}) });
      symptoms.push({ id: `s${i}`, date, at: at(date, 14), overall: polyol ? 7 : 1, scores: polyol ? { reflux: 6 } : undefined });
    }
    const r = findWindowedSuspects(entries, symptoms, []);
    expect(r.checkins).toBe(14);
    const fast = r.windows.fast;
    expect(fast.checkins).toBe(14);
    const sa = fast.suspects.find((s) => s.label === 'Sugar alcohols');
    expect(sa).toMatchObject({ kind: 'trigger', exposed: 7, exposedBad: 7 });
    expect(sa!.lift).toBeGreaterThanOrEqual(1.5);
    expect(fast.suspects.map((s) => s.label)).toContain('Lyte drink');
    expect(fast.suspects.map((s) => s.label)).not.toContain('Chicken & rice');
    expect(r.windows.mid.suspects).toEqual([]);
    expect(r.windows.delayed.suspects.map((s) => s.label)).not.toContain('Sugar alcohols');
    expect([r.windows.fast.fromH, r.windows.mid.fromH, r.windows.delayed.fromH]).toEqual([0.5, 4, 16]);
    expect([r.windows.fast.toH, r.windows.mid.toH, r.windows.delayed.toH]).toEqual([4, 16, 36]);
  });

  it('puts a next-morning pattern in the delayed window', () => {
    const entries: Entry[] = [];
    const symptoms: Symptom[] = [];
    for (let i = 0; i < 12; i++) {
      const date = addDays('2026-10-01', i);
      const dairy = i % 2 === 0;
      entries.push({ id: `e${i}`, date, meal: 'dinner', name: dairy ? 'Cheese plate' : 'Salmon', kcal: 500, logged_at: at(date, 19) });
      const next = addDays(date, 1);
      symptoms.push({ id: `s${i}`, date: next, at: at(next, 14), overall: dairy ? 7 : 1 }); // 19 h later
    }
    const r = findWindowedSuspects(entries, symptoms, []);
    expect(r.windows.delayed.suspects.map((s) => s.label)).toContain('Cheese plate');
    expect(r.windows.fast.suspects).toEqual([]);
  });

  it('detects non-food confounders from env and chips', () => {
    const symptoms: Symptom[] = Array.from({ length: 10 }, (_, i) => {
      const date = addDays('2026-10-01', i);
      const hit = i % 2 === 0;
      return {
        id: `s${i}`,
        date,
        at: at(date, 10),
        overall: hit ? 7 : 1,
        env: hit ? { pressure_delta_24h: -8, pollen_grass: 80, aqi: 120, sleep_q: 1, meeting_hours: 6, after_run_min: 90 } : { pressure_delta_24h: 1 },
        context: hit ? { tags: ['stress'], meds: ['nsaid'] } : undefined,
      };
    });
    const labels = findWindowedSuspects([], symptoms, []).windows.fast.factors.map((f) => f.label);
    for (const l of ['Pollen', 'AQI', 'Pressure drop', 'Run within 6 h', 'Short sleep', 'Heavy meeting day', 'High Stress', 'NSAID/Ibuprofen']) expect(labels).toContain(l);
    const pressure = findWindowedSuspects([], symptoms, []).windows.mid.factors.find((f) => f.label === 'Pressure drop')!;
    expect(pressure).toMatchObject({ kind: 'factor', exposed: 5, exposedBad: 5 });
  });

  it('reports nothing with fewer than 5 check-ins', () => {
    const s: Symptom[] = [{ id: 'a', date: '2026-10-01', at: at('2026-10-01', 9), overall: 9, context: { tags: ['stress'] } }];
    const r = findWindowedSuspects([], s, []);
    expect(r.windows.fast).toMatchObject({ checkins: 1, suspects: [], factors: [] });
  });
});

describe('buildClinicianExport', () => {
  const base = {
    days: 14,
    today: '2026-12-10',
    recipes: [],
    airQuality: [],
    trainingDays: [],
    entries: [
      { id: 'm1', date: '2026-12-09', meal: 'lunch', name: '=HYPERLINK("http://x")', kcal: 300, logged_at: '2026-12-09T12:00:00' },
      { id: 'm2', date: '2026-11-01', meal: 'lunch', name: 'Too old', kcal: 100 },
    ] as Entry[],
    symptoms: [
      { id: 'g1', date: '2026-12-09', at: '2026-12-09T14:30:00', overall: 6, bristol: 5, scores: { reflux: 5 }, notes: '-note, with "quotes"', context: { tags: ['stress'] } },
      { id: 'g2', date: '2026-11-01', at: '2026-11-01T09:00:00', overall: 3 },
    ] as Symptom[],
  };

  it('neutralises formulas in CSV cells', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+cmd')).toBe("'+cmd");
    expect(csvCell('-5')).toBe("'-5");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tx')).toBe("'\tx");
    expect(csvCell('\rx')).toBe(`"'\rx"`);
    expect(csvCell(-6)).toBe('-6');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(undefined)).toBe('');
  });

  it('builds a CSV with a preview limited to the range', () => {
    const r = buildClinicianExport({ ...base, format: 'csv' });
    expect(r.preview).toMatchObject({ from: '2026-11-27', to: '2026-12-10', gutCount: 1, mealCount: 1, bristolCount: 1 });
    expect(r.mime).toBe('text/csv');
    expect(r.filename).toBe('eatwell-gi-summary-2026-11-27_to_2026-12-10.csv');
    expect(r.content).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(r.content).toContain(`"'-note, with ""quotes"""`);
    expect(r.content).not.toContain('Too old');
    expect(r.content.split('\r\n')[0]).toMatch(/^kind,date,time,meal,name,kcal,overall,pain,bloating,gas,urgency,reflux/);
  });

  it('escapes backslashes and pipes in Markdown cells', () => {
    const entries = [{ id: 'm3', date: '2026-12-09', meal: 'lunch', name: 'a\\b|c', kcal: 100, logged_at: '2026-12-09T12:00:00' }] as Entry[];
    const r = buildClinicianExport({ ...base, entries, format: 'markdown' });
    expect(r.content).toContain('a\\\\b\\|c');
  });

  it('builds Markdown with the disclaimer and honours 30 days', () => {
    const r = buildClinicianExport({ ...base, days: 30, format: 'markdown' });
    expect(r.mime).toBe('text/markdown');
    expect(r.filename.endsWith('.md')).toBe(true);
    expect(r.preview.from).toBe('2026-11-11');
    expect(r.preview.sections).toEqual(['Gut events', 'Meals']);
    expect(r.content).toContain(GI_DISCLAIMER);
    expect(r.content).toContain('Reflux / heartburn 5');
    expect(r.content).toContain('Bristol 5');
    expect(buildClinicianExport({ ...base, symptoms: [], entries: [], format: 'markdown' }).preview).toMatchObject({ gutCount: 0, mealCount: 0 });
  });
});
