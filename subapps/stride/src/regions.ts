// Onset vocabulary and the body-region model shared by the Body Map and the keyboard / screen-reader list
// picker (SA-2026-012 §3.3, D03 §A.5-A.6). Pure data plus small helpers; no DOM.

import type { OnsetKind } from './strength.ts';

export interface KindInfo {
  kind: OnsetKind;
  label: string;
  /** Distinct glyph per state, so the state never rests on colour. */
  glyph: string;
  definition: string;
}

export const ONSET_KINDS: readonly KindInfo[] = [
  { kind: 'tiredness', label: 'Tiredness', glyph: '◐', definition: 'Whole-body or muscle fatigue' },
  { kind: 'soreness', label: 'Soreness', glyph: '≈', definition: 'Normal muscle ache' },
  { kind: 'discomfort', label: 'Discomfort', glyph: '△', definition: 'Tightness, pinch, early warning' },
  { kind: 'pain', label: 'Pain', glyph: '✚', definition: 'Sharp, joint, stop signal' },
];

export const TIMINGS: readonly { id: string; label: string }[] = [
  { id: 'before', label: 'Before' },
  { id: 'warm-up', label: 'Warm-up' },
  { id: 'mid-session', label: 'Mid-session' },
  { id: 'late', label: 'Late' },
  { id: 'post', label: 'Post' },
  { id: 'next-morning', label: 'Next morning' },
];

export const timingLabel = (id: string | undefined): string => TIMINGS.find((t) => t.id === id)?.label ?? '';

export interface RegionGroup {
  title: string;
  regions: readonly string[];
}

/** Lower-case region ids match `ExerciseTemplate.regions` and the proposal engine. */
export const REGION_GROUPS: readonly RegionGroup[] = [
  { title: 'Head and neck', regions: ['neck'] },
  { title: 'Upper body', regions: ['shoulder', 'upper arm', 'elbow', 'forearm', 'wrist and hand', 'chest', 'upper back', 'lower back', 'abs and core'] },
  { title: 'Hips and pelvis', regions: ['hip', 'glute', 'groin'] },
  { title: 'Upper leg', regions: ['quad', 'hamstring', 'it band'] },
  { title: 'Knee and lower leg', regions: ['knee', 'shin', 'calf', 'achilles'] },
  { title: 'Foot', regions: ['ankle', 'foot arch', 'heel', 'toes'] },
];

/** Midline regions carry no Left/Right control. */
export const MIDLINE: ReadonlySet<string> = new Set(['neck', 'chest', 'upper back', 'lower back', 'abs and core']);
export const ALL_REGIONS: readonly string[] = REGION_GROUPS.flatMap((g) => g.regions);

export const titleCase = (s: string): string => s.replace(/\b\w/g, (c) => c.toUpperCase());
export const regionLabel = (region: string, side?: string): string => `${side === 'left' ? 'Left ' : side === 'right' ? 'Right ' : side === 'both' ? 'Both ' : ''}${titleCase(region)}`;

export type Side = 'left' | 'right' | 'both';
export type MapView = 'front' | 'back';

export interface MapShape {
  region: string;
  /** Anatomical side of the owner. Null for midline regions. */
  side: 'left' | 'right' | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

// 200 x 420 viewBox, rendered at roughly 1.6x on a 360 px phone, so every hit shape is >= 30 units (48 px).
// Front view: the figure's right is the owner's right, which sits on the viewer's LEFT. Back view mirrors it.
const front = (region: string, x: number, y: number, w: number, h: number, side: 'left' | 'right' | null): MapShape => ({ region, side, x, y, w, h });

export const MAP_SHAPES: Record<MapView, readonly MapShape[]> = {
  front: [
    front('neck', 80, 40, 40, 30, null),
    front('shoulder', 30, 74, 40, 36, 'right'),
    front('shoulder', 130, 74, 40, 36, 'left'),
    front('chest', 74, 74, 52, 40, null),
    front('upper arm', 14, 114, 32, 44, 'right'),
    front('upper arm', 154, 114, 32, 44, 'left'),
    front('abs and core', 74, 118, 52, 52, null),
    front('hip', 56, 174, 36, 32, 'right'),
    front('hip', 108, 174, 36, 32, 'left'),
    front('quad', 56, 210, 40, 70, 'right'),
    front('quad', 104, 210, 40, 70, 'left'),
    front('knee', 58, 284, 36, 34, 'right'),
    front('knee', 106, 284, 36, 34, 'left'),
    front('shin', 58, 322, 34, 70, 'right'),
    front('shin', 108, 322, 34, 70, 'left'),
  ],
  back: [
    front('neck', 80, 40, 40, 30, null),
    front('upper back', 66, 76, 68, 48, null),
    front('lower back', 70, 128, 60, 40, null),
    front('glute', 58, 172, 40, 40, 'left'),
    front('glute', 102, 172, 40, 40, 'right'),
    front('hamstring', 56, 216, 40, 68, 'left'),
    front('hamstring', 104, 216, 40, 68, 'right'),
    front('calf', 58, 292, 36, 70, 'left'),
    front('calf', 106, 292, 36, 70, 'right'),
  ],
};

/** Regions too small to reach 48 px on the map; they are list-only and the map says so. */
export const LIST_ONLY: readonly string[] = ['achilles', 'heel', 'ankle', 'foot arch', 'toes', 'groin', 'it band', 'elbow', 'forearm', 'wrist and hand'];

export interface Selection {
  region: string;
  side: Side | null;
}

/** Toggles a region in the shared selection model; midline regions never keep a side, others default to `both`. */
export function toggleRegion(sel: Selection | null, region: string, side?: Side): Selection | null {
  if (sel && sel.region === region && side === undefined) return null;
  return { region, side: MIDLINE.has(region) ? null : (side ?? sel?.side ?? 'both') };
}

export const selectionSummary = (sel: Selection | null): string => (sel ? `Selected: ${regionLabel(sel.region, sel.side ?? undefined)}` : 'Nothing selected');

/** Hint, never a preselection: regions an exercise loads. */
export const exerciseRegionHint = (regions: readonly string[]): string => (regions.length ? `Often: ${regions.map(titleCase).join(', ')}` : '');
