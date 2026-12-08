// Recipe Book (SA-2026-016 R1, slice S3): Library, Add (web / YouTube / paste / blank), Draft Review,
// Cook View and Dietary Profile. Data: recipes_recipes + the shared core_dietary_profile through
// @superapp/sdk. Web/YouTube import goes through the shell (recipes.importUrl); paste works offline.
// DOM via createElement/textContent only: imported text is untrusted and never becomes markup (T-100).
import { BridgeError, connect, type RecipeDraft } from '@superapp/sdk';
import { NUTRITION_DISCLAIMER } from '@superapp/nutrition';
import {
  AVOID_TEXT,
  activeFilterNames,
  avoidGroups,
  cleanAvoid,
  COLLECTION,
  COURSES,
  emptyFilter,
  emptyInput,
  filterRecipes,
  FODMAP_LABEL,
  fmtClock,
  fmtFactor,
  fmtQty,
  hostOf,
  ingredientFlags,
  isHttpsUrl,
  LIMITS,
  normalizeRecipe,
  parseClock,
  parseQtyText,
  parseRoute,
  parseServings,
  PROFILE_COLLECTION,
  recipeFlags,
  round,
  saveBlocker,
  scaleFactor,
  scaleIngredient,
  SCALE_PRESETS,
  stepLink,
  swapIdeas,
  toRecord,
  TOP9_FILTERS,
  totalMinutes,
  triggerLabel,
  youtubeId,
  type Ingredient,
  type IngredientFlag,
  type LibraryFilter,
  type Recipe,
  type RecipeInput,
} from './model.ts';
import { classifyShared, parsePaste } from './parser.ts';

const sa = connect({ appId: 'recipes' });

// ------------------------------------------------------------------ tiny DOM helper

type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> | null = null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k in el && !k.startsWith('aria-') && !k.startsWith('data-')) (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}
const main = document.getElementById('main') as HTMLElement;
const btn = (text: string, onclick: () => void, cls = '', extra: Record<string, unknown> = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, text);

let toastTimer = 0;
function toast(text: string, kind: 'ok' | 'error' = 'ok'): void {
  const t = document.getElementById('toast') as HTMLElement;
  t.textContent = text;
  t.dataset.kind = kind;
  t.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 4000);
}

const errCode = (e: unknown): string => (e instanceof BridgeError ? e.code : '');

// ------------------------------------------------------------------ state

interface Review {
  input: RecipeInput;
  /** Set when editing a saved recipe. */
  id?: string;
  banner: string;
  slow: boolean;
  warnings: string[];
  dirty: boolean;
  confirmDiscard: boolean;
  saving: boolean;
  error: string;
  timeErrors: Record<number, string>;
}
interface Cook {
  id: string;
  factor: number;
  checks: Set<number>;
  active: number | null;
  denied: boolean;
  confirmDelete: boolean;
  live: string;
  scaleError: string;
}
type Screen = { kind: 'library' } | { kind: 'cook' } | { kind: 'review' } | { kind: 'settings' };

let recipes: Recipe[] = [];
let avoid: string[] = [];
let profileId: string | null = null;
let profileNote = '';
let loaded = false;
let filter: LibraryFilter = emptyFilter();
let screen: Screen = { kind: 'library' };
let review: Review | null = null;
let cook: Cook | null = null;
let focusNext: string | null = null;

const recipeById = (id: string): Recipe | undefined => recipes.find((r) => r.id === id);

function newReview(input: RecipeInput, extra: Partial<Review> = {}): Review {
  return { input, banner: '', slow: false, warnings: [], dirty: false, confirmDiscard: false, saving: false, error: '', timeErrors: {}, ...extra };
}

// ------------------------------------------------------------------ rendering core

function render(): void {
  const keep = main.scrollTop;
  main.replaceChildren(screen.kind === 'cook' && cook && recipeById(cook.id) ? cookView(recipeById(cook.id)!, cook) : screen.kind === 'review' && review ? reviewView(review) : screen.kind === 'settings' ? settingsView() : libraryView());
  void sa.app.handleBack(screen.kind !== 'library').catch(() => undefined);
  if (focusNext) {
    const target = main.querySelector<HTMLElement>(`[data-fk="${focusNext}"]`);
    focusNext = null;
    if (target) {
      target.focus();
      if (target instanceof HTMLInputElement && target.type === 'search') target.setSelectionRange(target.value.length, target.value.length);
    }
  } else main.scrollTop = keep;
}

/** Re-render and put focus back on the control with this key (rows, pills, search). */
function rerender(fk?: string): void {
  focusNext = fk ?? null;
  render();
}

function go(next: Screen, fk?: string): void {
  screen = next;
  main.scrollTop = 0;
  focusNext = fk ?? 'title';
  render();
  if (!fk) main.querySelector<HTMLElement>('[data-fk="title"]')?.focus();
}

function title(text: string): HTMLElement {
  return h('h1', { tabindex: '-1', 'data-fk': 'title' }, text);
}

// ------------------------------------------------------------------ dialogs (native <dialog>: focus trap, Esc)

function openDialog(labelId: string, build: (close: () => void) => HTMLElement): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.setAttribute('aria-labelledby', labelId);
  const close = () => d.close();
  d.append(build(close));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

function openFlagsInfo(): void {
  openDialog('flags-title', (close) =>
    h(
      'div',
      { class: 'view' },
      h('h2', { id: 'flags-title' }, 'About these flags'),
      h('p', { 'data-testid': 'disclaimer' }, h('strong', null, NUTRITION_DISCLAIMER)),
      h('p', null, '◆ FODMAP · the five Monash families: Fructans, GOS, Lactose, Excess fructose, Polyols.'),
      h('p', null, '△ Contains · the US top 9: Milk / Dairy, Egg, Peanut, Tree nuts, Soy, Wheat / Gluten, Fish, Shellfish, Sesame.'),
      h('p', null, '● Sensitivity · things like onion and garlic that some people avoid.'),
      h('p', null, '✕ On your avoid list · matches your own list in Dietary profile.'),
      h('p', { class: 'muted' }, 'Swap ideas are cooking hints, not guarantees.'),
      btn('Close', close, 'primary', { 'data-testid': 'flags-close' }),
    ),
  );
}

// ------------------------------------------------------------------ badges

function fodmapBadge(level: 'low' | 'caution' | 'high'): HTMLElement {
  return h('span', { class: `badge${level === 'high' ? ' danger' : level === 'caution' ? ' warn' : ''}` }, FODMAP_LABEL[level]);
}

function badgeStrip(r: Pick<RecipeInput, 'title' | 'ingredients'>, max = 99): HTMLElement {
  const f = recipeFlags(r, avoid);
  const out: HTMLElement[] = [fodmapBadge(f.fodmap)];
  if (f.flareSafe) out.push(h('span', { class: 'badge' }, '⊙ Flare-safe'));
  const allergens = f.allergenIds.map((id) => h('span', { class: 'badge warn' }, `△ Contains ${triggerLabel(id)}`));
  out.push(...allergens.slice(0, max));
  if (allergens.length > max) out.push(h('span', { class: 'badge' }, `+${allergens.length - max} more`));
  for (const id of f.avoidedIds) out.push(h('span', { class: 'badge danger' }, `✕ On your avoid list: ${triggerLabel(id)}`));
  return h('div', { class: 'badges', 'data-testid': 'badges' }, ...out);
}

// ------------------------------------------------------------------ Library

let searchTimer = 0;

function pill(label: string, on: boolean, toggle: () => void, fk: string): HTMLElement {
  return h('button', { type: 'button', class: 'pill', 'aria-pressed': String(on), 'data-fk': fk, onclick: toggle }, on ? `✓ ${label}` : label);
}

function libraryView(): HTMLElement {
  const shown = filterRecipes(recipes, filter, avoid);
  const names = activeFilterNames(filter);
  const offline = !navigator.onLine;
  const setFilter = (patch: Partial<LibraryFilter>, fk: string) => {
    filter = { ...filter, ...patch };
    rerender(fk);
  };

  const search = h('input', {
    id: 'q',
    type: 'search',
    value: filter.query,
    autocomplete: 'off',
    'data-fk': 'search',
    oninput: (e: Event) => {
      filter = { ...filter, query: (e.target as HTMLInputElement).value };
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => rerender('search'), 150);
    },
  });

  const list = shown.length
    ? h(
        'ul',
        { class: 'list', 'data-testid': 'recipe-list' },
        ...shown.map((r) => {
          const mins = totalMinutes(r);
          const meta = [r.course, r.yield_servings ? `${r.yield_servings} servings` : '', mins ? `${mins} min` : ''].filter(Boolean).join(' · ');
          return h(
            'li',
            null,
            h(
              'button',
              { type: 'button', class: 'recipe-row', 'data-fk': `row-${r.id}`, 'data-testid': 'recipe-row', onclick: () => openCook(r.id) },
              h('span', { class: 'title' }, r.favorite ? `${r.title} ★ Favorite` : r.title),
              meta ? h('span', { class: 'muted small' }, meta) : null,
              badgeStrip(r, 3),
            ),
          );
        }),
      )
    : recipes.length === 0
      ? h(
          'div',
          { class: 'card' },
          h('p', null, loaded ? 'No recipes yet.' : 'Loading recipes…'),
          loaded ? btn('Add your first recipe', () => openAdd(), 'primary') : null,
          loaded ? h('p', { class: 'muted small' }, 'Paste text works offline.') : null,
        )
      : h('div', { class: 'card' }, h('p', null, 'No recipes match.'), btn('Clear filters', () => setFilter(emptyFilter(), 'search'), ''));

  return h(
    'div',
    { class: 'view', 'aria-busy': String(!loaded) },
    h('div', { class: 'bar' }, h('h1', { tabindex: '-1', 'data-fk': 'title' }, 'Recipe Book'), btn('Dietary profile', () => go({ kind: 'settings' }), 'raised', { 'data-testid': 'open-settings' }), btn('+ Add', () => openAdd(), 'primary', { 'data-testid': 'add', 'data-fk': 'add' })),
    offline ? h('p', { class: 'notice' }, 'Offline: showing saved data') : null,
    h(
      'div',
      { class: 'field' },
      h('label', { for: 'q' }, 'Search'),
      h('div', { class: 'row' }, h('div', { class: 'grow' }, search), filter.query ? btn('×', () => setFilter({ query: '' }, 'search'), 'raised', { 'aria-label': 'Clear search' }) : null),
    ),
    h(
      'div',
      { class: 'group', role: 'group', 'aria-labelledby': 'g-course' },
      h('span', { class: 'sr-only', id: 'g-course' }, 'Course'),
      h('span', { class: 'muted small', 'aria-hidden': 'true' }, 'Course'),
      h('div', { class: 'pills' }, ...COURSES.map((c) => pill(c, filter.course === c, () => setFilter({ course: filter.course === c ? '' : c }, `course-${c}`), `course-${c}`))),
    ),
    h(
      'div',
      { class: 'group', role: 'group', 'aria-labelledby': 'g-diet' },
      h('span', { class: 'sr-only', id: 'g-diet' }, 'Dietary'),
      h('span', { class: 'muted small', 'aria-hidden': 'true' }, 'Dietary'),
      h(
        'div',
        { class: 'pills' },
        pill('Favorites', filter.favorites, () => setFilter({ favorites: !filter.favorites }, 'f-fav'), 'f-fav'),
        pill('Low FODMAP', filter.lowFodmap, () => setFilter({ lowFodmap: !filter.lowFodmap }, 'f-low'), 'f-low'),
        pill('Flare-safe', filter.flareSafe, () => setFilter({ flareSafe: !filter.flareSafe }, 'f-flare'), 'f-flare'),
        pill('My avoid list clear', filter.avoidClear, () => setFilter({ avoidClear: !filter.avoidClear }, 'f-avoid'), 'f-avoid'),
        btn('About flags', openFlagsInfo, 'link', { 'data-testid': 'about-flags' }),
      ),
      h(
        'details',
        { open: filter.excludeAllergens.length > 0 },
        h('summary', { style: 'min-height:48px;display:flex;align-items:center' }, 'Top 9 allergens'),
        h(
          'div',
          { class: 'pills' },
          ...TOP9_FILTERS.map((a) => {
            const on = filter.excludeAllergens.includes(a.id);
            return pill(`No ${a.label}`, on, () => setFilter({ excludeAllergens: on ? filter.excludeAllergens.filter((x) => x !== a.id) : [...filter.excludeAllergens, a.id] }, `ex-${a.id}`), `ex-${a.id}`);
          }),
        ),
      ),
    ),
    h(
      'div',
      { class: 'row' },
      h('p', { class: 'grow muted', role: 'status', 'aria-live': 'polite', 'data-testid': 'result-line' }, `${shown.length} ${shown.length === 1 ? 'recipe' : 'recipes'}${names.length ? ` · ${names.join(', ')}` : ''}`),
      names.length ? btn('Clear filters', () => setFilter(emptyFilter(), 'search'), 'raised') : null,
    ),
    list,
    h('p', { class: 'about' }, 'Ingredient-scanning help only, not medical advice. ', btn('Details', openFlagsInfo, 'link')),
  );
}

// ------------------------------------------------------------------ Add sheet and import

type AddMode = 'menu' | 'web' | 'youtube' | 'paste';
let importToken = 0;

function openAdd(prefill?: { mode: 'web' | 'youtube' | 'paste'; value: string }): void {
  let mode: AddMode = prefill?.mode ?? 'menu';
  let value = prefill?.value ?? '';
  let error = '';
  let busy = false;
  let unreachable = false;
  const body = h('div', { class: 'view' });
  let dialogClose: () => void = () => undefined;

  const finish = (rv: Review) => {
    dialogClose();
    review = rv;
    go({ kind: 'review' });
  };

  const run = async (kind: 'web' | 'youtube') => {
    const url = value.trim();
    if (kind === 'youtube' ? !youtubeId(url) : !isHttpsUrl(url)) {
      error = kind === 'youtube' ? (isHttpsUrl(url) ? 'That is not a YouTube link' : 'Use a https:// link') : 'Use a https:// link';
      draw('url');
      return;
    }
    error = '';
    unreachable = false;
    busy = true;
    const token = ++importToken;
    draw('url');
    try {
      const res = await sa.recipes.importUrl(url);
      if (token !== importToken) return;
      const d = res.draft;
      const where = d.source_kind === 'youtube' ? `YouTube${d.source_author ? ` · ${d.source_author}` : ''}` : hostOf(d.source_url) || 'the web';
      const slow = d.tier !== 'json-ld';
      finish(newReview(fromDraft(d), { banner: `Imported from ${where} · ${d.tier === 'json-ld' ? 'Structured data' : d.tier === 'youtube' ? 'From description, check carefully' : 'Page text, check carefully'}`, slow, dirty: true }));
    } catch (err) {
      if (token !== importToken) return;
      busy = false;
      const code = errCode(err);
      if (code === 'INVALID_PARAMS' || code === 'SCOPE_DENIED') error = 'That link cannot be imported.';
      else if (code === 'NOT_FOUND') error = 'No recipe found on that page. Try pasting the text.';
      else if (code === 'RATE_LIMITED') error = 'Too many imports just now. Wait a minute, or paste the text.';
      else {
        error = 'Could not reach your Mini PC. Paste the recipe text instead; it works offline.';
        unreachable = true;
      }
      draw('url');
    }
  };

  function draw(focus?: string): void {
    const offline = !navigator.onLine;
    const kids: Child[] = [];
    if (mode === 'menu') {
      kids.push(
        h('h2', { id: 'add-title' }, 'Add a recipe'),
        h('p', { class: 'muted small' }, 'Drafts are not kept if you close the app.'),
        optionButton('Web page URL', offline, () => ((mode = 'web'), (value = ''), draw('url')), 'add-web'),
        optionButton('YouTube URL', offline, () => ((mode = 'youtube'), (value = ''), draw('url')), 'add-youtube'),
        offline ? h('p', { class: 'muted small' }, 'Web and YouTube import need a connection to your Mini PC. Paste text still works.') : null,
        optionButton('Paste text', false, () => ((mode = 'paste'), (value = ''), draw('paste')), 'add-paste'),
        optionButton('Write from scratch', false, () => finish(newReview(emptyInput(), { dirty: false })), 'add-blank'),
        btn('Cancel', () => dialogClose(), 'raised'),
      );
    } else if (mode === 'paste') {
      kids.push(
        h('h2', { id: 'add-title' }, 'Paste text'),
        h('div', { class: 'field' }, h('label', { for: 'paste' }, 'Recipe text'), h('textarea', { id: 'paste', rows: 10, value, 'data-dlg': 'paste', oninput: (e: Event) => (value = (e.target as HTMLTextAreaElement).value) })),
        h('p', { class: 'error', role: 'alert' }, error),
        h(
          'div',
          { class: 'row' },
          btn(
            'Parse',
            () => {
              if (!value.trim()) {
                error = 'Paste or type the recipe, then tap Parse.';
                draw('paste');
                return;
              }
              const p = parsePaste(value);
              finish(newReview(p.draft, { banner: 'Pasted text · parsed on this phone', warnings: p.warnings, dirty: true }));
            },
            'primary',
            { 'data-testid': 'parse' },
          ),
          btn('Back', () => ((mode = 'menu'), (error = ''), draw()), 'raised'),
        ),
      );
    } else {
      const label = mode === 'youtube' ? 'YouTube link' : 'Link';
      kids.push(
        h('h2', { id: 'add-title' }, mode === 'youtube' ? 'YouTube URL' : 'Web page URL'),
        h('div', { class: 'field' }, h('label', { for: 'url' }, label), h('input', { id: 'url', type: 'url', inputMode: 'url', value, disabled: busy, autocomplete: 'off', 'data-dlg': 'url', 'aria-invalid': error ? 'true' : 'false', oninput: (e: Event) => (value = (e.target as HTMLInputElement).value) })),
        h('p', { class: 'error', role: 'alert', 'data-testid': 'import-error' }, error),
        busy ? h('p', { role: 'status', 'aria-busy': 'true' }, 'Fetching… (uses your Mini PC)') : null,
        h(
          'div',
          { class: 'row' },
          busy
            ? btn('Cancel', () => ((importToken += 1), (busy = false), draw('url')), 'raised')
            : btn('Import', () => void run(mode as 'web' | 'youtube'), 'primary', { 'data-testid': 'import' }),
          unreachable ? btn('Paste text', () => ((mode = 'paste'), (value = ''), (error = ''), draw('paste')), 'raised') : null,
          busy ? null : btn('Back', () => ((mode = 'menu'), (error = ''), (unreachable = false), draw()), 'raised'),
        ),
      );
    }
    body.replaceChildren(...(kids.filter(Boolean) as Node[]));
    if (focus) body.querySelector<HTMLElement>(`[data-dlg="${focus}"]`)?.focus();
  }

  const dlg = openDialog('add-title', () => body);
  dialogClose = () => dlg.close();
  dlg.addEventListener('close', () => {
    importToken += 1;
    document.querySelector<HTMLElement>('[data-fk="add"]')?.focus();
  });
  draw(prefill ? (mode === 'paste' ? 'paste' : 'url') : undefined);
}

function optionButton(label: string, disabled: boolean, onclick: () => void, testid: string): HTMLElement {
  return h('button', { type: 'button', class: 'wide', disabled, onclick, 'data-testid': testid }, label);
}

function fromDraft(d: RecipeDraft): RecipeInput {
  const ingredients: Ingredient[] = d.ingredients.slice(0, 200).flatMap((i) => {
    const name = i.name.trim().slice(0, LIMITS.ingredient);
    if (!name) return [];
    const out: Ingredient = { name };
    if (typeof i.qty === 'number' && i.qty > 0) out.qty = i.qty;
    if (i.unit) out.unit = i.unit.slice(0, 20);
    if (i.note) out.note = i.note.slice(0, 200);
    return [out];
  });
  return {
    ...emptyInput(),
    title: d.title.slice(0, LIMITS.title),
    yield_servings: d.yield_servings && d.yield_servings > 0 ? d.yield_servings : null,
    prep_min: d.prep_min && d.prep_min > 0 ? d.prep_min : null,
    cook_min: d.cook_min && d.cook_min > 0 ? d.cook_min : null,
    tags: d.tags.slice(0, 20).map((t) => t.slice(0, 40)),
    ingredients,
    steps: d.steps.slice(0, 200).flatMap((s) => {
      const text = s.text.trim().slice(0, LIMITS.step);
      if (!text) return [];
      return [typeof s.timestamp_s === 'number' && Number.isInteger(s.timestamp_s) && s.timestamp_s >= 0 ? { text, timestamp_s: s.timestamp_s } : { text }];
    }),
    source_kind: d.source_kind,
    source_url: isHttpsUrl(d.source_url) ? d.source_url : '',
    source_author: d.source_author.slice(0, 120),
  };
}

// ------------------------------------------------------------------ Draft Review

function numOrNull(text: string, max: number, whole = false): number | null {
  const t = text.trim();
  if (!/^\d+(\.\d)?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 && n <= max && (!whole || Number.isInteger(n)) ? n : null;
}

function flagLine(flags: IngredientFlag[]): HTMLElement[] {
  const out: HTMLElement[] = flags.map((f) => h('p', { class: 'flag' }, f.text));
  const avoided = flags.filter((f) => f.avoided);
  if (avoided.length) out.push(h('p', { class: 'flag avoid' }, `${AVOID_TEXT}: ${avoided.map((f) => f.label).join(', ')}`));
  const swaps = swapIdeas(flags);
  if (swaps.length) out.push(h('p', { class: 'flag swap' }, `ⓘ Swap idea: ${swaps.join('; ')}`));
  return out;
}

function reviewView(rv: Review): HTMLElement {
  const d = rv.input;
  const touch = () => {
    rv.dirty = true;
    refreshDerived();
  };
  const flagBoxes: { box: HTMLElement; ing: Ingredient }[] = [];
  const summary = h('div', { 'data-testid': 'flags-summary' });
  const saveBtn = h('button', { type: 'button', class: 'primary', 'data-testid': 'save', onclick: () => void save(rv) }, rv.id ? 'Save changes' : 'Save');
  const reason = h('p', { class: 'muted small', 'data-testid': 'save-reason' });

  function refreshDerived(): void {
    for (const fb of flagBoxes) fb.box.replaceChildren(...flagLine(ingredientFlags(fb.ing, avoid)));
    summary.replaceChildren(badgeStrip(d));
    const why = saveBlocker(d);
    saveBtn.disabled = why !== null || rv.saving;
    reason.textContent = why ?? '';
  }

  const text = (id: string, label: string, value: string, set: (v: string) => void, opts: Record<string, unknown> = {}): HTMLElement =>
    h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type: 'text', value, oninput: (e: Event) => ((set((e.target as HTMLInputElement).value), touch())), ...opts }));

  const num = (id: string, label: string, value: number | null, set: (n: number | null) => void, max: number, whole: boolean): HTMLElement => {
    const err = h('p', { class: 'error', role: 'alert' });
    return h(
      'div',
      { class: 'field' },
      h('label', { for: id }, label),
      h('input', {
        id,
        type: 'text',
        inputMode: 'numeric',
        value: value === null ? '' : String(value),
        oninput: (e: Event) => {
          const el = e.target as HTMLInputElement;
          const t = el.value.trim();
          const n = t === '' ? null : numOrNull(t, max, whole);
          el.setAttribute('aria-invalid', String(t !== '' && n === null));
          err.textContent = t !== '' && n === null ? `Enter a number up to ${max}` : '';
          if (t === '' || n !== null) {
            set(n);
            touch();
          }
        },
      }),
      err,
    );
  };

  const move = <T,>(arr: T[], i: number, by: -1 | 1): boolean => {
    const j = i + by;
    if (j < 0 || j >= arr.length) return false;
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
    return true;
  };

  const ingRows = d.ingredients.map((ing, i) => {
    const box = h('div', { 'aria-live': 'polite' });
    flagBoxes.push({ box, ing });
    const n = i + 1;
    return h(
      'fieldset',
      { class: 'edit-row', 'data-testid': 'ingredient-row' },
      h('legend', null, `Ingredient ${n}`),
      h(
        'div',
        { class: 'grid3' },
        h('div', { class: 'field' }, h('label', { for: `iq${i}` }, 'Quantity'), h('input', { id: `iq${i}`, type: 'text', inputMode: 'decimal', value: ing.qty === undefined ? '' : fmtQty(ing.qty).text, oninput: (e: Event) => {
          const el = e.target as HTMLInputElement;
          const q = parseQtyText(el.value);
          el.setAttribute('aria-invalid', String(q === null));
          if (q === null) return;
          if (q === undefined) delete ing.qty;
          else ing.qty = q;
          touch();
        } })),
        h('div', { class: 'field' }, h('label', { for: `iu${i}` }, 'Unit'), h('input', { id: `iu${i}`, type: 'text', value: ing.unit ?? '', maxLength: 20, oninput: (e: Event) => {
          const v = (e.target as HTMLInputElement).value.trim();
          if (v) ing.unit = v;
          else delete ing.unit;
          touch();
        } })),
        h('div', { class: 'field' }, h('label', { for: `in${i}` }, 'Name'), h('input', { id: `in${i}`, type: 'text', value: ing.name, maxLength: LIMITS.ingredient, 'data-fk': `ing-${i}`, oninput: (e: Event) => ((ing.name = (e.target as HTMLInputElement).value), touch()) })),
      ),
      text(`ino${i}`, 'Note', ing.note ?? '', (v) => (v.trim() ? (ing.note = v) : delete ing.note), { maxLength: 200 }),
      box,
      h(
        'div',
        { class: 'row' },
        btn('↑', () => (move(d.ingredients, i, -1) && ((rv.dirty = true), rerender(`ing-${i - 1}`))), 'raised', { 'aria-label': `Move ingredient ${n} up`, disabled: i === 0 }),
        btn('↓', () => (move(d.ingredients, i, 1) && ((rv.dirty = true), rerender(`ing-${i + 1}`))), 'raised', { 'aria-label': `Move ingredient ${n} down`, disabled: i === d.ingredients.length - 1 }),
        btn('Remove', () => {
          d.ingredients.splice(i, 1);
          rv.dirty = true;
          rerender('add-ing');
        }, 'danger', { 'aria-label': `Remove ingredient ${n}: ${ing.name || 'empty'}` }),
      ),
    );
  });

  const isYt = d.source_kind === 'youtube';
  const stepRows = d.steps.map((st, i) => {
    const n = i + 1;
    return h(
      'fieldset',
      { class: 'edit-row', 'data-testid': 'step-row' },
      h('legend', null, `Step ${n}`),
      h('div', { class: 'field' }, h('label', { for: `st${i}` }, 'Instruction'), h('textarea', { id: `st${i}`, rows: 3, value: st.text, maxLength: LIMITS.step, 'data-fk': `step-${i}`, oninput: (e: Event) => ((st.text = (e.target as HTMLTextAreaElement).value), touch()) })),
      isYt && st.timestamp_s !== undefined
        ? h(
            'div',
            { class: 'field' },
            h('label', { for: `stt${i}` }, `Video time (m:ss) · ▶ ${fmtClock(st.timestamp_s)}`),
            h('input', { id: `stt${i}`, type: 'text', value: fmtClock(st.timestamp_s), oninput: (e: Event) => {
              const el = e.target as HTMLInputElement;
              const sec = parseClock(el.value);
              const bad = sec === null || sec > 86_399;
              el.setAttribute('aria-invalid', String(bad));
              rv.timeErrors[i] = bad ? 'Enter a time like 2:15' : '';
              errBox.textContent = Object.values(rv.timeErrors).find(Boolean) ?? '';
              if (!bad) {
                st.timestamp_s = sec;
                touch();
              }
            } }),
          )
        : null,
      h(
        'div',
        { class: 'row' },
        btn('↑', () => (move(d.steps, i, -1) && ((rv.dirty = true), rerender(`step-${i - 1}`))), 'raised', { 'aria-label': `Move step ${n} up`, disabled: i === 0 }),
        btn('↓', () => (move(d.steps, i, 1) && ((rv.dirty = true), rerender(`step-${i + 1}`))), 'raised', { 'aria-label': `Move step ${n} down`, disabled: i === d.steps.length - 1 }),
        btn('Remove', () => {
          d.steps.splice(i, 1);
          rv.dirty = true;
          rerender('add-step');
        }, 'danger', { 'aria-label': `Remove step ${n}` }),
      ),
    );
  });
  const errBox = h('p', { class: 'error', role: 'alert' });

  const pasteMore = h('textarea', { id: 'more', rows: 5 });
  const discard = () => {
    review = null;
    go({ kind: 'library' }, 'add');
  };

  const view = h(
    'div',
    { class: 'view', 'data-testid': 'review' },
    h('div', { class: 'bar' }, title(rv.id ? 'Edit recipe' : 'Review recipe'), btn('✕ Discard', () => (rv.dirty ? ((rv.confirmDiscard = true), rerender('keep')) : discard()), 'raised', { 'data-testid': 'discard' }), saveBtn),
    rv.confirmDiscard
      ? h('div', { class: 'card', role: 'alertdialog', 'aria-label': 'Discard changes?' }, h('p', null, 'Discard changes?'), h('div', { class: 'row' }, btn('Keep editing', () => ((rv.confirmDiscard = false), rerender('title')), 'raised', { 'data-fk': 'keep' }), btn('Discard', discard, 'danger', { 'data-testid': 'confirm-discard' })))
      : null,
    reason,
    rv.banner ? h('p', { class: 'notice', 'data-testid': 'banner' }, `ⓘ ${rv.banner}.${rv.slow ? ' Some lines may be wrong.' : ''} Check the details, then save.`) : null,
    ...rv.warnings.map((w) => h('p', { class: 'notice' }, `ⓘ ${w}`)),
    h(
      'div',
      { class: 'card' },
      text('f-title', 'Title (required)', d.title, (v) => (d.title = v), { maxLength: LIMITS.title }),
      h('div', { class: 'grid3' }, num('f-serv', 'Servings', d.yield_servings, (n) => (d.yield_servings = n), 999, false), num('f-prep', 'Prep min', d.prep_min, (n) => (d.prep_min = n), 100_000, true), num('f-cook', 'Cook min', d.cook_min, (n) => (d.cook_min = n), 100_000, true)),
      h(
        'div',
        { class: 'field' },
        h('label', { for: 'f-course' }, 'Course'),
        h('select', { id: 'f-course', onchange: (e: Event) => ((d.course = (e.target as HTMLSelectElement).value), touch()) }, h('option', { value: '' }, 'None'), ...COURSES.map((c) => h('option', { value: c, selected: d.course === c }, c))),
      ),
      text('f-tags', 'Tags (comma separated)', d.tags.join(', '), (v) => (d.tags = v.split(',').map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 20))),
      d.source_kind === 'paste' || d.source_kind === 'manual'
        ? text('f-src', 'Source link (https, optional)', d.source_url, (v) => (d.source_url = isHttpsUrl(v.trim()) ? v.trim() : ''), { inputMode: 'url' })
        : h('p', { class: 'muted small' }, `Source: ${hostOf(d.source_url) || 'the web'}`),
    ),
    h(
      'div',
      { class: 'card' },
      h('h2', null, `Ingredients (${d.ingredients.length})`),
      d.ingredients.length ? null : h('p', { class: 'muted' }, 'Nothing found: add one.'),
      ...ingRows,
      h(
        'div',
        { class: 'row' },
        btn('+ Add ingredient', () => {
          d.ingredients.push({ name: '' });
          rv.dirty = true;
          rerender(`ing-${d.ingredients.length - 1}`);
        }, 'raised', { 'data-fk': 'add-ing', 'data-testid': 'add-ingredient' }),
      ),
      h(
        'details',
        null,
        h('summary', { style: 'min-height:48px;display:flex;align-items:center' }, 'Paste more'),
        h('div', { class: 'field' }, h('label', { for: 'more' }, 'Ingredient lines to add'), pasteMore),
        btn('Add lines', () => {
          const p = parsePaste(`Ingredients\n${pasteMore.value}`);
          if (!p.draft.ingredients.length) return toast('No ingredient lines found.', 'error');
          d.ingredients.push(...p.draft.ingredients);
          rv.dirty = true;
          rerender(`ing-${d.ingredients.length - 1}`);
        }, 'raised'),
      ),
    ),
    h(
      'div',
      { class: 'card' },
      h('h2', null, `Steps (${d.steps.length})`),
      d.steps.length ? null : h('p', { class: 'muted' }, 'Nothing found: add one.'),
      ...stepRows,
      errBox,
      btn('+ Add step', () => {
        d.steps.push({ text: '' });
        rv.dirty = true;
        rerender(`step-${d.steps.length - 1}`);
      }, 'raised', { 'data-fk': 'add-step', 'data-testid': 'add-step' }),
    ),
    h(
      'div',
      { class: 'card' },
      h('h2', null, 'Flags summary'),
      summary,
      h('p', { class: 'about' }, 'Ingredient-scanning help only, not medical advice. ', btn('Details', openFlagsInfo, 'link')),
      h('div', { class: 'field' }, h('label', { for: 'f-note' }, 'Your note (optional)'), h('textarea', { id: 'f-note', rows: 2, maxLength: 2000, value: d.dietary_notes, oninput: (e: Event) => ((d.dietary_notes = (e.target as HTMLTextAreaElement).value), (rv.dirty = true)) })),
      h('p', { class: 'muted small' }, 'A note never hides an allergen flag.'),
    ),
    h('p', { class: 'error', role: 'alert', 'data-testid': 'save-error' }, rv.error),
  );
  refreshDerived();
  return view;
}

async function save(rv: Review): Promise<void> {
  const why = saveBlocker(rv.input);
  if (why || rv.saving) return;
  rv.saving = true;
  try {
    const data = toRecord(rv.input);
    const res = rv.id ? await sa.data.update<Record<string, unknown>>(COLLECTION, rv.id, data) : await sa.data.create<Record<string, unknown>>(COLLECTION, data);
    const saved = normalizeRecipe(res.record);
    recipes = [...recipes.filter((r) => r.id !== saved.id), saved];
    review = null;
    toast(res.pending ? 'Saved on this phone; it will sync when you are online.' : 'Saved to Recipe Book');
    openCook(saved.id);
  } catch (err) {
    rv.saving = false;
    rv.error = errCode(err) === 'OFFLINE_QUEUED' ? 'Saved offline; it will sync when you are back online.' : `Could not save: ${(err as Error).message ?? 'try again'}`;
    const box = main.querySelector('[data-testid="save-error"]');
    if (box) box.textContent = rv.error;
  }
}

// ------------------------------------------------------------------ Cook View

function openCook(id: string): void {
  if (!cook || cook.id !== id) cook = { id, factor: 1, checks: new Set(), active: null, denied: false, confirmDelete: false, live: '', scaleError: '' };
  go({ kind: 'cook' });
}

async function launch(url: string): Promise<'ok' | 'denied' | 'failed'> {
  try {
    await sa.call('launcher.open', { target: url }, { timeoutMs: 60_000 });
    return 'ok';
  } catch (err) {
    const code = errCode(err);
    const denied = code === 'SCOPE_DENIED' || code === 'PERMISSION_DENIED';
    toast(denied ? 'Opening links is off for Recipe Book. Turn it on in Settings → Permissions.' : "Couldn't open that link.", 'error');
    return denied ? 'denied' : 'failed';
  }
}

function cookView(r: Recipe, c: Cook): HTMLElement {
  const base = r.yield_servings;
  const shown = base ? round(base * c.factor, 1) : round(c.factor, 1);
  const setFactor = (f: number, fk: string) => {
    c.factor = f;
    c.scaleError = '';
    const s = base ? round(base * f, 1) : round(f, 1);
    c.live = `Scaled to ${s} ${s === 1 ? 'serving' : 'servings'}`;
    rerender(fk);
  };
  const setServings = (n: number, fk: string) => setFactor(scaleFactor(base, n), fk);
  const stepTo = (delta: number) => {
    const n = Math.round(shown) + delta;
    if (n < 1 || n > LIMITS.servingsMax) return;
    setServings(n, delta < 0 ? 'dec' : 'inc');
  };

  const heading = h('h2', { 'aria-live': 'polite' }, '');
  const items: { box: HTMLInputElement; label: HTMLElement }[] = [];
  const updateHeading = () => (heading.textContent = `Ingredients (${c.checks.size} of ${r.ingredients.length} checked)`);

  const lis: HTMLElement[] = [];
  let lastGroup: string | undefined;
  r.ingredients.forEach((ing, i) => {
    if (ing.group && ing.group !== lastGroup) lis.push(h('li', { role: 'presentation' }, h('h3', null, ing.group)));
    lastGroup = ing.group;
    const line = scaleIngredient(ing, c.factor);
    const flags = ingredientFlags(ing, avoid);
    const lines = flagLine(flags);
    const descId = `fl-${i}`;
    const box = h('input', { type: 'checkbox', checked: c.checks.has(i), 'aria-describedby': lines.length ? descId : null, 'data-testid': 'ing-check' });
    const label = h('label', { class: `check${c.checks.has(i) ? ' done' : ''}` }, box, h('span', { class: 'text' }, line.approx ? `about ${line.text}` : line.text));
    box.addEventListener('change', () => {
      if (box.checked) c.checks.add(i);
      else c.checks.delete(i);
      label.classList.toggle('done', box.checked);
      updateHeading();
    });
    items.push({ box, label });
    lis.push(h('li', null, label, lines.length ? h('div', { id: descId }, ...lines) : null));
  });
  updateHeading();

  const yt = r.source_kind === 'youtube';
  const stepItems = r.steps.map((s, i) => {
    const on = c.active === i;
    const link = yt ? stepLink(r.source_url, s.timestamp_s) : null;
    const chip =
      link && s.timestamp_s !== undefined
        ? c.denied
          ? h('button', { type: 'button', disabled: true, class: 'raised' }, `Watch ${fmtClock(s.timestamp_s)} (needs permission)`)
          : h(
              'button',
              {
                type: 'button',
                class: 'raised',
                'data-testid': 'step-chip',
                'aria-label': `Watch step ${i + 1} at ${fmtClock(s.timestamp_s)} on YouTube`,
                onclick: async () => {
                  if ((await launch(link)) === 'denied') {
                    c.denied = true;
                    rerender(`step-${i}`);
                  }
                },
              },
              `▶ Watch ${fmtClock(s.timestamp_s)}`,
            )
        : null;
    return h(
      'li',
      null,
      h('button', { type: 'button', class: 'step', 'aria-current': on ? 'step' : null, 'data-fk': `step-${i}`, 'data-testid': 'step', onclick: () => ((c.active = on ? null : i), rerender(`step-${i}`)) }, h('span', { class: 'no' }, on ? `Now · ${i + 1}` : String(i + 1)), s.text),
      chip,
    );
  });

  const sourceLine =
    r.source_kind === 'web' || r.source_kind === 'youtube'
      ? isHttpsUrl(r.source_url)
        ? btn(`Source: ${r.source_kind === 'youtube' && r.source_author ? r.source_author : hostOf(r.source_url)} ↗`, () => void launch(r.source_url), 'link', { 'data-testid': 'source' })
        : null
      : h('p', { class: 'muted small' }, r.source_kind === 'paste' ? 'Source: pasted text' : 'Source: written by you');

  const meta = [r.course, r.prep_min ? `Prep ${r.prep_min}` : '', r.cook_min ? `Cook ${r.cook_min}` : '', base ? `${base} servings` : ''].filter(Boolean).join(' · ');

  return h(
    'div',
    { class: 'view', 'data-testid': 'cook' },
    h('div', { class: 'bar' }, btn('← Recipes', () => go({ kind: 'library' }, `row-${r.id}`), 'raised', { 'data-testid': 'back' })),
    h('div', { class: 'bar' }, title(r.title), btn(r.favorite ? '★ Favorite' : '☆ Favorite', () => void toggleFavorite(r), 'raised', { 'aria-pressed': String(r.favorite), 'data-testid': 'favorite' })),
    sourceLine,
    meta ? h('p', { class: 'muted' }, meta) : null,
    badgeStrip(r),
    h('p', { class: 'about', 'data-testid': 'short-disclaimer' }, 'Ingredient-scanning help only, not medical advice. ', btn('About these flags', openFlagsInfo, 'link', { 'data-testid': 'about-flags' })),
    r.dietary_notes ? h('p', { class: 'notice' }, `ⓘ Your note: ${r.dietary_notes}`) : null,
    h(
      'div',
      { class: 'card' },
      h('h2', null, 'Servings'),
      h('div', { class: 'pills', role: 'radiogroup', 'aria-label': 'Scale' }, ...SCALE_PRESETS.map((p) => h('button', { type: 'button', class: 'pill', role: 'radio', 'aria-checked': String(Math.abs(c.factor - p.factor) < 1e-9), 'data-fk': `scale-${p.label}`, onclick: () => setFactor(p.factor, `scale-${p.label}`) }, p.label))),
      h(
        'div',
        { class: 'stepper' },
        btn('−', () => stepTo(-1), 'raised', { 'aria-label': 'Fewer servings', 'data-fk': 'dec' }),
        h('input', { id: 'servings', type: 'text', inputMode: 'numeric', value: String(shown), 'aria-label': 'Servings', 'data-fk': 'servings', 'data-testid': 'servings', 'aria-invalid': String(Boolean(c.scaleError)), onchange: (e: Event) => {
          const n = parseServings((e.target as HTMLInputElement).value);
          if (n === null) {
            c.scaleError = 'Enter 1 to 99';
            rerender('servings');
          } else setServings(n, 'servings');
        } }),
        btn('+', () => stepTo(1), 'raised', { 'aria-label': 'More servings', 'data-fk': 'inc' }),
        h('span', { class: 'muted' }, base ? `${fmtFactor(c.factor)} of ${base}` : fmtFactor(c.factor)),
      ),
      h('p', { class: 'error', role: 'alert' }, c.scaleError),
      h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' }, c.live),
    ),
    h(
      'div',
      { class: 'card' },
      heading,
      r.ingredients.length ? h('ul', { class: 'ingredients', 'data-testid': 'ingredients' }, ...lis) : h('p', { class: 'muted' }, 'No ingredients saved.'),
      btn('Reset checks', () => ((c.checks = new Set()), rerender('title')), 'raised'),
    ),
    h('div', { class: 'card' }, h('h2', null, 'Steps'), r.steps.length ? h('ol', { class: 'steps', 'data-testid': 'steps' }, ...stepItems) : h('p', { class: 'muted' }, 'No steps saved.')),
    r.notes ? h('div', { class: 'card' }, h('h2', null, 'Notes'), h('p', null, r.notes)) : null,
    c.confirmDelete
      ? h('div', { class: 'card', role: 'alertdialog', 'aria-label': 'Delete recipe?' }, h('p', null, `Delete “${r.title}”?`), h('div', { class: 'row' }, btn('Keep it', () => ((c.confirmDelete = false), rerender('title')), 'raised'), btn('Delete', () => void remove(r), 'danger', { 'data-testid': 'confirm-delete' })))
      : h('div', { class: 'row' }, btn('Edit', () => editRecipe(r), 'raised', { 'data-testid': 'edit' }), btn('Delete', () => ((c.confirmDelete = true), rerender('title')), 'danger')),
  );
}

function editRecipe(r: Recipe): void {
  const { id, ...rest } = r;
  review = newReview(structuredClone(rest), { id, dirty: false });
  go({ kind: 'review' });
}

async function toggleFavorite(r: Recipe): Promise<void> {
  const next = !r.favorite;
  recipes = recipes.map((x) => (x.id === r.id ? { ...x, favorite: next } : x));
  rerender('favorite');
  try {
    await sa.data.update(COLLECTION, r.id, { favorite: next });
  } catch (err) {
    if (errCode(err) !== 'OFFLINE_QUEUED') {
      recipes = recipes.map((x) => (x.id === r.id ? { ...x, favorite: !next } : x));
      toast('Could not update the favorite.', 'error');
      rerender('favorite');
    }
  }
}

async function remove(r: Recipe): Promise<void> {
  try {
    await sa.data.delete(COLLECTION, r.id);
    recipes = recipes.filter((x) => x.id !== r.id);
    cook = null;
    toast('Recipe deleted');
    go({ kind: 'library' }, 'add');
  } catch {
    toast('Could not delete the recipe.', 'error');
  }
}

// ------------------------------------------------------------------ Dietary profile

let profileSave: Promise<void> = Promise.resolve();

function saveAvoid(next: string[]): void {
  avoid = next;
  profileSave = profileSave.then(async () => {
    try {
      if (profileId) await sa.data.update(PROFILE_COLLECTION, profileId, { avoid_ids: next, updated_by: 'recipes' });
      else {
        const res = await sa.data.create<{ id: string }>(PROFILE_COLLECTION, { avoid_ids: next, updated_by: 'recipes' });
        profileId = res.record.id;
      }
    } catch (err) {
      if (errCode(err) !== 'OFFLINE_QUEUED') toast('Could not save your avoid list.', 'error');
    }
  });
}

function settingsView(): HTMLElement {
  return h(
    'div',
    { class: 'view', 'data-testid': 'settings' },
    h('div', { class: 'bar' }, btn('← Recipes', () => go({ kind: 'library' }, 'open-settings'), 'raised')),
    title('Dietary profile'),
    h('p', { class: 'muted' }, 'Your avoid list is shared with EatWell: change it in either app and both update.'),
    profileNote ? h('p', { class: 'notice' }, profileNote) : null,
    h('p', { class: 'about' }, h('strong', null, NUTRITION_DISCLAIMER)),
    ...avoidGroups().map((g) =>
      h(
        'fieldset',
        { class: 'group' },
        h('legend', null, g.category),
        h(
          'div',
          { class: 'pills' },
          ...g.items.map((it) => {
            const box = h('input', {
              type: 'checkbox',
              checked: avoid.includes(it.id),
              'data-testid': `avoid-${it.id}`,
              onchange: (e: Event) => {
                const on = (e.target as HTMLInputElement).checked;
                saveAvoid(on ? [...new Set([...avoid, it.id])] : avoid.filter((x) => x !== it.id));
              },
            });
            return h('label', { class: 'check', style: 'min-height:48px;font-weight:500', title: it.hint }, box, it.label);
          }),
        ),
      ),
    ),
  );
}

// ------------------------------------------------------------------ routes, share, boot

function openRoute(route: string): void {
  const r = parseRoute(route);
  if (!r) return;
  if (r.kind === 'recipe') {
    if (recipeById(r.id)) openCook(r.id);
    return;
  }
  // Only prefill: the owner taps Import (T-66).
  screen = { kind: 'library' };
  render();
  openAdd(r.url ? { mode: youtubeId(r.url) ? 'youtube' : 'web', value: r.url } : undefined);
}

function onShared(text: string): void {
  const c = classifyShared(text);
  if (screen.kind === 'review' && review?.dirty) return toast('Finish or discard this draft first, then share again.', 'error');
  screen = { kind: 'library' };
  render();
  if (c.kind === 'url') openAdd({ mode: youtubeId(c.url) ? 'youtube' : 'web', value: c.url });
  else openAdd({ mode: 'paste', value: c.text.slice(0, 20_000) });
}

async function boot(): Promise<void> {
  const ctx = await sa.ready;
  document.documentElement.dataset.theme = ctx.theme;
  void sa.app.setTitle('Recipe Book').catch(() => undefined);
  render();

  await sa.data.subscribe<Record<string, unknown>>(COLLECTION, (items) => {
    recipes = items.filter((r) => r.deleted !== true).map(normalizeRecipe);
    loaded = true;
    // Keep what the owner is typing; library and cook refresh in place.
    if (screen.kind === 'library' && !document.querySelector('dialog[open]')) render();
    else if (screen.kind === 'cook') render();
  });
  loaded = true;

  try {
    await sa.data.subscribe<Record<string, unknown>>(PROFILE_COLLECTION, (items) => {
      const rec = items.find((r) => r.deleted !== true);
      avoid = cleanAvoid(rec?.avoid_ids);
      profileId = typeof rec?.id === 'string' ? rec.id : null;
      if (screen.kind === 'library' && !document.querySelector('dialog[open]')) render();
    });
  } catch {
    profileNote = 'Sharing your avoid list with EatWell is off. Turn on Recipe Book’s dietary profile access in Settings → Permissions.';
  }

  sa.onShare((s) => {
    const text = [s.text, s.subject].find((t) => typeof t === 'string' && t.trim());
    if (text) onShared(text);
  });
  sa.app.onBack(() => {
    if (document.querySelector('dialog[open]')) return void document.querySelector<HTMLDialogElement>('dialog[open]')?.close();
    if (screen.kind === 'review' && review?.dirty && !review.confirmDiscard) {
      review.confirmDiscard = true;
      return rerender('keep');
    }
    review = null;
    go({ kind: 'library' }, 'add');
  });
  sa.app.onNavigate((e) => openRoute(e.route));
  const start = await sa.app.getContext();
  if (start.route && start.route !== '/') openRoute(start.route);
  render();
}

void boot().catch((err: Error) => {
  main.replaceChildren(h('p', { class: 'error', role: 'alert' }, `Recipe Book could not start: ${err.message}`));
});
