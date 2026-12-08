import { describe, expect, it } from 'vitest';
import { dayStep, ignoresDaySwipe, inEdgeZone, lockAxis, lockDayAxis, offsetFor, resolves, threshold } from './swipe.ts';

// P23-U4 (D03 §C.4): swipeable days.
describe('day swipe rules', () => {
  it('waits for 12 px of movement, then locks to horizontal only when |dx| > 2 × |dy|', () => {
    expect(lockDayAxis(8, 2)).toBeNull();
    expect(lockDayAxis(13, 5)).toBe('horizontal');
    expect(lockDayAxis(-30, 14)).toBe('horizontal');
    expect(lockDayAxis(30, 15)).toBe('vertical'); // exactly 2×: not "greater than"
    expect(lockDayAxis(2, -40)).toBe('vertical');
  });

  it('commits at 64 px, or on a flick of ≥ 0.5 px/ms that travelled ≥ 32 px; left is next, right is previous', () => {
    expect(dayStep(-64, 600)).toBe(1);
    expect(dayStep(64, 600)).toBe(-1);
    expect(dayStep(-63, 600)).toBe(0);
    expect(dayStep(-40, 60)).toBe(1); // 0.67 px/ms
    expect(dayStep(40, 60)).toBe(-1);
    expect(dayStep(-31, 20)).toBe(0); // fast but too short
    expect(dayStep(-40, 100)).toBe(0); // 0.4 px/ms
  });

  it('ignores gestures that start in a strip, a swipeable row, the week nav, a form field or a sheet', () => {
    const inside = (selector: string) => ({ closest: (s: string) => (s.split(',').map((x) => x.trim()).includes(selector) ? {} : null) });
    for (const sel of ['.strip', '.swipeable', '.week', 'input', 'select', 'textarea', '[role="dialog"]']) expect(ignoresDaySwipe(inside(sel)), sel).toBe(true);
    expect(ignoresDaySwipe({ closest: () => null })).toBe(false);
    expect(ignoresDaySwipe(null)).toBe(true);
  });
});

describe('swipe-to-resolve rules (spec §6.2, I-19)', () => {
  it('scales the threshold with the row but keeps it reachable', () => {
    expect(threshold(360)).toBe(108);
    expect(threshold(120)).toBe(72);
    expect(threshold(1000)).toBe(120);
  });

  it('locks to horizontal only when clearly sideways', () => {
    expect(lockAxis(4, 3)).toBeNull();
    expect(lockAxis(30, 5)).toBe('track');
    expect(lockAxis(20, 18)).toBe('scroll');
    expect(lockAxis(2, 40)).toBe('scroll');
  });

  it('leaves the system back-gesture edges alone', () => {
    expect(inEdgeZone(10, 400)).toBe(true);
    expect(inEdgeZone(390, 400)).toBe(true);
    expect(inEdgeZone(200, 400)).toBe(false);
  });

  it('follows right swipes only, with resistance past the threshold, and resolves at it', () => {
    expect(offsetFor(-50, 360)).toBe(0);
    expect(offsetFor(50, 360)).toBe(50);
    expect(offsetFor(208, 360)).toBeCloseTo(108 + 35);
    expect(resolves(107, 360)).toBe(false);
    expect(resolves(108, 360)).toBe(true);
  });
});
