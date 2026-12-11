import { describe, expect, it } from 'vitest';
import { ELECTROLYTE_PRESETS, electrolyteToRecords, hydrationCue } from './electrolytes.ts';

describe('electrolyte presets', () => {
  it('keeps the D03 order and label values', () => {
    expect(ELECTROLYTE_PRESETS.map((d) => d.name)).toEqual(['BodyArmor Flash I.V.', 'BodyArmor', 'BodyArmor Lyte', 'Liquid I.V. / Nuun']);
    expect(ELECTROLYTE_PRESETS[0]).toMatchObject({ oz: 20, ml: 591, kcal: 70, sodium_mg: 530, potassium_mg: 640, polyol_flag: false });
    expect(ELECTROLYTE_PRESETS[3]).toMatchObject({ sodium_mg: 500, potassium_mg: 370 });
  });
  it('flags only BodyArmor Lyte as a polyol with a warning', () => {
    const flagged = ELECTROLYTE_PRESETS.filter((d) => d.polyol_flag);
    expect(flagged.map((d) => d.name)).toEqual(['BodyArmor Lyte']);
    expect(flagged[0]!.warning).toBe('Erythritol / Polyol — FODMAP');
    expect(flagged[0]!.added_sugar_g).toBe(0);
  });
});

describe('electrolyteToRecords', () => {
  const now = '2026-12-10T10:00:00.000Z';
  it('credits full fluid and logs nutrition once', () => {
    const { water, entry } = electrolyteToRecords(ELECTROLYTE_PRESETS[2]!, '2026-12-10', now, 'snack');
    expect(water).toMatchObject({ date: '2026-12-10', ml: 473, logged_at: now, drink_kind: 'BodyArmor Lyte', sodium_mg: 40, polyol_flag: true });
    expect(entry).toMatchObject({ meal: 'snack', name: 'BodyArmor Lyte', kcal: 20, sugar_g: 2, added_sugar_g: 0, sodium_mg: 40, potassium_mg: 700, polyol_flag: true, fluid_ml: 473, logged_at: now });
    expect(water.id).toMatch(/^[a-z0-9]{15}$/);
    expect(entry.id).not.toBe(water.id);
  });
});

describe('hydrationCue', () => {
  it('cues on long runs and warm days only', () => {
    expect(hydrationCue({ run_minutes: 75 }, 60)).toBe('Long run today — a sodium-forward electrolyte may help');
    expect(hydrationCue({ run_minutes: 20 }, 80)).toMatch(/^Warm day/);
    expect(hydrationCue({ run_minutes: 20 }, 70)).toBeNull();
    expect(hydrationCue(null, null)).toBeNull();
    expect(hydrationCue({ run_minutes: 60 }, 50)).not.toBeNull();
  });
});
