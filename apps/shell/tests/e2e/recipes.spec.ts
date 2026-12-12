import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Recipe Book 0.3.0 + EatWell 1.1.1 bridge (SA-2026-016, P2-6 S4c) inside the real shell, against the mocked
// server. RB-3/RB-4 import + Cook View, RB-5 the simplified event planner (0.3.0: name, date, headcount, recipes and
// products → EatWell's shopping list with UPCs), RB-7/RB-8/T-101 the durable bus, RB-9 the legacy EatWell import,
// barcode ingredients and ingredient search (0.2.0), P26-G3 the status-bar chip opt-in, RB-10 axe + 360 px.
const recipes = (page: Page) => page.frameLocator('iframe[data-app-id="recipes"]');
const eatwell = (page: Page) => page.frameLocator('iframe[data-app-id="eatwell"]');
const OWNER = 'user00000000001';

async function openRecipes(page: Page): Promise<void> {
  await page.getByTestId('tile-recipes').click();
  await expect(recipes(page).getByRole('heading', { name: 'Recipe Book' })).toBeVisible({ timeout: 10_000 });
}

const axeFor = async (page: Page, appId?: 'recipes' | 'eatwell') => {
  const b = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']);
  const r = await (appId ? b.include(`iframe[data-app-id="${appId}"]`) : b.exclude('iframe')).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
};

/** Veridian readiness (CD-14): the shell still sends 'dark' for Veridian, so the test paints the palette the subapp will get. */
const paint = async (page: Page, frame: string, p: 'light' | 'dark' | 'veridian') => {
  const html = page.frameLocator(frame).locator('html');
  await html.evaluate((el, v) => {
    if (v !== 'light') el.dataset.theme = 'dark';
    if (v === 'veridian') el.dataset.palette = 'veridian';
  }, p);
  // Polled: a reduced-motion rule may give the change a 0.01 ms transition. #1A1E17 is the Veridian canvas.
  if (p === 'veridian') await expect.poll(() => html.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(26, 30, 23)');
};

/** Seed saved recipes straight into the mocked server (what Test 1 does through the UI). */
function seedRecipe(server: MockServer, id: string, title: string, ingredients: { qty?: number; unit?: string; name: string }[], collection = 'recipes_recipes'): void {
  server.ops.records.set(`${collection}/${id}`, {
    id,
    owner: OWNER,
    deleted: false,
    version: 1,
    updated: new Date(1_690_000_000_000).toISOString(),
    title,
    course: 'Main',
    yield_servings: 4,
    tags: [],
    ingredients,
    steps: [{ text: 'Cook it.' }],
    source_kind: 'manual',
    source_url: '',
    source_author: '',
    notes: '',
    dietary_notes: '',
    favorite: false,
  } as never);
}

const MAC = { id: 'recmac000000001', title: 'Mac and cheese', ingredients: [{ qty: 2, unit: 'cup', name: 'milk' }, { qty: 1, unit: 'lb', name: 'pasta' }] };
const BEANS = { id: 'recbean00000001', title: 'Green beans', ingredients: [{ qty: 1, unit: 'lb', name: 'green beans' }, { qty: 3, unit: 'clove', name: 'garlic' }] };

/** Events tab → New event: name, date and headcount, then the event screen. */
async function newEvent(page: Page, name: string, date = '2026-12-20', headcount = '12'): Promise<void> {
  const f = recipes(page);
  await f.getByTestId('tab-events').click();
  await f.getByTestId('new-event').click();
  await f.getByTestId('ev-title').fill(name);
  await f.getByTestId('ev-date').fill(date);
  await f.getByTestId('ev-headcount').fill(headcount);
  await f.getByTestId('ev-save').click();
  await expect(f.getByRole('heading', { name, level: 1 })).toBeVisible();
}

/** Seed an event row (and its items) straight into the mocked server. */
function seedRow(server: MockServer, collection: string, id: string, fields: Record<string, unknown>): void {
  server.ops.records.set(`${collection}/${id}`, { id, owner: OWNER, deleted: false, version: 1, updated: new Date(1_690_000_000_000).toISOString(), ...fields } as never);
}

/** Cook View → Send to Menu / Send to Groceries for one saved recipe (the review modal sends nothing until Send). */
async function sendFromCook(page: Page, title: string): Promise<void> {
  const f = recipes(page);
  await f.getByTestId('recipe-row').filter({ hasText: title }).click();
  await expect(f.getByTestId('cook')).toBeVisible();
  await f.getByTestId('send-menu').click();
  await expect(f.getByTestId('menu-row')).toHaveCount(1);
  await f.getByTestId('m-send').click();
  await expect(f.getByTestId('toast-action')).toHaveText('Open EatWell');
  await f.getByTestId('send-groceries').click();
  await expect(f.getByTestId('g-dish')).toHaveCount(1);
  await f.getByTestId('g-send').click();
  await expect(f.getByTestId('toast-action')).toHaveText('Open EatWell');
  await f.getByTestId('back').click();
}

test.describe('Recipe Book + EatWell bridge', () => {
  test.beforeEach(async ({ page, server }) => {
    expect(server.ops).toBeDefined();
    await signIn(page);
  });

  // RB-3, RB-4: offline paste → Draft Review → Cook View with scaling, flags, swaps, disclaimer, check-off.
  test('paste import → review → save → Cook View scales, flags FODMAP/allergens and checks off', async ({ page, server }) => {
    await openRecipes(page);
    const f = recipes(page);
    await f.getByTestId('add').click();
    await f.getByTestId('add-paste').click();
    await f.getByLabel('Recipe text').fill(['Creamy Garlic Pasta', 'Serves 4', '', 'Ingredients', '2 cups milk', '3 cloves garlic', '1 lb pasta', '', 'Instructions', '1. Boil the pasta.', '2. Simmer the milk and garlic, then toss.'].join('\n'));
    await f.getByTestId('parse').click();
    await expect(f.getByTestId('review')).toBeVisible();
    await expect(f.getByTestId('banner')).toContainText('Pasted text');
    await expect(f.getByLabel('Title (required)')).toHaveValue('Creamy Garlic Pasta');
    await expect(f.getByTestId('ingredient-row')).toHaveCount(3);
    await expect(f.getByTestId('flags-summary')).toContainText('Dairy');
    await f.getByTestId('save').click();
    await expect.poll(() => server.ops.liveRecords('recipes_recipes').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('recipes_recipes')[0]).toMatchObject({ title: 'Creamy Garlic Pasta', yield_servings: 4, source_kind: 'paste' });

    // Cook View: 2× doubles the servings and quantities; flags, swap hints and the D18 disclaimer are visible.
    await expect(f.getByTestId('cook')).toBeVisible();
    await f.getByRole('radio', { name: '2×' }).click();
    await expect(f.getByTestId('servings')).toHaveValue('8');
    await expect(f.getByTestId('ingredients')).toContainText('4 cups milk');
    await expect(f.getByTestId('badges')).toContainText('Contains');
    await expect(f.getByTestId('badges')).toContainText('FODMAP');
    await expect(f.getByTestId('ingredients')).toContainText('Swap idea');
    await expect(f.getByTestId('short-disclaimer')).toContainText('not medical advice');
    await f.getByTestId('about-flags').click();
    await expect(f.getByTestId('disclaimer')).toContainText('Ingredient-scanning help only, not medical advice');
    await f.getByTestId('flags-close').click();

    const first = f.getByTestId('ing-check').first();
    await first.check();
    await expect(first).toBeChecked();
    await expect(f.getByRole('heading', { name: 'Ingredients (1 of 3 checked)' })).toBeVisible();
  });

  // RB-5 (0.3.0): the minimal planner. Event → a recipe (scaled to the headcount) and a product by UPC lookup →
  // Add to shopping list → EatWell's groceries show the items, with the UPC on the product row and its store links.
  test('event planner: name, date, headcount → a recipe and a UPC product → Add to shopping list → EatWell groceries with UPCs', async ({ page, server }) => {
    seedRecipe(server, MAC.id, MAC.title, MAC.ingredients);
    await openRecipes(page);
    const f = recipes(page);
    await expect(f.getByTestId('recipe-row')).toHaveCount(1, { timeout: 15_000 });

    // The form asks for the three fields and says what is missing.
    await f.getByTestId('tab-events').click();
    await f.getByTestId('new-event').click();
    await expect(f.getByTestId('ev-save')).toBeDisabled();
    await expect(f.getByTestId('ev-reason')).toHaveText('Give the event a name');
    await f.getByTestId('dlg-close').click();
    await newEvent(page, 'Cookout', '2026-12-20', '12');
    await expect(f.getByTestId('event-meta')).toContainText('12 people');
    await expect(f.getByTestId('shop-send')).toBeDisabled();

    // A recipe from the book: Mac and cheese serves 4, so 12 people is 3×.
    await f.getByTestId('add-item').click();
    await f.getByTestId('item-q').fill('mac');
    await f.getByTestId('item-recipe').filter({ hasText: 'Mac and cheese' }).click();
    await expect(f.getByTestId('item-added')).toHaveText('Added Mac and cheese.');
    // A product by UPC (spaces and dashes are fine): looked up through the server, its UPC kept.
    await f.getByTestId('item-q').fill('0 81829-00115 65');
    await axeFor(page, 'recipes'); // Add item sheet
    await f.getByTestId('item-upc').click();
    await expect(f.getByTestId('item-added')).toHaveText('Added Greek Yogurt, Strawberry.');
    // The same product again from the product search is one more of it, not a second row.
    await f.getByTestId('item-q').fill('yogurt');
    await f.getByTestId('item-online').click();
    await expect(f.getByTestId('item-products')).toContainText('UPC 0818290011565');
    await f.getByTestId('item-product').first().click();
    await f.getByTestId('item-done').click();

    const items = f.getByTestId('event-item');
    await expect(items).toHaveCount(2);
    await expect(items.nth(0)).toContainText('Recipe · 12 servings (3×)');
    await expect(items.nth(1)).toContainText('Product · UPC 0818290011565');
    await expect(f.getByLabel('How many Greek Yogurt, Strawberry')).toHaveValue('2');
    await f.getByLabel('How many Greek Yogurt, Strawberry').fill('12');
    await f.getByLabel('How many Greek Yogurt, Strawberry').press('Tab');
    await expect.poll(() => server.ops.liveRecords('recipes_event_items').length, { timeout: 15_000 }).toBe(2);
    await expect.poll(() => server.ops.liveRecords('recipes_event_items').find((r) => (r as unknown as { course: string }).course === 'Product'), { timeout: 15_000 }).toMatchObject({
      title: 'Greek Yogurt, Strawberry',
      recipe_id: '',
      servings: 12,
      notes: 'upc:0818290011565',
    });
    expect(server.ops.liveRecords('recipes_events')[0]).toMatchObject({ title: 'Cookout', date: '2026-12-20', headcount: 12 });
    await axeFor(page, 'recipes'); // the event screen

    // One action: everything onto EatWell's shopping list.
    await expect(f.getByTestId('shop-send')).toHaveText('Add to shopping list (3 items)');
    await f.getByTestId('shop-send').click();
    await expect(f.getByTestId('toast-action')).toHaveText('Open EatWell');
    await expect(f.locator('#toast')).toContainText('Added 3 items to EatWell’s shopping list.');

    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByTestId('tile-eatwell').click();
    const e = eatwell(page);
    await expect(e.getByTestId('kcal-left')).toBeVisible({ timeout: 10_000 });
    await e.getByTestId('tab-list').click();
    await expect(e.getByTestId('grocery-item')).toHaveCount(3, { timeout: 15_000 });
    await expect.poll(() => server.ops.liveRecords('eatwell_groceries').length, { timeout: 15_000 }).toBe(3);
    const rows = server.ops.liveRecords('eatwell_groceries') as unknown as { name: string; qty?: number; unit?: string; source: string }[];
    expect(rows.find((g) => g.name === 'Greek Yogurt, Strawberry')).toMatchObject({ qty: 12, source: 'recipes:Cookout;upc:818290011565' });
    expect(rows.find((g) => g.name === 'milk')).toMatchObject({ qty: 6, unit: 'cup', source: 'recipes:Cookout' });
    expect(rows.find((g) => g.name === 'pasta')).toMatchObject({ qty: 3, unit: 'lb', source: 'recipes:Cookout' });
    // EatWell shows the UPC and its store links search that product.
    await expect(e.getByTestId('grocery-meta')).toHaveText('UPC 818290011565');
    await expect(e.getByRole('button', { name: 'Find Greek Yogurt, Strawberry (UPC 818290011565) at Target' })).toBeVisible();
    await axeFor(page, 'eatwell');

    // Idempotent: reopening EatWell polls the same event again and adds nothing.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByTestId('tile-eatwell').click();
    await expect(eatwell(page).getByTestId('grocery-item')).toHaveCount(3, { timeout: 10_000 });
    await page.waitForTimeout(1_500);
    expect(server.ops.liveRecords('eatwell_groceries')).toHaveLength(3);
  });

  // Events saved by the 0.1/0.2 planner stay readable: their dishes and ideas are listed and still go on the list,
  // except a dish a guest brings; guests, notes and the board column are kept in storage.
  test('event planner: an event saved by the older planner still opens and shops', async ({ page, server }) => {
    seedRecipe(server, MAC.id, MAC.title, MAC.ingredients);
    seedRow(server, 'recipes_events', 'evold000000001', { title: 'Thanksgiving', date: '2026-11-26', headcount: 8, notes: 'Bring extra chairs.', status: 'finalized', agenda_id: '' });
    seedRow(server, 'recipes_event_items', 'itold000000001', { event_id: 'evold000000001', status: 'confirmed', course: 'Main', recipe_id: MAC.id, title: MAC.title, servings: 16, bringing: '', manual_triggers: [], notes: '', sort_order: 0 });
    seedRow(server, 'recipes_event_items', 'itold000000002', { event_id: 'evold000000001', status: 'maybe', course: 'Bread', recipe_id: '', title: 'Sourdough rolls', bringing: '', manual_triggers: ['gluten'], notes: '', sort_order: 0 });
    seedRow(server, 'recipes_event_items', 'itold000000003', { event_id: 'evold000000001', status: 'confirmed', course: 'Dessert', recipe_id: '', title: 'Apple pie', bringing: 'Mom', manual_triggers: [], notes: '', sort_order: 1 });
    seedRow(server, 'recipes_event_guests', 'guold000000001', { event_id: 'evold000000001', name: 'Ava', person_id: '', avoid_ids: ['dairy'] });
    await openRecipes(page);
    const f = recipes(page);
    await f.getByTestId('tab-events').click();
    await expect(f.getByTestId('event-row')).toHaveCount(1, { timeout: 15_000 });
    await expect(f.getByTestId('event-row')).toContainText('3 items');
    await f.getByTestId('event-row').click();
    await expect(f.getByRole('heading', { name: 'Thanksgiving', level: 1 })).toBeVisible();
    await expect(f.getByText('Bring extra chairs.')).toBeVisible();
    await expect(f.getByTestId('event-item')).toHaveCount(3);
    await expect(f.getByTestId('event-item').filter({ hasText: 'Mac and cheese' })).toContainText('16 servings (4×)');
    await expect(f.getByTestId('event-item').filter({ hasText: 'Apple pie' })).toContainText('Mom brings it, not bought');
    await expect(f.getByTestId('skipped')).toHaveText('Not added: Apple pie (Mom brings it).');
    await expect(f.getByTestId('shop-send')).toHaveText('Add to shopping list (3 items)');
    await f.getByTestId('shop-send').click();
    await expect(f.getByTestId('toast-action')).toHaveText('Open EatWell');
    expect(server.ops.liveRecords('recipes_event_guests')).toHaveLength(1);
  });

  // RB-7, RB-8, T-101: explicit review modal (Cook View) → bus.emit → EatWell's durable consumer, once.
  test('send to EatWell from Cook View: explicit review, durable consumer appends once, core_recipes feed the food picker', async ({ page, server }) => {
    seedRecipe(server, MAC.id, MAC.title, MAC.ingredients);
    seedRecipe(server, BEANS.id, BEANS.title, BEANS.ingredients);
    // The server projects recipes_recipes into core_recipes; the mock does not, so mirror what it would write.
    seedRecipe(server, 'corerec00000001', MAC.title, MAC.ingredients, 'core_recipes');
    (server.ops.records.get('core_recipes/corerec00000001') as unknown as Record<string, unknown>).recipe_id = MAC.id;
    await openRecipes(page);
    const f = recipes(page);
    await expect(f.getByTestId('recipe-row')).toHaveCount(2, { timeout: 15_000 });
    await sendFromCook(page, 'Mac and cheese');
    await sendFromCook(page, 'Green beans');

    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByTestId('tile-eatwell').click();
    const e = eatwell(page);
    await expect(e.getByTestId('kcal-left')).toBeVisible({ timeout: 10_000 });
    await e.getByTestId('tab-plan').click();
    await expect(e.getByTestId('plan-item')).toHaveCount(2, { timeout: 15_000 });
    const planned = await e.getByTestId('plan-item').count();
    await e.getByTestId('tab-list').click();
    // Milk, pasta, green beans, garlic: one row each, never a second copy of a transfer.
    await expect(e.getByTestId('grocery-item')).toHaveCount(4, { timeout: 15_000 });
    const groceries = await e.getByTestId('grocery-item').count();
    // EatWell writes local-first; the shell's sync engine pushes to the server after a debounce (and later still under
    // load), so the server catches up with what the list shows rather than matching it at once. Wait for exactly that.
    await expect.poll(() => server.ops.liveRecords('eatwell_groceries').length, { timeout: 15_000 }).toBe(groceries);
    await expect.poll(() => server.ops.liveRecords('eatwell_plan').length, { timeout: 15_000 }).toBe(planned);
    // Appends once: after the push has landed, a further window brings no second write of the same transfer.
    await page.waitForTimeout(1_500);
    expect(server.ops.liveRecords('eatwell_groceries').length).toBe(groceries);
    expect(server.ops.liveRecords('eatwell_plan').length).toBe(planned);

    // Idempotent by transferId: reopening EatWell polls the same events again and adds nothing.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByTestId('tile-eatwell').click();
    await eatwell(page).getByTestId('tab-today').click();
    await expect(eatwell(page).getByTestId('kcal-left')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1_500);
    expect(server.ops.liveRecords('eatwell_groceries').length).toBe(groceries);
    expect(server.ops.liveRecords('eatwell_plan').length).toBe(planned);
    // The local list agrees too (a replayed write would show here before it ever reached the server).
    await eatwell(page).getByTestId('tab-list').click();
    await expect(eatwell(page).getByTestId('grocery-item')).toHaveCount(groceries);
    await eatwell(page).getByTestId('tab-today').click();

    // RB-8: saved Recipe Book recipes (core_recipes) appear in the food picker.
    await eatwell(page).getByRole('button', { name: 'Add food to Dinner' }).click();
    await eatwell(page).getByLabel('Search foods').fill('mac and cheese');
    await expect(eatwell(page).getByTestId('food-result').first()).toContainText('Mac and cheese');
    await expect(eatwell(page).getByTestId('food-result').first()).toContainText('Recipe Book');
  });

  // RB-9 (Recipe Book 0.2.0): EatWell's legacy recipes arrive as durable `eatwell.recipes.export` events (EatWell
  // sends; neither app may read the other's collections). Seeded straight into core_events as the shell would write
  // them, three overlapping events: Recipe Book imports automatically on open, maps every field, and makes no duplicate.
  test('EatWell legacy recipes import automatically on open, field by field, and never twice', async ({ page, server }) => {
    const chili = { id: 'ewchili00000001', name: 'Turkey chili', yield_servings: 6, favorite: true, notes: 'Freezes well.', kcal: 410, protein_g: 32, carbs_g: 38, fat_g: 12, ingredients: [{ qty: 1, unit: 'lb', name: 'ground turkey' }, { qty: 2, unit: 'can', name: 'kidney beans' }] };
    const soup = { id: 'ewsoup000000001', name: 'Miso soup', ingredients: [{ name: 'miso paste' }] };
    const seedEvent = (id: string, transferId: string, items: unknown[], at: number) =>
      server.ops.records.set(`core_events/${id}`, {
        id,
        owner: OWNER,
        deleted: false,
        version: 1,
        updated: new Date(1_690_000_000_000 + at).toISOString(),
        topic: 'eatwell.recipes.export',
        source_app: 'eatwell',
        target_app: 'recipes',
        transfer_id: transferId,
        payload_json: { items },
        created_at: new Date(1_690_000_000_000 + at).toISOString(),
        acked_at: '',
      } as never);
    seedEvent('evtlegacy000001', 'legacy-00-ewchili00000001', [chili, soup], 0);
    seedEvent('evtlegacy000002', 'legacy-00-ewchili00000001-b', [chili], 1000); // a replay
    seedEvent('evtlegacy000003', 'legacy-00-ewsoup000000001', [soup, chili], 2000); // an overlapping resend

    await openRecipes(page);
    const f = recipes(page);
    await expect(f.getByTestId('recipe-row')).toHaveCount(2, { timeout: 15_000 });
    await expect.poll(() => server.ops.liveRecords('recipes_recipes').length, { timeout: 15_000 }).toBe(2);
    // Every event is acked, so the server stops offering them.
    await expect.poll(() => server.ops.liveRecords('core_events').filter((e) => !(e as unknown as { acked_at?: string }).acked_at).length, { timeout: 15_000 }).toBe(0);
    const saved = server.ops.liveRecords('recipes_recipes').find((r) => (r as unknown as { title: string }).title === 'Turkey chili');
    expect(saved).toMatchObject({
      yield_servings: 6,
      favorite: true,
      notes: 'Freezes well.',
      tags: ['from EatWell'],
      ingredients: [{ qty: 1, unit: 'lb', name: 'ground turkey' }, { qty: 2, unit: 'can', name: 'kidney beans' }],
      nutrition: { kcal: 410, protein_g: 32, carb_g: 38, fat_g: 12 },
    });

    // Search by ingredient, then the Cook View shows the kept per-serving nutrition.
    await f.getByRole('searchbox', { name: 'Search' }).fill('KIDNEY');
    await expect(f.getByTestId('recipe-row')).toHaveCount(1);
    await expect(f.getByTestId('ingredient-hit')).toHaveText('Has: kidney beans');
    await f.getByTestId('recipe-row').click();
    await expect(f.getByTestId('nutrition')).toHaveText('Per serving: 410 kcal · protein 32 g · carbs 38 g · fat 12 g');
    await f.getByTestId('back').click();
    await f.getByRole('button', { name: 'Clear search' }).click();
    await expect(f.getByTestId('recipe-row')).toHaveCount(2);

    // Manual "Import from EatWell" with nothing waiting adds nothing and says so.
    await f.getByTestId('add').click();
    await f.getByTestId('import-eatwell').click();
    await expect(f.getByText('Nothing new from EatWell.')).toBeVisible();
    await expect(f.getByTestId('toast-action')).toHaveText('Open EatWell');

    // Reopening polls again: still exactly two recipes.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await openRecipes(page);
    await expect(recipes(page).getByTestId('recipe-row')).toHaveCount(2, { timeout: 15_000 });
    await page.waitForTimeout(1_500);
    expect(server.ops.liveRecords('recipes_recipes').length).toBe(2);
  });

  // UPC/EAN ingredients (Recipe Book 0.2.0): the same server lookup EatWell uses; the product rides on the line,
  // and the Library finds the recipe by ingredient, product, brand or barcode.
  test('add an ingredient by barcode, keep its UPC and label details, and find the recipe by ingredient or UPC', async ({ page, server }) => {
    seedRecipe(server, BEANS.id, BEANS.title, BEANS.ingredients);
    await openRecipes(page);
    const f = recipes(page);
    await expect(f.getByTestId('recipe-row')).toHaveCount(1, { timeout: 15_000 });
    await f.getByTestId('add').click();
    await f.getByTestId('add-blank').click();
    await f.getByLabel('Title (required)').fill('Breakfast parfait');

    await f.getByTestId('add-upc').click();
    await f.getByTestId('upc-input').fill('0 81829-00115 65');
    await axeFor(page, 'recipes'); // the barcode dialog
    await f.getByTestId('upc-go').click();
    await expect(f.getByTestId('ingredient-row')).toHaveCount(1);
    await expect(f.locator('#in0')).toHaveValue('Greek Yogurt, Strawberry');
    await expect(f.getByTestId('ingredient-product')).toHaveText('UPC 0818290011565 · Demo Dairy · Greek Yogurt, Strawberry · 80 kcal per 100 g · serving 1 container (150 g)');
    await f.locator('#iq0').fill('1');
    await f.locator('#iu0').fill('cup');

    // Unknown barcode: kept on a line whose name the cook types.
    await f.getByTestId('add-upc').click();
    await f.getByTestId('upc-input').fill('12345670');
    await f.getByTestId('upc-go').click();
    await expect(f.getByTestId('upc-error')).toContainText('does not know this barcode');
    await f.getByTestId('upc-keep').click();
    await expect(f.getByTestId('ingredient-row')).toHaveCount(2);
    await f.locator('#in1').fill('Store granola');

    await f.getByTestId('save').click();
    await expect(f.getByTestId('cook')).toBeVisible();
    await expect(f.getByTestId('cook-product').first()).toContainText('UPC 0818290011565');
    await expect.poll(() => server.ops.liveRecords('recipes_recipes').length, { timeout: 15_000 }).toBe(2);
    const saved = server.ops.liveRecords('recipes_recipes').find((r) => (r as unknown as { title: string }).title === 'Breakfast parfait');
    expect(saved).toMatchObject({
      ingredients: [
        {
          qty: 1,
          unit: 'cup',
          name: 'Greek Yogurt, Strawberry',
          product: { upc: '0818290011565', name: 'Greek Yogurt, Strawberry', brand: 'Demo Dairy', per100: { kcal: 80, protein_g: 7.3, carbs_g: 10, fat_g: 1.3, sugar_g: 8.7, sodium_mg: 30 }, serving: { label: '1 container (150 g)', grams: 150 }, label: ['Cultured nonfat milk', 'Cane sugar', 'Strawberries'] },
        },
        { name: 'Store granola', product: { upc: '12345670' } },
      ],
    });
    // The package label is scanned too: the yogurt's milk shows as an allergen.
    await expect(f.getByTestId('badges').first()).toContainText('Contains');

    // Library search: ingredient name (any case, part of a word), product brand, and the barcode with or without spaces.
    await f.getByTestId('back').click();
    const search = f.getByRole('searchbox', { name: 'Search' });
    for (const q of ['granola', 'GREEK YOG', 'demo dairy', '0818290011565', '0 81829-00115 65', '12345670']) {
      await search.fill(q);
      await expect(f.getByTestId('recipe-row')).toHaveCount(1);
      await expect(f.getByTestId('recipe-row')).toContainText('Breakfast parfait');
    }
    await search.fill('green bean');
    await expect(f.getByTestId('recipe-row')).toHaveCount(1);
    await expect(f.getByTestId('recipe-row')).toContainText('Green beans');
    await search.fill('garlic yogurt');
    await expect(f.getByTestId('recipe-row')).toHaveCount(0);
  });

  // P26-G3: the status-bar chip is an opt-in switch, off by default, with a lock-screen privacy note.
  test('Settings → Notifications: status-bar next-up chip is an opt-in switch with a privacy note', async ({ page }) => {
    await page.context().grantPermissions(['notifications']);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-notifications').click();
    const chip = page.getByRole('switch', { name: /Show my next event in the status bar/ });
    await expect(page.getByRole('heading', { name: 'Status-bar next-up chip' })).toBeVisible();
    await expect(chip).not.toBeChecked();
    await expect(page.locator('#chip-note')).toContainText('Off by default');
    await expect(page.locator('#chip-note')).toContainText('never the event name');
    await expect(chip).toHaveAccessibleDescription(/never the event name/);
    await chip.click();
    await expect(chip).toBeChecked();
    await chip.click();
    await expect(chip).not.toBeChecked();
  });

  // RB-10: axe WCAG 2.1 AA in both themes with reduced motion, and no horizontal scroll at 360 px.
  for (const theme of ['light', 'dark', 'veridian'] as const) {
    test(`Recipe Book screens and Settings meet WCAG 2.1 AA with no horizontal scroll at 360 px (${theme})`, async ({ page, server }) => {
      await page.emulateMedia({ colorScheme: theme === 'light' ? 'light' : 'dark', reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 360, height: 780 });
      seedRecipe(server, MAC.id, MAC.title, MAC.ingredients);
      seedRecipe(server, BEANS.id, BEANS.title, BEANS.ingredients);
      const noHScroll = async (frame: boolean) => {
        const over = frame
          ? await recipes(page).locator('html').evaluate((el) => el.scrollWidth > el.clientWidth)
          : await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
        expect(over).toBe(false);
      };

      await openRecipes(page);
      await paint(page, 'iframe[data-app-id="recipes"]', theme);
      const f = recipes(page);
      await expect(f.getByTestId('recipe-row')).toHaveCount(2, { timeout: 15_000 });
      await axeFor(page, 'recipes'); // Library
      await noHScroll(true);

      await f.getByTestId('recipe-row').first().click();
      await expect(f.getByTestId('cook')).toBeVisible();
      await f.getByTestId('ing-check').first().check();
      await axeFor(page, 'recipes'); // Cook View
      await noHScroll(true);
      await f.getByTestId('back').click();

      await f.getByTestId('tab-events').click();
      await axeFor(page, 'recipes'); // Events list
      await f.getByTestId('new-event').click();
      await axeFor(page, 'recipes'); // New event form
      await f.getByTestId('dlg-close').click();
      await newEvent(page, 'Thanksgiving');
      await f.getByTestId('add-item').click();
      await f.getByTestId('item-q').fill('yogurt');
      await f.getByTestId('item-online').click();
      await expect(f.getByTestId('item-products')).toBeVisible();
      await axeFor(page, 'recipes'); // Add item sheet with recipe and product results
      await f.getByTestId('item-product').first().click();
      await f.getByTestId('item-q').fill('green');
      await f.getByTestId('item-recipe').first().click();
      await f.getByTestId('item-done').click();
      await expect(f.getByTestId('event-item')).toHaveCount(2);
      await axeFor(page, 'recipes'); // Event planner
      await noHScroll(true);

      await page.getByRole('button', { name: 'Back to launcher' }).click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByTestId('settings-nav-notifications').click();
      await expect(page.getByRole('switch', { name: /Show my next event in the status bar/ })).toBeVisible();
      await axeFor(page); // Settings → Notifications (shell)
      await noHScroll(false);
    });
  }
});
