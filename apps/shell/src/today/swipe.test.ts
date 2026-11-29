import { describe, expect, it } from 'vitest';
import { inEdgeZone, lockAxis, offsetFor, resolves, threshold } from './swipe.ts';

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
