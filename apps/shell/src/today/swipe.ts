/**
 * Swipe-to-resolve (Refresh R2, spec §6.2, I-19): pure gesture rules, so they are unit-tested. A
 * right swipe past the threshold resolves the row; a mostly vertical drag is a scroll and is left
 * alone; drags that start in the 24 px edge zones belong to Android's back gesture.
 */
export const EDGE_DEAD_ZONE = 24;
export const AXIS_LOCK = 10;

export const threshold = (width: number) => Math.min(120, Math.max(72, width * 0.3));

/** null while undecided, then 'track' (horizontal) or 'scroll' (vertical) for the rest of the gesture. */
export function lockAxis(dx: number, dy: number): 'track' | 'scroll' | null {
  if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return null;
  return Math.abs(dx) > Math.abs(dy) * 1.5 ? 'track' : 'scroll';
}

export const inEdgeZone = (x: number, viewportWidth: number) => x < EDGE_DEAD_ZONE || x > viewportWidth - EDGE_DEAD_ZONE;

/** How far the row follows the finger: right only, with resistance past the threshold. */
export function offsetFor(dx: number, width: number): number {
  if (dx <= 0) return 0;
  const t = threshold(width);
  return dx <= t ? dx : t + (dx - t) * 0.35;
}

export const resolves = (dx: number, width: number) => dx >= threshold(width);
