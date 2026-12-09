// Shared glue between screens: opening the Onset sheet and the EatWell navigation. Kept out of the screens
// so Today, Strength and Cardio share one path.

import { BridgeError } from '@superapp/sdk';
import { h } from './dom.ts';
import { openOnsetSheet } from './onset-sheet.ts';
import { ONSET_KINDS, regionLabel, timingLabel } from './regions.ts';
import { allOnsets, S, saveSettings, settings, sa, ui } from './store.ts';
import type { Onset } from './strength.ts';

export async function captureOnset(context: 'checkin' | 'strength' | 'endurance', extra: { exercise?: string; marker?: number; regionHints?: readonly string[]; initial?: Onset } = {}): Promise<Onset | null> {
  const root = document.getElementById('overlay-root');
  if (!root) return null;
  ui.syncBack();
  const result = await openOnsetSheet(root, {
    context,
    today: S.today,
    recent: allOnsets(),
    view: settings().body_view === 'map' ? 'map' : 'list',
    onViewChange: (v) => void saveSettings({ body_view: v }).catch(() => undefined),
    ...extra,
  });
  ui.syncBack();
  return result;
}

/** Compact, icon + words chip for a saved onset (never colour alone). */
export function onsetChip(o: Onset): HTMLElement {
  const info = ONSET_KINDS.find((k) => k.kind === o.kind)!;
  const parts = [info.label, regionLabel(o.region, o.side), o.timing ? timingLabel(o.timing) : '', o.marker !== undefined ? `${o.exercise ? 'Set' : 'Mile'} ${o.marker}` : '', `${o.severity}/10`].filter(Boolean);
  return h('span', { class: 'chip attention' }, h('span', { 'aria-hidden': 'true' }, info.glyph), parts.join(' · '));
}

/** Navigation only: it never logs food and never sends data. Hidden after the first SCOPE_DENIED / NOT_IMPLEMENTED. */
export async function openEatWell(): Promise<void> {
  try {
    await sa.nav.open('superapp://eatwell/');
  } catch (e) {
    if (e instanceof BridgeError && (e.code === 'SCOPE_DENIED' || e.code === 'NOT_IMPLEMENTED' || e.code === 'NOT_FOUND')) {
      S.noNav = true;
      ui.render();
      return;
    }
    ui.toast('EatWell could not be opened. Try again.');
  }
}

export function eatWellButton(): HTMLElement | null {
  if (S.noNav) return null;
  return h('span', {}, h('button', { type: 'button', 'aria-describedby': 'eatwell-desc', onclick: () => void openEatWell() }, 'Open in EatWell'), h('span', { id: 'eatwell-desc', class: 'sr-only' }, 'Opens EatWell. Stride does not log food.'));
}
