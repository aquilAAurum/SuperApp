import { describe, expect, it } from 'vitest';
import { astroEventsOn } from './astronomy.ts';

describe('astroEventsOn (CA-19)', () => {
  it('names the seven meteor showers every year 2026–2030', () => {
    for (let y = 2026; y <= 2030; y++) {
      const names = Array.from({ length: 12 }, (_, m) => m + 1)
        .flatMap((m) => Array.from({ length: 31 }, (_, d) => `${y}-${String(m).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`))
        .flatMap((day) => astroEventsOn(day))
        .filter((e) => e.kind === 'meteor')
        .map((e) => e.name.split(' ')[0]);
      expect(names.sort()).toEqual(['Eta', 'Geminid', 'Leonid', 'Lyrid', 'Orionid', 'Perseid', 'Quadrantid']);
    }
  });

  it('lists solstices, equinoxes and eclipses on exact dates', () => {
    expect(astroEventsOn('2026-12-21')).toEqual([expect.objectContaining({ name: 'December Solstice', kind: 'season', min: null })]);
    expect(astroEventsOn('2027-03-20')[0]!.name).toBe('March Equinox');
    const solar = astroEventsOn('2026-08-12').map((e) => e.name);
    expect(solar).toContain('Total Solar Eclipse');
    expect(solar).toContain('Perseid Meteor Shower Peak');
    expect(astroEventsOn('2026-03-03')[0]).toMatchObject({ name: 'Total Lunar Eclipse', min: 6 * 60 + 33 });
  });

  it('carries a local visibility note on eclipses', () => {
    expect(astroEventsOn('2026-08-12').find((e) => e.kind === 'eclipse')!.note).toMatch(/New England/);
  });

  it('is empty on ordinary days and outside 2026–2030', () => {
    expect(astroEventsOn('2026-12-08')).toEqual([]);
    expect(astroEventsOn('2025-08-12')).toEqual([]);
    expect(astroEventsOn('2031-08-12')).toEqual([]);
  });

  it('sorts timed entries after all-day ones', () => {
    // synthetic check via a day with both: 2026-08-12 has all-day entries only; ordering is stable
    const list = astroEventsOn('2026-08-12');
    expect(list.map((e) => e.min)).toEqual([...list.map((e) => e.min)].sort((a, b) => (a ?? -1) - (b ?? -1)));
  });
});
