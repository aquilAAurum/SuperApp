import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test } from './fixtures.ts';

// Recipe Book 0.1.0 + EatWell 0.9.0 bridge (SA-2026-016, P2-6 S4c) inside the real shell, against the mocked
// server. RB-3/RB-4 import + Cook View, RB-5/RB-6 gatherings, RB-7/RB-8/T-101 the durable bus, P26-G3 the
// status-bar chip opt-in, RB-10 axe + 360 px.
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

type Server = { ops: { records: Map<string, never>; liveRecords: (c: string) => Record<string, unknown>[] } };

/** Seed saved recipes straight into the mocked server (what Test 1 does through the UI). */
function seedRecipe(server: Server, id: string, title: string, ingredients: { qty?: number; unit?: string; name: string }[], collection = 'recipes_recipes'): void {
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
    await expect(f.getByTestId('flags-summary')).toContainText('Milk');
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
    await expect(f.getByTestId('coverage')).not.toContainText('0 safe');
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
