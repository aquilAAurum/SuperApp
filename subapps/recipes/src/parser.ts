// Copy & Paste parser (RB-3): raw pasted text → a structured Recipe Draft, 100% offline, deterministic,
// no network and no clock. It proposes; the Draft Review sheet disposes (nothing is saved from here).
import { isHttpsUrl, LIMITS, parseIngredient, type Ingredient, type RecipeInput, type Step, emptyInput } from './model.ts';

export interface ParsedPaste {
  draft: RecipeInput;
  /** Gentle notes for the review screen ("No ingredients found"); never blocks saving. */
  warnings: string[];
}

const HEAD_ING = /^(?:the\s+)?ingredients?\s*(?:list)?\s*:?$/i;
const HEAD_STEP = /^(?:instructions?|directions?|method|steps?|preparation|procedure|how to make(?: it)?)\s*:?$/i;
const HEAD_OTHER = /^(?:notes?|tips?|nutrition(?: facts)?|equipment|description)\s*:?$/i;
const SERVES = /^(?:serves|servings?|yields?|makes|portions?)\s*:?\s*(\d{1,3})\b/i;
const MINUTES = /^(prep(?:aration)?|cook(?:ing)?)(?:\s*time)?\s*:?\s*(.+)$/i;
const NUMBERED = /^(?:step\s*)?\d{1,2}\s*[.):\-–]\s+/i;
const BULLET = /^[-•*▢☐□●·]\s*/;

/** "1 hr 15 min", "45 minutes", "1h", "20" → minutes; null when nothing numeric. */
export function parseDuration(text: string): number | null {
  const t = text.toLowerCase();
  let mins = 0;
  let found = false;
  for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/g)) {
    found = true;
    mins += Number(m[1]) * (m[2]!.startsWith('h') ? 60 : 1);
  }
  if (!found) {
    const bare = /^\s*(\d{1,4})\s*$/.exec(t);
    if (!bare) return null;
    mins = Number(bare[1]);
  }
  const r = Math.round(mins);
  return r > 0 && r <= 100_000 ? r : null;
}

function stripStepNumber(line: string): string {
  return line.replace(NUMBERED, '').replace(BULLET, '').trim();
}

/** Looks like an ingredient (leads with a quantity or a bullet and is short) rather than a sentence. */
function looksLikeIngredient(line: string): boolean {
  const l = line.replace(BULLET, '');
  if (l.length > 100 || (/[.!?]$/.test(l) && l.length > 40)) return false;
  return /^(?:\d|[¼½¾⅓⅔⅛⅜⅝⅞])/.test(l) || BULLET.test(line);
}

export function parsePaste(raw: string): ParsedPaste {
  const draft = emptyInput();
  draft.source_kind = 'paste';
  const warnings: string[] = [];
  const lines = raw.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+/g, ' ').trim());

  type Section = 'top' | 'ing' | 'step' | 'other';
  let section: Section = 'top';
  let sawHeader = false;
  let group: string | undefined;
  const ingLines: string[] = [];
  const stepLines: string[] = [];
  const leftover: string[] = []; // non-meta lines seen before any header

  for (const line of lines) {
    if (!line) continue;
    if (HEAD_ING.test(line)) { section = 'ing'; sawHeader = true; group = undefined; continue; }
    if (HEAD_STEP.test(line)) { section = 'step'; sawHeader = true; continue; }
    if (HEAD_OTHER.test(line)) { section = 'other'; sawHeader = true; continue; }
    if (isHttpsUrl(line)) { if (!draft.source_url) draft.source_url = line; continue; }

    const sv = SERVES.exec(line);
    if (sv && section !== 'step') {
      const n = Number(sv[1]);
      if (n > 0 && n <= 999 && draft.yield_servings === null) draft.yield_servings = n;
      continue;
    }
    const tm = MINUTES.exec(line);
    if (tm && section !== 'step' && !/^\d/.test(line)) {
      const mins = parseDuration(tm[2]!);
      if (mins !== null) {
        if (tm[1]!.toLowerCase().startsWith('prep')) draft.prep_min ??= mins;
        else draft.cook_min ??= mins;
        continue;
      }
    }

    if (section === 'ing') {
      // "For the sauce:" style line without a quantity names a group for the lines under it.
      if (/:$/.test(line) && !looksLikeIngredient(line)) { group = line.replace(/:$/, '').trim().slice(0, 80); continue; }
      ingLines.push(group ? `${group}\u0000${line}` : line);
    } else if (section === 'step') {
      const text = stripStepNumber(line);
      if (text) stepLines.push(text);
    } else if (section === 'top') {
      leftover.push(line);
    }
  }

  // No headers: the first line is the title; the rest sort themselves into ingredients, then steps.
  if (!sawHeader) {
    let inSteps = false;
    const hasTitle = leftover.length > 0 && !looksLikeIngredient(leftover[0]!) && leftover[0]!.length <= LIMITS.title;
    for (const line of hasTitle ? leftover.slice(1) : leftover) {
      if (!inSteps && (NUMBERED.test(line) || !looksLikeIngredient(line))) inSteps = true;
      if (inSteps) {
        const text = stripStepNumber(line);
        if (text) stepLines.push(text);
      } else ingLines.push(line);
    }
    leftover.splice(hasTitle ? 1 : 0);
  }

  const first = leftover[0] ?? '';
  // A first line that is clearly an ingredient or a sentence is not a title.
  const validTitle = first !== '' && !looksLikeIngredient(first) && first.length <= LIMITS.title;
  draft.title = validTitle ? first : '';
  // Any other text before the first header (a blurb) is kept as a note rather than lost.
  const extra = validTitle ? leftover.slice(1) : leftover;
  if (extra.length) draft.notes = extra.join('\n').slice(0, 8000);

  const ingredients: Ingredient[] = [];
  for (const entry of ingLines) {
    const [g, text] = entry.includes('\u0000') ? entry.split('\u0000') : [undefined, entry];
    const ing = parseIngredient(text!);
    if (ing) ingredients.push(g ? { ...ing, group: g } : ing);
  }
  const steps: Step[] = stepLines.map((t) => ({ text: t.slice(0, LIMITS.step) }));

  draft.ingredients = ingredients.slice(0, 200);
  draft.steps = steps.slice(0, 200);

  if (!draft.title) warnings.push('No title found: add one.');
  if (!ingredients.length) warnings.push('No ingredients found: add some below.');
  if (!steps.length) warnings.push('No steps found: add some below.');
  if (lines.some((l) => l.length > LIMITS.step)) warnings.push('Some long lines were shortened.');
  return { draft, warnings };
}

/** B3 "Share receive": a lone https link prefills the URL field; anything else prefills the paste box. */
export function classifyShared(text: string): { kind: 'url'; url: string } | { kind: 'text'; text: string } {
  const t = text.trim();
  if (isHttpsUrl(t)) return { kind: 'url', url: t };
  const m = /^(?:[^\n]*\n)?\s*(https:\/\/\S+)\s*$/.exec(t);
  // "Title\nhttps://…" (what Chrome and YouTube share) is still a link share.
  if (m && isHttpsUrl(m[1])) return { kind: 'url', url: m[1]! };
  return { kind: 'text', text };
}
