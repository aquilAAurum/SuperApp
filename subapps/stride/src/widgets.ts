// Small shared view pieces. Every cue is icon + word (+ stripe), never colour alone (D03 §C.5).

import { CLINICIAN_DISCLAIMER, NOT_DIAGNOSE } from './acwr.ts';
import { h } from './dom.ts';
import type { GoalImpact, World } from './impact.ts';

export const WORLD_GLYPH: Record<World, string> = { strength: '🏋', endurance: '👟' };
export const WORLD_WORD: Record<World, string> = { strength: 'Strength', endurance: 'Endurance' };

export const worldMarker = (world: World): HTMLElement => h('span', { class: `world ${world}` }, h('span', { 'aria-hidden': 'true' }, WORLD_GLYPH[world]), WORLD_WORD[world]);

export const chip = (text: string, glyph = ''): HTMLElement => h('span', { class: 'chip' }, glyph ? h('span', { 'aria-hidden': 'true' }, glyph) : null, text);

/** The mandatory clinician note: exact wording, no close button, never auto-dismissed (D18 §2). */
export const disclaimerNote = (): HTMLElement =>
  h(
    'div',
    { class: 'note', role: 'note' },
    h('div', { class: 'wrap' }, h('span', { class: 'ring', 'aria-hidden': 'true' }, 'i'), h('strong', {}, CLINICIAN_DISCLAIMER)),
    h('p', { class: 'small' }, NOT_DIAGNOSE),
  );

/** Calm impact read-out: a mini table when both deltas exist, else one sentence. Never red. */
export function impactBlock(label: string, impact: GoalImpact): HTMLElement {
  const body = impact.rows
    ? h(
        'div',
        {},
        h('p', { class: 'small' }, `${label}: Estimate`),
        h('table', {}, h('tbody', {}, ...impact.rows.map((r) => h('tr', {}, h('th', { scope: 'row' }, r.label), h('td', {}, r.value))))),
      )
    : h('p', { class: 'small' }, `${label}: ${impact.text}`);
  return h('div', { class: 'impact' }, h('span', { 'aria-hidden': 'true' }, 'ⓘ'), body);
}

export const skeleton = (n = 3): HTMLElement[] => Array.from({ length: n }, () => h('div', { class: 'skeleton' }));

export const sectionCard = (cls: string, ...kids: (Node | string | null | false)[]): HTMLElement => h('section', { class: `card ${cls}`.trim() }, ...kids);

/** Bars scaled to the largest value; a hidden table is the text equivalent (D03 §B.3). */
export function barChart(values: readonly number[], label: string, caption: string, rowLabels: readonly string[], highlightFrom = Infinity): HTMLElement {
  const max = Math.max(1, ...values);
  const bars = values.map((v, i) => {
    const b = h('span', { class: i >= highlightFrom ? 'acute' : '' });
    b.style.height = `${Math.max(3, Math.round((v / max) * 100))}%`;
    return b;
  });
  const table = h(
    'table',
    { class: 'sr-only' },
    h('caption', {}, caption),
    h('tbody', {}, ...values.map((v, i) => h('tr', {}, h('th', { scope: 'row' }, rowLabels[i] ?? String(i + 1)), h('td', {}, String(Math.round(v * 10) / 10))))),
  );
  return h('div', { class: 'stack' }, h('div', { class: 'chart', role: 'img', 'aria-label': label }, ...bars), table);
}

export function progress(valueNow: number, valueText: string, label: string): HTMLElement {
  const fill = h('span');
  fill.style.width = `${Math.min(100, Math.max(0, valueNow))}%`;
  return h('div', { class: 'bar', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(valueNow), 'aria-valuetext': valueText }, fill);
}

export const errorText = (id: string, msg: string): HTMLElement | null => (msg ? h('p', { id, class: 'err', role: 'alert' }, h('span', { 'aria-hidden': 'true' }, '⚠ '), msg) : null);
