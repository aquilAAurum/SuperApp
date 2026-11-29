/**
 * Svelte action for swipe-to-resolve rows (Refresh R2). Rules live in today/swipe.ts. The row keeps
 * its visible checkbox or button, so keyboard, screen-reader and axe paths never need the gesture
 * (I-19). With Reduce motion the row does not move; it only shows the armed state.
 */
import { inEdgeZone, lockAxis, offsetFor, resolves } from '../today/swipe.ts';

export interface SwipeOptions {
  enabled: boolean;
  onResolve: () => void;
  /** Called once when the drag first crosses the threshold (haptic tick). */
  onArm?: () => void;
}

export function swipeResolve(node: HTMLElement, initial: SwipeOptions) {
  let opts = initial;
  let id: number | null = null;
  let x0 = 0;
  let y0 = 0;
  let axis: 'track' | 'scroll' | null = null;
  let armed = false;
  let moved = false;
  const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const reset = () => {
    id = null;
    axis = null;
    armed = false;
    node.style.transform = '';
    node.style.transition = '';
    node.classList.remove('swiping', 'armed');
  };

  const down = (e: PointerEvent) => {
    if (!opts.enabled || id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (inEdgeZone(e.clientX, window.innerWidth)) return;
    id = e.pointerId;
    x0 = e.clientX;
    y0 = e.clientY;
    moved = false;
  };

  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    axis ??= lockAxis(dx, dy);
    if (axis === 'scroll') return reset();
    if (axis !== 'track') return;
    moved = true;
    if (!node.hasPointerCapture(e.pointerId)) node.setPointerCapture(e.pointerId);
    node.classList.add('swiping');
    const w = node.getBoundingClientRect().width;
    if (!reduced()) node.style.transform = `translateX(${offsetFor(dx, w)}px)`;
    const now = resolves(dx, w);
    if (now && !armed) opts.onArm?.();
    armed = now;
    node.classList.toggle('armed', armed);
  };

  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const done = axis === 'track' && resolves(e.clientX - x0, node.getBoundingClientRect().width);
    if (!reduced()) node.style.transition = 'transform 160ms ease-out';
    node.style.transform = '';
    const n = node;
    setTimeout(() => {
      n.style.transition = '';
    }, 180);
    id = null;
    axis = null;
    armed = false;
    node.classList.remove('swiping', 'armed');
    if (done) opts.onResolve();
  };

  // A drag must not also count as a tap on the row's button.
  const click = (e: MouseEvent) => {
    if (moved) {
      e.preventDefault();
      e.stopPropagation();
      moved = false;
    }
  };

  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', reset);
  node.addEventListener('click', click, true);
  return {
    update(next: SwipeOptions) {
      opts = next;
    },
    destroy() {
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', reset);
      node.removeEventListener('click', click, true);
    },
  };
}
