// EatWell v2 Today surfaces (SA-2026-019 EW-4..EW-8): Stride Fueling, Spotlight Nutrients, Hydration + electrolyte
// picker, dinner-out banner, meal quick actions and the v2 Goals fields. DOM via createElement/textContent only;
// pure helpers are unit-tested in v2-today.test.ts. main.ts owns state and writes and passes callbacks in.
import { btn, fmtHHMM, h } from './dom.ts';
import { dinnerOutOn, trainingOn, weatherHighF, type Ecosystem } from './eco.ts';
import { ELECTROLYTE_PRESETS, hydrationCue, type ElectrolyteDrink } from './electrolytes.ts';
import { aisleFor, normalizeUpc, upcOf, withUpc, type Grocery } from './plan.ts';
import {
  addDays,
  computeNutrientTargets,
  fmtNum,
  fmtWater,
  ML_PER_FLOZ,
  round,
  settingsOf,
  stem,
  summarizeSpotlightNutrients,
  waterStep,
  COLLECTIONS,
  type Entry,
  type Meal,
  type Raw,
  type Settings,
  type SpotlightRow,
  type TrainingDay,
} from './model.ts';

export type FullSettings = ReturnType<typeof settingsOf>;

export interface TodayCtx {
  date: string;
  today: string;
  settings: FullSettings;
  raw: Raw;
  eco: Ecosystem;
  weightKg: number | null;
  /** Re-draws the current view (disclosure toggles, dismissals). */
  rerender: () => void;
}

export interface Writer {
  save: (collection: string, data: Record<string, unknown>, existing?: { id: string; version?: number }) => Promise<string>;
  remove: (collection: string, id: string) => Promise<void>;
}

// ------------------------------------------------------------------ Stride Fueling (EW-4)

export const STRIDE_EMPTY = 'Stride fueling tips appear here once Stride logs a training day.';

/** One calm line per piece of data that exists; suggestions use "consider/try", never "must". */
export function strideLines(td: TrainingDay | undefined, cutoffHHMM = '14:00'): { key: string; text: string }[] {
  if (!td) return [];
  const out: { key: string; text: string }[] = [];
  if ((td.active_kcal ?? 0) > 0) out.push({ key: 'burn', text: `Active burn today: ${fmtNum(td.active_kcal!)} kcal (counted once in your budget)` });
  const perKg = td.protein_g_per_kg;
  const strength = td.session_kind === 'strength' || td.session_kind === 'mixed';
  const repair = td.recovery_state === 'repair' || td.recovery_state === 'elevated_protein';
  if (typeof perKg === 'number' && perKg > 0 && (strength || repair)) out.push({ key: 'repair', text: `${strength ? 'Strength day' : 'Recovery day'} — protein goal nudged to ${round(perKg, 1)} g/kg` });
  if ((td.tomorrow_long_run_min ?? 0) >= 60) out.push({ key: 'tomorrow', text: `Long run tomorrow (${Math.round(td.tomorrow_long_run_min!)} min) — add easy carbs tonight; go gentle on fiber` });
  const shortSleep = (typeof td.sleep_q === 'number' && td.sleep_q <= 2) || (typeof td.sleep_min === 'number' && td.sleep_min > 0 && td.sleep_min < 360);
  if (shortSleep) out.push({ key: 'sleep', text: `Short sleep last night — consider caffeine before ${fmtHHMM(cutoffHHMM)}` });
  return out;
}

export function strideCard(ctx: TodayCtx, openStride: () => void): HTMLElement {
  const td = trainingOn(ctx.eco, ctx.date);
  const lines = strideLines(td, ctx.settings.caffeine_cutoff || '14:00');
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'stride-h', 'data-testid': 'card-stride-fueling' },
    h('h2', { id: 'stride-h' }, 'Stride Fueling'),
    lines.length ? h('ul', { class: 'plain stride-lines' }, ...lines.map((l) => h('li', { 'data-line': l.key }, l.text))) : h('p', { class: 'muted small' }, STRIDE_EMPTY),
    td ? btn('Open Stride', openStride, 'ghost', { 'data-testid': 'open-stride' }) : null,
  );
}

// ------------------------------------------------------------------ Spotlight Nutrients (EW-5)

let showMore = false;

export const SPOTLIGHT_FOOTER = 'General sports-nutrition defaults, not medical advice (check with your clinician if you have hypertension or kidney conditions).';

function spotRow(r: SpotlightRow, o: { label?: string; notes?: (string | null | false)[]; empty: boolean }): HTMLElement {
  const label = o.label ?? r.label;
  const word = r.kind === 'floor' ? 'goal' : r.gentle ? 'gentle ceiling' : 'limit';
  const text = `${fmtNum(r.value)} ${r.unit} of ${fmtNum(r.target)} ${r.unit} ${word}`;
  const pct = r.target > 0 ? Math.min(100, (r.value / r.target) * 100) : 0;
  const notes = (o.notes ?? []).filter((n): n is string => Boolean(n));
  if (o.empty && r.value === 0) notes.push('Nothing logged yet');
  return h(
    'li',
    { class: 'spot-row', 'data-testid': `spot-${r.key}` },
    h('div', { class: 'spot-top' }, h('span', { class: 'spot-label' }, label), h('span', { class: 'muted small' }, r.over ? `${text} · Above target` : text)),
    h('div', { class: `meter m-spot${r.over ? ' m-over' : ''}`, role: 'meter', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': r.target, 'aria-valuenow': Math.min(r.value, r.target), 'aria-valuetext': r.over ? `${text}, above target` : text }, h('span', { style: `width:${pct}%` })),
    ...notes.map((n) => h('p', { class: 'muted small' }, n)),
  );
}

export function spotlightCard(ctx: TodayCtx): HTMLElement {
  const s = ctx.settings;
  const td = trainingOn(ctx.eco, ctx.date);
  const high = weatherHighF(ctx.eco, ctx.date);
  const targets = computeNutrientTargets(s, ctx.weightKg, td, high);
  const entries = ctx.raw.entries.filter((e) => !e.deleted && e.date === ctx.date);
  const cutoff = s.caffeine_cutoff || '14:00';
  const sum = summarizeSpotlightNutrients(entries, targets, cutoff);
  const empty = entries.length === 0;
  const { added_sugar, sodium, fiber, potassium, sat_fat, caffeine } = sum.rows;

  const long = (td?.run_minutes ?? 0) >= 60;
  const warm = typeof high === 'number' && high >= 75;
  const why = long && warm ? 'long, warm run' : long ? 'long run' : 'warm day';
  const sodiumNote = (sodium.headroom ?? 0) > 0 ? `${fmtNum(sodium.base ?? sodium.target)} mg + ${fmtNum(sodium.headroom!)} mg sweat headroom (${why})` : null;
  const fiberNote = fiber.gentle ? 'A lower, calmer ceiling today — no fiber goal to reach.' : null;
  const sugarNote = sum.intraRunSugarG > 0 ? 'Intra-run fueling not counted' : null;
  const caffeineNotes = [`Caffeine cutoff ${fmtHHMM(cutoff)}`, sum.afterCutoff ? `After your ${fmtHHMM(cutoff)} cutoff; may affect sleep` : null];

  const more = h(
    'div',
    { id: 'spot-more', hidden: !showMore },
    h('ul', { class: 'plain spot-list' }, spotRow(potassium, { empty }), spotRow(sat_fat, { label: 'Sat Fat', empty }), spotRow(caffeine, { notes: caffeineNotes, empty })),
    h('p', { class: 'muted small', 'data-testid': 'spot-footer' }, SPOTLIGHT_FOOTER),
  );
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'spot-h', 'data-testid': 'card-spotlight' },
    h('h2', { id: 'spot-h' }, 'Spotlight nutrients'),
    h('ul', { class: 'plain spot-list' }, spotRow(added_sugar, { label: 'Added Sugar', notes: [sugarNote], empty }), spotRow(sodium, { notes: [sodiumNote], empty }), spotRow(fiber, { notes: [fiberNote], empty })),
    btn(
      'Show more nutrients',
      () => {
        showMore = !showMore;
        ctx.rerender();
      },
      'ghost wide',
      { 'aria-expanded': String(showMore), 'aria-controls': 'spot-more', id: 'spot-toggle', 'data-testid': 'spot-toggle' },
    ),
    more,
  );
}

// ------------------------------------------------------------------ Hydration + electrolytes (EW-6)

export function hydrationCard(ctx: TodayCtx, waterMl: number, a: { onWater: () => void; onUndo: () => void; onElectrolyte: () => void }): HTMLElement {
  const u = ctx.settings.units;
  const goal = ctx.settings.water_goal_ml;
  const cue = hydrationCue(trainingOn(ctx.eco, ctx.date), weatherHighF(ctx.eco, ctx.date));
  const total = `${fmtWater(waterMl, u)} of ${fmtWater(goal, u)}`;
  const step = u === 'metric' ? `${waterStep(u)} ml` : `${Math.round(waterStep(u) / ML_PER_FLOZ)} oz`;
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'hyd-h', 'data-testid': 'tile-water' },
    h('div', { class: 'card-head' }, h('h2', { id: 'hyd-h' }, 'Hydration'), h('span', { class: 'muted small', 'data-testid': 'water-total' }, total)),
    h('div', { class: 'meter m-spot', role: 'meter', 'aria-label': 'Fluids', 'aria-valuemin': 0, 'aria-valuemax': goal, 'aria-valuenow': Math.min(goal, Math.round(waterMl)), 'aria-valuetext': total }, h('span', { style: `width:${goal ? Math.min(100, (waterMl / goal) * 100) : 0}%` })),
    cue ? h('p', { class: 'muted small', 'data-testid': 'hydration-cue' }, cue) : null,
    h(
      'div',
      { class: 'row gap wrap' },
      btn(`+${step} Water`, a.onWater, 'primary', { 'data-testid': 'water-add' }),
      btn('+ Electrolyte', a.onElectrolyte, 'ghost', { 'data-testid': 'electrolyte-open', id: 'electrolyte-open' }),
      btn('Remove last water', a.onUndo, 'ghost', { disabled: waterMl === 0 }),
    ),
  );
}

export interface ElectrolyteDraft {
  name: string;
  oz: string;
  kcal: string;
  sugar: string;
  sodium: string;
  potassium: string;
  polyol: boolean;
}
export interface ElectrolyteSheetState {
  kind: 'electrolyte';
  custom: boolean;
  draft: ElectrolyteDraft;
  error: string;
}
export const blankElectrolyteDraft = (): ElectrolyteDraft => ({ name: '', oz: '16', kcal: '', sugar: '', sodium: '', potassium: '', polyol: false });

/** A custom drink from the form, or an error to show. Label values only; nothing is guessed. */
export function parseCustomDrink(d: ElectrolyteDraft): { ok: true; drink: ElectrolyteDrink } | { ok: false; error: string } {
  const name = d.name.trim();
  if (!name) return { ok: false, error: 'Give the drink a name.' };
  const num = (raw: string, max: number, required = false): number => {
    if (!raw.trim()) return required ? Number.NaN : 0;
    const v = Number(raw);
    return Number.isFinite(v) && v >= 0 && v <= max ? v : Number.NaN;
  };
  const oz = num(d.oz, 128, true);
  const kcal = num(d.kcal, 2000);
  const sugar = num(d.sugar, 500);
  const sodium = num(d.sodium, 10000);
  const potassium = num(d.potassium, 10000);
  if ([oz, kcal, sugar, sodium, potassium].some((v) => Number.isNaN(v)) || oz <= 0) return { ok: false, error: 'Check the numbers: use 0 or more, and an amount in oz.' };
  return {
    ok: true,
    drink: { name: name.slice(0, 80), oz, ml: Math.round(oz * ML_PER_FLOZ), kcal: Math.round(kcal), sugar_g: round(sugar, 1), added_sugar_g: round(sugar, 1), sodium_mg: Math.round(sodium), potassium_mg: Math.round(potassium), polyol_flag: d.polyol },
  };
}

export function electrolyteSheet(s: ElectrolyteSheetState, a: { header: HTMLElement; onPick: (d: ElectrolyteDrink) => void; rerender: () => void }): HTMLElement {
  const sub = (d: ElectrolyteDrink) => `${d.oz} oz · ${d.kcal} kcal · ${d.sugar_g} g sugar · ${d.sodium_mg} mg Na`;
  const options = ELECTROLYTE_PRESETS.map((d) =>
    h(
      'button',
      { type: 'button', class: 'elec-opt', 'data-testid': 'electrolyte-option', onclick: () => a.onPick(d) },
      h('span', { class: 'elec-name' }, d.name),
      h('span', { class: 'muted small' }, sub(d)),
      d.warning ? h('span', { class: 'badge badge-warn', 'data-testid': 'polyol-badge' }, `⚠ ${d.warning}`) : null,
    ),
  );
  const field = (id: string, label: string, k: keyof Omit<ElectrolyteDraft, 'polyol'>, opts: Record<string, unknown> = {}) =>
    h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, value: s.draft[k], oninput: (ev: Event) => (s.draft[k] = (ev.currentTarget as HTMLInputElement).value), ...opts }));
  const num = { type: 'number', inputMode: 'decimal', min: '0', step: 'any' };
  const form = h(
    'form',
    {
      class: 'form',
      novalidate: true,
      onsubmit: (ev: Event) => {
        ev.preventDefault();
        const r = parseCustomDrink(s.draft);
        if (!r.ok) {
          s.error = r.error;
          a.rerender();
          return;
        }
        a.onPick(r.drink);
      },
    },
    field('elec-name', 'Name', 'name', { maxLength: 80, autocomplete: 'off' }),
    h('div', { class: 'grid2' }, field('elec-oz', 'Amount (oz)', 'oz', num), field('elec-kcal', 'Calories', 'kcal', num), field('elec-sugar', 'Sugar (g)', 'sugar', num), field('elec-sodium', 'Sodium (mg)', 'sodium', num), field('elec-potassium', 'Potassium (mg)', 'potassium', num)),
    h('div', { class: 'toggle' }, h('input', { id: 'elec-polyol', type: 'checkbox', checked: s.draft.polyol, onchange: (ev: Event) => (s.draft.polyol = (ev.currentTarget as HTMLInputElement).checked) }), h('label', { for: 'elec-polyol' }, 'Contains erythritol / sugar alcohols')),
    h('p', { class: 'error', role: 'alert' }, s.error),
    h('div', { class: 'row gap' }, btn('Cancel', () => ((s.custom = false), (s.error = ''), a.rerender()), 'ghost'), h('button', { type: 'submit', class: 'primary', 'data-testid': 'electrolyte-save' }, 'Save and log')),
  );
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    a.header,
    h('p', { class: 'muted small' }, 'One tap counts all of the fluid and logs the calories, sugar, sodium and potassium once.'),
    h('div', { class: 'elec-list', role: 'group', 'aria-label': 'Electrolyte drinks' }, ...options, btn('Custom…', () => ((s.custom = true), a.rerender()), 'elec-opt', { 'data-testid': 'electrolyte-custom', 'aria-expanded': String(s.custom) })),
    s.custom ? form : null,
  );
}

// ------------------------------------------------------------------ dinner out banner + quick actions (EW-8)

const DINNER_KEY = 'eatwell.dinner.dismissed';
// Sandboxed srcdoc iframes lack allow-same-origin, so localStorage throws:
// the module-level value is the primary state, storage is best-effort only.
let dismissedDinner = '';
const dinnerDismissedFor = (): string => {
  if (dismissedDinner) return dismissedDinner;
  try {
    return localStorage.getItem(DINNER_KEY) ?? '';
  } catch {
    return '';
  }
};

export function dinnerBanner(ctx: TodayCtx): HTMLElement | null {
  if (ctx.date !== ctx.today || !dinnerOutOn(ctx.eco, ctx.date) || dinnerDismissedFor() === ctx.date) return null;
  const dismiss = () => {
    dismissedDinner = ctx.date;
    try {
      localStorage.setItem(DINNER_KEY, ctx.date);
    } catch {
      /* private mode: the banner simply returns next time */
    }
    ctx.rerender();
  };
  return h(
    'div',
    { class: 'banner', role: 'note', 'data-testid': 'banner-dinner-out' },
    h('span', { 'aria-hidden': 'true' }, '🍽'),
    h('p', null, 'Dinner out tonight — a lighter, gut-friendly lunch could help.'),
    btn('×', dismiss, 'icon', { 'aria-label': 'Dismiss dinner out banner' }),
  );
}

/** The meal's entries from the most common (ties: most recent) day-pattern in the last 60 days. */
export function usualMeal(raw: Raw, meal: Meal, date: string, lookbackDays = 60): Entry[] {
  const from = addDays(date, -lookbackDays);
  const days = new Map<string, Entry[]>();
  for (const e of raw.entries) {
    if (e.deleted || e.meal !== meal || e.date >= date || e.date < from) continue;
    days.set(e.date, [...(days.get(e.date) ?? []), e]);
  }
  const groups = new Map<string, { n: number; newest: string }>();
  for (const [d, list] of days) {
    const sig = signature(list);
    const g = groups.get(sig);
    if (!g) groups.set(sig, { n: 1, newest: d });
    else {
      g.n++;
      if (d > g.newest) g.newest = d;
    }
  }
  let best: { n: number; newest: string } | null = null;
  for (const g of groups.values()) if (!best || g.n > best.n || (g.n === best.n && g.newest > best.newest)) best = g;
  return best ? (days.get(best.newest) ?? []) : [];
}
export const signature = (list: Entry[]): string =>
  list
    .map((e) => e.name.trim().toLowerCase())
    .sort()
    .join('|');

const groceryKey = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(stem)
    .join(' ');

/** Adds a diary food to the Shopping List (deduped). `undo` reverses exactly what this call did. */
export async function restock(w: Writer, groceries: Grocery[], name: string, upc?: string | null): Promise<{ message: string; undo?: () => Promise<void> }> {
  const key = groceryKey(name);
  const hit = groceries.find((g) => !g.deleted && groceryKey(g.name) === key);
  // EW-14: a packaged food's UPC rides along so the store links search that exact product.
  const code = normalizeUpc(upc);
  if (hit && !hit.checked) {
    if (code && !upcOf(hit)) await w.save(COLLECTIONS.groceries, { source: withUpc(hit.source, code) }, hit);
    return { message: 'Already on your list' };
  }
  if (hit) {
    await w.save(COLLECTIONS.groceries, { checked: false, ...(code && !upcOf(hit) ? { source: withUpc(hit.source, code) } : {}) }, hit);
    return { message: `Added ${name} to Shopping List`, undo: async () => void (await w.save(COLLECTIONS.groceries, { checked: true }, { id: hit.id })) };
  }
  const id = await w.save(COLLECTIONS.groceries, { name: name.slice(0, 80), unit: '', aisle: aisleFor(name), checked: false, source: withUpc('eatwell', code) });
  return { message: `Added ${name} to Shopping List`, undo: () => w.remove(COLLECTIONS.groceries, id) };
}

export function restockButton(name: string, onTap: () => void): HTMLElement {
  return btn('+ Restock', onTap, 'restock', { 'aria-label': `+ Restock ${name}`, 'data-testid': 'restock' });
}

// ------------------------------------------------------------------ Goals (v2 controls)

export function v2GoalsFields(s: FullSettings, set: <K extends keyof Settings>(k: K, v: Settings[K]) => void): HTMLElement[] {
  const sweat: [NonNullable<Settings['sweat_profile']>, string][] = [['low', 'Low'], ['average', 'Average'], ['salty', 'Salty']];
  return [
    h('h2', null, 'Hydration & caffeine'),
    h(
      'div',
      { class: 'field' },
      h('label', { for: 'g-sweat' }, 'Sweat profile'),
      h('select', { id: 'g-sweat', onchange: (ev: Event) => set('sweat_profile', (ev.currentTarget as HTMLSelectElement).value as Settings['sweat_profile']) }, ...sweat.map(([v, t]) => h('option', { value: v, selected: (s.sweat_profile ?? 'average') === v }, t))),
      h('span', { class: 'muted small' }, 'Sets how much extra sodium room long or warm days get.'),
    ),
    h(
      'div',
      { class: 'field' },
      h('label', { for: 'g-cutoff' }, 'Caffeine cutoff'),
      h('input', { id: 'g-cutoff', type: 'time', value: s.caffeine_cutoff || '14:00', oninput: (ev: Event) => set('caffeine_cutoff', (ev.currentTarget as HTMLInputElement).value || undefined) }),
      h('span', { class: 'muted small' }, 'Caffeine logged after this time is noted calmly in Spotlight nutrients.'),
    ),
  ];
}

/** "Intra-run fueling" checkbox for the serving sheet. */
export function intraRunToggle(checked: boolean, onChange: (v: boolean) => void): HTMLElement {
  return h(
    'div',
    { class: 'toggle' },
    h('input', { id: 'serving-intra', type: 'checkbox', checked, onchange: (ev: Event) => onChange((ev.currentTarget as HTMLInputElement).checked) }),
    h('label', { for: 'serving-intra' }, 'Intra-run fueling', h('span', { class: 'muted small block' }, 'Its sugar is not counted against your added-sugar limit.')),
  );
}
