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

/**
 * Swipeable days on Today (P2-3 S2b #4, D03 §C.4): pure rules for the `daySwipe` action. Nothing here
 * writes data; every swipe has a button or key equivalent (week-strip days, Today, Left/Right).
 */
export const DAY_LOCK_PX = 12;
export const DAY_COMMIT_PX = 64;
export const DAY_FLICK_MIN_PX = 32;
export const DAY_FLICK_VELOCITY = 0.5; // px per ms

/** Gestures that start inside any of these belong to something else (item swipe, strip scroll, forms, sheets). */
export const DAY_SWIPE_IGNORE = '.strip, .swipeable, .week, input, select, textarea, [role="dialog"], [aria-modal="true"]';

/**
 * Decides once, after 12 px of movement: `horizontal` only when |dx| > 2 × |dy|, otherwise `vertical`
 * (which never day-swipes for the rest of the gesture). null while undecided.
 */
export function lockDayAxis(dx: number, dy: number): 'horizontal' | 'vertical' | null {
  if (Math.hypot(dx, dy) < DAY_LOCK_PX) return null;
  return Math.abs(dx) > 2 * Math.abs(dy) ? 'horizontal' : 'vertical';
}

/** Left swipe → next day (+1), right swipe → previous day (−1), 0 = cancel. */
export function dayStep(dx: number, elapsedMs: number): -1 | 0 | 1 {
  const d = Math.abs(dx);
  const fast = elapsedMs > 0 && d / elapsedMs >= DAY_FLICK_VELOCITY && d >= DAY_FLICK_MIN_PX;
  if (d < DAY_COMMIT_PX && !fast) return 0;
  return dx < 0 ? 1 : -1;
}

/** True when a gesture that started on `target` must be left alone. */
export const ignoresDaySwipe = (target: { closest(selector: string): unknown } | null) => !target || target.closest(DAY_SWIPE_IGNORE) !== null;

/** How far the row follows the finger: right only, with resistance past the threshold. */
export function offsetFor(dx: number, width: number): number {
  if (dx <= 0) return 0;
  const t = threshold(width);
  return dx <= t ? dx : t + (dx - t) * 0.35;
}

export const resolves = (dx: number, width: number) => dx >= threshold(width);
