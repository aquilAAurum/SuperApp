import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test } from './fixtures.ts';

// EatWell subapp (SA-2026-008) inside the real shell, against the mocked server. The browser shell
// has no Health Connect, so the consent flow is exercised up to the native layer (UNAVAILABLE).
const eatwell = (page: Page) => page.frameLocator('iframe[data-app-id="eatwell"]');

async function openEatWell(page: Page): Promise<void> {
  await page.getByTestId('tile-eatwell').click();
  await expect(eatwell(page).getByTestId('kcal-left')).toBeVisible({ timeout: 10_000 });
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).include('iframe[data-app-id="eatwell"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
};

test.describe('EatWell subapp', () => {
  // Requesting `server` installs the mocked PocketBase for this page (lazy fixture).
  test.beforeEach(async ({ page, server }) => {
    expect(server.ops).toBeDefined();
    await signIn(page);
  });

  test('logging a food writes the entry through the ops route and updates the budget', async ({ page, server }) => {
    await openEatWell(page);
    const f = eatwell(page);
    await expect(f.getByTestId('kcal-left')).toHaveText('2,000');
    await f.getByRole('button', { name: 'Add food to Breakfast' }).click();
    await f.getByLabel('Search foods').fill('banana');
    await f.getByTestId('food-result').first().click();
    await f.getByLabel('Servings', { exact: true }).fill('2');
    await expect(f.getByTestId('serving-totals')).toContainText('210 cal');
    await f.getByTestId('serving-submit').click();
    await expect(f.getByTestId('kcal-left')).toHaveText('1,790');
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('eatwell_entries')[0]).toMatchObject({ meal: 'breakfast', name: 'Banana', servings: 2, kcal: 210, food_ref: 'b:banana', date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });

  test('search finds plurals and database foods, logged by weight', async ({ page, server }) => {
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByRole('button', { name: 'Add food to Lunch' }).click();
    await f.getByLabel('Search foods').fill('eggs');
    await expect(f.getByTestId('food-result').first()).toContainText('Egg');
    await f.getByLabel('Search foods').fill('chobani');
    await f.getByTestId('food-result').first().click();
    await f.getByLabel('Unit').selectOption('g');
    await f.getByLabel('Amount').fill('150');
    await f.getByTestId('serving-submit').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('eatwell_entries')[0]).toMatchObject({ meal: 'lunch', serving_label: '100 g', servings: 1.5, food_ref: expect.stringMatching(/^u:/) });
    await f.getByRole('button', { name: 'Add food to Lunch' }).click();
    await f.getByLabel('Search foods').fill('zzqx');
    await expect(f.getByTestId('food-empty')).toContainText('Nothing matches');
  });

  test('recipe → meal plan → groceries → check off → log, all through ops', async ({ page, server }) => {
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('tab-plan').click();
    await f.getByRole('button', { name: 'Recipes' }).click();
    await f.getByTestId('recipe-new').click();
    await f.getByLabel('Name').fill('Chicken stir-fry');
    await f.getByLabel('Makes (servings)').fill('4');
    await f.getByLabel('Ingredients, one per line').fill('2 cups brown rice\n1 lb chicken breast\n2 cloves garlic');
    await f.getByLabel('Calories').fill('520');
    await axe(page);
    await f.getByTestId('recipe-save').click();
    await f.getByRole('button', { name: 'Back to Plan' }).click();
    await f.getByRole('button', { name: /^Add a meal on/ }).first().click();
    await f.getByLabel('Search foods').fill('stir');
    await f.getByTestId('food-result').first().click();
    await f.getByLabel('Servings', { exact: true }).fill('2');
    await f.getByTestId('serving-submit').click();
    await expect(f.getByTestId('plan-item')).toContainText('Chicken stir-fry');
    await axe(page);
    await f.getByTestId('plan-to-groceries').click();
    await f.getByTestId('tab-list').click();
    await expect(f.getByTestId('grocery-item')).toHaveCount(3);
    await expect(f.getByTestId('grocery-item').filter({ hasText: 'brown rice' })).toContainText('1 cup brown rice');
    await f.getByLabel('New grocery item').fill('1 gallon milk');
    await f.getByLabel('New grocery item').press('Enter');
    await expect(f.getByTestId('grocery-item')).toHaveCount(4);
    await f.getByTestId('grocery-item').filter({ hasText: 'milk' }).click();
    await expect(f.getByTestId('grocery-item').filter({ hasText: 'milk' })).toHaveAttribute('aria-checked', 'true');
    await axe(page);
    await f.getByTestId('tab-plan').click();
    await f.getByTestId('plan-item').first().click();
    await f.getByTestId('plan-log').click();
    await expect(f.getByTestId('plan-item')).toContainText('Logged');
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('eatwell_entries')[0]).toMatchObject({ name: 'Chicken stir-fry', servings: 2, kcal: 1040, meal: 'dinner' });
    await expect.poll(() => server.ops.liveRecords('eatwell_groceries').length).toBe(4);
    expect(server.ops.liveRecords('eatwell_recipes')[0]).toMatchObject({ name: 'Chicken stir-fry', yield_servings: 4, ingredients: [{ qty: 2, unit: 'cup', name: 'brown rice' }, { qty: 1, unit: 'lb', name: 'chicken breast' }, { qty: 2, unit: 'clove', name: 'garlic' }] });
  });

  test('without Health Connect (browser shell) EatWell explains instead of offering Connect', async ({ page }) => {
    await openEatWell(page);
    const f = eatwell(page);
    await expect(f.getByTestId('hc-unavailable')).toContainText("isn't available");
    await expect(f.getByTestId('hc-connect')).toHaveCount(0);
  });

  test('EatWell screens meet WCAG 2.1 AA (axe-core)', async ({ page }) => {
    await openEatWell(page);
    const f = eatwell(page);
    await axe(page);
    await f.getByRole('button', { name: 'Add food to Lunch' }).click();
    await f.getByLabel('Search foods').fill('rice');
    await axe(page);
    await f.getByTestId('food-result').first().click();
    await axe(page);
    await f.getByRole('button', { name: 'Back' }).click();
    await f.getByRole('button', { name: 'Back' }).click();
    for (const tab of ['plan', 'list', 'trends', 'goals'] as const) {
      await f.getByTestId(`tab-${tab}`).click();
      await axe(page);
    }
  });
});
