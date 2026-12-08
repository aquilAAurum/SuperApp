import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const lib = require('../../pb_hooks/lib/touch-core.js') as {
  TOUCH_LIMIT: number;
  validateTouch: (b: unknown, now: Date) => { ok: true; value: { opId: string; person: string; kind: string; note: string; day: string } } | { ok: false; message: string };
  personPatch: (p: { last_touch?: string; next_touch?: string }, day: string) => Record<string, string>;
  admit: (stamps: number[] | null, now: number) => number[] | null;
};

const now = new Date(2026, 10, 29, 9, 30);
const ok = { opId: 'op_12345678', person: 'abcdefghij12345', kind: 'Call' };

describe('log touch rules (ADR-012 #3)', () => {
  it('accepts a valid touch and defaults the day to the server date', () => {
    expect(lib.validateTouch({ ...ok, note: '  Caught up  ' }, now)).toEqual({ ok: true, value: { ...ok, note: 'Caught up', day: '2026-11-29', source: 'supra-today' } });
    expect(lib.validateTouch({ ...ok, day: '2026-11-28' }, now)).toMatchObject({ ok: true, value: { day: '2026-11-28' } });
  });

  it('accepts only the supra-meeting source (CA-12); anything else is supra-today', () => {
    expect(lib.validateTouch({ ...ok, source: 'supra-meeting' }, now)).toMatchObject({ ok: true, value: { source: 'supra-meeting' } });
    expect(lib.validateTouch({ ...ok, source: 'evil' }, now)).toMatchObject({ ok: true, value: { source: 'supra-today' } });
  });

  it('refuses bad ids, kinds, long notes and days far from today', () => {
    expect(lib.validateTouch({ ...ok, opId: 'x' }, now).ok).toBe(false);
    expect(lib.validateTouch({ ...ok, person: '../users' }, now).ok).toBe(false);
    expect(lib.validateTouch({ ...ok, kind: 'Created' }, now).ok).toBe(false);
    expect(lib.validateTouch({ ...ok, note: 'x'.repeat(2001) }, now).ok).toBe(false);
    expect(lib.validateTouch({ ...ok, day: '2026-11-20' }, now).ok).toBe(false);
    expect(lib.validateTouch({ ...ok, day: '2026-02-30' }, now).ok).toBe(false);
    expect(lib.validateTouch(null, now).ok).toBe(false);
  });

  it('moves last_touch forward only, and clears a next_touch that has passed', () => {
    expect(lib.personPatch({ last_touch: '2026-10-01', next_touch: '2026-11-20' }, '2026-11-29')).toEqual({ last_touch: '2026-11-29', next_touch: '' });
    expect(lib.personPatch({ last_touch: '2026-11-29', next_touch: '2026-12-15' }, '2026-11-28')).toEqual({});
    expect(lib.personPatch({}, '2026-11-29')).toEqual({ last_touch: '2026-11-29' });
  });

  it('rate-limits per hour with a sliding window', () => {
    const t0 = now.getTime();
    let stamps: number[] | null = [];
    for (let i = 0; i < lib.TOUCH_LIMIT; i++) stamps = lib.admit(stamps, t0 + i);
    expect(stamps).toHaveLength(lib.TOUCH_LIMIT);
    expect(lib.admit(stamps, t0 + 1000)).toBeNull();
    expect(lib.admit(stamps, t0 + 3600_000 + 100)).toHaveLength(1);
    expect(lib.admit(stamps, t0 + 3600_000 + 30)).toHaveLength(lib.TOUCH_LIMIT - 30);
  });
});
