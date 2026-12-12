// EatWell (SA-2026-008): a calm food diary. Today (budget ring, macros, activity tiles, meals),
// add food (search, recents, favorites, own foods, quick add), Trends (weight, calories, steps),
// Foods (own foods and favorites) and Goals. No ads, no coaching, no streak nagging.
// Data: eatwell_* through @superapp/sdk (works offline from the shell's mirror). Activity: Health
// Connect through the shell's device.health.* bridge (ADR-010). DOM via createElement/textContent only.
import { connect, BridgeError, type BusEvent, type FoodProduct } from '@superapp/sdk';
import { bars, line, ring } from './charts.ts';
import { watchAll } from './data.ts';
import { btn, h } from './dom.ts';
import { airOn, emptyEco, forecastOn, meetingHoursOn, trainingOn, watchEcosystem, type Ecosystem } from './eco.ts';
import { BUILTIN_BY_REF } from './foods.ts';
import { FOODDB_ATTRIBUTION } from './fooddb.ts';
import { Health, type DayActivity } from './health.ts';
import { buildEnvSnapshot, estimateGutFlags, type Symptom } from './gut.ts';
import { electrolyteToRecords, type ElectrolyteDrink } from './electrolytes.ts';
import { blankElectrolyteDraft, dinnerBanner, electrolyteSheet, hydrationCard, intraRunToggle, restock, restockButton, spotlightCard, strideCard, usualMeal, signature, v2GoalsFields, type ElectrolyteSheetState, type TodayCtx } from './v2-today.ts';
import { buildGutRecord, caffeineSleepCard, exportSheet, gutSheet, gutTimelineCard, newGutState, triggersSection, type ExportSheetState, type GutSheetState } from './v2-gut.ts';
import { LOG_ORDER, PLAN_ORDER, tieredResults } from './v2-search.ts';
import { amountText, G_PER_OZ, householdPortions, portionFood, portionLabel, type Portion } from './portions.ts';
import { addEventItem, emptyEvent, EVENT_LIMITS, eventGroceries, eventOf, eventProblem, parseHeadcount, type EventDraft, type EventItem } from './events.ts';
import { avoidHits, TRIGGERS, type TriggerCategory } from './triggers.ts';
import {
  coreRecipeFoods,
  HANDLED_MAX,
  ingestGroceries,
  ingestMenu,
  legacyExportPayloads,
  legacyRecipes,
  rememberHandled,
  sentKey,
  unsentRecipes,
  TOPIC_EXPORT,
  TOPIC_GROCERIES_SEND,
  TOPIC_MENU_SEND,
} from './bridge.ts';
import { ImportError, planImport, summary as importSummary, type ImportPlan } from './importer.ts';
import { nextReminder, REMINDER_ID, REMINDER_MEALS, reminderTime } from './reminders.ts';
import {
  aisleFor,
  cleanSearchName,
  copyWeek,
  formatIngredient,
  GROCERY_STORES,
  groceriesForWeek,
  itemKey,
  normalizeUpc,
  upcFromRef,
  upcOf,
  withUpc,
  storeSearchUrl,
  type GroceryStoreId,
  groupByAisle,
  mergeIntoList,
  parseIngredient,
  plannedKcal,
  weekDays,
  weekStart,
  type Grocery,
  type PlanItem,
  type Recipe,
} from './plan.ts';
import {
  ACTIVITY_LABEL,
  COLLECTIONS,
  MEALS,
  MEAL_LABEL,
  addDays,
  addRouteMode,
  average,
  budgetFor,
  catalog,
  change,
  dayLabel,
  dayTotals,
  emptyRaw,
  estimateCaffeineMg,
  favoriteRefs,
  favorites,
  fmtNum,
  isByWeight,
  PER_100G,
  loggableFromRecipe,
  fmtWeight,
  goalEta,
  heightParts,
  kcalByDay,
  localToday,
  mealForHour,
  newId,
  parseAddRoute,
  prefillSource,
  parseServings,
  parseYmd,
  perServing,
  recentFoods,
  round,
  scale,
  searchFoods,
  settingsOf,
  validateFood,
  waterStep,
  weightFromKg,
  weightOn,
  weightSeries,
  weightToKg,
  type Activity,
  type Entry,
  type FoodDraft,
  type Loggable,
  type Meal,
  type OwnFood,
  type Raw,
  type Settings,
  type Weight,
} from './model.ts';

const sa = connect({ appId: 'eatwell' });
const health = new Health(sa);

// ------------------------------------------------------------------ tiny DOM helper

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Non-blocking status toast; `undo` adds an Undo button and keeps the toast up for 6.5 s (D03 §1). */
function toast(text: string, kind: 'ok' | 'error' = 'ok', undo?: () => Promise<void>): void {
  const t = $('toast');
  t.dataset.kind = kind;
  t.hidden = false;
  if (undo) {
    t.replaceChildren(
      h('span', null, text),
      btn(
        'Undo',
        () => {
          t.hidden = true;
          run(undo());
        },
        'toast-undo',
        { 'data-testid': 'toast-undo' },
      ),
    );
  } else t.textContent = text;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), undo ? 6500 : 3500);
}
let toastTimer = 0;

function errorText(err: unknown): string {
  if (err instanceof BridgeError) return err.code === 'OFFLINE_QUEUED' ? 'Saved offline; it will sync when you are back online.' : err.message;
  return (err as Error).message ?? String(err);
}

// ------------------------------------------------------------------ state

// EW-16: the Recipes page is retired; recipes live in Recipe Book. eatwell_recipes rows stay readable (search, plan,
// groceries, the one-tap send to Recipe Book) and are never deleted here.
type Tab = 'today' | 'plan' | 'list' | 'trends' | 'goals' | 'foods';
/** A product found by name or UPC for the shopping list or an event (EW-15). */
type ProductPick = { name: string; brand?: string; upc?: string };
type Sheet =
  /** `plan` set: picking puts the food on the meal plan for that date instead of the diary. `note`: opened by a link (EW-12). */
  | { kind: 'add'; meal: Meal; list: 'recent' | 'favorites' | 'mine'; query: string; plan?: string; note?: string; online?: { query: string; items?: Loggable[]; error?: string } }
  | { kind: 'barcode'; meal: Meal; plan?: string; code: string; note: string; busy: boolean }
  /** `servings` is a serving count, or for by-weight foods (per 100 g) an amount in `unit`. */
  | { kind: 'serving'; food: Loggable; meal: Meal; servings: string; unit?: string; entry?: Entry; plan?: string; planItem?: PlanItem; intraRun?: boolean }
  /** `prefill`: opened by a link (`/add?name&kcal&meal`, 0.7.0); `source` says who filled it (T-68). */
  | { kind: 'quick'; meal: Meal; prefill?: { kcal: string; name: string; source: string } }
  | { kind: 'food'; food?: OwnFood; draft: FoodDraft; errors: Partial<Record<keyof FoodDraft, string>>; thenLog?: Meal }
  | { kind: 'weight' }
  | GutSheetState
  | ExportSheetState
  | ElectrolyteSheetState
  | { kind: 'import'; plan: ImportPlan; file: string; busy: boolean }
  /** Product search for the shopping list (`grocery`) or an event (`event`, EW-15): by name, UPC or the server's lookup. */
  | { kind: 'products'; mode: 'grocery' | 'event'; event: EventDraft; query: string; online?: { query: string; items?: ProductPick[]; error?: string }; error: string; busy: boolean };

let raw: Raw = emptyRaw();
/** Read-only Stride / Open-Meteo / forecast / agenda data (best effort; empty when a scope is missing). */
let eco: Ecosystem = emptyEco();
let tab: Tab = 'today';
let date = localToday();
let sheets: Sheet[] = [];
let activity: DayActivity | null = null;
let activityFor = '';
let trendRange: 7 | 30 | 90 = 30;
let planWeek = weekStart(localToday());
/** Text typed in the grocery box survives re-renders caused by sync. */
let groceryDraft = '';
let trendSteps = new Map<string, number>();
let trendStepsKey = '';
let loaded = false;
/** The owner is typing in the Goals form; data changes must not rebuild it under them. */
let goalsDirty = false;
/** Saved Recipe Book recipes (core_recipes, read-only mirror), shown in the pickers as "Recipe Book" (RB-8). */
let coreFoods: Loggable[] = [];
const foodCatalog = (): Loggable[] => [...coreFoods, ...catalog(raw)];

const settings = () => settingsOf(raw);
const units = () => settings().units;
const sheet = () => sheets[sheets.length - 1];
/**
 * Where the owner was when the first sheet opened (EW-13 scroll, Nick 2026-12-12): the tab, its scroll offset and,
 * from a meal card, the meal. Closing the last sheet puts them back there instead of at the top of the page.
 */
let returnTo: { tab: Tab; scrollTop: number; meal?: Meal } | null = null;
function openSheet(s: Sheet, from?: { meal?: Meal }): void {
  if (sheets.length === 0) returnTo = { tab, scrollTop: $('main').scrollTop, meal: from?.meal };
  sheets.push(s);
  render();
}
function closeSheet(all = false): void {
  if (all) sheets = [];
  else sheets.pop();
  render();
  if (sheets.length === 0) {
    restoreReturn();
    ensureBackground();
  }
}
/** Back to the section the owner came from: scroll offset first, then the meal card in view with focus on its Add button. */
function restoreReturn(): void {
  const r = returnTo;
  returnTo = null;
  if (!r || r.tab !== tab) return;
  const main = $('main');
  main.scrollTop = r.scrollTop;
  if (!r.meal) return;
  const card = main.querySelector(`[data-meal="${r.meal}"]`) as HTMLElement | null;
  if (!card) return;
  const box = card.getBoundingClientRect();
  const view = main.getBoundingClientRect();
  if (box.top < view.top || box.bottom > view.bottom) main.scrollTop += box.top - view.top - 8;
  (card.querySelector('button.add') as HTMLElement | null)?.focus({ preventScroll: true });
}
/** The meal a save landed in becomes the place to return to (the owner may have changed the Meal select). */
const landIn = (meal: Meal): void => {
  if (returnTo && returnTo.tab === 'today') returnTo.meal = meal;
};

// ------------------------------------------------------------------ writes

async function save<T extends Record<string, unknown>>(collection: string, data: T, existing?: { id: string; version?: number }): Promise<string> {
  if (existing) {
    await sa.data.update(collection, existing.id, data, existing.version);
    return existing.id;
  }
  const id = newId();
  await sa.data.create(collection, data, id);
  return id;
}

async function addEntry(food: Loggable, meal: Meal, servings: number, editing?: Entry, onDate = editing?.date ?? date, intraRun?: boolean): Promise<string> {
  const n = scale(food, servings);
  const now = new Date();
  // Coffee, tea, soda and energy drinks carry an estimated caffeine amount unless the food already has one (EW-5).
  const caffeine = n.caffeine_mg ?? Math.round(estimateCaffeineMg(food.name) * servings);
  const data = {
    date: onDate,
    meal,
    name: food.name,
    brand: food.brand ?? '',
    servings,
    serving_label: food.serving_label,
    food_ref: food.ref,
    logged_at: editing?.logged_at ?? (onDate === localToday() ? now.toISOString() : ''),
    ...n,
    ...(caffeine > 0 ? { caffeine_mg: caffeine } : {}),
    ...(intraRun !== undefined ? { intra_run: intraRun } : {}),
  };
  const id = await save(COLLECTIONS.entries, data, editing);
  if (settings().hc_write) void health.writeEntries([{ id, ...data } as Entry]);
  void sa.device.haptics('light').catch(() => undefined);
  return id;
}

async function deleteEntry(e: Entry): Promise<void> {
  await sa.data.delete(COLLECTIONS.entries, e.id);
  void health.deleteEntry(e.id);
}

async function toggleFavorite(f: Loggable): Promise<void> {
  if (f.source === 'own') {
    const own = raw.foods.find((x) => x.id === f.ref);
    if (own) await save(COLLECTIONS.foods, { favorite: !own.favorite }, own);
  } else if (f.source === 'recipe') {
    const r = raw.recipes.find((x) => `r:${x.id}` === f.ref);
    if (r) await save(COLLECTIONS.recipes, { favorite: !r.favorite }, r);
  } else if (f.ref.startsWith('b:') || f.ref.startsWith('u:')) {
    const row = favoriteRefs(raw).get(f.ref);
    if (row) await save(COLLECTIONS.foods, { favorite: !row.favorite }, row);
    else await save(COLLECTIONS.foods, { name: f.name, builtin_ref: f.ref, favorite: true });
  }
}

async function addWater(): Promise<void> {
  const ml = waterStep(units());
  const data = { date, ml, logged_at: new Date().toISOString() };
  const id = await save(COLLECTIONS.water, data);
  if (settings().hc_write) void health.writeWater({ id, ...data });
  void sa.device.haptics('light').catch(() => undefined);
}

/** One tap: 100% of the volume to fluid (eatwell_water) and the nutrition once to the diary (eatwell_entries). */
async function logElectrolyte(drink: ElectrolyteDrink): Promise<void> {
  const now = new Date();
  const { water, entry } = electrolyteToRecords(drink, date, now.toISOString(), mealForHour(now.getHours()));
  const { id: waterId, ...waterData } = water;
  const { id: entryId, ...entryData } = entry;
  await sa.data.create(COLLECTIONS.water, waterData as Record<string, unknown>, waterId);
  await sa.data.create(COLLECTIONS.entries, entryData as Record<string, unknown>, entryId);
  if (settings().hc_write) {
    void health.writeWater(water);
    void health.writeEntries([entry]);
  }
  void sa.device.haptics('light').catch(() => undefined);
  toast(`${drink.name} added`, 'ok', async () => {
    await sa.data.delete(COLLECTIONS.water, waterId);
    await sa.data.delete(COLLECTIONS.entries, entryId);
    void health.deleteWater(waterId);
    void health.deleteEntry(entryId);
  });
}

async function undoWater(): Promise<void> {
  const last = raw.water.filter((w) => !w.deleted && w.date === date).sort((a, b) => (b.logged_at ?? '').localeCompare(a.logged_at ?? ''))[0];
  if (!last) return;
  await sa.data.delete(COLLECTIONS.water, last.id);
  void health.deleteWater(last.id);
}

async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const current = raw.settings.filter((s) => !s.deleted).sort((a, b) => (b.version ?? 0) - (a.version ?? 0))[0];
  await save(COLLECTIONS.settings, patch as Record<string, unknown>, current);
}

function run(p: Promise<unknown>, ok?: string): void {
  p.then(() => ok && toast(ok)).catch((err) => toast(errorText(err), 'error'));
}

// ------------------------------------------------------------------ Today

function header(): HTMLElement {
  const today = localToday();
  return h(
    'div',
    { class: 'daybar' },
    btn('‹', () => setDate(addDays(date, -1)), 'icon', { 'aria-label': 'Previous day' }),
    h('h1', { class: 'daylabel', 'data-testid': 'day-label' }, dayLabel(date, today)),
    btn('›', () => setDate(addDays(date, 1)), 'icon', { 'aria-label': 'Next day', disabled: date >= addDays(today, 7) }),
  );
}

function setDate(d: string): void {
  date = d;
  render();
  void loadActivity();
}

async function loadActivity(): Promise<void> {
  const want = date;
  if (health.state.kind !== 'connected') {
    activity = null;
    activityFor = want;
    return;
  }
  const a = await health.day(want);
  if (date !== want) return;
  activity = a;
  activityFor = want;
  if (!sheet()) render();
}

function todayView(): HTMLElement {
  const s = settings();
  const t = dayTotals(raw, date);
  const kg = weightOn(raw.weights, date)?.kg ?? null;
  const active = activityFor === date && typeof activity?.activeCalories === 'number' ? activity.activeCalories : null;
  const b = budgetFor(s, kg, parseYmd(date).getFullYear(), active);
  const left = b.total - Math.round(t.kcal);
  const over = left < 0;

  const formula = h(
    'p',
    { class: 'formula', 'data-testid': 'formula' },
    h('span', null, h('b', null, fmtNum(b.base)), ' budget'),
    ' − ',
    h('span', null, h('b', null, fmtNum(t.kcal)), ' food'),
    s.exercise_adds && active !== null ? h('span', null, ' + ', h('b', null, fmtNum(b.exercise)), ' exercise') : null,
  );

  const calories = h(
    'section',
    { class: 'card hero', 'aria-labelledby': 'cal-h' },
    h('h2', { id: 'cal-h', class: 'sr-only' }, 'Calories'),
    h(
      'div',
      { class: 'ring-wrap' },
      ring(t.kcal, b.total, `${fmtNum(t.kcal)} of ${fmtNum(b.total)} calories eaten`),
      h('div', { class: 'ring-center' }, h('span', { class: `big${over ? ' over' : ''}`, 'data-testid': 'kcal-left' }, fmtNum(Math.abs(left))), h('span', { class: 'muted' }, over ? 'over' : 'left')),
    ),
    formula,
    b.basis === 'default' ? h('p', { class: 'hint' }, 'Using a 2,000 calorie budget. ', btn('Set your goal', () => switchTab('goals'), 'link')) : null,
  );

  const macro = (label: string, got: number, goal: number, cls: string) =>
    h(
      'div',
      { class: 'macro' },
      h('div', { class: 'macro-top' }, h('span', null, label), h('span', { class: 'muted' }, `${fmtNum(got)} / ${fmtNum(goal)} g`)),
      h('div', { class: `meter ${cls}`, role: 'meter', 'aria-label': `${label} ${fmtNum(got)} of ${fmtNum(goal)} grams`, 'aria-valuemin': 0, 'aria-valuemax': goal, 'aria-valuenow': Math.round(got) }, h('span', { style: `width:${Math.min(100, goal ? (got / goal) * 100 : 0)}%` })),
    );
  const macros = h(
    'section',
    { class: 'card', 'aria-labelledby': 'mac-h' },
    h('h2', { id: 'mac-h', class: 'sr-only' }, 'Macros'),
    h('div', { class: 'macros' }, macro('Protein', t.protein_g, b.macros.protein_g, 'm-protein'), macro('Carbs', t.carbs_g, b.macros.carbs_g, 'm-carbs'), macro('Fat', t.fat_g, b.macros.fat_g, 'm-fat')),
  );

  const ctx: TodayCtx = { date, today: localToday(), settings: s, raw, eco, weightKg: kg, rerender: render };
  return h(
    'div',
    { class: 'view' },
    header(),
    calories,
    macros,
    spotlightCard(ctx),
    hydrationCard(ctx, t.water_ml, { onWater: () => run(addWater()), onUndo: () => run(undoWater()), onElectrolyte: () => openSheet({ kind: 'electrolyte', custom: false, draft: blankElectrolyteDraft(), error: '' }) }),
    strideCard(ctx, () => run(sa.nav.open('superapp://stride/today'))),
    dinnerBanner(ctx),
    tilesView(),
    ...MEALS.map((m) => mealCard(m, t.byMeal[m].kcal, t.byMeal[m].entries)),
    s.gentle_mode ? gutTimelineCard({ date, raw, rerender: render }, { onNew: () => openSymptom(), onEdit: (x) => openSymptom(x), onDelete: (x) => run(deleteGutEvent(x)) }) : null,
  );
}

function tile(label: string, value: string, sub: string, testid: string, action?: HTMLElement): HTMLElement {
  return h('div', { class: 'tile', 'data-testid': testid }, h('span', { class: 'tile-label' }, label), h('span', { class: 'tile-value' }, value), h('span', { class: 'muted tile-sub' }, sub), action ?? null);
}

/** Steps, active energy, sleep and weight. Exercise is no longer entered here: Stride owns training (EW-4). Water and gut have their own cards. */
function tilesView(): HTMLElement {
  const u = units();
  const a = activityFor === date ? activity : null;
  const latest = weightOn(raw.weights, date);
  const tiles: HTMLElement[] = [];
  const hc = health.state;
  if (hc.kind === 'connected') {
    if (health.canRead('steps')) tiles.push(tile('Steps', a?.steps !== undefined ? fmtNum(a.steps) : '—', a?.distance ? `${round(a.distance / (u === 'metric' ? 1000 : 1609.34), 1)} ${u === 'metric' ? 'km' : 'mi'}` : 'Health Connect', 'tile-steps'));
    if (health.canRead('activeCalories')) tiles.push(tile('Active', a?.activeCalories !== undefined ? fmtNum(a.activeCalories) : '—', 'calories burned', 'tile-active'));
    if (health.canRead('sleepMinutes')) tiles.push(tile('Sleep', a?.sleepMinutes ? `${Math.floor(a.sleepMinutes / 60)}h ${Math.round(a.sleepMinutes % 60)}m` : '—', 'last night', 'tile-sleep'));
  }
  tiles.push(tile('Weight', latest ? fmtWeight(latest.kg, u) : '—', latest ? (latest.date === date ? 'today' : `on ${dayLabel(latest.date, localToday())}`) : 'not logged', 'tile-weight', btn('+', () => openSheet({ kind: 'weight' }), 'mini primary', { 'aria-label': 'Log weight' })));

  const parts: HTMLElement[] = [h('div', { class: 'tiles' }, ...tiles)];
  if (hc.kind === 'not_connected') {
    parts.unshift(
      h(
        'div',
        { class: 'connect', 'data-testid': 'hc-connect' },
        h('div', null, h('strong', null, 'Connect Health Connect'), h('p', { class: 'muted' }, 'See steps, exercise and sleep here, and count exercise in your budget.')),
        btn('Connect', () => run(connectHealth()), 'primary'),
      ),
    );
  } else if (hc.kind === 'unavailable') {
    parts.push(h('p', { class: 'muted small', 'data-testid': 'hc-unavailable' }, hc.reason));
  }
  return h('section', { class: 'card', 'aria-label': 'Activity and weight' }, ...parts);
}

async function connectHealth(): Promise<void> {
  const st = await health.connect(settings().hc_write);
  if (st.kind === 'connected') {
    toast('Health Connect connected.');
    await loadActivity();
  } else if (st.kind === 'unavailable') toast(st.reason, 'error');
  else toast('Nothing was shared. You can connect any time.', 'error');
  render();
}

function mealCard(meal: Meal, kcal: number, entries: Entry[]): HTMLElement {
  const list = h(
    'ul',
    { class: 'entries' },
    ...entries.map((e) =>
      h(
        'li',
        { class: 'entry-row' },
        h(
          'button',
          { type: 'button', class: 'entry', 'data-testid': 'entry', onclick: () => editEntry(e) },
          h('span', { class: 'entry-main' }, h('span', { class: 'entry-name' }, e.name), h('span', { class: 'muted small', 'data-testid': 'entry-amount' }, [e.brand, entryAmount(e)].filter(Boolean).join(' · '))),
          h('span', { class: 'entry-kcal' }, fmtNum(e.kcal ?? 0)),
        ),
        restockButton(e.name, () => run(restockEntry(e.name, upcFromRef(e.food_ref)))),
      ),
    ),
  );
  return h(
    'section',
    { class: 'card meal', 'aria-labelledby': `meal-${meal}`, 'data-meal': meal },
    h('div', { class: 'meal-head' }, h('h2', { id: `meal-${meal}` }, MEAL_LABEL[meal]), h('span', { class: 'muted' }, kcal ? `${fmtNum(kcal)} cal` : ''), btn('Add', () => openSheet({ kind: 'add', meal, list: 'recent', query: '' }, { meal }), 'add', { 'aria-label': `Add food to ${MEAL_LABEL[meal]}`, id: `add-${meal}` })),
    entries.length ? list : mealStarters(meal),
  );
}

/** Empty meal: "Same as Yesterday" and (breakfast) "Usual Breakfast" re-log earlier entries in one tap, with Undo. Hidden without history. */
function mealStarters(meal: Meal): HTMLElement | null {
  const prev = dayTotals(raw, addDays(date, -1)).byMeal[meal];
  const usual = meal === 'breakfast' ? usualMeal(raw, meal, date) : [];
  const showUsual = usual.length > 0 && signature(usual) !== signature(prev.entries);
  if (!prev.entries.length && !showUsual) return null;
  return h(
    'div',
    { class: 'starters' },
    showUsual ? btn(`Usual Breakfast · ${fmtNum(usual.reduce((n, e) => n + (e.kcal ?? 0), 0))} cal`, () => run(copyWithUndo(usual, meal)), 'ghost wide repeat', { 'data-testid': 'usual-breakfast' }) : null,
    prev.entries.length ? btn(`Same as Yesterday · ${fmtNum(prev.kcal)} cal`, () => run(copyWithUndo(prev.entries, meal)), 'ghost wide repeat', { 'data-testid': `repeat-${meal}` }) : null,
  );
}

async function copyWithUndo(entries: Entry[], meal: Meal): Promise<void> {
  const ids = await copyMeal(entries, meal);
  toast(`Copied ${ids.length} ${ids.length === 1 ? 'item' : 'items'}`, 'ok', async () => {
    for (const id of ids) {
      await sa.data.delete(COLLECTIONS.entries, id);
      void health.deleteEntry(id);
    }
  });
}

/** `+ Restock`: puts a logged food on the Shopping List (deduped), with Undo. */
async function restockEntry(name: string, upc: string | null): Promise<void> {
  const r = await restock({ save, remove: async (c, id) => void (await sa.data.delete(c, id)) }, raw.groceries, name, upc);
  toast(r.message, 'ok', r.undo);
}

async function deleteGutEvent(s: Symptom): Promise<void> {
  const { id: _id, version: _v, deleted: _d, ...snapshot } = s;
  await sa.data.delete(COLLECTIONS.symptoms, s.id);
  // Undo re-creates the event from its snapshot (no health details in the toast or in logs).
  toast('Entry deleted', 'ok', async () => void (await save(COLLECTIONS.symptoms, snapshot as unknown as Record<string, unknown>)));
}

async function copyMeal(entries: Entry[], meal: Meal): Promise<string[]> {
  const copies: Entry[] = [];
  const at = date === localToday() ? new Date().toISOString() : '';
  for (const e of entries) {
    const { id: _id, version: _v, deleted: _d, logged_at: _l, ...rest } = e;
    const data = { ...rest, date, meal, logged_at: at };
    const id = await save(COLLECTIONS.entries, data as Record<string, unknown>);
    copies.push({ ...data, id } as Entry);
  }
  if (settings().hc_write) void health.writeEntries(copies);
  void sa.device.haptics('light').catch(() => undefined);
  return copies.map((c) => c.id);
}

function editEntry(e: Entry): void {
  const from = { meal: e.meal };
  // A reference food logged by weight or by one of its household portions reopens with all its units (EW-13).
  const full = e.food_ref ? foodCatalog().find((f) => f.ref === e.food_ref && isByWeight(f)) : undefined;
  if (full) {
    if (isByWeight(e)) return openSheet({ kind: 'serving', food: full, meal: e.meal, servings: String(round((e.servings ?? 1) * 100)), unit: 'g', entry: e }, from);
    const i = householdPortions(full).findIndex((p) => e.serving_label === portionLabel(p, units()) || (e.serving_label ?? '').startsWith(`${p.label} (`));
    if (i >= 0) return openSheet({ kind: 'serving', food: full, meal: e.meal, servings: String(e.servings ?? 1), unit: `p${i}`, entry: e }, from);
  }
  const per = perServing(e);
  const builtin = e.food_ref ? BUILTIN_BY_REF.get(e.food_ref) : undefined;
  const food: Loggable = { ref: e.food_ref ?? '', name: e.name, brand: e.brand, serving_label: e.serving_label || builtin?.serving || '1 serving', source: 'recent', favorite: false, ...per };
  if (isByWeight(food)) openSheet({ kind: 'serving', food, meal: e.meal, servings: String(round((e.servings ?? 1) * 100)), unit: 'g', entry: e }, from);
  else openSheet({ kind: 'serving', food, meal: e.meal, servings: String(e.servings ?? 1), entry: e }, from);
}

/** "2 eggs (100 g)", "1 sm piece (1 oz)", or for older by-weight rows "4 oz (113 g)" (EW-13). */
function entryAmount(e: { servings?: number; serving_label?: string }): string {
  return isByWeight(e) ? fmtAmount((e.servings ?? 1) * 100) : amountText(e.servings, e.serving_label);
}

// ------------------------------------------------------------------ Add food sheet

function sheetHeader(title: string, extra?: HTMLElement): HTMLElement {
  return h('div', { class: 'sheet-head' }, btn('←', () => closeSheet(), 'icon', { 'aria-label': 'Back' }), h('h1', { id: 'sheet-title' }, title), extra ?? null);
}

function mealSelect(value: Meal, onchange: (m: Meal) => void, id: string): HTMLElement {
  return h('select', { id, onchange: (ev: Event) => onchange((ev.currentTarget as HTMLSelectElement).value as Meal) }, ...MEALS.map((m) => h('option', { value: m, selected: m === value }, MEAL_LABEL[m])));
}

function foodRow(f: Loggable, onPick: () => void): HTMLElement {
  const gentle = settings().gentle_mode && isGentle(f);
  const hits = avoidHits(scannableFood(f), settings().avoid ?? []);
  return h(
    'li',
    { class: 'food' },
    h(
      'button',
      { type: 'button', class: 'food-pick', 'data-testid': 'food-result', onclick: onPick },
      h('span', { class: 'entry-main' }, h('span', { class: 'entry-name' }, f.name), h('span', { class: 'muted small' }, [f.brand, isByWeight(f) ? 'per 100 g' : f.serving_label].filter(Boolean).join(' · '))),
      hits.length ? h('span', { class: 'chip warn', 'data-testid': 'avoid-chip' }, `Has ${hits.map((x) => x.label.toLowerCase()).join(', ')}`) : null,
      gentle && !hits.length ? h('span', { class: 'chip', title: 'Gentle choice' }, 'Gentle') : null,
      h('span', { class: 'entry-kcal' }, f.source === 'list' ? '' : fmtNum(f.kcal)),
    ),
    f.source !== 'recent' && f.source !== 'off' && f.source !== 'list'
      ? btn(f.favorite ? '★' : '☆', () => run(toggleFavorite(f), f.favorite ? 'Removed from favorites' : 'Added to favorites'), 'icon star', { 'aria-label': `${f.favorite ? 'Remove' : 'Add'} ${f.name} ${f.favorite ? 'from' : 'to'} favorites`, 'aria-pressed': String(f.favorite) })
      : null,
  );
}

function addSheet(s: Extract<Sheet, { kind: 'add' }>): HTMLElement {
  const results = h('ul', { class: 'foods', 'data-testid': 'food-results', 'aria-live': 'polite' });
  const fill = () => {
    let items: Loggable[];
    let empty: string;
    if (s.query.trim()) {
      // Tiers (EW-7): pantry / list, recent, Recipe Book, Starter DB; the online lookup is tier 5 and stays a button.
      // Logging what was eaten shows recent foods first, then the list (EW-12); planning keeps the list first.
      const groups = tieredResults({ query: s.query, meal: s.meal, raw, coreFoods, catalog: foodCatalog(), planItem: planLoggable, gentle: settings().gentle_mode, isGentle, order: s.plan ? PLAN_ORDER : LOG_ORDER });
      empty = `Nothing matches "${s.query.trim()}". Try a simpler word (e.g. "yogurt"), create it as your own food, or quick add calories.`;
      results.replaceChildren(
        ...(groups.length
          ? groups.flatMap((g) => [h('li', { class: 'tier-head', 'data-testid': 'tier-head', 'data-tier': String(g.tier) }, h('span', { class: 'badge tier-badge' }, g.title)), ...g.items.map((f) => foodRow(f, () => openServing(f, s.meal, s.plan)))])
          : [h('li', { class: 'empty muted', 'data-testid': 'food-empty' }, empty)]),
      );
      return;
    } else if (s.list === 'recent') {
      items = recentFoods(raw);
      empty = 'Foods you log show up here.';
    } else if (s.list === 'favorites') {
      items = [...favorites(raw), ...coreFoods.filter((f) => f.favorite)];
      empty = 'Tap ☆ on a food to keep it here.';
    } else {
      items = foodCatalog().filter((f) => f.source === 'own' || f.source === 'recipe');
      empty = 'Foods and recipes you create show up here.';
    }
    results.replaceChildren(...(items.length ? items.map((f) => foodRow(f, () => openServing(f, s.meal, s.plan))) : [h('li', { class: 'empty muted', 'data-testid': 'food-empty' }, empty)]));
  };
  const input = h('input', {
    id: 'food-search',
    type: 'search',
    placeholder: 'Search foods',
    autocomplete: 'off',
    value: s.query,
    'aria-label': 'Search foods',
    oninput: (ev: Event) => {
      s.query = (ev.currentTarget as HTMLInputElement).value;
      lists.hidden = Boolean(s.query.trim());
      fill();
    },
  });
  const chip = (k: typeof s.list, label: string) => btn(label, () => ((s.list = k), render()), `seg${s.list === k ? ' on' : ''}`, { 'aria-pressed': String(s.list === k) });
  const lists = h('div', { class: 'segs', role: 'group', 'aria-label': 'Lists' }, chip('recent', 'Recent'), chip('favorites', 'Favorites'), chip('mine', 'My foods'));
  lists.hidden = Boolean(s.query.trim());
  const online = h('div', { class: 'online', 'data-testid': 'online' });
  const fillOnline = () => online.replaceChildren(...upcSection(s), ...onlineSection(s));
  const baseFill = fill;
  const fillAll = () => {
    baseFill();
    fillOnline();
  };
  input.addEventListener('input', fillOnline);
  fillAll();
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    sheetHeader(s.plan ? `Plan ${MEAL_LABEL[s.meal].toLowerCase()}, ${dayLabel(s.plan, localToday())}` : `Add to ${MEAL_LABEL[s.meal]}`),
    s.note ? h('p', { class: 'muted small', 'data-testid': 'add-source' }, s.note) : null,
    h('div', { class: 'row' }, h('label', { for: 'add-meal' }, 'Meal'), mealSelect(s.meal, (m) => ((s.meal = m), render()), 'add-meal')),
    canLookup ? h('div', { class: 'row gap' }, btn('Scan barcode', () => run(scanBarcode(s.meal, s.plan)), 'ghost', { 'data-testid': 'scan-barcode' }), btn('Enter barcode', () => openSheet({ kind: 'barcode', meal: s.meal, plan: s.plan, code: '', note: '', busy: false }), 'ghost', { 'data-testid': 'enter-barcode' })) : null,
    input,
    lists,
    results,
    online,
    s.plan
      ? h('div', { class: 'row gap' }, recipeBookButton('New recipes: Recipe Book'))
      : h('div', { class: 'row gap' }, btn('Quick add calories', () => openSheet({ kind: 'quick', meal: s.meal }), 'ghost'), btn('Create a food', () => openSheet({ kind: 'food', draft: blankDraft(s.query), errors: {}, thenLog: s.meal }), 'ghost')),
  );
}

function openServing(food: Loggable, meal: Meal, plan?: string): void {
  if (food.source === 'list') {
    // A Shopping List item the catalog does not know (EW-12): its UPC through the lookup, else create it by name.
    const g = raw.groceries.find((x) => `g:${x.id}` === food.ref);
    const upc = g ? upcOf(g) : null;
    if (upc && canLookup) return run(lookupAndOpen(upc, meal, plan));
    return openSheet({ kind: 'food', draft: blankDraft(food.name), errors: {}, thenLog: plan ? undefined : meal });
  }
  if (isByWeight(food)) {
    // Household portion first ("1 sm piece", "1 cup, chopped", "1 serving (½ cup)"), else a typical weight (EW-13).
    if (householdPortions(food).length) return openSheet({ kind: 'serving', food, meal, servings: '1', unit: 'p0', plan });
    const oz = units() === 'imperial';
    openSheet({ kind: 'serving', food, meal, servings: oz ? '4' : '100', unit: oz ? 'oz' : 'g', plan });
  } else openSheet({ kind: 'serving', food, meal, servings: '1', plan });
}

/** The household portion behind a sheet unit `p<i>`, or undefined for g / oz. */
function portionOf(food: Loggable, unit: string | undefined): Portion | undefined {
  const m = /^p(\d+)$/.exec(unit ?? '');
  return m ? householdPortions(food)[Number(m[1])] : undefined;
}

/** Grams in one of the sheet's units: g, oz, or a household portion p0..pN. */
function gramsPerUnit(food: Loggable, unit: string | undefined): number {
  if (unit === 'oz') return G_PER_OZ;
  return portionOf(food, unit)?.grams ?? 1;
}

const fmtAmount = (grams: number) => (units() === 'imperial' ? `${round(grams / G_PER_OZ, 1)} oz (${Math.round(grams)} g)` : `${Math.round(grams)} g`);

/** Serving count to store: plain servings, or grams / 100 for by-weight foods. */
function servingsOf(s: Extract<Sheet, { kind: 'serving' }>): number | null {
  if (!isByWeight(s.food)) return parseServings(s.servings);
  const v = Number(s.servings.replace(',', '.'));
  const grams = v * gramsPerUnit(s.food, s.unit);
  if (!Number.isFinite(grams) || grams <= 0 || grams > 5000) return null;
  return round(grams / 100, 3);
}

function servingSheet(s: Extract<Sheet, { kind: 'serving' }>): HTMLElement {
  const byWeight = isByWeight(s.food);
  const totals = h('p', { class: 'totals', 'data-testid': 'serving-totals', 'aria-live': 'polite' });
  const err = h('p', { class: 'error', role: 'alert' });
  const showTotals = () => {
    const n = servingsOf(s);
    if (n === null) {
      totals.textContent = '';
      err.textContent = byWeight ? 'Enter an amount up to 5 kg (176 oz).' : 'Enter servings between 0.01 and 100.';
      return;
    }
    err.textContent = '';
    const x = scale(s.food, n);
    totals.replaceChildren(h('b', null, `${fmtNum(x.kcal)} cal`), ` · Protein ${round(x.protein_g ?? 0, 1)} g · Carbs ${round(x.carbs_g ?? 0, 1)} g · Fat ${round(x.fat_g ?? 0, 1)} g`);
  };
  const step = byWeight ? (s.unit === 'g' || !s.unit ? 25 : s.unit === 'oz' ? 1 : 0.25) : 0.25;
  const input = h('input', {
    id: 'servings',
    type: 'number',
    inputMode: 'decimal',
    min: String(step),
    step: 'any',
    value: s.servings,
    oninput: (ev: Event) => {
      s.servings = (ev.currentTarget as HTMLInputElement).value;
      showTotals();
    },
  });
  const bump = (d: number) => {
    const v = Math.max(step, round((Number(s.servings.replace(',', '.')) || 0) + d, 2));
    s.servings = String(v);
    input.value = s.servings;
    showTotals();
  };
  showTotals();
  const submit = () => {
    const n = servingsOf(s);
    if (n === null) return showTotals();
    // By a household portion: stored as that many portions with the portion as the serving label (EW-13).
    // By g / oz: stored by weight as before ('100 g', grams / 100), so older readers are unchanged.
    const portion = byWeight ? portionOf(s.food, s.unit) : undefined;
    const food = portion ? portionFood(s.food, portion, units()) : s.food;
    const count = portion ? round(n / (portion.grams / 100), 3) : n;
    if (s.plan || s.planItem) {
      run(savePlanItem(food, s.meal, count, s.planItem?.date ?? s.plan!, s.planItem).then(() => closeSheet(true)), s.planItem ? 'Plan updated' : 'Added to the plan');
      return;
    }
    landIn(s.meal);
    run(
      addEntry(food, s.meal, count, s.entry, undefined, s.intraRun ?? s.entry?.intra_run).then(() => closeSheet(true)),
      s.entry ? 'Saved' : `Added to ${MEAL_LABEL[s.meal]}`,
    );
  };
  const unitSelect = byWeight
    ? h(
        'select',
        {
          id: 'serving-unit',
          onchange: (ev: Event) => {
            const next = (ev.currentTarget as HTMLSelectElement).value;
            const grams = (Number(s.servings.replace(',', '.')) || 0) * gramsPerUnit(s.food, s.unit);
            const v = grams / gramsPerUnit(s.food, next);
            s.servings = String(next === 'g' ? Math.round(v) : round(v, next === 'oz' ? 1 : 2));
            s.unit = next;
            render();
          },
        },
        ...householdPortions(s.food).map((p, i) => h('option', { value: `p${i}`, selected: s.unit === `p${i}` }, `× ${portionLabel(p, units())}`)),
        h('option', { value: 'g', selected: s.unit === 'g' || !s.unit }, 'g'),
        h('option', { value: 'oz', selected: s.unit === 'oz' }, 'oz'),
      )
    : null;
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    sheetHeader(s.entry ? 'Edit entry' : s.planItem ? 'Planned meal' : s.food.name),
    h('p', { class: 'muted' }, byWeight ? `${fmtNum(s.food.kcal)} cal per 100 g` : [s.food.brand, `Serving: ${s.food.serving_label}`].filter(Boolean).join(' · ')),
    avoidNote(s.food),
    h(
      'div',
      { class: 'row' },
      h('label', { for: 'servings' }, byWeight ? 'Amount' : 'Servings'),
      h('div', { class: 'stepper' }, btn('−', () => bump(-step), 'icon', { 'aria-label': byWeight ? 'Less' : 'Fewer servings' }), input, btn('+', () => bump(step), 'icon', { 'aria-label': byWeight ? 'More' : 'More servings' })),
    ),
    unitSelect ? h('div', { class: 'field' }, h('label', { for: 'serving-unit' }, 'Unit'), unitSelect) : null,
    h('div', { class: 'row' }, h('label', { for: 'serving-meal' }, 'Meal'), mealSelect(s.meal, (m) => (s.meal = m), 'serving-meal')),
    h('p', { class: 'muted small' }, `${s.plan || s.planItem ? 'Plan · ' : ''}${dayLabel(s.planItem?.date ?? s.plan ?? s.entry?.date ?? date, localToday())}`),
    s.plan || s.planItem ? null : intraRunToggle(Boolean(s.intraRun ?? s.entry?.intra_run), (v) => (s.intraRun = v)),
    totals,
    err,
    btn(s.entry || s.planItem ? 'Save' : s.plan ? 'Add to plan' : 'Add to diary', submit, 'primary wide', { 'data-testid': 'serving-submit' }),
    s.planItem && !s.planItem.logged_entry ? btn('Log it to the diary', () => run(logPlanItem(s.planItem!, s.meal, servingsOf(s)).then(() => closeSheet(true)), `Logged to ${MEAL_LABEL[s.meal]}`), 'ghost wide', { 'data-testid': 'plan-log' }) : null,
    s.planItem ? btn('Remove from plan', () => run(sa.data.delete(COLLECTIONS.plan, s.planItem!.id).then(() => closeSheet(true)), 'Removed from the plan'), 'danger wide') : null,
    s.entry ? btn('Delete entry', () => run(deleteEntry(s.entry!).then(() => closeSheet(true)), 'Entry deleted'), 'danger wide') : null,
    s.food.source === 'off' && !s.entry ? btn('Save to My foods', () => run(saveOffFood(s.food), 'Saved to My foods'), 'ghost wide', { 'data-testid': 'off-save' }) : null,
  );
}

function quickSheet(s: Extract<Sheet, { kind: 'quick' }>): HTMLElement {
  const p = s.prefill;
  const name = h('input', { id: 'quick-name', placeholder: 'Quick add', maxLength: 120, value: p?.name ?? '' });
  const kcal = h('input', { id: 'quick-kcal', type: 'number', inputMode: 'numeric', min: '1', max: '10000', value: p?.kcal ?? '', placeholder: p ? 'Enter calories' : '' });
  // Keep what the owner changed if the sheet is drawn again.
  if (p) {
    name.addEventListener('input', () => (p.name = name.value));
    kcal.addEventListener('input', () => (p.kcal = kcal.value));
  }
  const err = h('p', { class: 'error', role: 'alert' });
  const submit = () => {
    const v = Number(kcal.value);
    if (!Number.isFinite(v) || v <= 0 || v > 10000) {
      err.textContent = 'Enter calories between 1 and 10,000.';
      kcal.focus();
      return;
    }
    const food: Loggable = { ref: '', name: name.value.trim() || 'Quick add', serving_label: '', source: 'recent', favorite: false, kcal: Math.round(v) };
    run(addEntry(food, s.meal, 1).then(() => closeSheet(true)), `Added to ${MEAL_LABEL[s.meal]}`);
  };
  const header = sheetHeader('Quick add calories');
  // Opened by a link: focus starts on the heading (D03), and a redraw keeps it there.
  if (p) (header.querySelector('#sheet-title') as HTMLElement).tabIndex = -1;
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    header,
    p ? h('p', { class: 'muted', 'data-testid': 'prefill-source' }, p.source) : null,
    h('div', { class: 'row' }, h('label', { for: 'quick-meal' }, 'Meal'), mealSelect(s.meal, (m) => (s.meal = m), 'quick-meal')),
    h('label', { for: 'quick-kcal' }, 'Calories'),
    kcal,
    h('label', { for: 'quick-name' }, 'Description (optional)'),
    name,
    err,
    btn('Add to diary', submit, 'primary wide'),
  );
}

// ------------------------------------------------------------------ Own food form

const blankDraft = (name = ''): FoodDraft => ({ name, brand: '', serving_label: '', kcal: '', protein_g: '', carbs_g: '', fat_g: '', fiber_g: '', sugar_g: '', sodium_mg: '' });
const draftOf = (f: OwnFood): FoodDraft => {
  const s = (v: number | undefined) => (typeof v === 'number' ? String(v) : '');
  return { name: f.name, brand: f.brand ?? '', serving_label: f.serving_label ?? '', kcal: s(f.kcal), protein_g: s(f.protein_g), carbs_g: s(f.carbs_g), fat_g: s(f.fat_g), fiber_g: s(f.fiber_g), sugar_g: s(f.sugar_g), sodium_mg: s(f.sodium_mg) };
};

function foodSheet(s: Extract<Sheet, { kind: 'food' }>): HTMLElement {
  const field = (k: keyof FoodDraft, label: string, opts: Record<string, unknown> = {}) => {
    const id = `food-${k}`;
    const errId = `${id}-err`;
    return h(
      'div',
      { class: 'field' },
      h('label', { for: id }, label),
      h('input', { id, value: s.draft[k], 'aria-invalid': s.errors[k] ? 'true' : undefined, 'aria-describedby': s.errors[k] ? errId : undefined, oninput: (ev: Event) => (s.draft[k] = (ev.currentTarget as HTMLInputElement).value), ...opts }),
      s.errors[k] ? h('span', { class: 'error', id: errId }, s.errors[k]!) : null,
    );
  };
  const num = { type: 'number', inputMode: 'decimal', min: '0', step: 'any' };
  const submit = () => {
    const v = validateFood(s.draft);
    if (!v.ok) {
      s.errors = v.errors;
      render();
      return;
    }
    run(
      (async () => {
        const id = await save(COLLECTIONS.foods, v.food as unknown as Record<string, unknown>, s.food);
        sheets.pop();
        if (s.thenLog) sheets.push({ kind: 'serving', food: { ...v.food, ref: id, source: 'own', favorite: false, serving_label: v.food.serving_label ?? '1 serving', kcal: v.food.kcal ?? 0 }, meal: s.thenLog, servings: '1' });
        render();
      })(),
      s.food ? 'Food saved' : 'Food created',
    );
  };
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    sheetHeader(s.food ? 'Edit food' : 'Create a food'),
    h('form', { class: 'form', novalidate: true, onsubmit: (ev: Event) => (ev.preventDefault(), submit()) },
      field('name', 'Name', { maxLength: 120, autocomplete: 'off' }),
      field('brand', 'Brand (optional)', { maxLength: 80 }),
      field('serving_label', 'Serving size', { maxLength: 60, placeholder: '1 cup, 2 slices, 100 g' }),
      h('div', { class: 'grid2' }, field('kcal', 'Calories', { ...num, step: '1' }), field('protein_g', 'Protein (g)', num), field('carbs_g', 'Carbs (g)', num), field('fat_g', 'Fat (g)', num), field('fiber_g', 'Fiber (g)', num), field('sugar_g', 'Sugar (g)', num), field('sodium_mg', 'Sodium (mg)', num)),
      h('button', { type: 'submit', class: 'primary wide' }, s.thenLog ? 'Save and log' : 'Save'),
    ),
    s.food ? btn('Delete food', () => run(sa.data.delete(COLLECTIONS.foods, s.food!.id).then(() => closeSheet()), 'Food deleted'), 'danger wide') : null,
  );
}

// ------------------------------------------------------------------ Weight sheet

function weightSheet(): HTMLElement {
  const u = units();
  const latest = weightOn(raw.weights, date);
  const input = h('input', { id: 'weight-value', type: 'number', inputMode: 'decimal', step: '0.1', min: '1', value: latest ? String(weightFromKg(latest.kg, u)) : '' });
  const err = h('p', { class: 'error', role: 'alert' });
  const submit = () => {
    const v = Number(input.value);
    const kg = weightToKg(v, u);
    if (!Number.isFinite(v) || kg < 20 || kg > 500) {
      err.textContent = `Enter a weight in ${u === 'metric' ? 'kg' : 'lb'}.`;
      input.focus();
      return;
    }
    const existing = raw.weights.find((w) => !w.deleted && w.date === date);
    run(
      (async () => {
        const data = { date, kg: round(kg, 2) };
        const id = await save(COLLECTIONS.weights, data, existing);
        if (settings().hc_write) void health.writeWeight({ id, ...data });
        closeSheet();
      })(),
      'Weight logged',
    );
  };
  const recent = raw.weights.filter((w) => !w.deleted).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    sheetHeader('Log weight'),
    h('p', { class: 'muted' }, dayLabel(date, localToday())),
    h('label', { for: 'weight-value' }, `Weight (${u === 'metric' ? 'kg' : 'lb'})`),
    input,
    err,
    btn('Save', submit, 'primary wide', { 'data-testid': 'weight-submit' }),
    recent.length ? h('h2', { class: 'sub' }, 'Recent') : null,
    h('ul', { class: 'plain' }, ...recent.map((w) => h('li', { class: 'row' }, h('span', null, `${dayLabel(w.date, localToday())}: ${fmtWeight(w.kg, u)}`), btn('Delete', () => run(deleteWeight(w), 'Weight deleted'), 'link danger-text', { 'aria-label': `Delete weight on ${w.date}` })))),
  );
}

async function deleteWeight(w: Weight): Promise<void> {
  await sa.data.delete(COLLECTIONS.weights, w.id);
  void health.deleteWeight(w.id);
}

// ------------------------------------------------------------------ Trends

function trendsView(): HTMLElement {
  const s = settings();
  const u = units();
  const today = localToday();
  const from = addDays(today, -(trendRange - 1));
  const seg = (n: 7 | 30 | 90, label: string) => btn(label, () => ((trendRange = n), render(), void loadTrendSteps()), `seg${trendRange === n ? ' on' : ''}`, { 'aria-pressed': String(trendRange === n) });

  // Weight
  const pts = weightSeries(raw, from, today);
  const fromDate = parseYmd(from).getTime();
  const xy = pts.map((p) => ({ x: Math.round((parseYmd(p.date).getTime() - fromDate) / 864e5), y: weightFromKg(p.value, u) }));
  const delta = change(pts);
  const current = weightOn(raw.weights, today)?.kg ?? null;
  const eta = goalEta(current, s.goal_kg, s.rate_kg_week, today);
  const fmtW = (n: number) => `${round(n, 1)}`;
  const weightCard = h(
    'section',
    { class: 'card', 'aria-labelledby': 'tw-h' },
    h('div', { class: 'card-head' }, h('h2', { id: 'tw-h' }, 'Weight'), btn('Log', () => openSheet({ kind: 'weight' }), 'add')),
    pts.length
      ? line(xy.length ? xy : [{ x: 0, y: 0 }], { goal: s.goal_kg ? weightFromKg(s.goal_kg, u) : undefined, label: `Weight over the last ${trendRange} days`, format: fmtW, xLabels: [dayLabel(from, today), 'Today'] })
      : h('p', { class: 'muted' }, 'No weights in this period.'),
    h(
      'p',
      { class: 'stat-line' },
      [
        delta !== null ? `${delta > 0 ? '+' : '−'}${fmtWeight(Math.abs(delta), u)} in ${trendRange} days` : '',
        s.goal_kg ? `Goal ${fmtWeight(s.goal_kg, u)}${eta ? ` around ${parseYmd(eta).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: eta.slice(0, 4) !== today.slice(0, 4) ? 'numeric' : undefined })}` : ''}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    ),
  );

  // Calories (last 7 or more days)
  const days = Math.min(trendRange, 30);
  const calFrom = addDays(today, -(days - 1));
  const byDay = kcalByDay(raw, calFrom, today);
  const budget = budgetFor(s, current, new Date().getFullYear(), null).base;
  const logged = [...byDay.values()].filter((v) => v > 0);
  const avg = average(logged);
  const calCard = h(
    'section',
    { class: 'card', 'aria-labelledby': 'tc-h' },
    h('h2', { id: 'tc-h' }, 'Calories'),
    bars(
      [...byDay].map(([d, v]) => ({ label: days <= 7 ? parseYmd(d).toLocaleDateString(undefined, { weekday: 'narrow' }) : d === today || parseYmd(d).getDate() % 7 === 1 ? String(parseYmd(d).getDate()) : '', value: v, current: d === today })),
      { target: budget, label: `Calories eaten per day for the last ${days} days, budget ${fmtNum(budget)}`, format: fmtNum },
    ),
    h('p', { class: 'stat-line' }, avg !== null ? `Average ${fmtNum(avg)} cal on ${logged.length} logged day${logged.length === 1 ? '' : 's'}` : 'Nothing logged yet.'),
  );

  // Steps from Health Connect
  let stepsCard: HTMLElement | null = null;
  if (health.canRead('steps')) {
    const sDays = Math.min(trendRange, 30);
    const sFrom = addDays(today, -(sDays - 1));
    const series: { label: string; value: number; current: boolean }[] = [];
    for (let d = sFrom; d <= today; d = addDays(d, 1)) series.push({ label: sDays <= 7 ? parseYmd(d).toLocaleDateString(undefined, { weekday: 'narrow' }) : d === today || parseYmd(d).getDate() % 7 === 1 ? String(parseYmd(d).getDate()) : '', value: trendSteps.get(d) ?? 0, current: d === today });
    const sAvg = average([...trendSteps.values()]);
    stepsCard = h(
      'section',
      { class: 'card', 'aria-labelledby': 'ts-h' },
      h('h2', { id: 'ts-h' }, 'Steps'),
      bars(series, { label: `Steps per day for the last ${sDays} days`, format: fmtNum }),
      h('p', { class: 'stat-line' }, sAvg !== null ? `Average ${fmtNum(sAvg)} steps a day` : 'No steps in Health Connect for this period.'),
    );
  }

  return h('div', { class: 'view' }, h('div', { class: 'daybar' }, h('h1', null, 'Trends')), h('div', { class: 'segs', role: 'group', 'aria-label': 'Period' }, seg(7, 'Week'), seg(30, 'Month'), seg(90, '3 months')), weightCard, calCard, stepsCard, caffeineSleepCard(raw, eco, s.caffeine_cutoff ?? '14:00'), s.gentle_mode ? suspectsCard() : null);
}

async function loadTrendSteps(): Promise<void> {
  const today = localToday();
  const days = Math.min(trendRange, 30);
  const key = `${today}:${days}`;
  if (!health.canRead('steps') || trendStepsKey === key) return;
  trendStepsKey = key;
  trendSteps = await health.series('steps', addDays(today, -(days - 1)), today);
  if (tab === 'trends' && !sheet()) render();
}

// ------------------------------------------------------------------ Foods

function foodsView(): HTMLElement {
  const own = raw.foods.filter((f) => !f.deleted && !f.builtin_ref).sort((a, b) => a.name.localeCompare(b.name));
  const favs = favorites(raw);
  const meal = mealForHour(new Date().getHours());
  return h(
    'div',
    { class: 'view' },
    h('div', { class: 'daybar' }, btn('←', () => switchTab('goals'), 'icon', { 'aria-label': 'Back to Goals' }), h('h1', null, 'My foods'), h('span', { class: 'spacer' })),
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'my-h' },
      h('div', { class: 'card-head' }, h('h2', { id: 'my-h' }, 'My foods'), btn('Create', () => openSheet({ kind: 'food', draft: blankDraft(), errors: {} }), 'add')),
      own.length
        ? h('ul', { class: 'foods' }, ...own.map((f) => h('li', { class: 'food' }, h('button', { type: 'button', class: 'food-pick', onclick: () => openSheet({ kind: 'food', food: f, draft: draftOf(f), errors: {} }) }, h('span', { class: 'entry-main' }, h('span', { class: 'entry-name' }, f.name), h('span', { class: 'muted small' }, [f.brand, f.serving_label].filter(Boolean).join(' · '))), h('span', { class: 'entry-kcal' }, fmtNum(f.kcal ?? 0))))))
        : h('p', { class: 'muted' }, 'Save recipes and packaged foods you eat often.'),
    ),
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'fav-h' },
      h('h2', { id: 'fav-h' }, 'Favorites'),
      favs.length ? h('ul', { class: 'foods' }, ...favs.map((f) => foodRow(f, () => openServing(f, meal)))) : h('p', { class: 'muted' }, 'Tap ☆ next to any food to keep it here.'),
    ),
    h('p', { class: 'muted small', 'data-testid': 'fooddb-attribution' }, FOODDB_ATTRIBUTION),
  );
}

// ------------------------------------------------------------------ Goals

function goalsView(): HTMLElement {
  const s = settings();
  const u = s.units;
  const today = localToday();
  const current = weightOn(raw.weights, today);
  const b = budgetFor(s, current?.kg ?? null, new Date().getFullYear(), null);
  const draft: Partial<Settings> = {};
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    goalsDirty = true;
    draft[k] = v;
  };
  const sel = (id: string, label: string, value: string, options: [string, string][], on: (v: string) => void) =>
    h('div', { class: 'field' }, h('label', { for: id }, label), h('select', { id, onchange: (ev: Event) => on((ev.currentTarget as HTMLSelectElement).value) }, ...options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
  const numField = (id: string, label: string, value: number | undefined, on: (v: number | undefined) => void, opts: Record<string, unknown> = {}) =>
    h('div', { class: 'field' }, h('label', { for: id }, label), h('input', { id, type: 'number', inputMode: 'decimal', value: value === undefined ? '' : String(value), oninput: (ev: Event) => {
      const raw = (ev.currentTarget as HTMLInputElement).value.trim();
      goalsDirty = true;
      on(raw === '' ? undefined : Number(raw));
    }, ...opts }));
  const toggle = (id: string, label: string, checked: boolean, on: (v: boolean) => void, hint?: string) =>
    h('div', { class: 'toggle' }, h('input', { id, type: 'checkbox', checked, onchange: (ev: Event) => on((ev.currentTarget as HTMLInputElement).checked) }), h('label', { for: id }, label, hint ? h('span', { class: 'muted small block' }, hint) : null));

  const hgt = s.height_cm ? heightParts(s.height_cm) : null;
  const heightInputs =
    u === 'metric'
      ? numField('g-height', 'Height (cm)', s.height_cm ? round(s.height_cm) : undefined, (v) => set('height_cm', v), { min: '100', max: '250' })
      : h(
          'div',
          { class: 'grid2' },
          numField('g-ft', 'Height (ft)', hgt?.ft, (v) => ((draft as Record<string, unknown>)._ft = v), { min: '3', max: '8' }),
          numField('g-in', 'Height (in)', hgt?.inch, (v) => ((draft as Record<string, unknown>)._in = v), { min: '0', max: '11' }),
        );
  const RATES: [string, string][] = u === 'metric'
    ? [['-1', 'Lose 1 kg a week'], ['-0.75', 'Lose 0.75 kg a week'], ['-0.5', 'Lose 0.5 kg a week'], ['-0.25', 'Lose 0.25 kg a week'], ['0', 'Maintain'], ['0.25', 'Gain 0.25 kg a week'], ['0.5', 'Gain 0.5 kg a week']]
    : [['-0.907', 'Lose 2 lb a week'], ['-0.68', 'Lose 1.5 lb a week'], ['-0.454', 'Lose 1 lb a week'], ['-0.227', 'Lose 0.5 lb a week'], ['0', 'Maintain'], ['0.227', 'Gain 0.5 lb a week'], ['0.454', 'Gain 1 lb a week']];
  const rateValue = RATES.reduce((best, [v]) => (Math.abs(Number(v) - s.rate_kg_week) < Math.abs(Number(best) - s.rate_kg_week) ? v : best), RATES[0]![0]);

  const hc = health.state;
  const hcStatus =
    hc.kind === 'connected'
      ? `Connected · reading ${hc.status.granted.read.length} data type${hc.status.granted.read.length === 1 ? '' : 's'}${hc.status.granted.write.length ? `, saving ${hc.status.granted.write.join(', ')}` : ''}`
      : hc.kind === 'unavailable'
        ? hc.reason
        : 'Not connected';

  const err = h('p', { class: 'error', role: 'alert' });
  const submit = () => {
    const d = draft as Partial<Settings> & { _ft?: number; _in?: number; _weight?: number };
    if (u !== 'metric' && (d._ft !== undefined || d._in !== undefined)) {
      const ft = d._ft ?? hgt?.ft ?? 0;
      const inch = d._in ?? hgt?.inch ?? 0;
      d.height_cm = round((ft * 12 + inch) * 2.54, 1);
    }
    delete d._ft;
    delete d._in;
    const goalRaw = (d as Record<string, unknown>)._goal as number | undefined;
    delete (d as Record<string, unknown>)._goal;
    if (goalRaw !== undefined) d.goal_kg = goalRaw ? round(weightToKg(goalRaw, u), 2) : undefined;
    const waterRaw = (d as Record<string, unknown>)._water as number | undefined;
    delete (d as Record<string, unknown>)._water;
    if (waterRaw !== undefined) d.water_goal_ml = Math.round(u === 'metric' ? waterRaw : waterRaw * 29.5735);
    const p = d.protein_pct ?? s.protein_pct;
    const c = d.carbs_pct ?? s.carbs_pct;
    const f = d.fat_pct ?? s.fat_pct;
    const problems: string[] = [];
    if (p + c + f !== 100) problems.push(`Protein, carbs and fat must add up to 100 % (now ${p + c + f} %).`);
    if (d.height_cm !== undefined && (d.height_cm < 100 || d.height_cm > 250)) problems.push('Check your height.');
    if (d.birth_year !== undefined && (d.birth_year < 1900 || d.birth_year > new Date().getFullYear() - 13)) problems.push('Check your birth year.');
    if (d.budget_override !== undefined && d.budget_override !== 0 && (d.budget_override < 800 || d.budget_override > 10000)) problems.push('A custom budget must be between 800 and 10,000 calories.');
    if (problems.length) {
      err.textContent = problems.join(' ');
      return;
    }
    if (d.budget_override === undefined && 'budget_override' in d) d.budget_override = 0;
    run(
      saveSettings(d).then(() => {
        goalsDirty = false;
        render();
      }),
      'Goals saved',
    );
  };

  return h(
    'div',
    { class: 'view' },
    h('div', { class: 'daybar' }, h('h1', null, 'Goals')),
    h('div', { class: 'row gap' }, btn('My foods & favorites', () => switchTab('foods'), 'ghost', { 'data-testid': 'open-foods' }), recipeBookButton('Recipe Book')),
    h(
      'section',
      { class: 'card hero-sm', 'aria-labelledby': 'gb-h' },
      h('h2', { id: 'gb-h' }, 'Daily budget'),
      h('p', { class: 'big', 'data-testid': 'goal-budget' }, `${fmtNum(b.base)} cal`),
      h(
        'p',
        { class: 'muted small' },
        b.basis === 'override'
          ? 'Your custom budget.'
          : b.basis === 'computed'
            ? `Maintenance from your profile${b.adjustment ? `, ${b.adjustment > 0 ? '+' : '−'}${fmtNum(Math.abs(b.adjustment))} a day for your weekly goal` : ''}${s.exercise_adds ? ', before exercise' : ''}.${b.floored ? ' Raised to a safe minimum.' : ''}`
            : 'Add your profile and a weight to calculate it.',
      ),
      h('p', { class: 'muted small' }, `Protein ${b.macros.protein_g} g · Carbs ${b.macros.carbs_g} g · Fat ${b.macros.fat_g} g`),
    ),
    h(
      'form',
      { class: 'card form', novalidate: true, onsubmit: (ev: Event) => (ev.preventDefault(), submit()) },
      h('h2', null, 'Profile'),
      sel('g-units', 'Units', u, [['imperial', 'Pounds, feet, fl oz'], ['metric', 'Kilograms, cm, ml']], (v) => {
        run(saveSettings({ units: v as Settings['units'] }).then(() => render()));
      }),
      sel('g-sex', 'Sex (for the calorie formula)', s.sex ?? '', [['', 'Prefer not to say'], ['female', 'Female'], ['male', 'Male']], (v) => set('sex', (v || undefined) as Settings['sex'])),
      numField('g-birth', 'Birth year', s.birth_year, (v) => set('birth_year', v), { min: '1900', max: String(new Date().getFullYear()) }),
      heightInputs,
      sel('g-activity', 'Day-to-day activity', s.activity, (Object.keys(ACTIVITY_LABEL) as Activity[]).map((a) => [a, ACTIVITY_LABEL[a]]), (v) => set('activity', v as Activity)),
      h('h2', null, 'Weight goal'),
      h('p', { class: 'muted small' }, current ? `Current: ${fmtWeight(current.kg, u)} (${dayLabel(current.date, today)})` : 'Log a weight on the Today tab to calculate your budget.'),
      numField('g-goal', `Goal weight (${u === 'metric' ? 'kg' : 'lb'})`, s.goal_kg ? weightFromKg(s.goal_kg, u) : undefined, (v) => ((draft as Record<string, unknown>)._goal = v), { min: '30', step: '0.1' }),
      sel('g-rate', 'Weekly goal', rateValue, RATES, (v) => set('rate_kg_week', Number(v))),
      h('h2', null, 'Budget and macros'),
      numField('g-override', 'Custom calorie budget (optional)', s.budget_override || undefined, (v) => set('budget_override', v === undefined ? undefined : Math.round(v)), { min: '800', max: '10000', placeholder: 'Calculated' }),
      h('div', { class: 'grid3' }, numField('g-p', 'Protein %', s.protein_pct, (v) => set('protein_pct', v), { min: '5', max: '70' }), numField('g-c', 'Carbs %', s.carbs_pct, (v) => set('carbs_pct', v), { min: '5', max: '80' }), numField('g-f', 'Fat %', s.fat_pct, (v) => set('fat_pct', v), { min: '5', max: '70' })),
      numField('g-water', `Water goal (${u === 'metric' ? 'ml' : 'fl oz'})`, u === 'metric' ? s.water_goal_ml : Math.round(s.water_goal_ml / 29.5735), (v) => ((draft as Record<string, unknown>)._water = v), { min: '0', max: u === 'metric' ? '10000' : '340' }),
      h('h2', null, 'Health Connect'),
      h('p', { class: 'muted small', 'data-testid': 'hc-status' }, hcStatus),
      hc.kind === 'not_connected' || (hc.kind === 'connected' && s.hc_write && hc.status.granted.write.length === 0)
        ? btn(hc.kind === 'connected' ? 'Allow saving to Health Connect' : 'Connect Health Connect', () => run(connectHealth()), 'ghost')
        : null,
      toggle('g-exercise', 'Add exercise calories to my budget', s.exercise_adds, (v) => set('exercise_adds', v), 'Uses active calories from your watch or phone.'),
      toggle('g-hcwrite', 'Save meals, weight and water to Health Connect', s.hc_write, (v) => set('hc_write', v), 'So your watch and other health apps see them.'),
      ...v2GoalsFields(s, set),
      h('h2', null, 'Reminders'),
      toggle('g-remind', 'Remind me to log meals', Boolean(s.remind_meals), (v) => set('remind_meals', v), 'One gentle reminder for the next meal you have not logged. Never during quiet hours.'),
      h(
        'div',
        { class: 'grid3' },
        ...REMINDER_MEALS.map((m) =>
          h(
            'div',
            { class: 'field' },
            h('label', { for: `g-remind-${m}` }, MEAL_LABEL[m]),
            h('input', {
              id: `g-remind-${m}`,
              type: 'time',
              value: reminderTime(s, m) ?? '',
              oninput: (ev: Event) => {
                goalsDirty = true;
                (draft as Record<string, unknown>)[`remind_${m}`] = (ev.currentTarget as HTMLInputElement).value;
              },
            }),
          ),
        ),
      ),
      h('h2', null, 'Gut health'),
      toggle('g-gentle', 'Gut-health mode', s.gentle_mode, (v) => set('gentle_mode', v), 'Gut check-ins on Today, gentle (low-residue) choices first in search, and possible triggers in Trends.'),
      avoidPicker(s.avoid ?? [], (next) => set('avoid', next)),
      err,
      h('button', { type: 'submit', class: 'primary wide', 'data-testid': 'goals-save' }, 'Save goals'),
    ),
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'rbs-h' },
      h('h2', { id: 'rbs-h' }, 'Recipes'),
      h('p', { class: 'muted small' }, `Recipes live in Recipe Book. ${legacyRecipes(raw.recipes).length ? `EatWell still keeps your ${legacyRecipes(raw.recipes).length} older recipe${legacyRecipes(raw.recipes).length === 1 ? '' : 's'} for planning; sending them again is safe (no duplicates).` : 'EatWell has no older recipes to send.'}`),
      btn('Send recipes to Recipe Book', () => run(sendLegacyRecipes(raw.recipes).then((n) => toast(n ? `Sent ${n} ${n === 1 ? 'recipe' : 'recipes'} to Recipe Book` : 'No recipes to send'))), 'ghost wide', { 'data-testid': 'recipes-send', disabled: !legacyRecipes(raw.recipes).length }),
    ),
    h(
      'section',
      { class: 'card', 'aria-labelledby': 'imp-h' },
      h('h2', { id: 'imp-h' }, 'Bring over the old EatWell app'),
      h('p', { class: 'muted small' }, 'Pick a backup file (eatwell-backup-YYYY-MM-DD.json, saved daily in Documents/EatWell by the old app). Meals, weights, water, recipes, the meal plan and your profile are added; nothing here is overwritten, and importing the same file twice adds nothing new.'),
      btn('Import a backup', () => run(startImport()), 'ghost wide', { 'data-testid': 'import-start' }),
    ),
  );
}

// ------------------------------------------------------------------ Packaged foods (R2 slice 2, ADR-017)

/** True when this Supra shell can look foods up through the owner's server (API 1.5). */
let canLookup = false;

/** An Open Food Facts product as something loggable: per 100 g, its label serving as a portion. */
function offLoggable(p: FoodProduct): Loggable {
  const ref = `off:${p.barcode ?? p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}`;
  return {
    ref,
    name: p.name,
    brand: p.brand || undefined,
    serving_label: PER_100G,
    source: 'off',
    favorite: false,
    portions: p.serving ? [[p.serving.label, p.serving.grams]] : [],
    ingredients: p.ingredients,
    ...p.per100,
  };
}

/** Typed digits are a UPC / barcode: one tap looks the product up through the server (the existing food.lookup, EW-12). */
function upcSection(s: Extract<Sheet, { kind: 'add' }>): HTMLElement[] {
  const code = normalizeUpc(s.query);
  if (!canLookup || !code || !/^[\d\s-]+$/.test(s.query.trim())) return [];
  return [btn(`Look up UPC ${code}`, () => run(lookupAndOpen(s.query.replace(/[\s-]/g, ''), s.meal, s.plan)), 'primary wide', { 'data-testid': 'upc-lookup' })];
}

function onlineSection(s: Extract<Sheet, { kind: 'add' }>): HTMLElement[] {
  const q = s.query.trim();
  if (!canLookup || q.length < 2) return [];
  const o = s.online?.query === q ? s.online : undefined;
  const search = () => {
    s.online = { query: q };
    render();
    sa.food
      .search(q)
      .then((r) => (s.online = { query: q, items: r.products.map(offLoggable) }))
      .catch((err) => (s.online = { query: q, error: errorText(err) }))
      .finally(() => sheet() === s && render());
  };
  if (!o) return [btn(`Search packaged foods for “${q}”`, search, 'ghost wide', { 'data-testid': 'off-search' })];
  if (o.error) return [h('p', { class: 'error', role: 'alert' }, o.error), btn('Try again', search, 'ghost wide')];
  if (!o.items) return [h('p', { class: 'muted', role: 'status' }, 'Searching Open Food Facts…')];
  return [
    h('h2', { class: 'sub' }, 'Packaged foods'),
    o.items.length
      ? h('ul', { class: 'foods', 'data-testid': 'off-results' }, ...o.items.map((f) => foodRow(f, () => openServing(f, s.meal, s.plan))))
      : h('p', { class: 'muted' }, `Open Food Facts has nothing for “${q}”. Scan the barcode, or create it as your own food.`),
    h('p', { class: 'muted small' }, 'From Open Food Facts (open data, ODbL), looked up by your server.'),
  ];
}

/** Reads an EAN/UPC barcode from a photo with the browser's built-in detector (Android Chrome). */
async function readBarcode(f: { mime: string; dataBase64: string }): Promise<string | null> {
  const Detector = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect(i: ImageBitmap): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const bytes = Uint8Array.from(atob(f.dataBase64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: f.mime || 'image/jpeg' }));
    const found = await new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] }).detect(bitmap);
    const code = found.map((b) => b.rawValue.replace(/\D/g, '')).find((c) => c.length >= 8 && c.length <= 14);
    return code ?? null;
  } catch {
    return null;
  }
}

async function scanBarcode(meal: Meal, plan?: string): Promise<void> {
  const { files } = await sa.files.pick({ accept: ['image/*'], capture: 'environment' });
  const photo = files[0];
  if (!photo) return;
  const code = await readBarcode(photo);
  if (!code) return openSheet({ kind: 'barcode', meal, plan, code: '', note: "Couldn't read a barcode in that photo. Type the numbers printed under it.", busy: false });
  await lookupAndOpen(code, meal, plan);
}

async function lookupAndOpen(code: string, meal: Meal, plan?: string): Promise<void> {
  try {
    const { product } = await sa.food.lookup(code);
    if (sheet()?.kind === 'barcode') sheets.pop();
    openServing(offLoggable(product), meal, plan);
  } catch (err) {
    if (err instanceof BridgeError && err.code === 'NOT_FOUND') {
      if (sheet()?.kind === 'barcode') sheets.pop();
      toast(`${err.message} Create it as your own food from the label.`, 'error');
      openSheet({ kind: 'food', draft: blankDraft(), errors: {}, thenLog: plan ? undefined : meal });
      return;
    }
    throw err;
  }
}

function barcodeSheet(s: Extract<Sheet, { kind: 'barcode' }>): HTMLElement {
  const err = h('p', { class: 'error', role: 'alert' }, s.note && !s.note.startsWith("Couldn't") ? s.note : '');
  const go = () => {
    const code = s.code.replace(/[\s-]/g, '');
    if (!/^\d{8,14}$/.test(code)) {
      err.textContent = 'A barcode is 8 to 14 digits.';
      return;
    }
    s.busy = true;
    render();
    lookupAndOpen(code, s.meal, s.plan)
      .catch((e) => toast(errorText(e), 'error'))
      .finally(() => {
        s.busy = false;
        if (sheet() === s) render();
      });
  };
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    sheetHeader('Enter barcode'),
    s.note.startsWith("Couldn't") ? h('p', { class: 'muted' }, s.note) : null,
    h(
      'form',
      { class: 'form', novalidate: true, onsubmit: (ev: Event) => (ev.preventDefault(), go()) },
      h('label', { for: 'barcode-code' }, 'Numbers under the barcode'),
      h('input', { id: 'barcode-code', inputMode: 'numeric', autocomplete: 'off', maxLength: 20, value: s.code, placeholder: '0 12345 67890 5', oninput: (ev: Event) => (s.code = (ev.currentTarget as HTMLInputElement).value) }),
      err,
      h('button', { type: 'submit', class: 'primary wide', disabled: s.busy, 'data-testid': 'barcode-go' }, s.busy ? 'Looking up…' : 'Look up'),
    ),
    h('p', { class: 'muted small' }, 'Looked up on Open Food Facts by your server; the barcode is all that is sent.'),
  );
}

/** Keeps a packaged food as an own food: per label serving when known, else per 100 g. */
async function saveOffFood(f: Loggable): Promise<void> {
  const portion = f.portions?.[0];
  const factor = portion ? portion[1] / 100 : 1;
  const n = scale(f, factor);
  await save(COLLECTIONS.foods, { name: f.name.slice(0, 120), brand: (f.brand ?? '').slice(0, 80), serving_label: (portion ? portion[0] : '100 g').slice(0, 60), favorite: true, ...n });
}

// ------------------------------------------------------------------ Gut health (R2 slice 3)

/** What the trigger engine scans for a catalog food: recipes add their ingredient names. */
function scannableFood(f: Loggable): { name: string; ingredients?: string[] } {
  if (f.ref.startsWith('r:')) {
    const r = raw.recipes.find((x) => x.id === f.ref.slice(2));
    return { name: f.name, ingredients: r?.ingredients?.map((i) => i.name) };
  }
  return { name: [f.name, f.brand].filter(Boolean).join(' '), ingredients: f.ingredients };
}

/** Curated foods keep their hand-set flag; everything else is estimated from its ingredients. */
function isGentle(f: Loggable): boolean {
  if (f.source === 'builtin') return Boolean(f.gentle);
  return estimateGutFlags(scannableFood(f)).flareSafe;
}

function avoidNote(f: Loggable): HTMLElement | null {
  const hits = avoidHits(scannableFood(f), settings().avoid ?? []);
  if (!hits.length) return null;
  return h('p', { class: 'avoid-note', role: 'note', 'data-testid': 'avoid-note' }, h('strong', null, 'On your avoid list: '), hits.map((x) => `${x.label} (${x.matches.join(', ')})`).join('; '));
}

const CATEGORY_ORDER: TriggerCategory[] = ['Sensitivities', 'FODMAP', 'Gut (flare)', 'Allergens'];
function avoidPicker(current: string[], onChange: (next: string[]) => void): HTMLElement {
  const chosen = new Set(current);
  return h(
    'fieldset',
    { class: 'avoid' },
    h('legend', null, 'Avoid list'),
    h('p', { class: 'muted small' }, 'Foods and recipes containing these are flagged when you search and log. Reads names and recipe ingredients; it cannot see unlabelled ingredients.'),
    ...CATEGORY_ORDER.map((cat) =>
      h(
        'div',
        { class: 'avoid-group' },
        h('span', { class: 'avoid-cat' }, cat),
        h(
          'div',
          { class: 'avoid-opts' },
          ...TRIGGERS.filter((t) => t.category === cat).map((t) =>
            h(
              'label',
              { class: 'avoid-opt', title: t.hint ?? '' },
              h('input', {
                type: 'checkbox',
                checked: chosen.has(t.id),
                'data-trigger': t.id,
                onchange: (ev: Event) => {
                  if ((ev.currentTarget as HTMLInputElement).checked) chosen.add(t.id);
                  else chosen.delete(t.id);
                  onChange([...chosen]);
                },
              }),
              ` ${t.label}`,
            ),
          ),
        ),
      ),
    ),
  );
}

function openSymptom(entry?: Symptom): void {
  openSheet(newGutState(entry));
}

/** Auto-stamp for a new gut event: today's air/pollen, forecast, Stride sleep and meetings (numbers only; empty when a source is missing). */
function envForNow(): ReturnType<typeof buildEnvSnapshot> {
  return buildEnvSnapshot({ aq: airOn(eco, date), forecastDay: forecastOn(eco, date), trainingDay: trainingOn(eco, date), meetingHours: meetingHoursOn(eco, date) });
}

function symptomSheet(s: GutSheetState): HTMLElement {
  const save = () => run(save$(COLLECTIONS.symptoms, buildGutRecord(s, date, envForNow()), s.entry).then(() => closeSheet()), 'Check-in saved');
  return gutSheet(s, {
    header: sheetHeader("How's your gut?"),
    env: envForNow(),
    trainingDay: trainingOn(eco, s.entry?.date ?? date),
    onSave: save,
    onCancel: () => closeSheet(),
    onDelete: s.entry ? () => run(sa.data.delete(COLLECTIONS.symptoms, s.entry!.id).then(() => closeSheet()), 'Check-in deleted') : undefined,
    rerender: render,
  });
}

const save$ = (collection: string, data: Record<string, unknown>, existing?: { id: string; version?: number }) => save(collection, data, existing);

function suspectsCard(): HTMLElement {
  return triggersSection(raw, eco, { onExport: () => openSheet({ kind: 'export', days: 14, format: 'markdown' }) });
}

// ------------------------------------------------------------------ Import from the old app (R2)

async function startImport(): Promise<void> {
  const { files } = await sa.files.pick({ accept: ['application/json', '.json'] });
  const f = files[0];
  if (!f) return;
  const bytes = Uint8Array.from(atob(f.dataBase64), (c) => c.charCodeAt(0));
  try {
    const plan = planImport(new TextDecoder().decode(bytes), raw);
    openSheet({ kind: 'import', plan, file: f.name, busy: false });
  } catch (err) {
    if (err instanceof ImportError) return toast(err.message, 'error');
    throw err;
  }
}

function importSheet(s: Extract<Sheet, { kind: 'import' }>): HTMLElement {
  const p = s.plan;
  const nothing = importSummary(p) === 'nothing new' && !p.settings;
  const go = () => {
    s.busy = true;
    render();
    run(
      runImport(p).then(() => closeSheet(true)),
      `Imported ${importSummary(p)}.`,
    );
  };
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
    sheetHeader('Import backup'),
    h('p', { class: 'muted small' }, s.file),
    h('p', { 'data-testid': 'import-summary' }, nothing ? 'Everything in this backup is already in EatWell.' : `Ready to add ${importSummary(p)}${p.settings ? ', and fill in your profile' : ''}.`),
    p.skipped ? h('p', { class: 'muted small' }, `${p.skipped.toLocaleString()} already here from an earlier import.`) : null,
    p.avoid.length ? h('p', { class: 'muted small' }, `Your avoid list (${p.avoid.map((id) => TRIGGERS.find((t) => t.id === id)?.label ?? id).join(', ')}) comes across too.`) : null,
    nothing ? null : btn(s.busy ? 'Importing…' : 'Import', go, 'primary wide', { disabled: s.busy, 'data-testid': 'import-go' }),
  );
}

async function runImport(p: ImportPlan): Promise<void> {
  const put = async (collection: string, rows: { id: string }[]) => {
    for (const { id, ...data } of rows) await sa.data.create(collection, data as Record<string, unknown>, id);
  };
  await put(COLLECTIONS.recipes, p.recipes);
  await put(COLLECTIONS.entries, p.entries);
  await put(COLLECTIONS.weights, p.weights);
  await put(COLLECTIONS.water, p.water);
  await put(COLLECTIONS.plan, p.plan);
  await put(COLLECTIONS.symptoms, p.symptoms);
  if (p.settings) await saveSettings(p.settings);
}

// ------------------------------------------------------------------ Meal reminders (R2)

let reminderKey = '';
/** Keeps the one pending "eatwell-meal" reminder aimed at the next meal not yet logged. */
function aimReminder(): void {
  const s = settings();
  const next = nextReminder(s, raw, new Date());
  const key = next ? `${next.meal}@${next.at}` : 'none';
  if (key === reminderKey) return;
  const wasOn = reminderKey !== '' && reminderKey !== 'none';
  reminderKey = key;
  if (next) {
    // Actions (Supra R3 S4): log yesterday's version of this meal, or skip it, from the notification.
    const prev = dayTotals(raw, addDays(next.at.slice(0, 10), -1)).byMeal[next.meal];
    const actions = [...(prev.entries.length ? [{ id: `same_${next.meal}`, label: 'Same as yesterday' }] : []), { id: `skip_${next.meal}`, label: 'Skip' }];
    void sa.notify
      .post({ id: REMINDER_ID, channel: 'nudges', title: next.title, body: next.body, at: next.at, deepLink: 'superapp://eatwell/', actions })
      .catch((err) => {
        reminderKey = '';
        if (err instanceof BridgeError && err.code === 'SCOPE_DENIED') toast('Reminders need notification permission. You can allow it in Supra → Settings → Permissions.', 'error');
      });
  } else if (wasOn || s.remind_meals === false) void sa.notify.cancel(REMINDER_ID).catch(() => undefined);
}

/**
 * A meal reminder's action (Supra delivers it once EatWell is running, R3 S4). "Same as yesterday"
 * re-logs yesterday's version of that meal for today; "Skip" just moves the reminder on. Actions
 * that arrive before the diary has loaded wait for it.
 */
let pendingActions: string[] = [];
function onReminderAction(action: string): void {
  if (!loaded) {
    pendingActions.push(action);
    return;
  }
  const m = /^(same|skip)_(breakfast|lunch|dinner)$/.exec(action);
  if (!m) return;
  const meal = m[2] as Meal;
  if (m[1] === 'skip') {
    toast(`${MEAL_LABEL[meal]} reminder skipped`);
    reminderKey = '';
    aimReminder();
    return;
  }
  const today = localToday();
  if (dayTotals(raw, today).byMeal[meal].entries.length) return toast(`${MEAL_LABEL[meal]} is already logged today`);
  const prev = dayTotals(raw, addDays(today, -1)).byMeal[meal];
  if (!prev.entries.length) return toast(`Nothing logged for ${MEAL_LABEL[meal].toLowerCase()} yesterday`, 'error');
  setDate(today);
  run(copyMeal(prev.entries, meal), `${MEAL_LABEL[meal]} copied from yesterday`);
}
function flushReminderActions(): void {
  const queued = pendingActions;
  pendingActions = [];
  for (const a of queued) onReminderAction(a);
}

// ------------------------------------------------------------------ Plan (meal plan for a week)

async function savePlanItem(food: Loggable, meal: Meal, servings: number, onDate: string, existing?: PlanItem): Promise<void> {
  const per = { kcal: Math.round(food.kcal), protein_g: food.protein_g, carbs_g: food.carbs_g, fat_g: food.fat_g, fiber_g: food.fiber_g, sugar_g: food.sugar_g, sodium_mg: food.sodium_mg };
  const recipeId = food.ref.startsWith('r:') ? food.ref.slice(2) : '';
  const data: Record<string, unknown> = { date: onDate, meal, name: food.name, servings, serving_label: food.serving_label, recipe_id: recipeId, food_ref: recipeId ? '' : food.ref };
  for (const [k, v] of Object.entries(per)) if (typeof v === 'number') data[k] = v;
  await save(COLLECTIONS.plan, data, existing);
}

/** A plan item as something loggable (per-serving nutrients were copied when it was planned). */
function planLoggable(p: PlanItem): Loggable {
  const recipe = p.recipe_id ? raw.recipes.find((r) => r.id === p.recipe_id && !r.deleted) : undefined;
  if (recipe) return loggableFromRecipe(recipe);
  return { ref: p.food_ref ?? '', name: p.name, serving_label: p.serving_label || '1 serving', source: 'recent', favorite: false, kcal: p.kcal ?? 0, protein_g: p.protein_g, carbs_g: p.carbs_g, fat_g: p.fat_g, fiber_g: p.fiber_g, sugar_g: p.sugar_g, sodium_mg: p.sodium_mg };
}

async function logPlanItem(p: PlanItem, meal: Meal, servings: number | null): Promise<void> {
  const entryId = await addEntry(planLoggable(p), meal, servings ?? p.servings ?? 1, undefined, p.date);
  await save(COLLECTIONS.plan, { logged_entry: entryId }, p);
}

function openPlanItem(p: PlanItem): void {
  const food = planLoggable(p);
  const servings = p.servings ?? 1;
  if (isByWeight(food)) openSheet({ kind: 'serving', food, meal: p.meal, servings: String(round(servings * 100)), unit: 'g', planItem: p });
  else openSheet({ kind: 'serving', food, meal: p.meal, servings: String(servings), planItem: p });
}

function planView(): HTMLElement {
  const today = localToday();
  const days = weekDays(planWeek);
  const live = raw.plan.filter((p) => !p.deleted);
  const kg = weightOn(raw.weights, today)?.kg ?? null;
  const budget = budgetFor(settings(), kg, new Date().getFullYear(), null).base;
  const fmtDay = (d: string) => parseYmd(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const lastWeek = addDays(planWeek, -7);
  const lastWeekCount = live.filter((p) => p.date >= lastWeek && p.date < planWeek).length;

  const dayCard = (d: string) => {
    const items = live.filter((p) => p.date === d).sort((a, b) => MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal) || a.name.localeCompare(b.name));
    const kcal = plannedKcal(live, d);
    return h(
      'section',
      { class: `card plan-day${d === today ? ' is-today' : ''}`, 'aria-labelledby': `pd-${d}`, 'data-date': d },
      h(
        'div',
        { class: 'meal-head' },
        h('h2', { id: `pd-${d}` }, parseYmd(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }), d === today ? h('span', { class: 'chip today-chip' }, 'Today') : null),
        h('span', { class: 'muted' }, kcal ? `${fmtNum(kcal)} of ${fmtNum(budget)} cal` : ''),
        btn('Add', () => openSheet({ kind: 'add', meal: 'dinner', list: 'mine', query: '', plan: d }), 'add', { 'aria-label': `Add a meal on ${parseYmd(d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}` }),
      ),
      items.length
        ? h(
            'ul',
            { class: 'entries' },
            ...items.map((p) =>
              h(
                'li',
                null,
                h(
                  'button',
                  { type: 'button', class: 'entry', 'data-testid': 'plan-item', onclick: () => openPlanItem(p) },
                  h(
                    'span',
                    { class: 'entry-main' },
                    h('span', { class: 'entry-name' }, p.name),
                    h('span', { class: 'muted small' }, [MEAL_LABEL[p.meal], (p.servings ?? 1) === 1 && (!p.serving_label || p.serving_label === '1 serving') ? '' : entryAmount(p), p.logged_entry ? '✓ Logged' : ''].filter(Boolean).join(' · ')),
                  ),
                  h('span', { class: 'entry-kcal' }, fmtNum((p.kcal ?? 0) * (p.servings ?? 1))),
                ),
              ),
            ),
          )
        : null,
    );
  };

  return h(
    'div',
    { class: 'view' },
    h(
      'div',
      { class: 'daybar' },
      btn('‹', () => ((planWeek = addDays(planWeek, -7)), render()), 'icon', { 'aria-label': 'Previous week' }),
      h('h1', { class: 'daylabel', 'data-testid': 'plan-week' }, `${fmtDay(days[0]!)} – ${fmtDay(days[6]!)}`),
      btn('›', () => ((planWeek = addDays(planWeek, 7)), render()), 'icon', { 'aria-label': 'Next week' }),
    ),
    h(
      'div',
      { class: 'row gap wrap' },
      recipeBookButton('Recipe Book'),
      btn('Add week to groceries', () => run(addWeekToGroceries(planWeek)), 'ghost', { 'data-testid': 'plan-to-groceries' }),
      lastWeekCount
        ? btn('Copy last week', () => run(copyLastWeek(), `Copied ${lastWeekCount} planned item${lastWeekCount === 1 ? '' : 's'}`), 'ghost')
        : null,
    ),
    recipesMovedCard(),
    ...days.map(dayCard),
  );
}

async function copyLastWeek(): Promise<void> {
  for (const item of copyWeek(raw.plan, addDays(planWeek, -7), planWeek)) await save(COLLECTIONS.plan, item as unknown as Record<string, unknown>);
}

async function addWeekToGroceries(start: string): Promise<void> {
  const needed = groceriesForWeek(raw.plan, raw.recipes, start);
  const planned = raw.plan.filter((p) => !p.deleted && p.date >= start && p.date <= addDays(start, 6));
  if (!planned.length) return toast('Nothing is planned this week yet.', 'error');
  if (!needed.length) return toast('The planned meals have no recipe ingredients to add.', 'error');
  const { add, bump } = mergeIntoList(raw.groceries, needed);
  for (const g of add) await save(COLLECTIONS.groceries, { ...g, source: `plan:${start}` });
  for (const b of bump) await save(COLLECTIONS.groceries, { qty: b.qty }, b.item);
  toast(add.length || bump.length ? `Groceries: ${add.length} added${bump.length ? `, ${bump.length} updated` : ''}.` : 'Everything is already on the list.');
}

// ------------------------------------------------------------------ Recipe Book bridge (RB-7, RB-8, RB-9, T-101)

const HANDLED_KEY = 'eatwell.bridge.handled';
let handled: string[] = [];
try {
  const stored: unknown = JSON.parse(localStorage.getItem(HANDLED_KEY) ?? '[]');
  if (Array.isArray(stored)) handled = stored.filter((x): x is string => typeof x === 'string').slice(-HANDLED_MAX);
} catch {
  handled = [];
}
const remember = (key: string): void => {
  handled = rememberHandled(handled, key);
  try {
    localStorage.setItem(HANDLED_KEY, JSON.stringify(handled));
  } catch {
    /* private mode: the transfer_id on the written rows still dedupes */
  }
};
/** Events are handled one at a time, so a live push and a poll can never write the same transfer twice. */
let inbox: Promise<void> = Promise.resolve();

async function handleBusEvent(ev: BusEvent): Promise<void> {
  const ours = ev.topic === TOPIC_MENU_SEND || ev.topic === TOPIC_GROCERIES_SEND;
  if (!ours) return;
  const res = ev.topic === TOPIC_MENU_SEND ? ingestMenu(ev, handled, raw.plan) : ingestGroceries(ev, handled, raw.groceries);
  if (res) {
    const collection = ev.topic === TOPIC_MENU_SEND ? COLLECTIONS.plan : COLLECTIONS.groceries;
    for (const row of res.rows) await save(collection, row as unknown as Record<string, unknown>);
    for (const b of res.bump) await save(COLLECTIONS.groceries, { qty: b.qty }, b.item);
    remember(res.key);
    if (res.count) toast(`Added ${res.count} ${res.count === 1 ? 'item' : 'items'} from Recipe Book`);
  }
  // Handled now, or already handled earlier (a replay): either way the server can stop sending it.
  await sa.bus.ack(ev.id).catch(() => undefined);
}

function receive(ev: BusEvent): void {
  inbox = inbox.then(() => handleBusEvent(ev)).catch((err) => toast(errorText(err), 'error'));
}

async function startBridge(): Promise<void> {
  // core_recipes is a read-only projection; missing scope, an older server or an empty book just means no extra foods.
  const loadCore = (rows: unknown[]) => {
    coreFoods = coreRecipeFoods(rows);
    if (loaded && (!sheet() || sheet()?.kind === 'add')) render();
  };
  try {
    await sa.data.subscribe('core_recipes', (rows) => loadCore(rows), {});
  } catch {
    coreFoods = [];
  }
  try {
    for (const t of [TOPIC_MENU_SEND, TOPIC_GROCERIES_SEND]) await sa.bus.on(t, receive);
    // A closed receiver catches up on open.
    for (const t of [TOPIC_MENU_SEND, TOPIC_GROCERIES_SEND]) for (const ev of (await sa.bus.poll(t)).events) receive(ev);
  } catch {
    /* older shell (API < 1.8) or scope denied: the bridge is simply off */
  }
}

const SENT_KEY = 'eatwell.recipes.sent';
function sentRecipes(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(-2000) : [];
  } catch {
    return [];
  }
}
function rememberSent(recipes: readonly Recipe[]): void {
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify([...new Set([...sentRecipes(), ...recipes.map(sentKey)])].slice(-2000)));
  } catch {
    /* private mode: the next launch sends again, and Recipe Book dedupes by recipe id */
  }
}

/** Sends recipes to Recipe Book over the durable bus (RB-9). Recipe Book dedupes by recipe id. Nothing is deleted here. */
async function sendLegacyRecipes(recipes: readonly Recipe[]): Promise<number> {
  const payloads = legacyExportPayloads(recipes);
  for (const p of payloads) await sa.bus.emit(TOPIC_EXPORT, p.payload, { transferId: p.transferId, targetApp: 'recipes' });
  rememberSent(legacyRecipes(recipes));
  return legacyRecipes(recipes).length;
}

/** One tap: send every EatWell recipe (again) and open Recipe Book on its main screen. */
async function moveLegacyRecipes(): Promise<void> {
  await sendLegacyRecipes(raw.recipes);
  await sa.nav.open('superapp://recipes/');
}

/**
 * EW-16: recipes not yet sent in their current version go to Recipe Book automatically, so the retired Recipes page
 * leaves nothing behind. Checked when the background work starts (never under a link's sheet) and again when data
 * arrives from sync; each recipe version is sent once (remembered on this device; Recipe Book also dedupes by id).
 * Stays in EatWell (no navigation). After a failure (older shell, refused) it stops trying until the next launch.
 */
let autoSendBusy = false;
let autoSendOff = false;
async function autoSendRecipes(): Promise<void> {
  if (autoSendBusy || autoSendOff || !backgroundStarted) return;
  const todo = unsentRecipes(raw.recipes, sentRecipes());
  if (!todo.length) return;
  autoSendBusy = true;
  try {
    const n = await sendLegacyRecipes(todo);
    toast(`Sent ${n} ${n === 1 ? 'recipe' : 'recipes'} to Recipe Book`);
  } catch (err) {
    autoSendOff = true;
    void sa.sys.log('warn', 'eatwell.recipes_autosend_failed', { code: err instanceof BridgeError ? err.code : 'error' });
  } finally {
    autoSendBusy = false;
  }
}

// ------------------------------------------------------------------ Recipes → Recipe Book (EW-16)

/** Opens Recipe Book (nav.open, Bridge API 1.6). Recipes are made and kept there now. */
async function openRecipeBook(): Promise<void> {
  try {
    await sa.nav.open('superapp://recipes/');
  } catch (err) {
    const code = err instanceof BridgeError ? err.code : '';
    toast(code === 'SCOPE_DENIED' ? 'Opening other apps is off for EatWell. Turn it on in Supra → Settings → Permissions.' : 'Recipe Book is not available. Open it from the Supra home screen.', 'error');
  }
}

function recipeBookButton(label: string): HTMLElement {
  return btn(label, () => void openRecipeBook(), 'ghost', { 'data-testid': 'open-recipe-book', 'aria-label': `${label} (opens Recipe Book)` });
}

/**
 * The pointer that replaced the Recipes page: recipes live in Recipe Book. EatWell's own eatwell_recipes rows are
 * never deleted here; they can still be planned and searched, and one tap sends them to Recipe Book (RB-9).
 */
function recipesMovedCard(): HTMLElement {
  const legacy = legacyRecipes(raw.recipes).length;
  return h(
    'section',
    { class: 'card', 'aria-labelledby': 'rb-h', 'data-testid': 'recipes-moved' },
    h('h2', { id: 'rb-h' }, 'Recipes are in Recipe Book'),
    h('p', { class: 'muted small' }, legacy ? `Make and keep recipes in Recipe Book. Your ${legacy} EatWell recipe${legacy === 1 ? '' : 's'} stay${legacy === 1 ? 's' : ''} here for planning until you send them over.` : 'Make and keep recipes in Recipe Book; saved ones show up here when you plan a meal.'),
    h(
      'div',
      { class: 'row gap wrap' },
      btn('Open Recipe Book', () => void openRecipeBook(), 'ghost', { 'data-testid': 'recipes-open-book' }),
      legacy ? btn(`Send ${legacy} to Recipe Book`, () => run(moveLegacyRecipes(), 'Sent to Recipe Book'), 'ghost', { 'data-testid': 'recipes-move-legacy' }) : null,
    ),
  );
}

// ------------------------------------------------------------------ Groceries

async function addGrocery(text: string): Promise<void> {
  // A typed barcode is a product number: look it up (food.lookup) and keep its UPC for the store links (EW-14).
  if (/^[\d\s-]+$/.test(text) && normalizeUpc(text)) {
    if (!canLookup) throw new Error('Looking up a barcode needs a newer Supra. Type the item name instead.');
    const { product } = await sa.food.lookup(text.replace(/[\s-]/g, ''));
    await addGroceryProduct({ name: product.name, brand: product.brand || undefined, upc: product.barcode ?? text });
    return;
  }
  const parsed = parseIngredient(text);
  if (!parsed) return;
  await save(COLLECTIONS.groceries, { name: parsed.name, ...(parsed.qty !== undefined ? { qty: parsed.qty } : {}), unit: parsed.unit ?? '', aisle: aisleFor(parsed.name), checked: false, source: 'manual' });
}

/** One product on the list, with its UPC; an open row with the same name gets the UPC instead of a duplicate. */
async function addGroceryProduct(p: ProductPick, source = 'manual', qty?: number): Promise<void> {
  const name = p.name.replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return;
  const open = raw.groceries.find((g) => !g.deleted && !g.checked && itemKey(g.name, g.unit) === itemKey(name));
  if (open) {
    await save(COLLECTIONS.groceries, { source: withUpc(open.source, p.upc), ...(qty ? { qty: (open.qty ?? 0) + qty } : {}) }, open);
    return;
  }
  await save(COLLECTIONS.groceries, { name, ...(qty ? { qty } : {}), unit: '', aisle: aisleFor(name), checked: false, source: withUpc(source, p.upc) });
}

/** Small decorative "opens elsewhere" icon (T-91: the label carries the meaning). */
function externalIcon(): SVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '14', height: '14', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, v);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5');
  svg.append(path);
  return svg;
}

/**
 * Hand the store search to the shell's launcher (apps.launch, asked on first use). With a known UPC only that number
 * is sent, else only the item name (T-91, EW-14). Shaw's opens on its website: launcher.open accepts https links and
 * allowlisted packages only, so the subapp cannot target the Shaw's app itself (EW-17, blocker in SA-2026-019 §4).
 */
async function openStore(store: GroceryStoreId, label: string, g: Grocery, pill: HTMLElement): Promise<void> {
  if (pill.getAttribute('aria-disabled') === 'true') return;
  const url = storeSearchUrl(store, g.name, upcOf(g));
  if (!url) return;
  try {
    await sa.call('launcher.open', { target: url }, { timeoutMs: 60_000 });
  } catch (err) {
    const code: string = err instanceof BridgeError ? err.code : '';
    const denied = code === 'SCOPE_DENIED' || code === 'PERMISSION_DENIED';
    toast(denied ? 'Open other apps is off for EatWell. Turn it on in Settings → Permissions.' : `Couldn't open ${label}.`, 'error');
  }
  pill.focus();
}

function groceriesView(): HTMLElement {
  const groups = groupByAisle(raw.groceries);
  const live = raw.groceries.filter((g) => !g.deleted);
  const checked = live.filter((g) => g.checked);
  const open = live.length - checked.length;
  const field = h('input', {
    id: 'grocery-new',
    placeholder: 'Add an item, e.g. 2 lb apples',
    autocomplete: 'off',
    maxLength: 100,
    value: groceryDraft,
    'aria-label': 'New grocery item',
    oninput: (ev: Event) => (groceryDraft = (ev.currentTarget as HTMLInputElement).value),
  });
  const add = () => {
    const text = groceryDraft.trim();
    if (!text) return;
    groceryDraft = '';
    run(addGrocery(text));
  };
  const row = (g: Grocery) => {
    const cleaned = cleanSearchName(g.name);
    const upc = upcOf(g);
    const ev = eventOf(g);
    const helperId = `grocery-help-${g.id}`;
    const pills = GROCERY_STORES.map((s) =>
      h(
        'button',
        {
          type: 'button',
          class: 'store-pill',
          'data-testid': `grocery-store-${s.id}`,
          'aria-label': upc ? `Find ${cleaned || 'item'} (UPC ${upc}) at ${s.label}` : cleaned ? `Search ${cleaned} at ${s.label}` : `Search at ${s.label}`,
          'aria-disabled': cleaned || upc ? null : 'true',
          'aria-describedby': cleaned || upc ? null : helperId,
          'data-upc': upc ?? undefined,
          onclick: (e: Event) => openStore(s.id, s.label, g, e.currentTarget as HTMLElement),
        },
        s.label,
        externalIcon(),
      ),
    );
    return h(
      'li',
      { class: `grocery${g.checked ? ' done' : ''}` },
      h(
        'button',
        { type: 'button', class: 'grocery-check', role: 'checkbox', 'aria-checked': String(Boolean(g.checked)), 'data-testid': 'grocery-item', onclick: () => run(save(COLLECTIONS.groceries, { checked: !g.checked }, g)) },
        h('span', { class: 'box', 'aria-hidden': 'true' }, g.checked ? '✓' : ''),
        h('span', { class: 'grocery-name' }, formatIngredient(g)),
      ),
      upc || ev ? h('p', { class: 'muted small grocery-meta', 'data-testid': 'grocery-meta' }, [ev ? `For ${ev}` : '', upc ? `UPC ${upc}` : ''].filter(Boolean).join(' · ')) : null,
      h('div', { class: 'grocery-stores' }, ...pills, cleaned || upc ? null : h('span', { id: helperId, class: 'muted small' }, 'Add a name to search.')),
      btn('×', () => run(sa.data.delete(COLLECTIONS.groceries, g.id)), 'icon', { 'aria-label': `Remove ${g.name}` }),
    );
  };
  return h(
    'div',
    { class: 'view' },
    h('div', { class: 'daybar' }, h('h1', null, 'Groceries'), h('span', { class: 'muted', 'data-testid': 'grocery-count' }, open ? `${open} to get` : '')),
    h('form', { class: 'row add-row', onsubmit: (ev: Event) => (ev.preventDefault(), add()) }, field, h('button', { type: 'submit', class: 'primary' }, 'Add')),
    h(
      'div',
      { class: 'row gap wrap' },
      canLookup ? btn('Find a product', () => openSheet({ kind: 'products', mode: 'grocery', event: emptyEvent(), query: '', error: '', busy: false }), 'ghost', { 'data-testid': 'grocery-find' }) : null,
      btn('Plan an event', () => openEventSheet(), 'ghost', { 'data-testid': 'event-open' }),
    ),
    h('div', { class: 'row gap wrap' }, btn("Add this week's plan", () => run(addWeekToGroceries(weekStart(localToday()))), 'ghost'), checked.length ? btn(`Clear ${checked.length} checked`, () => run(clearChecked(checked), 'Cleared'), 'ghost', { 'data-testid': 'grocery-clear' }) : null),
    groups.length
      ? h('div', { class: 'aisles' }, ...groups.map((g) => h('section', { class: 'card', 'aria-label': g.aisle }, h('h2', null, g.aisle), h('ul', { class: 'groceries' }, ...g.items.map(row)))))
      : h('section', { class: 'card' }, h('p', { class: 'muted' }, 'Your list is empty. Add items above, or plan meals with recipes and add the week.')),
  );
}

async function clearChecked(items: Grocery[]): Promise<void> {
  for (const g of items) await sa.data.delete(COLLECTIONS.groceries, g.id);
}

// ------------------------------------------------------------------ Product search and event shopping (EW-15)

const EVENT_KEY = 'eatwell.event.draft';
/** The event being planned on this device (a convenience only; the Shopping List rows are what syncs). */
function loadEventDraft(): EventDraft {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(EVENT_KEY) ?? 'null');
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      const items = (Array.isArray(o.items) ? o.items : []).reduce<EventItem[]>((acc, it) => {
        const x = it as Record<string, unknown> | null;
        return x && typeof x.name === 'string' ? addEventItem(acc, { name: x.name, qty: Number(x.qty) || 1, upc: typeof x.upc === 'string' ? x.upc : undefined, brand: typeof x.brand === 'string' ? x.brand : undefined }) : acc;
      }, []);
      return { name: String(o.name ?? '').slice(0, EVENT_LIMITS.name), date: String(o.date ?? '').slice(0, 10), headcount: String(o.headcount ?? '').slice(0, 3), items };
    }
  } catch {
    /* private mode or a damaged draft: start fresh */
  }
  return emptyEvent();
}
function saveEventDraft(d: EventDraft | null): void {
  try {
    if (d) localStorage.setItem(EVENT_KEY, JSON.stringify(d));
    else localStorage.removeItem(EVENT_KEY);
  } catch {
    /* the draft just won't survive a restart */
  }
}
function openEventSheet(): void {
  openSheet({ kind: 'products', mode: 'event', event: loadEventDraft(), query: '', error: '', busy: false });
}

async function addEventToList(d: EventDraft): Promise<number> {
  const { add, bump } = eventGroceries(d, raw.groceries);
  for (const g of add) await save(COLLECTIONS.groceries, g as unknown as Record<string, unknown>);
  for (const b of bump) await save(COLLECTIONS.groceries, { qty: b.qty }, b.item);
  saveEventDraft(null);
  return add.length + bump.length;
}

function productsSheet(s: Extract<Sheet, { kind: 'products' }>): HTMLElement {
  const isEvent = s.mode === 'event';
  const d = s.event;
  const keep = () => isEvent && saveEventDraft(d);
  const pick = (p: ProductPick) => {
    if (isEvent) {
      d.items = addEventItem(d.items, { name: p.name, qty: 1, upc: p.upc, brand: p.brand });
      s.query = '';
      s.online = undefined;
      s.error = '';
      keep();
      render();
      ($('main').querySelector('#product-search') as HTMLElement | null)?.focus();
      return;
    }
    run(addGroceryProduct(p).then(() => closeSheet()), `Added ${p.name.slice(0, 60)} to the list`);
  };
  const results = h('div', { class: 'product-results', 'aria-live': 'polite', 'data-testid': 'product-results' });
  const fill = () => {
    const q = s.query.trim();
    const parts: HTMLElement[] = [];
    if (q) {
      const code = /^[\d\s-]+$/.test(q) ? normalizeUpc(q) : null;
      if (code && canLookup) {
        parts.push(
          btn(`Look up UPC ${code}`, () => {
            s.busy = true;
            render();
            sa.food
              .lookup(q.replace(/[\s-]/g, ''))
              .then(({ product }) => pick({ name: product.name, brand: product.brand || undefined, upc: product.barcode ?? code }))
              .catch((err) => {
                s.error = err instanceof BridgeError && err.code === 'NOT_FOUND' ? `No product found for UPC ${code}. Add it by name instead.` : errorText(err);
                if (sheet() === s) render();
              })
              .finally(() => {
                s.busy = false;
                if (sheet() === s) render();
              });
          }, 'primary wide', { 'data-testid': 'product-upc', disabled: s.busy }),
        );
      }
      if (!code) {
        const local = searchFoods(foodCatalog(), q, 6);
        if (local.length)
          parts.push(
            h('ul', { class: 'foods', 'data-testid': 'product-local' }, ...local.map((f) => h('li', { class: 'food' }, btn(f.name, () => pick({ name: f.name, brand: f.brand }), 'food-pick', { 'data-testid': 'product-result' })))),
          );
        parts.push(btn(`Add “${q.slice(0, 40)}” as typed`, () => pick({ name: q }), 'ghost wide', { 'data-testid': 'product-typed' }));
      }
      const o = s.online?.query === q ? s.online : undefined;
      if (canLookup && !code && q.length >= 2) {
        const search = () => {
          s.online = { query: q };
          render();
          sa.food
            .search(q)
            .then((r) => (s.online = { query: q, items: r.products.map((p) => ({ name: p.name, brand: p.brand || undefined, upc: p.barcode ?? undefined })) }))
            .catch((err) => (s.online = { query: q, error: errorText(err) }))
            .finally(() => sheet() === s && render());
        };
        if (!o) parts.push(btn(`Search products for “${q.slice(0, 40)}”`, search, 'ghost wide', { 'data-testid': 'product-online' }));
        else if (o.error) parts.push(h('p', { class: 'error', role: 'alert' }, o.error), btn('Try again', search, 'ghost wide'));
        else if (!o.items) parts.push(h('p', { class: 'muted', role: 'status' }, 'Searching products…'));
        else
          parts.push(
            h('h2', { class: 'sub' }, 'Products'),
            o.items.length
              ? h(
                  'ul',
                  { class: 'foods', 'data-testid': 'product-online-results' },
                  ...o.items.map((p) =>
                    h('li', { class: 'food' }, h('button', { type: 'button', class: 'food-pick', 'data-testid': 'product-result', onclick: () => pick(p) }, h('span', { class: 'entry-main' }, h('span', { class: 'entry-name' }, p.name), h('span', { class: 'muted small' }, [p.brand, p.upc ? `UPC ${normalizeUpc(p.upc) ?? p.upc}` : ''].filter(Boolean).join(' · '))))),
                  ),
                )
              : h('p', { class: 'muted' }, `No products for “${q.slice(0, 40)}”. Add it as typed.`),
          );
      }
    }
    results.replaceChildren(...parts);
  };
  const search = h('input', {
    id: 'product-search',
    type: 'search',
    autocomplete: 'off',
    maxLength: 80,
    placeholder: 'Name or UPC',
    value: s.query,
    'aria-label': 'Search products by name or UPC',
    oninput: (ev: Event) => {
      s.query = (ev.currentTarget as HTMLInputElement).value;
      fill();
    },
  });
  fill();
  const field = (id: string, label: string, el: HTMLElement) => h('div', { class: 'field' }, h('label', { for: id }, label), el);
  const headcount = parseHeadcount(d.headcount);
  const items = isEvent
    ? h(
        'ul',
        { class: 'event-items', 'data-testid': 'event-items' },
        ...d.items.map((it, i) =>
          h(
            'li',
            { class: 'event-item', 'data-testid': 'event-item' },
            h('span', { class: 'entry-main' }, h('span', { class: 'entry-name' }, it.name), h('span', { class: 'muted small' }, [it.brand, it.upc ? `UPC ${it.upc}` : ''].filter(Boolean).join(' · '))),
            h('input', {
              id: `event-qty-${i}`,
              type: 'number',
              inputMode: 'numeric',
              min: '1',
              max: String(EVENT_LIMITS.qtyMax),
              value: String(it.qty),
              'aria-label': `How many ${it.name}`,
              oninput: (ev: Event) => {
                const v = Math.round(Number((ev.currentTarget as HTMLInputElement).value));
                if (Number.isFinite(v) && v >= 1 && v <= EVENT_LIMITS.qtyMax) {
                  it.qty = v;
                  keep();
                }
              },
            }),
            btn('×', () => ((d.items = d.items.filter((_, j) => j !== i)), keep(), render()), 'icon', { 'aria-label': `Remove ${it.name}` }),
          ),
        ),
      )
    : null;
  const submit = () => {
    const problem = eventProblem(d);
    if (problem) {
      s.error = problem;
      render();
      return;
    }
    const name = d.name.trim();
    run(
      addEventToList(d).then((n) => {
        closeSheet();
        toast(`Added ${n} ${n === 1 ? 'item' : 'items'} for ${name.slice(0, 40)} to the Shopping List`);
      }),
    );
  };
  return h(
    'div',
    { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title', 'data-testid': isEvent ? 'event-sheet' : 'product-sheet' },
    sheetHeader(isEvent ? 'Plan an event' : 'Find a product'),
    isEvent
      ? h(
          'div',
          { class: 'form' },
          field('event-name', 'Event name', h('input', { id: 'event-name', maxLength: EVENT_LIMITS.name, autocomplete: 'off', value: d.name, oninput: (ev: Event) => ((d.name = (ev.currentTarget as HTMLInputElement).value), keep()) })),
          h(
            'div',
            { class: 'grid2' },
            field('event-date', 'Date', h('input', { id: 'event-date', type: 'date', value: d.date, oninput: (ev: Event) => ((d.date = (ev.currentTarget as HTMLInputElement).value), keep()) })),
            field('event-headcount', 'Headcount', h('input', { id: 'event-headcount', type: 'number', inputMode: 'numeric', min: '1', max: String(EVENT_LIMITS.headcountMax), value: d.headcount, oninput: (ev: Event) => ((d.headcount = (ev.currentTarget as HTMLInputElement).value), keep()) })),
          ),
          h('h2', { class: 'sub' }, 'Items'),
          h('p', { class: 'muted small' }, headcount ? `Quantities are for all ${headcount} people.` : 'Search by name or type the UPC under the barcode.'),
        )
      : h('p', { class: 'muted small' }, 'Search by name or type the UPC under the barcode. Store links then search that exact product.'),
    search,
    results,
    items,
    h('p', { class: 'error', role: 'alert', 'data-testid': 'product-error' }, s.error),
    isEvent ? btn(d.items.length ? `Add ${d.items.length} ${d.items.length === 1 ? 'item' : 'items'} to shopping list` : 'Add to shopping list', submit, 'primary wide', { 'data-testid': 'event-submit' }) : null,
    isEvent && (d.items.length || d.name) ? btn('Start over', () => ((s.event = emptyEvent()), saveEventDraft(null), (s.error = ''), render()), 'ghost wide') : null,
  );
}

// ------------------------------------------------------------------ shell

function switchTab(t: Tab): void {
  tab = t;
  goalsDirty = false;
  sheets = [];
  render();
  $('main').scrollTop = 0;
  if (t === 'trends') void loadTrendSteps();
}

function tabBar(): HTMLElement {
  const current = tab === 'foods' ? 'goals' : tab;
  const item = (t: Tab, label: string) =>
    h('button', { type: 'button', class: `tab${current === t ? ' on' : ''}`, 'aria-current': current === t ? 'page' : undefined, onclick: () => switchTab(t), 'data-testid': `tab-${t}` }, tabIcon(t), h('span', null, label));
  return h('nav', { class: 'tabs', 'aria-label': 'EatWell' }, item('today', 'Today'), item('plan', 'Plan'), item('list', 'Groceries'), item('trends', 'Trends'), item('goals', 'Goals'));
}

/** 24 px stroke icons (decorative; the label carries the meaning). */
const TAB_ICON: Record<Tab, string> = {
  today: 'M12 3a9 9 0 1 0 9 9h-9z M14 2.5v7.5h7.5A9 9 0 0 0 14 2.5z',
  trends: 'M3 17l6-6 4 4 8-8 M15 7h6v6',
  foods: 'M7 3v8a2 2 0 0 0 4 0V3 M9 11v10 M17 3c-2 2-2 6 0 8v10',
  plan: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  list: 'M9 6h11 M9 12h11 M9 18h11 M4 6l1 1 2-2 M4 12l1 1 2-2 M4 18l1 1 2-2',
  goals: 'M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18z M12 16a4 4 0 1 0 0-8a4 4 0 0 0 0 8z',
};
function tabIcon(t: Tab): SVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '24', height: '24', 'aria-hidden': 'true', class: 'tab-icon' })) el.setAttribute(k, v);
  const p = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ d: TAB_ICON[t], fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v);
  el.append(p);
  return el;
}

function render(): void {
  if (!loaded) return;
  const top = sheet();
  const main = $('main');
  const active = document.activeElement as HTMLElement | null;
  const focusId = active?.id;
  if (top) {
    const body =
      top.kind === 'add' ? addSheet(top) : top.kind === 'serving' ? servingSheet(top) : top.kind === 'quick' ? quickSheet(top) : top.kind === 'food' ? foodSheet(top) : top.kind === 'products' ? productsSheet(top) : top.kind === 'import' ? importSheet(top) : top.kind === 'symptom' ? symptomSheet(top) : top.kind === 'export' ? exportSheet(top, { header: sheetHeader('Export for clinician'), raw, eco, today: localToday(), rerender: render, toast: (text, kind) => toast(text, kind) }) : top.kind === 'electrolyte' ? electrolyteSheet(top, { header: sheetHeader('Electrolyte drink'), onPick: (d) => run(logElectrolyte(d).then(() => closeSheet(true))), rerender: render }) : top.kind === 'barcode' ? barcodeSheet(top) : weightSheet();
    main.replaceChildren(body);
    $('nav').replaceChildren();
  } else {
    const views: Record<Tab, () => HTMLElement> = { today: todayView, plan: planView, list: groceriesView, trends: trendsView, goals: goalsView, foods: foodsView };
    main.replaceChildren(views[tab]());
    $('nav').replaceChildren(tabBar());
  }
  // Keep the caret where the owner was typing; otherwise land on the sheet's first control.
  const again = focusId ? document.getElementById(focusId) : null;
  if (again) again.focus();
  else if (top) (main.querySelector('#food-search, #servings, #quick-kcal, #food-name, #weight-value, #event-name, #product-search') as HTMLElement | null)?.focus();
}

/*
 * Links from Supra (0.7.0, API 1.6): `/add?name&kcal&meal` opens Quick add calories on today,
 * filled in. Opening a link never writes: the entry is logged only by Add to diary (T-66).
 */
let pendingRoute: { route: string; openedBy?: string } | null = null;
function openRoute(route: string, openedBy: string | undefined): void {
  const prefill = parseAddRoute(route, new Date().getHours());
  if (!prefill) return;
  if (!loaded) {
    pendingRoute = { route, openedBy };
    return;
  }
  tab = 'today';
  date = localToday();
  returnTo = null;
  // A meal slot on Supra's Today sends only the meal: open the searchable Add food sheet (EW-12). Quick add keeps its prefill.
  if (addRouteMode(route) === 'search') {
    sheets = [{ kind: 'add', meal: prefill.meal, list: 'recent', query: '', note: openedBy === 'shell' ? 'From Supra Today. Search or pick a recent food; nothing is logged until you add it.' : 'Opened from a link. Nothing is logged until you add it.' }];
    render();
    returnTo = { tab: 'today', scrollTop: 0, meal: prefill.meal };
  } else {
    sheets = [{ kind: 'quick', meal: prefill.meal, prefill: { kcal: prefill.kcal, name: prefill.name, source: prefillSource(openedBy) } }];
    render();
  }
  focusTitle(20);
}

/** The shell shows the frame only after the handshake, and a hidden element takes no focus: retry briefly, unless the owner has moved on. */
function focusTitle(tries: number): void {
  const title = $('main').querySelector('#sheet-title') as HTMLElement | null;
  if (!title) return;
  title.focus();
  const idle = document.activeElement === null || document.activeElement === document.body;
  if (idle && tries > 0) setTimeout(() => focusTitle(tries - 1), 100);
}

/** Bridge + ecosystem watchers start once; deferred while an inbound route's sheet is open (cold-open budget). */
let backgroundStarted = false;
function ensureBackground(): void {
  if (backgroundStarted) return;
  backgroundStarted = true;
  void startBridge();
  void autoSendRecipes();
  // Stride / Open-Meteo / forecast / agenda: read-only, best effort. Never re-render under an open form or unsaved Goals edits.
  void watchEcosystem(sa, (next) => {
    eco = next;
    if (loaded && !sheet() && !(tab === 'goals' && goalsDirty)) render();
  }).catch(() => undefined);
}

async function main(): Promise<void> {
  const ctx = await sa.ready;
  document.documentElement.dataset.theme = ctx.theme;
  await sa.app.setTitle('EatWell');
  await health.refresh();
  // Packaged-food lookup needs shell API 1.5 (ADR-017); older shells simply don't show it.
  canLookup = await sa.sys
    .capabilities()
    .then((c) => c.methods.includes('food.lookup'))
    .catch(() => false);
  // Older shells (API < 1.6) send no openedBy; a route still opens the sheet.
  const start = await sa.app.getContext();
  if (start.route !== '/') pendingRoute = { route: start.route, openedBy: start.openedBy };
  sa.app.onNavigate((e) => openRoute(e.route, e.openedBy));
  await watchAll(sa, (r) => {
    raw = r;
    const first = !loaded;
    loaded = true;
    // Data changed (own write, sync, another device). Refresh what is on screen unless that would
    // throw away something the owner is typing: open forms keep their state until they close.
    const top = sheet();
    if (first || (!top && !(tab === 'goals' && goalsDirty)) || top?.kind === 'add') render();
    if (first && pendingRoute) openRoute(pendingRoute.route, pendingRoute.openedBy);
    aimReminder();
    if (first) flushReminderActions();
    void autoSendRecipes();
  });
  sa.notify.onAction((e) => {
    if (e.id === REMINDER_ID) onReminderAction(e.action);
  });
  await sa.app.ready();
  void loadActivity();
  // Opened by a link: keep the bridge budget (50 req/s) for the prefill sheet; background work starts when it closes.
  // (An unparseable route opens no sheet, so it must not block background start: test sheets, not just pendingRoute.)
  if (sheets.length === 0) ensureBackground();
  sa.data.onSyncFailed((e) => toast(`A change in ${e.collection.replace('eatwell_', '')} needs attention in Supra's Sync centre.`, 'error'));
  // A new day while the app stays open: follow it if the owner was on "today".
  let lastToday = localToday();
  window.setInterval(() => {
    const now = localToday();
    if (now !== lastToday) {
      if (date === lastToday) setDate(now);
      lastToday = now;
    }
  }, 60_000);
}

main().catch((err: Error) => {
  $('main').replaceChildren(h('p', { class: 'error', role: 'alert' }, `EatWell could not start: ${err.message}`));
});
