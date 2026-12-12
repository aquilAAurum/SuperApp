import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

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
    // Database foods with a household portion open on it ("1 cup" of rice = 158 g).
    await f.getByLabel('Search foods').fill('rice white long grain regular cooked enriched');
    await f.getByTestId('food-result').first().click();
    await expect(f.getByLabel('Unit')).toHaveValue('p0');
    await expect(f.getByTestId('serving-totals')).toContainText('205 cal');
    await f.getByRole('button', { name: 'Back' }).click();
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

  // EW-16: EatWell no longer creates recipes (Recipe Book does). A recipe already in eatwell_recipes stays readable:
  // it can be planned, feeds the grocery list, and is offered to Recipe Book; it is never deleted.
  test('legacy recipe → meal plan → groceries → check off → log, all through ops; recipes point to Recipe Book', async ({ page, server }) => {
    server.ops.records.set('eatwell_recipes/rcp000000000001', { id: 'rcp000000000001', owner: 'user00000000001', deleted: false, version: 1, updated: new Date().toISOString(), name: 'Chicken stir-fry', yield_servings: 4, ingredients: [{ qty: 2, unit: 'cup', name: 'brown rice' }, { qty: 1, unit: 'lb', name: 'chicken breast' }, { qty: 2, unit: 'clove', name: 'garlic' }], kcal: 520 } as never);
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('tab-plan').click();
    await expect(f.getByTestId('tab-recipes')).toHaveCount(0);
    await expect(f.getByTestId('recipe-new')).toHaveCount(0);
    await expect(f.getByTestId('recipes-moved')).toContainText('Recipes are in Recipe Book');
    await expect(f.getByTestId('recipes-moved')).toContainText('Your 1 EatWell recipe stays here');
    await expect(f.getByTestId('recipes-move-legacy')).toHaveText('Send 1 to Recipe Book');
    await expect(f.getByTestId('recipes-open-book')).toBeVisible();
    await axe(page);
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

  // P2-4 S4, T-91: store pills open a name-only https search through launcher.open (apps.launch consent).
  test('grocery rows offer Target and Shaw\'s searches with the item name only', async ({ page }) => {
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('tab-list').click();
    await f.getByLabel('New grocery item').fill('2 lb honeycrisp apples & pears');
    await f.getByLabel('New grocery item').press('Enter');
    await expect(f.getByTestId('grocery-item')).toHaveCount(1);
    const target = f.getByRole('button', { name: 'Search honeycrisp apples & pears at Target' });
    const shaws = f.getByRole('button', { name: "Search honeycrisp apples & pears at Shaw's" });
    await expect(target).toBeVisible();
    await expect(shaws).toBeVisible();
    await expect(f.getByTestId('grocery-store-target')).toHaveText('Target');
    await expect(f.getByTestId('grocery-store-shaws')).toHaveText("Shaw's");
    await page.evaluate(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
    });
    const opened = () => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
    await target.click();
    await page.getByRole('button', { name: 'Allow', exact: true }).click(); // apps.launch consent
    await expect.poll(opened).toEqual(['https://www.target.com/s?searchTerm=honeycrisp%20apples%20%26%20pears']);
    await shaws.click();
    await expect.poll(opened).toEqual([
      'https://www.target.com/s?searchTerm=honeycrisp%20apples%20%26%20pears',
      'https://www.shaws.com/shop/search-results.html?q=honeycrisp%20apples%20%26%20pears',
    ]);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`grocery rows with store pills meet WCAG 2.1 AA in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.emulateMedia({ colorScheme: theme });
      await openEatWell(page);
      const f = eatwell(page);
      await f.getByTestId('tab-list').click();
      await f.getByLabel('New grocery item').fill('2 lb honeycrisp apples & pears');
      await f.getByLabel('New grocery item').press('Enter');
      await f.getByLabel('New grocery item').fill('1 gallon milk');
      await f.getByLabel('New grocery item').press('Enter');
      await expect(f.getByTestId('grocery-store-target')).toHaveCount(2);
      await f.getByTestId('grocery-item').filter({ hasText: 'milk' }).click(); // checked rows keep their pills
      await expect(f.getByTestId('grocery-store-shaws').last()).toBeEnabled();
      await axe(page);
    });
  }

  test('same as yesterday re-logs an empty meal from yesterday', async ({ page, server }) => {
    const d = new Date(Date.now() - 864e5);
    const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    server.ops.records.set('eatwell_entries/yest00000000001', { id: 'yest00000000001', owner: 'user00000000001', deleted: false, version: 1, updated: new Date().toISOString(), date: yesterday, meal: 'breakfast', name: 'Oatmeal', servings: 1, serving_label: '1 cup', kcal: 166 } as never);
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('repeat-breakfast').click();
    await expect(f.getByTestId('kcal-left')).toHaveText('1,834');
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').length, { timeout: 15_000 }).toBe(2);
    await expect(f.getByTestId('repeat-breakfast')).toHaveCount(0);
  });

  test('imports a backup from the old EatWell app, once', async ({ page, server }) => {
    const backup = {
      version: 1,
      profile: { sex: 'female', birthYear: 1990, heightCm: 165, activity: 'light', targetWeightKg: 60, goal: 'lose', units: 'metric', macroSplit: { protein: 30, carbs: 40, fat: 30 } },
      logs: [{ id: 'l1', date: '2026-11-20', timestamp: 1, mealType: 'Lunch', servings: 1, food: { name: 'Chili', portion: '1 cup', nutrients: { calories: 300, protein: 20, carbs: 30, fat: 10 } } }],
      plan: [],
      weights: [{ id: 'w1', date: '2026-11-20', kg: 64.2, source: 'manual' }],
      customRecipes: [],
      water: { '2026-11-20': 1500 },
      symptoms: [{ id: 's1' }],
    };
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('tab-goals').click();
    const pickOnce = async () => {
      const chooser = page.waitForEvent('filechooser');
      await f.getByTestId('import-start').click();
      return chooser;
    };
    const chooserPromise = pickOnce();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click(); // files.read
    await (await chooserPromise).setFiles({ name: 'eatwell-backup-2026-11-28.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await expect(f.getByTestId('import-summary')).toContainText('1 diary entry, 1 weight, 1 day of water');
    await axe(page);
    await f.getByTestId('import-go').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('eatwell_weights')).toHaveLength(1);
    await expect.poll(() => server.ops.liveRecords('eatwell_settings')[0]).toMatchObject({ sex: 'female', units: 'metric', goal_kg: 60 });
    // The same file again adds nothing.
    const again = await pickOnce();
    await again.setFiles({ name: 'eatwell-backup-2026-11-28.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await expect(f.getByTestId('import-summary')).toContainText('already in EatWell');
  });

  test('gut-health mode: avoid list flags foods, gut check-ins save through ops', async ({ page, server }) => {
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('tab-goals').click();
    await f.getByLabel('Gut-health mode').check();
    await f.locator('input[data-trigger="dairy"]').check();
    await axe(page);
    await f.getByTestId('goals-save').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_settings')[0], { timeout: 15_000 }).toMatchObject({ gentle_mode: true, avoid: ['dairy'] });
    await f.getByTestId('tab-today').click();
    await f.getByRole('button', { name: 'Add food to Lunch' }).click();
    await f.getByLabel('Search foods').fill('mac cheese');
    await expect(f.getByTestId('avoid-chip').first()).toContainText('dairy');
    await f.getByTestId('food-result').first().click();
    await expect(f.getByTestId('avoid-note')).toContainText('Dairy');
    await f.getByRole('button', { name: 'Back' }).click();
    await f.getByRole('button', { name: 'Back' }).click();
    await f.getByRole('button', { name: /Log gut event/ }).click();
    await f.getByRole('button', { name: 'Overall right now (0 = great, 10 = worst) 3' }).click();
    await f.getByRole('button', { name: 'Type 4: Smooth' }).click();
    await axe(page);
    await f.getByTestId('symptom-save').click();
    await expect(f.getByTestId('tile-gut')).toContainText('3/10');
    await expect.poll(() => server.ops.liveRecords('eatwell_symptoms')[0], { timeout: 15_000 }).toMatchObject({ overall: 3, bristol: 4 });
    await f.getByTestId('tab-trends').click();
    await expect(f.getByRole('heading', { name: 'Possible triggers' })).toBeVisible();
    await axe(page);
  });

  test('packaged foods: barcode entry, online search, avoid check, save to My foods', async ({ page, server }) => {
    await openEatWell(page);
    const f = eatwell(page);
    // Dairy on the avoid list: the product's label ingredients must trigger it.
    await f.getByTestId('tab-goals').click();
    await f.getByLabel('Gut-health mode').check();
    await f.locator('input[data-trigger="dairy"]').check();
    await f.getByTestId('goals-save').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_settings').length, { timeout: 15_000 }).toBe(1);
    await f.getByTestId('tab-today').click();
    await f.getByRole('button', { name: 'Add food to Breakfast' }).click();
    await f.getByTestId('enter-barcode').click();
    await f.getByLabel('Numbers under the barcode').fill('0 81829-00115 65');
    await axe(page);
    await f.getByTestId('barcode-go').click();
    await expect(f.getByRole('heading', { name: 'Greek Yogurt, Strawberry' })).toBeVisible();
    await expect(f.getByLabel('Unit')).toHaveValue('p0');
    await expect(f.getByTestId('serving-totals')).toContainText('120 cal');
    await expect(f.getByTestId('avoid-note')).toContainText('Dairy');
    await f.getByTestId('off-save').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_foods').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('eatwell_foods')[0]).toMatchObject({ name: 'Greek Yogurt, Strawberry', serving_label: '1 container (150 g)', kcal: 120 });
    await f.getByTestId('serving-submit').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_entries')[0], { timeout: 15_000 }).toMatchObject({ food_ref: 'off:0818290011565', kcal: 120, meal: 'breakfast' });
    // Unknown barcode → create it as your own food.
    await f.getByRole('button', { name: 'Add food to Lunch' }).click();
    await f.getByTestId('enter-barcode').click();
    await f.getByLabel('Numbers under the barcode').fill('12345670');
    await f.getByTestId('barcode-go').click();
    await expect(f.getByRole('heading', { name: 'Create a food' })).toBeVisible();
    await f.getByRole('button', { name: 'Back' }).click();
    // Online search.
    await f.getByLabel('Search foods').fill('strawberry yogurt');
    await f.getByTestId('off-search').click();
    await expect(f.getByTestId('off-results')).toContainText('Greek Yogurt, Strawberry');
    await axe(page);
  });

  test('scan barcode asks the shell for a camera photo, and falls back to typing the number', async ({ page }) => {
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByRole('button', { name: 'Add food to Snacks' }).click();
    const chooser = page.waitForEvent('filechooser');
    await f.getByTestId('scan-barcode').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click(); // files.read
    const fc = await chooser;
    expect(await fc.element().getAttribute('capture')).toBe('environment');
    expect(await fc.element().getAttribute('accept')).toBe('image/*');
    // A photo with no readable barcode (and no BarcodeDetector in desktop Chromium) → manual entry.
    await fc.setFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
    await expect(f.getByRole('heading', { name: 'Enter barcode' })).toBeVisible();
    await expect(f.getByText("Couldn't read a barcode")).toBeVisible();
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

  // SA-2026-005 M5-10/M5-13, T-66/T-68: a link only fills the sheet; it says who filled it.
  test('prefilled sheet writes nothing until Add to diary', async ({ page, server }) => {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('superapp:link', { detail: 'superapp://eatwell/add?name=Toast+%26+jam&kcal=320&meal=snack' })));
    const f = eatwell(page);
    await expect(f.getByRole('heading', { name: 'Quick add calories' })).toBeVisible({ timeout: 10_000 });
    await expect(f.getByTestId('prefill-source')).toHaveText('Opened from a link. Check the values before adding.');
    await expect(f.getByRole('spinbutton', { name: 'Calories' })).toHaveValue('320');
    await expect(f.getByLabel('Description (optional)')).toHaveValue('Toast & jam');
    await expect(f.getByLabel('Meal')).toHaveValue('snack');
    await axe(page);
    await page.waitForTimeout(800);
    expect(server.ops.liveRecords('eatwell_entries')).toHaveLength(0);
    await f.getByRole('button', { name: 'Add to diary' }).click();
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('eatwell_entries')[0]).toMatchObject({ meal: 'snack', name: 'Toast & jam', kcal: 320 });
  });

  test('a bad prefill value leaves Calories empty', async ({ page, server }) => {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('superapp:link', { detail: 'superapp://eatwell/add?kcal=abc' })));
    const f = eatwell(page);
    await expect(f.getByRole('heading', { name: 'Quick add calories' })).toBeVisible({ timeout: 10_000 });
    await expect(f.getByRole('spinbutton', { name: 'Calories' })).toHaveValue('');
    await expect(f.getByRole('spinbutton', { name: 'Calories' })).toHaveAttribute('placeholder', 'Enter calories');
    expect(server.ops.liveRecords('eatwell_entries')).toHaveLength(0);
  });

  test('prefilled sheet focus: heading, Back, Meal, Calories, Description, Add to diary', async ({ page }) => {
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('superapp:link', { detail: 'superapp://eatwell/add?kcal=550' })));
    const f = eatwell(page);
    await expect(f.getByRole('heading', { name: 'Quick add calories' })).toBeVisible({ timeout: 10_000 });
    const heading = f.getByRole('heading', { name: 'Quick add calories' });
    await expect(heading).toBeVisible({ timeout: 10_000 });
    // Focus inside the frame starts on the heading (the headless page may not give the frame system focus).
    await expect.poll(() => heading.evaluate((el) => el === document.activeElement)).toBe(true);
    await heading.focus();
    // DOM order is Back, heading, Meal…: Back is one Shift+Tab away, then the fields in order.
    await page.keyboard.press('Shift+Tab');
    await expect(f.getByRole('button', { name: 'Back' })).toBeFocused();
    for (const target of [f.getByLabel('Meal'), f.getByRole('spinbutton', { name: 'Calories' }), f.getByLabel('Description (optional)'), f.getByRole('button', { name: 'Add to diary' })]) {
      await page.keyboard.press('Tab');
      await expect(target).toBeFocused();
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// EatWell v2 (SA-2026-019, EW-1..EW-10). The clock is pinned to Tue 2026-12-08 noon Eastern so "today", the
// 12-hour gut times and the clinician-export range are deterministic.
const TODAY = '2026-12-08';
const NOON = new Date('2026-12-08T12:00:00-05:00');

let seedN = 0;
function seed(server: MockServer, collection: string, payload: Record<string, unknown>): void {
  const recordId = `ew3${String(++seedN).padStart(12, '0')}`;
  server.ops.apply({ opId: `ew3-seed-${recordId}`, collection, recordId, op: 'create', payload });
}
const seedEnv = (server: MockServer, td: Record<string, unknown>): void => {
  seed(server, 'core_air_quality', { date: TODAY, us_aqi: 110, pollen_tree: 80, pressure_delta_24h: -8 });
  seed(server, 'core_training_day', { date: TODAY, ...td });
};

const noHScroll = (page: Page) => expect.poll(() => eatwell(page).locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

async function logGut(f: ReturnType<typeof eatwell>, o: { time: string; overall: number; symptom: 'bloating' | 'reflux'; ctx?: 'after_run'; med?: 'nsaid' }): Promise<void> {
  await f.locator('#gut-new').click();
  await f.locator('#gut-time').fill(o.time);
  await f.getByRole('button', { name: `Overall right now (0 = great, 10 = worst) ${o.overall}` }).click();
  await f.locator('#gut-more').click();
  for (let i = 0; i < 3; i++) await f.locator(`#sym-${o.symptom}-plus`).click();
  for (const chip of [o.ctx && `#gut-ctx-${o.ctx}`, o.med && `#gut-med-${o.med}`]) {
    if (!chip) continue;
    await f.locator(chip).click();
    await expect(f.locator(chip)).toHaveAttribute('aria-pressed', 'true');
  }
  await f.getByTestId('symptom-save').click();
}

test.describe('EatWell v2', () => {
  test.use({ timezoneId: 'America/New_York' });

  test.beforeEach(async ({ page, server }) => {
    expect(server.ops).toBeDefined();
    await page.clock.install({ time: NOON });
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('EW-1/2/3/9: timestamped gut timeline, auto-stamped env, 3-window insights and clinician export preview', async ({ page, server }) => {
    seed(server, 'eatwell_settings', { gentle_mode: true });
    seedEnv(server, { active_kcal: 620, run_minutes: 75, session_kind: 'cardio', recovery_state: 'elevated_protein', protein_g_per_kg: 1.9, sleep_q: 2, tomorrow_long_run_min: 90 });
    await signIn(page);
    await openEatWell(page);
    const f = eatwell(page);
    await expect(f.getByTestId('tile-gut')).toBeVisible();

    await f.locator('#gut-new').click();
    await expect(f.getByTestId('gut-env')).toContainText('Pollen High');
    await expect(f.getByTestId('gut-env')).toContainText('AQI 110');
    await f.locator('#gut-cancel').click();

    await logGut(f, { time: '08:15', overall: 4, symptom: 'bloating', ctx: 'after_run' });
    await expect(f.getByTestId('gut-event')).toHaveCount(1);
    await logGut(f, { time: '14:40', overall: 5, symptom: 'reflux', med: 'nsaid' });
    await expect(f.getByTestId('gut-event')).toHaveCount(2);
    await expect(f.getByTestId('gut-event').nth(0)).toContainText('8:15 AM');
    await expect(f.getByTestId('gut-event').nth(0)).toContainText('Bloating 3');
    await expect(f.getByTestId('gut-event').nth(1)).toContainText('2:40 PM');
    await expect(f.getByTestId('gut-event').nth(1)).toContainText('Reflux 3');

    const syms = () => server.ops.liveRecords('eatwell_symptoms').sort((a, b) => String(a.at).localeCompare(String(b.at)));
    await expect.poll(() => syms().length, { timeout: 15_000 }).toBe(2);
    expect(syms()[0]).toMatchObject({ date: TODAY, at: '2026-12-08T13:15:00.000Z', overall: 4, scores: { bloating: 3 }, context: { tags: ['after_run'], meds: [] }, env: { pollen_tree: 80, pressure_delta_24h: -8, aqi: 110 } });
    expect(syms()[1]).toMatchObject({ at: '2026-12-08T19:40:00.000Z', overall: 5, scores: { reflux: 3 }, context: { tags: [], meds: ['nsaid'] }, env: { pollen_tree: 80, pressure_delta_24h: -8 } });

    await f.getByTestId('tab-trends').click();
    for (const w of ['fast', 'mid', 'delayed'] as const) await expect(f.getByTestId(`insights-${w}`)).toBeVisible();
    await expect(f.getByTestId('insights-fast')).toContainText('Fast');
    await expect(f.getByTestId('insights-mid')).toContainText('Mid');
    await expect(f.getByTestId('insights-delayed')).toContainText('Delayed');
    await expect(f.getByTestId('gi-disclaimer')).toContainText('Not medical advice');
    await expect(f.getByTestId('open-meteo')).toHaveText('Air quality & pollen: Open-Meteo');

    await f.getByTestId('export-open').click();
    await expect(f.getByTestId('export-dialog')).toBeVisible();
    await expect(f.getByTestId('export-preview')).toContainText('Dec 8, 2026');
    await expect(f.getByTestId('export-preview')).toContainText('2 gut events');
    await expect(f.getByTestId('export-copy')).toBeEnabled();
    await expect(f.getByTestId('export-download')).toBeEnabled();
    await f.locator('#export-range-30').click();
    await expect(f.locator('#export-range-30')).toHaveAttribute('aria-checked', 'true');
    await expect(f.getByTestId('export-preview')).toContainText('2 gut events');
  });

  test('EW-4..EW-8: Stride fueling, spotlight nutrients, electrolytes, dinner out, 5-tier search and restock', async ({ page, server }) => {
    seed(server, 'eatwell_settings', { gentle_mode: true });
    seedEnv(server, { active_kcal: 540, run_minutes: 75, session_kind: 'strength', recovery_state: 'repair', protein_g_per_kg: 1.8, tomorrow_long_run_min: 90 });
    seed(server, 'core_agenda', { kind: 'event', title: "Dinner at Bella's", start: `${TODAY}T19:00`, end: `${TODAY}T21:00`, source_app: 'shell', status: 'open' });
    seed(server, 'eatwell_groceries', { name: 'Greek yogurt', unit: '', aisle: 'Dairy', checked: false, source: 'eatwell' });
    await signIn(page);
    await openEatWell(page);
    const f = eatwell(page);

    // EW-4: no standalone Exercise tile; Stride Fueling carries burn, protein nudge and tomorrow's long run.
    await expect(f.getByText('Exercise', { exact: true })).toHaveCount(0);
    const stride = f.getByTestId('card-stride-fueling');
    await expect(stride).toBeVisible();
    await expect(stride.locator('[data-line="burn"]')).toContainText('Active burn today: 540 kcal');
    await expect(stride.locator('[data-line="repair"]')).toContainText('1.8 g/kg');
    await expect(stride.locator('[data-line="tomorrow"]')).toContainText('Long run tomorrow (90 min)');

    // EW-8: the calm dinner-out banner is dismissible.
    const banner = f.getByTestId('banner-dinner-out');
    await expect(banner).toContainText('Dinner out tonight');
    await banner.getByRole('button', { name: 'Dismiss dinner out banner' }).click();
    await expect(banner).toHaveCount(0);

    // EW-5: spotlight nutrients, sodium sweat headroom, and the disclosure.
    const spot = f.getByTestId('card-spotlight');
    await expect(f.getByTestId('spot-added_sugar')).toContainText('Added Sugar');
    await expect(f.getByTestId('spot-sodium')).toContainText('sweat headroom (long run)');
    await expect(f.getByTestId('spot-fiber')).toContainText('Fiber');
    await expect(f.locator('#spot-more')).toBeHidden();
    await f.getByTestId('spot-toggle').click();
    await expect(f.locator('#spot-more')).toBeVisible();
    await expect(spot.getByTestId('spot-potassium')).toContainText('Potassium');
    await expect(spot.getByTestId('spot-sat_fat')).toContainText('Sat Fat');
    await expect(spot.getByTestId('spot-caffeine')).toContainText('Caffeine cutoff 2:00 PM');

    // EW-6: electrolyte picker; Lyte carries the polyol warning; one tap on Flash I.V. writes water AND the diary.
    await f.getByTestId('electrolyte-open').click();
    const lyte = f.getByTestId('electrolyte-option').filter({ hasText: 'BodyArmor Lyte' });
    await expect(lyte.getByTestId('polyol-badge')).toContainText('Erythritol / Polyol — FODMAP');
    await f.getByTestId('electrolyte-option').filter({ hasText: 'BodyArmor Flash I.V.' }).click();
    await expect(f.locator('#toast')).toContainText('BodyArmor Flash I.V. added');
    await expect.poll(() => server.ops.liveRecords('eatwell_water').length, { timeout: 15_000 }).toBe(1);
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('eatwell_water')[0]).toMatchObject({ ml: 591, sodium_mg: 530, potassium_mg: 640 });
    expect(server.ops.liveRecords('eatwell_entries')[0]).toMatchObject({ name: 'BodyArmor Flash I.V.', kcal: 70, sodium_mg: 530, potassium_mg: 640 });

    // EW-7: the shopping-list item ranks first, under the "In pantry / list" badge.
    await f.getByRole('button', { name: 'Add food to Breakfast' }).click();
    await f.getByLabel('Search foods').fill('Greek yogurt');
    await expect(f.getByTestId('tier-head').first()).toHaveAttribute('data-tier', '1');
    await expect(f.getByTestId('tier-head').first()).toContainText('In pantry / list');
    await expect(f.getByTestId('food-result').first()).toContainText('Greek yogurt');
    await f.getByTestId('food-result').first().click();
    await f.getByTestId('serving-submit').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').filter((e) => e.meal === 'breakfast').length, { timeout: 15_000 }).toBe(1);

    // EW-8: + Restock on the logged breakfast row puts it on the Shopping List.
    await f.locator('[data-meal="breakfast"]').getByTestId('restock').click();
    await expect(f.locator('#toast')).toContainText('Shopping List');
    await expect.poll(() => server.ops.liveRecords('eatwell_groceries').length, { timeout: 15_000 }).toBe(2);
    await f.getByTestId('tab-list').click();
    await expect(f.getByTestId('grocery-item')).toHaveCount(2);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`EW-10: EatWell v2 screens meet WCAG 2.1 AA at 360 px with no horizontal scroll (${theme})`, async ({ page, server }) => {
      seed(server, 'eatwell_settings', { gentle_mode: true });
      seedEnv(server, { active_kcal: 620, run_minutes: 75, session_kind: 'strength', recovery_state: 'repair', protein_g_per_kg: 1.8, sleep_q: 2, tomorrow_long_run_min: 90 });
      seed(server, 'core_agenda', { kind: 'event', title: "Dinner at Bella's", start: `${TODAY}T19:00`, end: `${TODAY}T21:00`, source_app: 'shell', status: 'open' });
      seed(server, 'eatwell_groceries', { name: 'Greek yogurt', unit: '', aisle: 'Dairy', checked: false, source: 'eatwell' });
      seed(server, 'eatwell_symptoms', { date: TODAY, at: '2026-12-08T13:15:00.000Z', overall: 4, scores: { bloating: 3 }, bristol: null, notes: '', context: { tags: ['after_run'], meds: [] } });
      await page.setViewportSize({ width: 360, height: 780 });
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      await signIn(page);
      await openEatWell(page);
      const f = eatwell(page);
      const check = async () => {
        await axe(page);
        await noHScroll(page);
      };

      // Today: Stride Fueling, Spotlight (expanded), Hydration, Gut timeline, Dinner out banner.
      await expect(f.getByTestId('card-stride-fueling')).toBeVisible();
      await expect(f.getByTestId('banner-dinner-out')).toBeVisible();
      await expect(f.getByTestId('gut-event')).toHaveCount(1);
      await f.getByTestId('spot-toggle').click();
      await expect(f.locator('#spot-more')).toBeVisible();
      await check();

      // Quick-Log gut sheet.
      await f.locator('#gut-new').click();
      await expect(f.getByTestId('gut-env')).toBeVisible();
      await check();
      await f.locator('#gut-cancel').click();

      // Electrolyte picker.
      await f.getByTestId('electrolyte-open').click();
      await expect(f.getByTestId('polyol-badge')).toBeVisible();
      await check();
      await f.getByRole('button', { name: 'Back' }).click();

      // Food search results with the tier badge.
      await f.getByRole('button', { name: 'Add food to Breakfast' }).click();
      await f.getByLabel('Search foods').fill('Greek yogurt');
      await expect(f.getByTestId('tier-head').first()).toContainText('In pantry / list');
      await check();
      await f.getByRole('button', { name: 'Back' }).click();

      // Trends: 3-window insights and the clinician export drawer.
      await f.getByTestId('tab-trends').click();
      await expect(f.getByTestId('insights-delayed')).toBeVisible();
      await check();
      await f.getByTestId('export-open').click();
      await expect(f.getByTestId('export-dialog')).toBeVisible();
      await check();
      await f.getByRole('button', { name: 'Back' }).click();

      // Goals (sweat profile + caffeine cutoff).
      await f.getByTestId('tab-goals').click();
      await expect(f.getByLabel('Sweat profile')).toBeVisible();
      await check();
    });
  }
});

// ---------------------------------------------------------------------------------------------------------------
// EatWell 1.1 (Nick 2026-12-12, SA-2026-019 addendum A, EW-11..EW-17). Same pinned clock as v2.
const YESTERDAY = '2026-12-07';
const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);
const captureOpens = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
  });

test.describe('EatWell 1.1', () => {
  test.use({ timezoneId: 'America/New_York' });

  test.beforeEach(async ({ page, server }) => {
    expect(server.ops).toBeDefined();
    await page.clock.install({ time: NOON });
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('EW-12: a Today meal-slot link opens searchable logging, recent first, then the list; UPC lookup; nothing written until Add', async ({ page, server }) => {
    seed(server, 'eatwell_entries', { date: YESTERDAY, meal: 'lunch', name: 'Greek yogurt', servings: 1, serving_label: '170 g container', kcal: 100, logged_at: `${YESTERDAY}T17:00:00.000Z` });
    seed(server, 'eatwell_groceries', { name: 'Greek olives', unit: '', aisle: 'Pantry', checked: false, source: 'manual' });
    seed(server, 'eatwell_groceries', { name: 'Greek yogurt', unit: '', aisle: 'Dairy & eggs', checked: false, source: 'manual' });
    await signIn(page);
    // The link Supra's Today sends for a meal slot (Today.svelte mealLink): only the meal.
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('superapp:link', { detail: 'superapp://eatwell/add?meal=lunch' })));
    const f = eatwell(page);
    await expect(f.getByRole('heading', { name: 'Add to Lunch' })).toBeVisible({ timeout: 10_000 });
    await expect(f.getByTestId('add-source')).toContainText('Nothing is logged until you add it.');
    await expect(f.getByLabel('Search foods')).toBeVisible();
    await f.getByLabel('Search foods').fill('greek');
    // Recently logged first (a food on both lists shows once, as recent), then the shopping list, then the rest.
    const heads = f.getByTestId('tier-head');
    await expect(heads.nth(0)).toHaveAttribute('data-tier', '2');
    await expect(heads.nth(1)).toHaveAttribute('data-tier', '1');
    await expect(f.getByTestId('food-result').first()).toContainText('Greek yogurt');
    await expect(f.getByTestId('food-result').nth(1)).toContainText('Greek olives');
    await axe(page);
    // The existing UPC lookup works from the same box.
    await f.getByLabel('Search foods').fill('0818290011565');
    await f.getByTestId('upc-lookup').click();
    await expect(f.getByRole('heading', { name: 'Greek Yogurt, Strawberry' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(server.ops.liveRecords('eatwell_entries')).toHaveLength(1);
    await f.getByTestId('serving-submit').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_entries').length, { timeout: 15_000 }).toBe(2);
    expect(server.ops.liveRecords('eatwell_entries').find((e) => e.date === TODAY)).toMatchObject({ meal: 'lunch', food_ref: 'off:0818290011565', kcal: 120 });
    // Back on Today at the lunch card.
    await expect(f.getByRole('button', { name: 'Add food to Lunch' })).toBeFocused();
  });

  test('EW-11/EW-13: 12 oz water; household portions with oz second; back to the meal section after adding', async ({ page, server }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await signIn(page);
    await openEatWell(page);
    const f = eatwell(page);
    // EW-11: one tap is 12 oz.
    await expect(f.getByTestId('water-add')).toHaveText('+12 oz Water');
    await f.getByTestId('water-add').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_water')[0], { timeout: 15_000 }).toMatchObject({ ml: 355 });
    await expect(f.getByTestId('water-total')).toContainText('12 fl oz');

    // EW-13 scroll: open Dinner from far down the page.
    const main = f.locator('#main');
    await f.getByRole('button', { name: 'Add food to Dinner' }).scrollIntoViewIfNeeded();
    const before = await main.evaluate((el) => el.scrollTop);
    expect(before).toBeGreaterThan(0);
    await f.getByRole('button', { name: 'Add food to Dinner' }).click();
    // EW-13 portions: a piece of chicken first, its weight second.
    await f.getByLabel('Search foods').fill('chicken broilers fryers breast meat only cooked roasted');
    await f.getByTestId('food-result').first().click();
    await expect(f.getByLabel('Unit')).toHaveValue('p0');
    await expect(f.getByLabel('Unit').locator('option').first()).toHaveText('× 1 sm piece (1 oz)');
    await f.getByLabel('Amount').fill('2');
    await axe(page);
    await f.getByTestId('serving-submit').click();
    await expect.poll(() => server.ops.liveRecords('eatwell_entries')[0], { timeout: 15_000 }).toMatchObject({ meal: 'dinner', servings: 2, serving_label: '1 sm piece (1 oz)', food_ref: expect.stringMatching(/^u:/) });
    await expect(f.locator('[data-meal="dinner"]').getByTestId('entry-amount')).toHaveText('2 sm pieces (2 oz)');
    // Not snapped to the top: the dinner card is in view and its Add button has focus.
    expect(await main.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await expect(f.locator('[data-meal="dinner"]')).toBeInViewport();
    await expect(f.getByRole('button', { name: 'Add food to Dinner' })).toBeFocused();
    // Editing reopens it on the same portion.
    await f.locator('[data-meal="dinner"]').getByTestId('entry').click();
    await expect(f.getByLabel('Unit')).toHaveValue('p0');
    await expect(f.getByLabel('Amount')).toHaveValue('2');
  });

  test('EW-14: grocery store links use the UPC; a typed barcode adds the product with its UPC', async ({ page, server }) => {
    seed(server, 'eatwell_groceries', { name: 'Greek Yogurt, Strawberry', unit: '', aisle: 'Dairy & eggs', checked: false, source: 'manual;upc:818290011565' });
    await signIn(page);
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('tab-list').click();
    await expect(f.getByTestId('grocery-meta')).toHaveText('UPC 818290011565');
    await captureOpens(page);
    await f.getByRole('button', { name: 'Find Greek Yogurt, Strawberry (UPC 818290011565) at Target' }).click();
    await page.getByRole('button', { name: 'Allow', exact: true }).click(); // apps.launch consent
    await expect.poll(() => opened(page)).toEqual(['https://www.target.com/s?searchTerm=818290011565']);
    await f.getByRole('button', { name: "Find Greek Yogurt, Strawberry (UPC 818290011565) at Shaw's" }).click();
    await expect.poll(() => opened(page)).toEqual(['https://www.target.com/s?searchTerm=818290011565', 'https://www.shaws.com/shop/search-results.html?q=818290011565']);
    // Typing the numbers under a barcode looks the product up and keeps its UPC (an open row with that name gets it).
    await f.getByLabel('New grocery item').fill('0 81829-00115 65');
    await f.getByLabel('New grocery item').press('Enter');
    await expect.poll(() => server.ops.liveRecords('eatwell_groceries').length, { timeout: 15_000 }).toBe(1);
    await axe(page);
  });

  test('EW-15: plan an event with product search, then add it to the shopping list', async ({ page, server }) => {
    await signIn(page);
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('tab-list').click();
    await f.getByTestId('event-open').click();
    await expect(f.getByRole('heading', { name: 'Plan an event' })).toBeVisible();
    await f.getByTestId('event-submit').click();
    await expect(f.getByTestId('product-error')).toHaveText('Give the event a name.');
    await f.getByLabel('Event name').fill('Cookout');
    await f.getByLabel('Date').fill('2026-12-20');
    await f.getByLabel('Headcount').fill('12');
    await f.getByLabel('Search products by name or UPC').fill('strawberry yogurt');
    await f.getByTestId('product-online').click();
    await expect(f.getByTestId('product-online-results')).toContainText('UPC 818290011565');
    await f.getByTestId('product-online-results').getByTestId('product-result').first().click();
    await f.getByLabel('How many Greek Yogurt, Strawberry').fill('12');
    await f.getByLabel('Search products by name or UPC').fill('paper plates');
    await f.getByTestId('product-typed').click();
    await expect(f.getByTestId('event-item')).toHaveCount(2);
    await axe(page);
    await f.getByTestId('event-submit').click();
    await expect(f.locator('#toast')).toContainText('Added 2 items for Cookout');
    await expect(f.getByTestId('grocery-item')).toHaveCount(2);
    await expect.poll(() => server.ops.liveRecords('eatwell_groceries').length, { timeout: 15_000 }).toBe(2);
    const rows = server.ops.liveRecords('eatwell_groceries');
    expect(rows.find((g) => g.name === 'Greek Yogurt, Strawberry')).toMatchObject({ qty: 12, source: 'ev:Cookout;upc:818290011565', checked: false });
    expect(rows.find((g) => g.name === 'paper plates')).toMatchObject({ qty: 1, source: 'ev:Cookout' });
    await expect(f.getByTestId('grocery-meta').first()).toContainText('For Cookout');
  });

  test('EW-16: Goals and Plan point to Recipe Book instead of a Recipes page', async ({ page }) => {
    await signIn(page);
    await openEatWell(page);
    const f = eatwell(page);
    await f.getByTestId('tab-goals').click();
    await expect(f.getByRole('button', { name: 'Recipes', exact: true })).toHaveCount(0);
    await expect(f.getByTestId('open-recipe-book')).toHaveText('Recipe Book');
    await f.getByTestId('open-recipe-book').click();
    await expect(page.locator('iframe[data-app-id="recipes"]')).toBeVisible({ timeout: 10_000 });
  });

  test('EW-16: unsent EatWell recipes go to Recipe Book once on launch (and on demand); EatWell keeps them', async ({ page, server }) => {
    const notes = 'Simmer slowly. '.repeat(200); // 3,000 characters: sent in full
    seed(server, 'eatwell_recipes', { name: 'Chili', yield_servings: 6, ingredients: [{ qty: 2, unit: 'can', name: 'kidney beans' }, { qty: 1, unit: 'lb', name: 'ground beef' }], notes, kcal: 410, fiber_g: 9, sodium_mg: 700 });
    await signIn(page);
    await openEatWell(page);
    const f = eatwell(page);
    await expect(f.locator('#toast')).toContainText('Sent 1 recipe to Recipe Book', { timeout: 15_000 });
    await f.getByTestId('tab-goals').click();
    await expect(f.getByTestId('recipes-send')).toBeEnabled();
    await expect(f.getByTestId('recipes-send')).toHaveText('Send recipes to Recipe Book');
    // Recipe Book receives it over the durable bus.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByTestId('tile-recipes').click();
    await expect(page.frameLocator('iframe[data-app-id="recipes"]').getByText('Chili').first()).toBeVisible({ timeout: 15_000 });
    // EatWell's own row is untouched.
    expect(server.ops.liveRecords('eatwell_recipes')).toHaveLength(1);
    expect(server.ops.liveRecords('eatwell_recipes')[0]).toMatchObject({ name: 'Chili', notes, kcal: 410 });
    // Coming back to EatWell sends nothing new (already sent in this version); one event only.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByTestId('tile-eatwell').click();
    await eatwell(page).getByTestId('tab-today').click();
    await expect(eatwell(page).getByTestId('kcal-left')).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(1_000);
    expect(server.ops.liveRecords('core_events').filter((e) => e.topic === 'eatwell.recipes.export')).toHaveLength(1);
  });
});
