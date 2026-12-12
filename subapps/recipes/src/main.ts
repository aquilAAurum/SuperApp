// Recipe Book (SA-2026-016 R1, slice S3): Library, Add (web / YouTube / paste / blank), Draft Review,
// Cook View and Dietary Profile. Data: recipes_recipes + the shared core_dietary_profile through
// @superapp/sdk. Web/YouTube import goes through the shell (recipes.importUrl); paste works offline.
// DOM via createElement/textContent only: imported text is untrusted and never becomes markup (T-100).
import { BridgeError, connect, type BusEvent, type FoodProduct, type RecipeDraft } from '@superapp/sdk';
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
  cleanUpc,
  hostOf,
  ingredientFlags,
  ingredientFromProduct,
  ingredientHits,
  isHttpsUrl,
  LIMITS,
  normalizeRecipe,
  nutritionLine,
  parseClock,
  parseQtyText,
  parseRoute,
  parseServings,
  PROFILE_COLLECTION,
  productLine,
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
import { importPlan, importSummary, TOPIC_EXPORT } from './bridge.ts';
import { readBarcode } from './upc.ts';
import {
  boardGroups,
  CELL_TEXT,
  coverage,
  dishLine,
  draftOfEvent,
  emptyEventDraft,
  eventBlocker,
  eventRecord,
  EVENT_COURSES,
  EVENT_LIMITS,
  EVENT_STATUSES,
  EVENTS_COLLECTION,
  GUESTS_COLLECTION,
  groceryPayload,
  GUEST_RESTRICTIONS,
  isLowFodmap,
  isStaple,
  ITEMS_COLLECTION,
  LOW_FODMAP_IDS,
  lineText,
  matrixByGuest,
  menuPayload,
  mergeIngredients,
  nextSortOrder,
  normalizeEvent,
  normalizeGuest,
  normalizeItem,
  reorder,
  restrictionWords,
  sortEvents,
  suggestedServings,
  summarize,
  TOPIC_GROCERIES_SEND,
  TOPIC_MENU_SEND,
  UNDO_MS,
  type DishStatus,
  type EventCourse,
  type EventDraft,
  type EventItem,
  type GatheringEvent,
  type Guest,
} from './events.ts';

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
interface ToastAction { label: string; run: () => void; ms?: number }
/** A polite status toast. With an action (Undo, Open EatWell) it stays up for `ms` and pauses while that button has focus (B4.2). */
function toast(text: string, kind: 'ok' | 'error' = 'ok', action?: ToastAction): void {
  const t = document.getElementById('toast') as HTMLElement;
  const ms = action?.ms ?? 4000;
  const hide = () => (t.hidden = true);
  const arm = () => {
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(hide, ms);
  };
  t.dataset.kind = kind;
  t.replaceChildren(
    h(
      'div',
      { class: 'toast-row' },
      h('span', null, text),
      action
        ? h('button', { type: 'button', 'data-testid': 'toast-action', onclick: () => (hide(), action.run()), onfocus: () => window.clearTimeout(toastTimer), onblur: arm }, action.label)
        : null,
    ),
  );
  t.hidden = false;
  arm();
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
type Screen = { kind: 'library' } | { kind: 'cook' } | { kind: 'review' } | { kind: 'settings' } | { kind: 'events' } | { kind: 'event' };

let events: GatheringEvent[] = [];
let dishes: EventItem[] = [];
let guests: Guest[] = [];
let eventsLoaded = false;
let eventId = '';
/** Where the Cook View's back button goes (the Library, or the gathering it was opened from). */
let returnTo: Screen = { kind: 'library' };
/** False once the shell says the durable bus is not available on this version (B5.3). */
let sendAvailable = true;
let recipes: Recipe[] = [];
/** Every recipes_recipes id on this phone, deleted ones too: a migrated recipe the owner deleted is never brought back. */
const knownIds = new Set<string>();
/** True when this shell can look up packaged foods by barcode (API 1.5, `food.lookup`). */
let canLookup = false;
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
  main.replaceChildren(
    screen.kind === 'cook' && cook && recipeById(cook.id)
      ? cookView(recipeById(cook.id)!, cook)
      : screen.kind === 'review' && review
        ? reviewView(review)
        : screen.kind === 'settings'
          ? settingsView()
          : screen.kind === 'events'
            ? eventsView()
            : screen.kind === 'event' && evById(eventId)
              ? eventView(evById(eventId)!)
              : libraryView(),
  );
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
    'aria-describedby': 'q-hint',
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
          const hits = ingredientHits(r, filter.query);
          return h(
            'li',
            null,
            h(
              'button',
              { type: 'button', class: 'recipe-row', 'data-fk': `row-${r.id}`, 'data-testid': 'recipe-row', onclick: () => openCook(r.id) },
              h('span', { class: 'title' }, r.favorite ? `${r.title} ★ Favorite` : r.title),
              meta ? h('span', { class: 'muted small' }, meta) : null,
              hits.length ? h('span', { class: 'muted small', 'data-testid': 'ingredient-hit' }, `Has: ${hits.slice(0, 3).join(', ')}${hits.length > 3 ? ` +${hits.length - 3}` : ''}`) : null,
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
      h('p', { class: 'muted small', id: 'q-hint' }, 'Title, tag, ingredient, product or barcode'),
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
    tabBar('recipes'),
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
        optionButton('Import from EatWell', false, () => (dialogClose(), void importFromEatWell(true)), 'import-eatwell'),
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
      ing.product ? h('p', { class: 'muted small', 'data-testid': 'ingredient-product' }, productLine(ing.product)) : null,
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
        canLookup ? btn('+ Add by barcode', () => openBarcode(rv), 'raised', { 'data-fk': 'add-upc', 'data-testid': 'add-upc' }) : null,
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

function openCook(id: string, from: Screen = { kind: 'library' }): void {
  if (!cook || cook.id !== id) cook = { id, factor: 1, checks: new Set(), active: null, denied: false, confirmDelete: false, live: '', scaleError: '' };
  returnTo = from;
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
    lis.push(h('li', null, label, ing.product ? h('p', { class: 'muted small', 'data-testid': 'cook-product' }, productLine(ing.product)) : null, lines.length ? h('div', { id: descId }, ...lines) : null));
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
    h('div', { class: 'bar' }, btn(returnTo.kind === 'event' ? '← Gathering' : '← Recipes', () => go(returnTo, returnTo.kind === 'event' ? `dish-${dishes.find((d) => d.recipe_id === r.id && d.event_id === eventId)?.id ?? ''}` : `row-${r.id}`), 'raised', { 'data-testid': 'back' })),
    h('div', { class: 'bar' }, title(r.title), btn(r.favorite ? '★ Favorite' : '☆ Favorite', () => void toggleFavorite(r), 'raised', { 'aria-pressed': String(r.favorite), 'data-testid': 'favorite' })),
    sourceLine,
    meta ? h('p', { class: 'muted' }, meta) : null,
    r.nutrition && nutritionLine(r.nutrition) ? h('p', { class: 'muted small', 'data-testid': 'nutrition' }, nutritionLine(r.nutrition)) : null,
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
    h(
      'div',
      { class: 'card' },
      h('h2', null, 'EatWell and gatherings'),
      h(
        'div',
        { class: 'row' },
        sendAvailable ? btn('Send to Menu', () => openMenuSend({ title: r.title, date: '', rows: [{ recipeId: r.id, name: r.title, servings: Math.max(1, Math.round(shown)) }], scope: `recipe-${r.id}`, ideas: [] }), 'raised', { 'data-testid': 'send-menu', 'data-fk': 'send-menu' }) : null,
        sendAvailable ? btn('Send to Groceries', () => openGrocerySend({ label: r.title, scope: `recipe-${r.id}`, dishes: [{ key: r.id, title: r.title, recipe: r, servings: Math.max(1, Math.round(shown)), group: 'confirmed' }] }), 'raised', { 'data-testid': 'send-groceries', 'data-fk': 'send-groceries' }) : null,
        btn('Add to Event', () => openAddToEvent(r, Math.max(1, Math.round(shown))), 'raised', { 'data-testid': 'add-to-event', 'data-fk': 'add-to-event' }),
      ),
      sendAvailable ? null : h('p', { class: 'muted small' }, 'Sending to EatWell is not available on this version.'),
    ),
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

// ------------------------------------------------------------------ Events tab: gatherings (RB-5)

const evById = (id: string): GatheringEvent | undefined => events.find((e) => e.id === id);
const dishesOf = (id: string): EventItem[] => dishes.filter((d) => d.event_id === id);
const guestsOf = (id: string): Guest[] => guests.filter((g) => g.event_id === id);
const todayYmd = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const longDate = (ymd: string): string => (ymd ? new Date(`${ymd}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : 'No date');
const STATUS_WORD: Record<string, string> = { planning: 'Planning', finalized: 'Finalized', archived: 'Archived' };

function tabBar(active: 'recipes' | 'events'): HTMLElement {
  return h(
    'nav',
    { class: 'tabs', 'aria-label': 'Sections' },
    h('button', { type: 'button', 'aria-current': active === 'recipes' ? 'page' : null, 'data-fk': 'tab-recipes', 'data-testid': 'tab-recipes', onclick: () => go({ kind: 'library' }, 'tab-recipes') }, 'Recipes'),
    h('button', { type: 'button', 'aria-current': active === 'events' ? 'page' : null, 'data-fk': 'tab-events', 'data-testid': 'tab-events', onclick: () => go({ kind: 'events' }, 'tab-events') }, 'Events'),
  );
}

/** A write that never blocks the screen: offline-queued counts as saved (local-first). */
async function write(p: Promise<unknown>): Promise<boolean> {
  try {
    await p;
    return true;
  } catch (err) {
    if (errCode(err) === 'OFFLINE_QUEUED') return true;
    toast('Could not save that change. It will retry.', 'error');
    return false;
  }
}

function eventsView(): HTMLElement {
  const { upcoming, past } = sortEvents(events, todayYmd());
  const row = (e: GatheringEvent) =>
    h(
      'li',
      null,
      h(
        'button',
        { type: 'button', class: 'recipe-row', 'data-fk': `ev-${e.id}`, 'data-testid': 'event-row', onclick: () => openEvent(e.id) },
        h('span', { class: 'title' }, e.title),
        h('span', { class: 'muted small' }, [longDate(e.date), e.headcount ? `${e.headcount} guests` : 'Set headcount', STATUS_WORD[e.status]].join(' · ')),
      ),
    );
  return h(
    'div',
    { class: 'view', 'aria-busy': String(!eventsLoaded), 'data-testid': 'events' },
    h('div', { class: 'bar' }, title('Events'), btn('+ New gathering', () => openEventForm(), 'primary', { 'data-testid': 'new-event', 'data-fk': 'new-event' })),
    !eventsLoaded
      ? h('p', { class: 'muted' }, 'Loading gatherings…')
      : events.length === 0
        ? h('div', { class: 'card' }, h('p', null, 'No gatherings yet.'), btn('New gathering', () => openEventForm(), 'primary'))
        : h(
            'div',
            { class: 'view' },
            h('h2', null, `Upcoming (${upcoming.length})`),
            upcoming.length ? h('ul', { class: 'list', 'data-testid': 'upcoming' }, ...upcoming.map(row)) : h('p', { class: 'muted' }, 'Nothing upcoming.'),
            past.length ? h('h2', null, `Past (${past.length})`) : null,
            past.length ? h('ul', { class: 'list', 'data-testid': 'past' }, ...past.map(row)) : null,
          ),
    tabBar('events'),
  );
}

function openEvent(id: string): void {
  eventId = id;
  go({ kind: 'event' });
}

/** Native dialog whose content is redrawn from state: `draw` pushes the children; `data-dlg` keys restore focus. */
function sheet(opener: string, draw: (kids: Child[], close: () => void, redraw: (focus?: string) => void) => void): HTMLDialogElement {
  const body = h('div', { class: 'view' });
  let dlg: HTMLDialogElement | null = null;
  const redraw = (focus?: string): void => {
    const kids: Child[] = [];
    draw(kids, () => dlg?.close(), redraw);
    body.replaceChildren(...(kids.filter(Boolean) as Node[]));
    if (focus) body.querySelector<HTMLElement>(`[data-dlg="${focus}"]`)?.focus();
  };
  dlg = openDialog('dlg-title', () => body);
  dlg.addEventListener('close', () => {
    const back = main.querySelector<HTMLElement>(`[data-fk="${opener}"]`);
    if (back) back.focus();
  });
  redraw();
  body.querySelector<HTMLElement>('#dlg-title')?.focus();
  return dlg;
}
const dlgTitle = (text: string, close?: () => void): HTMLElement =>
  h('div', { class: 'bar' }, h('h2', { id: 'dlg-title', tabindex: '-1' }, text), close ? btn('✕', close, 'raised', { 'aria-label': 'Close', 'data-testid': 'dlg-close' }) : null);

function openEventForm(existing?: GatheringEvent): void {
  const d: EventDraft = existing ? draftOfEvent(existing) : emptyEventDraft();
  let confirmDelete = false;
  let saving = false;
  sheet(existing ? 'edit-event' : 'new-event', (kids, close, redraw) => {
    const why = eventBlocker(d);
    const field = (id: string, label: string, el: HTMLElement) => h('div', { class: 'field' }, h('label', { for: id }, label), el);
    kids.push(
      dlgTitle(existing ? 'Edit gathering' : 'New gathering', close),
      field('ev-title', 'Name (required)', h('input', { id: 'ev-title', type: 'text', value: d.title, maxLength: EVENT_LIMITS.title, 'data-dlg': 'title', 'data-testid': 'ev-title', oninput: (e: Event) => ((d.title = (e.target as HTMLInputElement).value), refresh()) })),
      field('ev-date', 'Date', h('input', { id: 'ev-date', type: 'date', value: d.date, 'data-testid': 'ev-date', oninput: (e: Event) => ((d.date = (e.target as HTMLInputElement).value), refresh()) })),
      field('ev-head', 'Headcount (1 to 200, optional)', h('input', { id: 'ev-head', type: 'text', inputMode: 'numeric', value: d.headcount, 'data-testid': 'ev-headcount', 'aria-invalid': String(Boolean(d.headcount.trim() && eventBlocker({ ...d, title: 'x' }))), oninput: (e: Event) => ((d.headcount = (e.target as HTMLInputElement).value), refresh()) })),
      field('ev-status', 'Status', h('select', { id: 'ev-status', onchange: (e: Event) => (d.status = (e.target as HTMLSelectElement).value as EventDraft['status']) }, ...EVENT_STATUSES.map((s) => h('option', { value: s, selected: d.status === s }, STATUS_WORD[s]!)))),
      field('ev-notes', 'Notes', h('textarea', { id: 'ev-notes', rows: 3, maxLength: EVENT_LIMITS.notes, value: d.notes, oninput: (e: Event) => (d.notes = (e.target as HTMLTextAreaElement).value) })),
      h('p', { class: 'error', role: 'alert', id: 'ev-reason' }, why ?? ''),
      h(
        'div',
        { class: 'row' },
        btn('Cancel', close, 'raised'),
        h('button', {
          type: 'button',
          class: 'primary',
          id: 'ev-save',
          'data-testid': 'ev-save',
          disabled: why !== null || saving,
          onclick: async () => {
            if (eventBlocker(d) || saving) return;
            saving = true;
            if (existing) {
              const ok = await write(sa.data.update(EVENTS_COLLECTION, existing.id, eventRecord(d)));
              if (ok) events = events.map((e) => (e.id === existing.id ? normalizeEvent({ ...e, ...eventRecord(d), id: e.id }) : e));
              close();
              rerender('edit-event');
            } else {
              try {
                const res = await sa.data.create<Record<string, unknown>>(EVENTS_COLLECTION, eventRecord(d));
                const created = normalizeEvent(res.record);
                events = [...events.filter((e) => e.id !== created.id), created];
                close();
                openEvent(created.id);
              } catch (err) {
                saving = false;
                if (errCode(err) === 'OFFLINE_QUEUED') close();
                else toast('Could not save that change. It will retry.', 'error');
              }
            }
          },
        }, 'Save'),
      ),
      existing
        ? confirmDelete
          ? h('div', { role: 'alertdialog', 'aria-label': 'Delete gathering?', class: 'card' }, h('p', null, `Delete “${existing.title}” with its dishes and guests?`), h('div', { class: 'row' }, btn('Keep it', () => ((confirmDelete = false), redraw('title')), 'raised'), btn('Delete', () => void deleteEvent(existing, close), 'danger', { 'data-testid': 'ev-confirm-delete' })))
          : btn('Delete gathering', () => ((confirmDelete = true), redraw()), 'danger', { 'data-testid': 'ev-delete' })
        : null,
    );
    function refresh(): void {
      const w = eventBlocker(d);
      const save = document.getElementById('ev-save') as HTMLButtonElement | null;
      if (save) save.disabled = w !== null;
      const r = document.getElementById('ev-reason');
      if (r) r.textContent = w ?? '';
    }
  });
}

async function deleteEvent(e: GatheringEvent, close: () => void): Promise<void> {
  const own = [...dishesOf(e.id).map((d) => [ITEMS_COLLECTION, d.id] as const), ...guestsOf(e.id).map((g) => [GUESTS_COLLECTION, g.id] as const)];
  const ok = await write(Promise.all([...own.map(([c, id]) => sa.data.delete(c, id)), sa.data.delete(EVENTS_COLLECTION, e.id)]));
  if (!ok) return;
  events = events.filter((x) => x.id !== e.id);
  dishes = dishes.filter((d) => d.event_id !== e.id);
  guests = guests.filter((g) => g.event_id !== e.id);
  close();
  toast('Gathering deleted');
  go({ kind: 'events' }, 'new-event');
}

// ------------------------------------------------------------------ the gathering screen: summary, cautions, board

function eventView(ev: GatheringEvent): HTMLElement {
  const its = dishesOf(ev.id);
  const gs = guestsOf(ev.id);
  const recipeOf = (id: string) => recipeById(id);
  const sum = summarize(its, ev.headcount);
  const cov = coverage(its, gs, recipeOf);
  const restricted = gs.filter((g) => g.avoid_ids.length);
  const sectionOf = (status: DishStatus, heading: string, emptyText: string): HTMLElement => {
    const groups = boardGroups(its, status);
    const count = its.filter((i) => i.status === status).length;
    return h(
      'section',
      { class: 'sectionbox', 'aria-labelledby': `h-${status}`, 'data-testid': `section-${status}` },
      h('h2', { id: `h-${status}` }, `${heading} (${count})`),
      groups.length
        ? h('div', { class: 'view' }, ...groups.map((g) => h('div', { class: 'view', role: 'group', 'aria-label': g.course }, h('h3', null, g.course), ...g.items.map((i) => dishCard(i, gs, recipeOf, ev)))))
        : h('p', { class: 'muted', 'data-testid': `empty-${status}` }, emptyText),
      btn('+ Add dish', () => openDishDialog(ev, status), 'raised', { 'data-fk': `add-dish-${status}`, 'data-testid': `add-dish-${status}` }),
    );
  };
  const confirmedLinked = its.filter((i) => i.status === 'confirmed' && i.recipe_id && recipeById(i.recipe_id));
  return h(
    'div',
    { class: 'view', 'data-testid': 'event' },
    h('div', { class: 'bar' }, btn('← Events', () => go({ kind: 'events' }, `ev-${ev.id}`), 'raised', { 'data-testid': 'back-events' }), btn('Edit', () => openEventForm(ev), 'raised', { 'data-fk': 'edit-event', 'data-testid': 'edit-event' })),
    title(ev.title),
    h('p', { class: 'muted' }, [longDate(ev.date), ev.headcount ? `${ev.headcount} guests` : 'Set headcount', STATUS_WORD[ev.status]].join(' · ')),
    ev.status === 'finalized' ? h('p', { class: 'notice' }, 'ⓘ This gathering is finalized.') : null,
    ev.notes ? h('p', null, ev.notes) : null,
    h(
      'details',
      { open: true, class: 'card', 'data-testid': 'summary' },
      h('summary', { style: 'min-height:48px;display:flex;align-items:center;font-weight:700' }, 'Summary'),
      h('p', null, `Confirmed ${sum.confirmed} · Maybe ${sum.maybe}`),
      h('p', null, sum.headcount ? `Planned servings ${sum.planned} of ${sum.headcount} guests  ${sum.short ? `△ Short by ${Math.ceil(sum.short)}` : '⊙ ok'}` : `Planned servings ${sum.planned} · Set headcount to compare`),
      h(
        'div',
        { 'aria-live': 'polite', 'data-testid': 'coverage' },
        restricted.length === 0
          ? h('p', { class: 'muted' }, 'Coverage: add guest cautions to check coverage.')
          : cov.gaps.length
            ? h('ul', { class: 'flagslist' }, ...cov.gaps.map((g) => h('li', { class: 'cell-conflict' }, `✕ ${g.guest} has 0 safe ${g.course === 'Main' ? 'Mains' : `${g.course} dishes`}${g.total ? ` (of ${g.total} confirmed)` : ''}`)))
            : h('p', null, '⊙ Every restricted guest has a safe option in each course'),
      ),
      h('p', { class: 'muted small' }, 'Flagged by ingredient scan; never a promise that food is safe to serve.'),
    ),
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'h-guests' },
      h('h2', { id: 'h-guests' }, `Guest dietary cautions (${gs.length})`),
      h('p', { class: 'muted small' }, NUTRITION_DISCLAIMER),
      gs.length ? h('ul', { class: 'list', 'data-testid': 'guest-list' }, ...gs.map((g) => h('li', null, h('span', { class: 'title' }, g.name), h('span', { class: 'muted small' }, ` · ${g.avoid_ids.length ? restrictionWords(g.avoid_ids).join(', ') : 'No restrictions'}`)))) : h('p', { class: 'muted' }, 'No guests added.'),
      h('div', { class: 'row' }, btn('Manage guests', () => openGuests(ev), 'raised', { 'data-fk': 'manage-guests', 'data-testid': 'manage-guests' }), btn('View matrix', () => openMatrix(ev), 'raised', { 'data-fk': 'view-matrix', 'data-testid': 'view-matrix', disabled: restricted.length === 0 })),
    ),
    h('div', { class: `board${document.documentElement.clientWidth >= 720 ? ' wide' : ''}` }, sectionOf('confirmed', 'Confirmed', 'Nothing confirmed yet.'), sectionOf('maybe', 'Maybe', 'No ideas yet.')),
    sendAvailable
      ? h(
          'div',
          { class: 'card' },
          h('h2', null, 'Send to EatWell'),
          btn('Send confirmed menu to EatWell', () => openEventMenuSend(ev), 'primary', { 'data-fk': 'send-menu', 'data-testid': 'send-menu', disabled: confirmedLinked.length === 0 && its.every((i) => i.status !== 'confirmed') }),
          btn('Send confirmed ingredients to Groceries', () => openEventGrocerySend(ev), 'primary', { 'data-fk': 'send-groceries', 'data-testid': 'send-groceries' }),
        )
      : h('p', { class: 'muted small' }, 'Sending to EatWell is not available on this version.'),
  );
}

function dishCard(it: EventItem, gs: Guest[], recipeOf: (id: string) => Recipe | undefined, ev: GatheringEvent): HTMLElement {
  const recipe = it.recipe_id ? recipeOf(it.recipe_id) : undefined;
  const line = dishLine(it, gs, recipeOf);
  const to: DishStatus = it.status === 'confirmed' ? 'maybe' : 'confirmed';
  const kind = it.recipe_id ? 'Recipe' : 'Idea';
  const factor = recipe && it.servings ? it.servings / (recipe.yield_servings ?? it.servings) : null;
  const meta = [kind, it.servings ? `${factor && recipe?.yield_servings ? `${round(factor, 2)}× · ` : ''}${it.servings} servings` : '', it.bringing ? `${it.bringing} brings it` : 'Host'].filter(Boolean).join(' · ');
  const tagged = it.manual_triggers.map((t) => `△ ${triggerLabel(t)}? (your tag)`);
  const hasMissing = Boolean(it.recipe_id && !recipe);
  return h(
    'article',
    { class: `dish ${line.worst === 'conflict' || line.worst === 'caution' ? line.worst : ''}`, 'aria-labelledby': `dt-${it.id}`, 'data-testid': 'dish', 'data-status': it.status },
    h('h4', { id: `dt-${it.id}` }, h('button', { type: 'button', class: 'title-btn', 'data-fk': `dish-${it.id}`, 'data-testid': 'dish-title', onclick: () => (recipe ? openCook(recipe.id, { kind: 'event' }) : openDishEdit(ev, it)) }, it.title)),
    h('p', { class: 'muted small' }, meta),
    hasMissing ? h('p', { class: 'muted small' }, 'ⓘ This recipe is not on this phone yet.') : null,
    h('p', { class: line.worst === 'conflict' ? 'cell-conflict' : line.worst === 'caution' ? 'cell-caution' : '', 'data-testid': 'dish-line' }, line.text),
    ...tagged.map((t) => h('p', { class: 'small cell-caution' }, t)),
    line.details.length || it.notes
      ? h('details', null, h('summary', null, 'Details'), ...line.details.map((d) => h('p', { class: 'small' }, d)), it.notes ? h('p', { class: 'small' }, it.notes) : null)
      : null,
    h(
      'div',
      { class: 'row' },
      btn(to === 'confirmed' ? 'Move to Confirmed' : 'Move to Maybe', () => moveDish(it, to), 'raised', { 'data-testid': 'move', 'aria-label': `${to === 'confirmed' ? 'Move to Confirmed' : 'Move to Maybe'}: ${it.title}` }),
      btn('⋯', () => openDishOptions(ev, it), 'raised', { 'aria-label': `More options for ${it.title}`, 'data-fk': `opts-${it.id}`, 'data-testid': 'dish-more' }),
    ),
  );
}

const patchDish = (id: string, patch: Partial<EventItem>): void => {
  dishes = dishes.map((d) => (d.id === id ? { ...d, ...patch } : d));
};

/** Promote / demote with an 8 s Undo toast; focus follows the dish into its new section (B4.2). */
function moveDish(it: EventItem, to: DishStatus): void {
  const prev = { status: it.status, sort_order: it.sort_order };
  const next = { status: to, sort_order: nextSortOrder(dishesOf(it.event_id).filter((d) => d.id !== it.id), to, it.course) };
  patchDish(it.id, next);
  rerender(`dish-${it.id}`);
  void write(sa.data.update(ITEMS_COLLECTION, it.id, next));
  toast(`Moved “${it.title}” to ${to === 'confirmed' ? 'Confirmed' : 'Maybe'}.`, 'ok', {
    label: 'Undo',
    ms: UNDO_MS,
    run: () => {
      patchDish(it.id, prev);
      rerender(`dish-${it.id}`);
      void write(sa.data.update(ITEMS_COLLECTION, it.id, prev));
    },
  });
}

function openDishOptions(ev: GatheringEvent, it: EventItem): void {
  sheet(`opts-${it.id}`, (kids, close) => {
    const act = (label: string, run: () => void, cls = 'wide') => btn(label, () => (close(), run()), cls, { 'data-testid': `opt-${label.toLowerCase().replace(/[^a-z]+/g, '-')}` });
    kids.push(
      dlgTitle(it.title, close),
      act('Edit servings, who brings it, notes and tags', () => openDishEdit(ev, it)),
      act('Move up', () => void reorderDish(it, -1)),
      act('Move down', () => void reorderDish(it, 1)),
      act('Remove from gathering', () => void removeDish(it), 'wide danger'),
    );
  });
}

async function reorderDish(it: EventItem, by: -1 | 1): Promise<void> {
  const swaps = reorder(dishesOf(it.event_id), it.id, by);
  if (!swaps) return toast(by < 0 ? 'Already first in its course.' : 'Already last in its course.');
  for (const s of swaps) patchDish(s.id, { sort_order: s.sort_order });
  rerender(`dish-${it.id}`);
  await write(Promise.all(swaps.map((s) => sa.data.update(ITEMS_COLLECTION, s.id, { sort_order: s.sort_order }))));
}

async function removeDish(it: EventItem): Promise<void> {
  const keep = { ...it };
  dishes = dishes.filter((d) => d.id !== it.id);
  rerender('add-dish-confirmed');
  if (!(await write(sa.data.delete(ITEMS_COLLECTION, it.id)))) {
    dishes = [...dishes, keep];
    rerender();
    return;
  }
  toast(`Removed “${it.title}”.`);
}

// ------------------------------------------------------------------ add / edit a dish

const itemRecord = (e: Omit<EventItem, 'id'>): Record<string, unknown> => ({
  event_id: e.event_id,
  status: e.status,
  course: e.course,
  title: e.title.slice(0, EVENT_LIMITS.title),
  bringing: e.bringing.slice(0, EVENT_LIMITS.bringing),
  manual_triggers: e.manual_triggers,
  notes: e.notes.slice(0, EVENT_LIMITS.dishNotes),
  sort_order: e.sort_order,
  ...(e.recipe_id ? { recipe_id: e.recipe_id } : {}),
  ...(e.servings ? { servings: e.servings } : {}),
});

async function createDish(e: Omit<EventItem, 'id'>): Promise<EventItem | null> {
  try {
    const res = await sa.data.create<Record<string, unknown>>(ITEMS_COLLECTION, itemRecord(e));
    const made = normalizeItem(res.record);
    dishes = [...dishes.filter((d) => d.id !== made.id), made];
    return made;
  } catch (err) {
    if (errCode(err) !== 'OFFLINE_QUEUED') toast('Could not save that change. It will retry.', 'error');
    return null;
  }
}

const courseFor = (r: Recipe | undefined): EventCourse => ((EVENT_COURSES as readonly string[]).includes(r?.course ?? '') ? (r!.course as EventCourse) : 'Main');
const TAG_CHOICES = GUEST_RESTRICTIONS.filter((g) => !LOW_FODMAP_IDS.includes(g.id));

/** `Add dish` → Recipe (Library picker + servings) or Idea (free text, optional caution tags). `edit` reopens an existing dish. */
function openDishDialog(ev: GatheringEvent, status: DishStatus, edit?: EventItem): void {
  type Mode = 'choose' | 'pick' | 'recipe' | 'idea';
  let mode: Mode = edit ? (edit.recipe_id ? 'recipe' : 'idea') : 'choose';
  let query = '';
  let picked: Recipe | undefined = edit?.recipe_id ? recipeById(edit.recipe_id) : undefined;
  const d = {
    title: edit?.title ?? '',
    course: (edit?.course ?? 'Main') as EventCourse,
    servings: edit?.servings ? String(edit.servings) : '',
    bringing: edit?.bringing ?? '',
    notes: edit?.notes ?? '',
    tags: new Set(edit?.manual_triggers ?? []),
    status: edit?.status ?? status,
  };
  let error = '';
  let saving = false;
  sheet(edit ? `dish-${edit.id}` : `add-dish-${status}`, (kids, close, redraw) => {
    if (mode === 'choose') {
      kids.push(
        dlgTitle('Add dish', close),
        btn('Recipe from your library', () => ((mode = 'pick'), redraw('q')), 'wide', { 'data-testid': 'add-recipe', 'data-dlg': 'first' }),
        btn('Idea (free text)', () => ((mode = 'idea'), redraw('title')), 'wide', { 'data-testid': 'add-idea' }),
        btn('Cancel', close, 'raised'),
      );
      return;
    }
    if (mode === 'pick') {
      kids.push(
        dlgTitle('Pick a recipe', close),
        h('div', { class: 'field' }, h('label', { for: 'dq' }, 'Search'), h('input', { id: 'dq', type: 'search', value: query, 'data-dlg': 'q', autocomplete: 'off', oninput: (e: Event) => ((query = (e.target as HTMLInputElement).value), redrawList()) })),
        h('ul', { class: 'list', id: 'pick-list', 'data-testid': 'pick-list' }),
        btn('Back', () => ((mode = 'choose'), redraw('first')), 'raised'),
      );
      function redrawList(): void {
        const ul = document.getElementById('pick-list');
        const found = filterRecipes(recipes, { ...emptyFilter(), query }, avoid).slice(0, 50);
        ul?.replaceChildren(...(found.length ? found.map(pickRow) : [h('li', { class: 'muted' }, recipes.length ? 'No recipes match.' : 'No recipes yet. Add one in Recipes first.')]));
      }
      function pickRow(r: Recipe): HTMLElement {
        return h('li', null, h('button', { type: 'button', class: 'recipe-row', 'data-testid': 'pick-row', onclick: () => ((picked = r), (mode = 'recipe'), (d.course = courseFor(r)), (d.servings = String(suggestedServings(r, ev.headcount) ?? r.yield_servings ?? '')), redraw('servings')) }, h('span', { class: 'title' }, r.title), h('span', { class: 'muted small' }, [r.course, r.yield_servings ? `${r.yield_servings} servings` : ''].filter(Boolean).join(' · '))));
      }
      queueMicrotask(redrawList);
      return;
    }
    const isRecipe = mode === 'recipe';
    const sug = suggestedServings(picked, ev.headcount);
    kids.push(
      dlgTitle(edit ? 'Edit dish' : isRecipe ? 'Servings and details' : 'New idea', close),
      isRecipe ? h('p', { class: 'title' }, picked?.title ?? edit?.title ?? '') : h('div', { class: 'field' }, h('label', { for: 'd-title' }, 'Dish (required)'), h('input', { id: 'd-title', type: 'text', maxLength: EVENT_LIMITS.title, value: d.title, 'data-dlg': 'title', 'data-testid': 'd-title', oninput: (e: Event) => (d.title = (e.target as HTMLInputElement).value) })),
      isRecipe
        ? h('div', { class: 'field' }, h('label', { for: 'd-serv' }, 'Servings'), h('input', { id: 'd-serv', type: 'text', inputMode: 'numeric', value: d.servings, 'data-dlg': 'servings', 'data-testid': 'd-servings', oninput: (e: Event) => (d.servings = (e.target as HTMLInputElement).value) }), sug ? h('span', { class: 'muted small' }, `Suggested: ${sug} (you decide)`) : null)
        : null,
      h('div', { class: 'field' }, h('label', { for: 'd-course' }, 'Course'), h('select', { id: 'd-course', 'data-testid': 'd-course', onchange: (e: Event) => (d.course = (e.target as HTMLSelectElement).value as EventCourse) }, ...EVENT_COURSES.map((c) => h('option', { value: c, selected: d.course === c }, c)))),
      h('div', { class: 'field' }, h('label', { for: 'd-status' }, 'Board'), h('select', { id: 'd-status', 'data-testid': 'd-status', onchange: (e: Event) => (d.status = (e.target as HTMLSelectElement).value as DishStatus) }, h('option', { value: 'confirmed', selected: d.status === 'confirmed' }, 'Confirmed'), h('option', { value: 'maybe', selected: d.status === 'maybe' }, 'Maybe'))),
      h('div', { class: 'field' }, h('label', { for: 'd-bring' }, 'Who is bringing it (blank = host)'), h('input', { id: 'd-bring', type: 'text', maxLength: EVENT_LIMITS.bringing, value: d.bringing, oninput: (e: Event) => (d.bringing = (e.target as HTMLInputElement).value) })),
      h('div', { class: 'field' }, h('label', { for: 'd-notes' }, 'Notes'), h('textarea', { id: 'd-notes', rows: 2, maxLength: EVENT_LIMITS.dishNotes, value: d.notes, oninput: (e: Event) => (d.notes = (e.target as HTMLTextAreaElement).value) })),
      h(
        'fieldset',
        { class: 'group' },
        h('legend', null, 'Your caution tags (shown as “Your tag”)'),
        h('div', { class: 'pills' }, ...TAG_CHOICES.map((t) => h('button', { type: 'button', class: 'pill', 'aria-pressed': String(d.tags.has(t.id)), 'data-dlg': `tag-${t.id}`, onclick: () => ((d.tags.has(t.id) ? d.tags.delete(t.id) : d.tags.add(t.id)), redraw(`tag-${t.id}`)) }, d.tags.has(t.id) ? `✓ ${t.label}` : t.label))),
      ),
      h('p', { class: 'error', role: 'alert' }, error),
      h(
        'div',
        { class: 'row' },
        btn('Cancel', close, 'raised'),
        h('button', {
          type: 'button',
          class: 'primary',
          'data-testid': 'd-save',
          disabled: saving,
          onclick: async () => {
            const name = (isRecipe ? (picked?.title ?? edit?.title ?? '') : d.title).trim();
            const serv = d.servings.trim() ? parseServings(d.servings) : null;
            if (!name) return ((error = 'Add a dish name'), redraw('title'));
            if (isRecipe && d.servings.trim() && serv === null) return ((error = 'Servings: enter 1 to 99'), redraw('servings'));
            error = '';
            saving = true;
            const base = { event_id: ev.id, status: d.status, course: d.course, recipe_id: isRecipe ? (picked?.id ?? edit?.recipe_id ?? '') : '', title: name, servings: serv, bringing: d.bringing.trim(), manual_triggers: [...d.tags], notes: d.notes };
            if (edit) {
              const patch = { ...base, sort_order: base.status === edit.status && base.course === edit.course ? edit.sort_order : nextSortOrder(dishesOf(ev.id).filter((x) => x.id !== edit.id), base.status, base.course) };
              patchDish(edit.id, patch);
              await write(sa.data.update(ITEMS_COLLECTION, edit.id, itemRecord({ ...patch })));
              close();
              rerender(`dish-${edit.id}`);
            } else {
              const made = await createDish({ ...base, sort_order: nextSortOrder(dishesOf(ev.id), base.status, base.course) });
              close();
              rerender(made ? `dish-${made.id}` : `add-dish-${status}`);
            }
          },
        }, edit ? 'Save changes' : 'Add dish'),
      ),
    );
  });
}
const openDishEdit = (ev: GatheringEvent, it: EventItem): void => openDishDialog(ev, it.status, it);

/** Cook View → Add to Event: choose the gathering; the dish lands in Maybe at the current servings. */
function openAddToEvent(r: Recipe, servings: number): void {
  sheet('add-to-event', (kids, close) => {
    kids.push(
      dlgTitle('Add to gathering', close),
      events.length
        ? h('ul', { class: 'list' }, ...sortEvents(events, todayYmd()).upcoming.concat(sortEvents(events, todayYmd()).past).map((e) => h('li', null, btn(`${e.title} · ${longDate(e.date)}`, () => void (async () => {
            const made = await createDish({ event_id: e.id, status: 'maybe', course: courseFor(r), recipe_id: r.id, title: r.title, servings, bringing: '', manual_triggers: [], notes: '', sort_order: nextSortOrder(dishesOf(e.id), 'maybe', courseFor(r)) });
            close();
            if (made) toast(`Added “${r.title}” to ${e.title} as Maybe.`);
          })(), 'wide', { 'data-testid': 'pick-event' }))))
        : h('p', { class: 'muted' }, 'No gatherings yet. Create one in the Events tab.'),
      btn('Cancel', close, 'raised'),
    );
  });
}

// ------------------------------------------------------------------ guests and the conflict matrix (RB-5/RB-6)

function openGuests(ev: GatheringEvent): void {
  let name = '';
  let error = '';
  let people: string[] | null = null;
  sheet('manage-guests', (kids, close, redraw) => {
    const gs = guestsOf(ev.id);
    const setAvoid = (guestId: string, update: (cur: string[]) => string[]) => {
      const cur = guests.find((x) => x.id === guestId)?.avoid_ids ?? [];
      const ids = update(cur);
      guests = guests.map((x) => (x.id === guestId ? { ...x, avoid_ids: ids } : x));
      void write(sa.data.update(GUESTS_COLLECTION, guestId, { avoid_ids: ids }));
    };
    const finish = () => {
      render();
      close();
    };
    const addGuest = async (n: string, personId = '') => {
      const clean = n.trim().slice(0, EVENT_LIMITS.guestName);
      if (!clean) return ((error = 'Enter a name'), redraw('name'));
      if (gs.length >= EVENT_LIMITS.guestsMax) return ((error = `Up to ${EVENT_LIMITS.guestsMax} guests`), redraw('name'));
      try {
        const res = await sa.data.create<Record<string, unknown>>(GUESTS_COLLECTION, { event_id: ev.id, name: clean, avoid_ids: [], ...(personId ? { person_id: personId } : {}) });
        guests = [...guests, normalizeGuest(res.record)];
      } catch (err) {
        if (errCode(err) !== 'OFFLINE_QUEUED') toast('Could not save that change. It will retry.', 'error');
      }
      name = '';
      error = '';
      redraw('name');
    };
    kids.push(
      dlgTitle('Guest dietary cautions', finish),
      h('p', { class: 'muted small' }, NUTRITION_DISCLAIMER),
      h('div', { class: 'field' }, h('label', { for: 'g-name' }, 'Add guest (name)'), h('input', { id: 'g-name', type: 'text', maxLength: EVENT_LIMITS.guestName, value: name, 'data-dlg': 'name', 'data-testid': 'guest-name', autocomplete: 'off', oninput: (e: Event) => (name = (e.target as HTMLInputElement).value) })),
      h('p', { class: 'error', role: 'alert' }, error),
      h('div', { class: 'row' }, btn('Pick from contacts', () => void loadPeople(), 'raised', { 'data-testid': 'pick-people' }), btn('Add', () => void addGuest(name), 'primary', { 'data-testid': 'guest-add' })),
      people ? h('ul', { class: 'list' }, ...(people.length ? people : ['No contacts to show.']).map((p) => h('li', null, people!.length ? btn(p, () => void addGuest(p), 'wide') : h('span', { class: 'muted' }, p)))) : null,
      ...gs.map((g) =>
        h(
          'fieldset',
          { class: 'edit-row', 'data-testid': 'guest-row' },
          h('legend', null, g.name),
          h('label', { class: 'check', style: 'min-height:48px' }, h('input', { type: 'checkbox', checked: isLowFodmap(g.avoid_ids), 'data-testid': 'g-lowfodmap', onchange: (e: Event) => {
            const on = (e.target as HTMLInputElement).checked;
            setAvoid(g.id, (cur) => (on ? [...new Set([...cur, ...LOW_FODMAP_IDS])] : cur.filter((x) => !LOW_FODMAP_IDS.includes(x))));
            redraw();
          } }), 'Low FODMAP (all five families)'),
          h('div', { class: 'pills' }, ...GUEST_RESTRICTIONS.filter((r) => !LOW_FODMAP_IDS.includes(r.id)).map((r) => h('label', { class: 'check', style: 'min-height:48px;font-weight:500' }, h('input', { type: 'checkbox', checked: g.avoid_ids.includes(r.id), 'data-testid': `g-${r.id}`, onchange: (e: Event) => {
            const on = (e.target as HTMLInputElement).checked;
            setAvoid(g.id, (cur) => (on ? [...new Set([...cur, r.id])] : cur.filter((x) => x !== r.id)));
          } }), r.label))),
          btn('Remove', () => {
            guests = guests.filter((x) => x.id !== g.id);
            void write(sa.data.delete(GUESTS_COLLECTION, g.id));
            redraw('name');
          }, 'danger', { 'aria-label': `Remove ${g.name}` }),
        ),
      ),
      btn('Done', finish, 'primary', { 'data-testid': 'guests-done' }),
    );
    async function loadPeople(): Promise<void> {
      try {
        const res = await sa.data.list<Record<string, unknown>>('core_people', { page: 1, perPage: 50 });
        people = res.items.flatMap((r) => [r.name, r.display_name, r.full_name].find((v): v is string => typeof v === 'string' && v.trim() !== '') ?? []).slice(0, 50);
      } catch {
        people = [];
        error = 'Contacts are not shared with Recipe Book. Type the name instead.';
      }
      redraw('name');
    }
  });
}

/** Per-guest stacked cards, no horizontal scroll at 360 px (D03 B4.3): each lists every dish with glyph + word. */
function openMatrix(ev: GatheringEvent): void {
  sheet('view-matrix', (kids, close) => {
    const cards = matrixByGuest(dishesOf(ev.id), guestsOf(ev.id), (id) => recipeById(id));
    kids.push(
      dlgTitle('Conflict & coverage', close),
      h('p', { class: 'muted small' }, 'Flagged by ingredient scan. ' + NUTRITION_DISCLAIMER),
      cards.length ? null : h('p', { class: 'muted' }, 'Add guests with dietary cautions to see the matrix.'),
      ...cards.map(({ guest, rows }) =>
        h(
          'section',
          { class: 'guestcard', 'aria-labelledby': `m-${guest.id}`, 'data-testid': 'matrix-guest' },
          h('h3', { id: `m-${guest.id}` }, guest.name),
          h('p', { class: 'muted small' }, restrictionWords(guest.avoid_ids).join(', ')),
          h('ul', null, ...rows.map(({ item, cell }) => h('li', { 'data-state': cell.state }, h('span', { class: `cell-${cell.state}` }, CELL_TEXT[cell.state]), ` · ${item.title} (${item.status === 'confirmed' ? 'Confirmed' : 'Maybe'})${cell.reasons.length ? `: ${cell.reasons.join('; ')}` : ''}`))),
        ),
      ),
      btn('Close', close, 'primary'),
    );
  });
}

// ------------------------------------------------------------------ Send to EatWell: review modals (RB-6/RB-7)

interface MenuSendOpts { title: string; date: string; rows: { recipeId: string; name: string; servings: number }[]; scope: string; ideas: string[] }
interface GrocerySendOpts { label: string; scope: string; dishes: { key: string; title: string; recipe: Recipe; servings: number | null; group: 'confirmed' | 'maybe' | 'bringing' }[] }

/** What a refused or failed emit says. Unsupported (older shell / scope off) hides the buttons for good (B5.3). */
function sendFailure(err: unknown): string {
  const code = errCode(err);
  if (code === 'SCOPE_DENIED' || code === 'NOT_IMPLEMENTED' || code === 'PERMISSION_DENIED' || code === 'NOT_FOUND') {
    sendAvailable = false;
    return 'Sending to EatWell is not available on this version.';
  }
  if (code === 'INVALID_PARAMS') return 'That is too much to send at once. Send fewer dishes.';
  if (code === 'RATE_LIMITED') return 'Too many sends just now. Wait a minute and try again.';
  return 'Could not send. Try again.';
}

function afterSend(text: string, where: 'plan' | 'groceries'): void {
  const queued = !navigator.onLine;
  toast(queued ? 'Queued. Will reach EatWell when you are back online.' : text, 'ok', {
    label: 'Open EatWell',
    ms: 8000,
    // EatWell declares no /plan or /groceries deep link, so the shell refuses those paths; its root needs no declaration.
    run: () => void sa.nav.open('superapp://eatwell/').catch(() => toast(`Could not open EatWell. Open it from the launcher and look in ${where === 'plan' ? 'Plan' : 'the List'}.`, 'error')),
  });
}

function openMenuSend(o: MenuSendOpts): void {
  const nonce = Date.now().toString(36);
  const picks = o.rows.map((r) => ({ ...r, on: true, text: String(r.servings) }));
  let date = o.date || todayYmd();
  let meal = 'dinner';
  let busy = false;
  let error = '';
  sheet('send-menu', (kids, close, redraw) => {
    const chosen = picks.filter((p) => p.on && parseServings(p.text) !== null).map((p) => ({ recipeId: p.recipeId, name: p.name, servings: parseServings(p.text)! }));
    const payload = menuPayload(chosen, date, meal, o.title, nonce, o.scope);
    const why = !picks.some((p) => p.on) ? 'Tick at least one dish' : picks.some((p) => p.on && parseServings(p.text) === null) ? 'Servings: enter 1 to 99' : !/^\d{4}-\d{2}-\d{2}$/.test(date) ? 'Pick a date' : null;
    kids.push(
      dlgTitle('Send to EatWell Menu', close),
      h('div', { class: 'grid3' }, h('div', { class: 'field' }, h('label', { for: 'm-date' }, 'Date'), h('input', { id: 'm-date', type: 'date', value: date, 'data-testid': 'm-date', oninput: (e: Event) => ((date = (e.target as HTMLInputElement).value), refresh()) })), h('div', { class: 'field' }, h('label', { for: 'm-meal' }, 'Meal'), h('select', { id: 'm-meal', 'data-testid': 'm-meal', onchange: (e: Event) => (meal = (e.target as HTMLSelectElement).value) }, ...['breakfast', 'lunch', 'dinner', 'snack'].map((m) => h('option', { value: m, selected: meal === m }, m[0]!.toUpperCase() + m.slice(1)))))),
      h('h3', null, `Items (${picks.length})`),
      ...picks.map((p, i) => h('div', { class: 'row', 'data-testid': 'menu-row' }, h('label', { class: 'check', style: 'min-height:48px;flex:1 1 10rem' }, h('input', { type: 'checkbox', checked: p.on, onchange: (e: Event) => ((p.on = (e.target as HTMLInputElement).checked), redraw(`row-${i}`)), 'data-dlg': `row-${i}` }), p.name), h('input', { type: 'text', inputMode: 'numeric', value: p.text, 'aria-label': `Servings for ${p.name}`, style: 'width:5rem', oninput: (e: Event) => ((p.text = (e.target as HTMLInputElement).value), refresh()) }))),
      o.ideas.length ? h('p', { class: 'muted small' }, `Not sent (ideas have no recipe): ${o.ideas.join(', ')}`) : null,
      h('p', { class: 'error', role: 'alert', id: 'm-reason' }, error || why || ''),
      h('div', { class: 'row' }, btn('Cancel', close, 'raised'), h('button', { type: 'button', class: 'primary', id: 'm-send', 'data-testid': 'm-send', 'aria-busy': String(busy), disabled: why !== null || busy || !payload, onclick: async () => {
        if (!payload || busy) return;
        busy = true;
        redraw();
        try {
          await sa.bus.emit(TOPIC_MENU_SEND, payload as unknown as Record<string, unknown>, { transferId: payload.transferId });
          close();
          afterSend('Sent to EatWell Menu.', 'plan');
        } catch (err) {
          busy = false;
          error = sendFailure(err);
          redraw();
        }
      } }, 'Send to Menu')),
    );
    function refresh(): void {
      const ok = picks.some((p) => p.on) && picks.every((p) => !p.on || parseServings(p.text) !== null) && /^\d{4}-\d{2}-\d{2}$/.test(date);
      const b = document.getElementById('m-send') as HTMLButtonElement | null;
      if (b) b.disabled = !ok || busy;
    }
  });
}

function openEventMenuSend(ev: GatheringEvent): void {
  const confirmed = dishesOf(ev.id).filter((i) => i.status === 'confirmed');
  const linked = confirmed.filter((i) => i.recipe_id);
  openMenuSend({
    title: ev.title,
    date: ev.date,
    rows: linked.map((i) => ({ recipeId: i.recipe_id, name: i.title, servings: Math.max(1, Math.min(99, Math.round(i.servings ?? recipeById(i.recipe_id)?.yield_servings ?? 1))) })),
    scope: ev.id,
    ideas: confirmed.filter((i) => !i.recipe_id).map((i) => i.title),
  });
}

function openEventGrocerySend(ev: GatheringEvent): void {
  const its = dishesOf(ev.id).filter((i) => i.recipe_id && recipeById(i.recipe_id));
  openGrocerySend({
    label: ev.title,
    scope: ev.id,
    dishes: its.map((i) => ({ key: i.id, title: i.title, recipe: recipeById(i.recipe_id)!, servings: i.servings, group: i.status === 'maybe' ? 'maybe' : i.bringing ? 'bringing' : 'confirmed' })),
  });
}

function openGrocerySend(o: GrocerySendOpts): void {
  const nonce = Date.now().toString(36);
  const on = new Set(o.dishes.filter((d) => d.group === 'confirmed').map((d) => d.key));
  const leaveOut = new Set<string>();
  let busy = false;
  let error = '';
  sheet('send-groceries', (kids, close, redraw) => {
    const picked = o.dishes.filter((d) => on.has(d.key));
    const all = mergeIngredients(picked.map((d) => ({ recipe: d.recipe, servings: d.servings })));
    const staples = all.filter((l) => isStaple(l.name));
    const lines = all.filter((l) => !leaveOut.has(l.name.toLowerCase()));
    const payload = groceryPayload(lines, o.label, nonce, o.scope);
    const why = lines.length === 0 ? 'Nothing to send' : lines.length > 200 ? 'Max 200 items per send. Untick some dishes and send in parts.' : null;
    const hostN = o.dishes.filter((d) => d.group === 'confirmed').length;
    const dishRow = (d: GrocerySendOpts['dishes'][number]) => {
      const own = mergeIngredients([{ recipe: d.recipe, servings: d.servings }]);
      return h('div', null, h('label', { class: 'check', style: 'min-height:48px' }, h('input', { type: 'checkbox', checked: on.has(d.key), 'data-testid': 'g-dish', 'data-dlg': `dish-${d.key}`, onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? on.add(d.key) : on.delete(d.key), redraw(`dish-${d.key}`)) }), `${d.title} (${own.length} items)`), h('details', null, h('summary', null, 'show'), h('ul', { class: 'small' }, ...own.map((l) => h('li', null, lineText({ ...l, sources: 1 }))))));
    };
    const group = (g: 'confirmed' | 'maybe') => o.dishes.filter((d) => d.group === g);
    const bringing = o.dishes.filter((d) => d.group === 'bringing');
    kids.push(
      dlgTitle('Send to EatWell Groceries', close),
      h('p', null, `${lines.length} items from ${picked.length} ${hostN === picked.length && picked.every((d) => d.group === 'confirmed') ? 'Confirmed host ' : ''}${picked.length === 1 ? 'dish' : 'dishes'}`),
      bringing.length ? h('p', { class: 'muted small' }, `Guest-brought dishes are not included: ${bringing.map((d) => d.title).join(', ')}.`) : null,
      group('confirmed').length ? h('h3', null, 'Confirmed host dishes') : null,
      ...group('confirmed').map(dishRow),
      group('maybe').length ? h('h3', null, 'Maybe (not included by default)') : null,
      ...group('maybe').map(dishRow),
      staples.length
        ? h('fieldset', { class: 'group' }, h('legend', null, 'Pantry staples on hand: tick to leave out'), ...staples.map((l) => h('label', { class: 'check', style: 'min-height:48px;font-weight:500' }, h('input', { type: 'checkbox', checked: leaveOut.has(l.name.toLowerCase()), 'data-testid': 'g-staple', onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? leaveOut.add(l.name.toLowerCase()) : leaveOut.delete(l.name.toLowerCase()), redraw()) }), `Leave out ${l.name}`)))
        : null,
      h('p', { class: 'error', role: 'alert' }, error || why || ''),
      h('div', { class: 'row' }, btn('Cancel', close, 'raised'), h('button', { type: 'button', class: 'primary', 'data-testid': 'g-send', 'aria-busy': String(busy), disabled: why !== null || busy || !payload, onclick: async () => {
        if (!payload || busy) return;
        busy = true;
        redraw();
        try {
          await sa.bus.emit(TOPIC_GROCERIES_SEND, payload as unknown as Record<string, unknown>, { transferId: payload.transferId });
          close();
          afterSend(`Sent ${payload.items.length} items to EatWell Groceries.`, 'groceries');
        } catch (err) {
          busy = false;
          error = sendFailure(err);
          redraw();
        }
      } }, `Send ${lines.length} items`)),
    );
  });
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

/**
 * EatWell's legacy recipes (RB-9) arrive as the durable `eatwell.recipes.export` topic: EatWell sends, because neither
 * app may read the other's collections. Recipe Book owns recipes_recipes, so it creates the rows here under ids derived
 * from the legacy ids. Import is automatic: every launch polls what is waiting and a live listener takes the rest.
 * Delivery is at-least-once and EatWell may send again, so it is idempotent three ways: `importPlan` skips ids already
 * on this phone (deleted ones too), the shell refuses a second create of the same id (CONFLICT), and handled events are
 * acked. Events with a bad shape are acked and dropped.
 */
const seenEvents = new Set<string>();
/** Events are handled one at a time, so a live push and a poll can never race on the same recipe. */
type LegacyResult = { made: number; already: number; retry: boolean };
let legacyInbox: Promise<LegacyResult> = Promise.resolve({ made: 0, already: 0, retry: false });
let legacyAvailable = true;

async function handleLegacy(e: BusEvent): Promise<LegacyResult> {
  if (seenEvents.has(e.id)) return { made: 0, already: 0, retry: false };
  if (e.topic !== TOPIC_EXPORT || e.sourceApp !== 'eatwell') {
    seenEvents.add(e.id);
    await sa.bus.ack(e.id).catch(() => undefined);
    return { made: 0, already: 0, retry: false };
  }
  seenEvents.add(e.id);
  const plan = importPlan(e.payload, knownIds);
  let made = 0;
  let already = plan.already;
  for (const { id, record } of plan.create) {
    try {
      const res = await sa.data.create<Record<string, unknown>>(COLLECTION, record, id);
      knownIds.add(id);
      recipes = [...recipes.filter((r) => r.id !== id), normalizeRecipe(res.record)];
      made++;
    } catch (err) {
      if (errCode(err) === 'OFFLINE_QUEUED') made++;
      else if (errCode(err) === 'CONFLICT' || /exist|unique|duplicate/i.test((err as Error).message ?? '')) {
        knownIds.add(id);
        already++;
      } else {
        seenEvents.delete(e.id); // leave it un-acked: the next launch (or Import from EatWell) retries it
        return { made, already, retry: true };
      }
    }
  }
  await sa.bus.ack(e.id).catch(() => undefined);
  return { made, already, retry: false };
}

function queueLegacy(e: BusEvent): Promise<LegacyResult> {
  legacyInbox = legacyInbox.then(() => handleLegacy(e)).catch(() => ({ made: 0, already: 0, retry: true }));
  return legacyInbox;
}

function afterLegacy(r: Pick<LegacyResult, 'made' | 'already'>, manual: boolean): void {
  if (r.made || manual) toast(importSummary(r.made, r.already), 'ok', r.made || r.already ? undefined : { label: 'Open EatWell', ms: 8000, run: () => void sa.nav.open('superapp://eatwell/').catch(() => toast('Could not open EatWell.', 'error')) });
  if (r.made && screen.kind === 'library' && !document.querySelector('dialog[open]')) render();
}

/** Takes everything EatWell has sent and not yet been handled (several polls when more than one page is waiting). */
async function importFromEatWell(manual: boolean): Promise<void> {
  if (!legacyAvailable) {
    if (manual) toast('Importing from EatWell is not available on this version.', 'error');
    return;
  }
  const total = { made: 0, already: 0 };
  try {
    for (let round = 0; round < 10; round++) {
      const { events: pending } = await sa.bus.poll(TOPIC_EXPORT, 50);
      const fresh = pending.filter((e) => !seenEvents.has(e.id));
      if (!fresh.length) break;
      let retry = false;
      for (const e of fresh) {
        const r = await queueLegacy(e);
        total.made += r.made;
        total.already += r.already;
        retry ||= r.retry;
      }
      if (retry) break; // a write failed: stop here, the un-acked event is tried again next time
    }
  } catch (err) {
    const code = errCode(err);
    if (code === 'SCOPE_DENIED' || code === 'NOT_IMPLEMENTED' || code === 'UNKNOWN_METHOD') legacyAvailable = false;
    if (manual) toast(legacyAvailable ? 'Could not check EatWell just now. Try again.' : 'Importing from EatWell is not available on this version.', 'error');
    return;
  }
  afterLegacy(total, manual);
}

async function listenLegacyExport(): Promise<void> {
  try {
    await sa.bus.on(TOPIC_EXPORT, (e) => void queueLegacy(e).then((r) => afterLegacy(r, false)));
  } catch {
    // Older shell or the scope is off: moving legacy recipes is simply not offered.
    legacyAvailable = false;
    return;
  }
  await importFromEatWell(false);
}

// ------------------------------------------------------------------ Add by barcode (UPC/EAN), like EatWell's lookup

/** Lookup through the owner's server (Open Food Facts); only the barcode leaves the phone. */
function openBarcode(rv: Review): void {
  let code = '';
  let error = '';
  let busy = false;
  let missing = '';
  const body = h('div', { class: 'view' });
  let close: () => void = () => undefined;

  const addLine = (ing: Ingredient, focusName: boolean) => {
    rv.input.ingredients.push(ing);
    rv.dirty = true;
    close();
    const i = rv.input.ingredients.length - 1;
    rerender(`ing-${i}`);
    if (!focusName) main.querySelector<HTMLInputElement>(`#iq${i}`)?.focus();
  };

  const lookup = async (raw: string) => {
    const upc = cleanUpc(raw);
    if (!upc) {
      error = 'A barcode is 8 to 14 digits.';
      return draw('upc');
    }
    busy = true;
    error = '';
    missing = '';
    draw();
    try {
      const { product } = await sa.food.lookup(upc);
      const ing = ingredientFromProduct(product as FoodProduct, upc);
      toast(`Added ${ing.name || `UPC ${upc}`}. Set the amount.`);
      addLine(ing, !ing.name);
    } catch (err) {
      busy = false;
      const c = errCode(err);
      if (c === 'NOT_FOUND') {
        missing = upc;
        error = 'Open Food Facts does not know this barcode yet. Add it with the barcode kept, and type the name.';
      } else if (c === 'SCOPE_DENIED' || c === 'NOT_IMPLEMENTED') error = 'Barcode lookup is off for Recipe Book on this version.';
      else if (c === 'RATE_LIMITED') error = 'Too many lookups just now. Wait a minute.';
      else error = 'Could not reach your Mini PC. Try again, or add the ingredient by name.';
      draw('upc');
    }
  };

  const scan = async () => {
    try {
      const { files } = await sa.files.pick({ accept: ['image/*'], capture: 'environment' });
      const photo = files[0];
      if (!photo) return;
      const found = await readBarcode(photo);
      if (!found) {
        error = "Couldn't read a barcode in that photo. Type the numbers printed under it.";
        return draw('upc');
      }
      code = found;
      await lookup(found);
    } catch (err) {
      const c = errCode(err);
      error = c === 'SCOPE_DENIED' || c === 'PERMISSION_DENIED' ? 'Photos are off for Recipe Book. Type the numbers instead.' : 'Could not take a photo. Type the numbers instead.';
      draw('upc');
    }
  };

  function draw(focus?: string): void {
    body.replaceChildren(
      dlgTitle('Add by barcode', () => close()),
      h('p', { class: 'muted small' }, 'Looked up on Open Food Facts by your server; the barcode is all that is sent.'),
      h(
        'form',
        { class: 'view', novalidate: true, onsubmit: (ev: Event) => (ev.preventDefault(), void lookup(code)) },
        h('div', { class: 'field' }, h('label', { for: 'upc' }, 'UPC / barcode numbers'), h('input', { id: 'upc', type: 'text', inputMode: 'numeric', autocomplete: 'off', maxLength: 24, value: code, disabled: busy, 'data-dlg': 'upc', 'data-testid': 'upc-input', 'aria-invalid': error && !missing ? 'true' : 'false', oninput: (e: Event) => (code = (e.target as HTMLInputElement).value) })),
        h('p', { class: 'error', role: 'alert', 'data-testid': 'upc-error' }, error),
        busy ? h('p', { role: 'status', 'aria-busy': 'true' }, 'Looking up…') : null,
        h(
          'div',
          { class: 'row' },
          h('button', { type: 'submit', class: 'primary', disabled: busy, 'data-testid': 'upc-go' }, 'Look up'),
          btn('Scan with camera', () => void scan(), 'raised', { disabled: busy, 'data-testid': 'upc-scan' }),
          missing ? btn('Add with barcode', () => addLine({ name: '', product: { upc: missing } }, true), 'raised', { 'data-testid': 'upc-keep' }) : null,
          btn('Cancel', () => close(), 'raised'),
        ),
      ),
    );
    if (focus) body.querySelector<HTMLElement>(`[data-dlg="${focus}"]`)?.focus();
  }

  const dlg = openDialog('dlg-title', () => body);
  close = () => dlg.close();
  dlg.addEventListener('close', () => {
    if (screen.kind === 'review' && !main.contains(document.activeElement)) main.querySelector<HTMLElement>('[data-fk="add-upc"]')?.focus();
  });
  draw('upc');
}

async function boot(): Promise<void> {
  const ctx = await sa.ready;
  document.documentElement.dataset.theme = ctx.theme;
  void sa.app.setTitle('Recipe Book').catch(() => undefined);
  render();

  await sa.data.subscribe<Record<string, unknown>>(COLLECTION, (items) => {
    for (const r of items) if (typeof r.id === 'string') knownIds.add(r.id);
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

  // Gatherings (RB-5): events, their dishes and guests all live in recipes_* collections.
  const refreshEvents = () => {
    eventsLoaded = true;
    if ((screen.kind === 'events' || screen.kind === 'event') && !document.querySelector('dialog[open]')) render();
  };
  const watch = async (collection: string, apply: (rows: Record<string, unknown>[]) => void) => {
    try {
      await sa.data.subscribe<Record<string, unknown>>(collection, (rows) => {
        apply(rows.filter((r) => r.deleted !== true));
        refreshEvents();
      });
    } catch {
      eventsLoaded = true;
    }
  };
  await watch(EVENTS_COLLECTION, (rows) => (events = rows.map(normalizeEvent)));
  await watch(ITEMS_COLLECTION, (rows) => (dishes = rows.map(normalizeItem)));
  await watch(GUESTS_COLLECTION, (rows) => (guests = rows.map(normalizeGuest)));
  eventsLoaded = true;

  void listenLegacyExport();
  // Barcode lookup needs shell API 1.5 (ADR-017); older shells simply don't show "Add by barcode".
  canLookup = await sa.sys
    .capabilities()
    .then((c) => c.methods.includes('food.lookup'))
    .catch(() => false);

  sa.onShare((s) => {
    const text = [s.text, s.subject].find((t) => typeof t === 'string' && t.trim());
    if (text) onShared(text);
  });
  sa.app.onBack(() => {
    if (document.querySelector('dialog[open]')) return void document.querySelector<HTMLDialogElement>('dialog[open]')?.close();
    if (screen.kind === 'cook') return go(returnTo);
    if (screen.kind === 'event') return go({ kind: 'events' }, `ev-${eventId}`);
    if (screen.kind === 'events') return go({ kind: 'library' }, 'tab-events');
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
