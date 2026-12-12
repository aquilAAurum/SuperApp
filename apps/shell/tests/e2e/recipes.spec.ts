import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Recipe Book 0.2.0 + EatWell 0.9.0 bridge (SA-2026-016, P2-6 S4c) inside the real shell, against the mocked
// server. RB-3/RB-4 import + Cook View, RB-5/RB-6 gatherings, RB-7/RB-8/T-101 the durable bus, RB-9 the legacy
// EatWell import, barcode ingredients and ingredient search (0.2.0), P26-G3 the status-bar chip opt-in, RB-10 axe + 360 px.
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

async function newGathering(page: Page, name: string): Promise<void> {
  const f = recipes(page);
  await f.getByTestId('tab-events').click();
  await f.getByTestId('new-event').first().click();
  await f.getByTestId('ev-title').fill(name);
  await f.getByTestId('ev-headcount').fill('8');
  await f.getByTestId('ev-save').click();
  await expect(f.getByRole('heading', { name })).toBeVisible();
}

async function addRecipeDish(page: Page, status: 'confirmed' | 'maybe', title: string): Promise<void> {
  const f = recipes(page);
  await f.getByTestId(`add-dish-${status}`).click();
  await f.getByTestId('add-recipe').click();
  await f.getByTestId('pick-row').filter({ hasText: title }).click();
  await f.getByTestId('d-save').click();
  await expect(f.getByTestId(`section-${status}`).getByTestId('dish-title').filter({ hasText: title })).toBeVisible();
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

  // RB-5, RB-6: gathering board, promote/demote with Undo, guest cautions, conflict & coverage.
  test('gathering: promote/demote with Undo, guest cautions, conflicts flag Confirmed dishes only', async ({ page, server }) => {
    seedRecipe(server, MAC.id, MAC.title, MAC.ingredients);
    seedRecipe(server, BEANS.id, BEANS.title, BEANS.ingredients);
    await openRecipes(page);
    const f = recipes(page);
    await expect(f.getByTestId('recipe-row')).toHaveCount(2, { timeout: 15_000 });
    await newGathering(page, 'Thanksgiving');
    await addRecipeDish(page, 'confirmed', 'Mac and cheese');
    await addRecipeDish(page, 'maybe', 'Green beans');
    await expect(f.getByTestId('summary')).toContainText('Confirmed 1 · Maybe 1');

    // Promote then Undo, demote then Undo: focus and state follow the dish.
    await f.getByTestId('section-maybe').getByTestId('move').click();
    await expect(f.getByTestId('section-confirmed').getByTestId('dish')).toHaveCount(2);
    await f.getByTestId('toast-action').click();
    await expect(f.getByTestId('section-maybe').getByTestId('dish')).toHaveCount(1);
    await f.getByTestId('section-maybe').getByTestId('move').click();
    await expect(f.getByTestId('summary')).toContainText('Confirmed 2 · Maybe 0');
    await f.getByTestId('toast-action').click(); // Undo the promotion again
    await expect(f.getByTestId('summary')).toContainText('Confirmed 1 · Maybe 1');

    // A guest with Dairy-Free and Low FODMAP cautions.
    await f.getByTestId('manage-guests').click();
    await f.getByTestId('guest-name').fill('Ava');
    await f.getByTestId('guest-add').click();
    const row = f.getByTestId('guest-row').filter({ hasText: 'Ava' });
    await row.getByTestId('g-dairy').check();
    await row.getByTestId('g-lowfodmap').check();
    await f.getByTestId('guests-done').click();
    await expect(f.getByTestId('guest-list')).toContainText('Low FODMAP');
    await expect(f.getByTestId('guest-list')).toContainText('Dairy');
    // Confirmed Mac and cheese holds milk → conflict; the Maybe green beans (garlic) never fail coverage.
    await expect(f.getByTestId('coverage')).toContainText('Ava has 0 safe Mains');
    await f.getByTestId('view-matrix').click();
    const card = f.getByTestId('matrix-guest').filter({ hasText: 'Ava' });
    await expect(card.locator('li').filter({ hasText: 'Mac and cheese (Confirmed)' })).toHaveAttribute('data-state', 'conflict');
    await expect(card.locator('li').filter({ hasText: 'Green beans (Maybe)' })).toContainText('Maybe');
    await f.getByRole('button', { name: 'Close', exact: true }).last().click();
    // Demoting the conflicting dish clears the coverage failure (Maybe dishes are not counted).
    await f.getByTestId('section-confirmed').getByTestId('move').click();
    await expect(f.getByTestId('coverage')).not.toContainText('of 1 confirmed');
  });

  // RB-7, RB-8, T-101: explicit review modal → bus.emit → EatWell's durable consumer, once.
  test('send to EatWell: explicit review, durable consumer appends once, core_recipes feed the food picker', async ({ page, server }) => {
    seedRecipe(server, MAC.id, MAC.title, MAC.ingredients);
    seedRecipe(server, BEANS.id, BEANS.title, BEANS.ingredients);
    // The server projects recipes_recipes into core_recipes; the mock does not, so mirror what it would write.
    seedRecipe(server, 'corerec00000001', MAC.title, MAC.ingredients, 'core_recipes');
    (server.ops.records.get('core_recipes/corerec00000001') as unknown as Record<string, unknown>).recipe_id = MAC.id;
    await openRecipes(page);
    const f = recipes(page);
    await expect(f.getByTestId('recipe-row')).toHaveCount(2, { timeout: 15_000 });
    await newGathering(page, 'Thanksgiving');
    await addRecipeDish(page, 'confirmed', 'Mac and cheese');
    await addRecipeDish(page, 'confirmed', 'Green beans');

    // The review modal sends nothing until the owner presses Send.
    await f.getByTestId('send-menu').click();
    await expect(f.getByTestId('menu-row')).toHaveCount(2);
    await f.getByTestId('m-send').click();
    await expect(f.getByTestId('toast-action')).toHaveText('Open EatWell');
    await f.getByTestId('send-groceries').click();
    await expect(f.getByTestId('g-dish')).toHaveCount(2);
    await f.getByTestId('g-send').click();
    await expect(f.getByTestId('toast-action')).toHaveText('Open EatWell');

    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByTestId('tile-eatwell').click();
    const e = eatwell(page);
    await expect(e.getByTestId('kcal-left')).toBeVisible({ timeout: 10_000 });
    await e.getByTestId('tab-plan').click();
    await expect(e.getByTestId('plan-item')).toHaveCount(2, { timeout: 15_000 });
    await e.getByTestId('tab-list').click();
    await expect.poll(() => e.getByTestId('grocery-item').count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(4);
    const groceries = await e.getByTestId('grocery-item').count();
    expect(server.ops.liveRecords('eatwell_groceries').length).toBe(groceries);
    const planned = server.ops.liveRecords('eatwell_plan').length;

    // Idempotent by transferId: reopening EatWell polls the same events again and adds nothing.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByTestId('tile-eatwell').click();
    await eatwell(page).getByTestId('tab-today').click();
    await expect(eatwell(page).getByTestId('kcal-left')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1_500);
    expect(server.ops.liveRecords('eatwell_groceries').length).toBe(groceries);
    expect(server.ops.liveRecords('eatwell_plan').length).toBe(planned);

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
  for (const theme of ['light', 'dark'] as const) {
    test(`Recipe Book screens and Settings meet WCAG 2.1 AA with no horizontal scroll at 360 px (${theme})`, async ({ page, server }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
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

      await newGathering(page, 'Thanksgiving');
      await addRecipeDish(page, 'confirmed', 'Mac and cheese');
      await addRecipeDish(page, 'maybe', 'Green beans');
      await f.getByTestId('manage-guests').click();
      await f.getByTestId('guest-name').fill('Ava');
      await f.getByTestId('guest-add').click();
      await f.getByTestId('guest-row').filter({ hasText: 'Ava' }).getByTestId('g-dairy').check();
      await axeFor(page, 'recipes'); // Guest sheet
      await f.getByTestId('guests-done').click();
      await axeFor(page, 'recipes'); // Gathering Planner
      await noHScroll(true);
      await f.getByTestId('view-matrix').click();
      await axeFor(page, 'recipes'); // Conflict & coverage
      await f.getByRole('button', { name: 'Close', exact: true }).last().click();

      await page.getByRole('button', { name: 'Back to launcher' }).click();
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByTestId('settings-nav-notifications').click();
      await expect(page.getByRole('switch', { name: /Show my next event in the status bar/ })).toBeVisible();
      await axeFor(page); // Settings → Notifications (shell)
      await noHScroll(false);
    });
  }
});
