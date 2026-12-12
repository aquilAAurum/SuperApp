import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { API_VERSION } from '@superapp/contracts';
import { expect, SERVER, signIn, test } from './fixtures.ts';

// Test checklist subapp (SA-2026-013) inside the real shell, against the mocked server: run items,
// persist through ops and a restart, filter, and hand the report over by share and by file upload.
const uat = (page: Page) => page.frameLocator('iframe[data-app-id="uat"]');

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).include('iframe[data-app-id="uat"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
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

async function openUat(page: Page): Promise<void> {
  // CA-8: uat is deprecated from Today's launcher; it opens from Settings → Diagnostics like hello.
  await expect(page.getByTestId('tile-uat')).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Diagnostics' }).click();
  await page.getByTestId('tile-uat').click();
  await expect(uat(page).getByRole('heading', { level: 1, name: 'Test checklist' })).toBeVisible({ timeout: 10_000 });
}

async function openItem(page: Page, checklist: string, id: string): Promise<void> {
  const f = uat(page);
  await f.getByTestId(`open-${checklist}`).click();
  await f.getByTestId(`item-${id}`).click();
  await expect(f.getByRole('heading', { level: 1 })).toContainText(`${id} ·`);
}

test.describe('Test checklist subapp', () => {
  test.beforeEach(async ({ page }) => {
    // Web Share stand-in: records what the shell hands the share sheet.
    await page.addInitScript(() => {
      const w = window as unknown as { __shared: unknown[] };
      w.__shared = [];
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: unknown) => void w.__shared.push(data) });
    });
  });

  test('records an item (result, numbers, screenshot, note), syncs it, keeps it after a restart, and filters', async ({ page, server }) => {
    await signIn(page);
    await openUat(page);
    const f = uat(page);
    await expect(f.getByTestId('open-p2-1')).toContainText('0 of 51 done');
    await expect(f.getByTestId('open-p2-2')).toContainText('P2-2 Pixel checks');
    await axe(page);

    await f.getByTestId('open-p2-1').click();
    await expect(f.getByRole('heading', { level: 1, name: 'P2-1 Pixel checks' })).toBeVisible();
    await expect(f.getByText("Supra can't take screenshots.").first()).toBeVisible();
    await axe(page);
    await f.getByLabel('Build under test').fill('P2-1 S1 debug APK, run 1, 58f849b');
    await f.getByLabel('Build under test').press('Tab');
    await f.getByTestId('item-N-1').click();

    // One item per screen: preconditions, numbered steps, expected, record, screenshots, result, note.
    await expect(f.getByRole('heading', { level: 1 })).toHaveText('N-1 · Cold start');
    await expect(f.locator('ol.steps > li')).toHaveCount(5);
    await expect(f.getByText('Taken: P2-1_N-1.png')).toBeVisible();
    for (const [i, v] of ['412', '398', '405'].entries()) await f.getByLabel(`Ready at (Y), run ${i + 1} (ms)`).fill(v);
    await f.getByLabel('Taken: P2-1_N-1.png').check();
    await f.getByLabel('Label for P2-1_N-1.png').fill('run 3');
    await f.getByLabel('PASS').check();
    await f.getByLabel('Note').fill('Felt instant');
    await f.getByLabel('Note').blur();
    await axe(page);

    await expect
      .poll(() => server.ops.liveRecords('uat_results').find((r) => r.item === 'N-1'), { timeout: 15_000 })
      .toMatchObject({ checklist: 'p2-1', result: 'pass', values: { ready: [412, 398, 405] }, note: 'Felt instant', shots: { main: { taken: true, label: 'run 3' } } });
    expect(server.ops.liveRecords('uat_results').filter((r) => r.item === 'N-1')).toHaveLength(1); // one row per item
    await expect.poll(() => server.ops.liveRecords('uat_runs')[0]?.build).toBe('P2-1 S1 debug APK, run 1, 58f849b');
    expect(server.ops.liveRecords('uat_runs')).toHaveLength(1);

    // Next item: FAIL with a note; then Back returns focus to that item's row.
    await f.getByRole('button', { name: 'Next' }).click();
    await expect(f.getByRole('heading', { level: 1 })).toHaveText('N-2 · Snapshot first paint');
    await f.getByLabel('FAIL').check();
    await f.getByRole('button', { name: 'Back to list' }).click();
    const row = f.getByTestId('item-N-2');
    await expect(row).toContainText('FAIL');
    await expect.poll(() => row.evaluate((el) => el === document.activeElement)).toBe(true);
    await expect(f.getByTestId('progress')).toHaveText('2 of 51 done · 1 failed · 0 blocked');

    await f.getByRole('button', { name: 'Failed or blocked', exact: true }).click();
    await expect(f.getByTestId('items').getByRole('button')).toHaveCount(1);
    await f.getByRole('button', { name: 'Not done', exact: true }).click();
    await expect(f.getByTestId('items').getByRole('button')).toHaveCount(49);
    await expect(f.getByRole('button', { name: 'Not done', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => server.ops.liveRecords('uat_results').find((r) => r.item === 'N-2')?.result, { timeout: 15_000 }).toBe('fail');

    // Restart: the shell reloads, signs in again, and the run is still there.
    await page.reload();
    await page.getByLabel('Server URL').fill(SERVER);
    await page.getByLabel('Email').fill('nick@example.test');
    await page.getByLabel('Password').fill('correct-horse');
    await page.getByRole('button', { name: /sign in/i }).click();
    await openUat(page);
    await expect(f.getByTestId('open-p2-1')).toContainText('2 of 51 done · 1 failed · 0 blocked');
    await openItemAfterRestart(page);
  });

  test('report: shares concise text and saves a .md file to the server', async ({ page, server }) => {
    await signIn(page);
    await openUat(page);
    await openItem(page, 'p2-1', 'F-2');
    const f = uat(page);
    await f.getByLabel('Taken: P2-1_F-2.png').check();
    await f.getByLabel('FAIL').check();
    await f.getByLabel('Note').fill('No toast');
    await f.getByLabel('Note').blur();
    await expect.poll(() => server.ops.liveRecords('uat_results').find((r) => r.item === 'F-2')?.note, { timeout: 15_000 }).toBe('No toast');
    await f.getByRole('button', { name: 'Back to list' }).click();
    await f.getByTestId('open-report').click();
    await expect(f.getByRole('heading', { level: 1, name: 'Report: P2-1' })).toBeVisible();
    const preview = f.getByTestId('report-preview');
    await expect(preview).toContainText('# UAT report: P2-1 Pixel checks');
    await expect(preview).toContainText(`| Bridge API | ${API_VERSION} |`);
    await expect(preview).toContainText('- **F-2 · 26 MiB refused with a clear error** · High · **FAIL**');
    await expect(preview).toContainText('- P2-1\\_F-2.png'); // Markdown-escaped file name: renders as P2-1_F-2.png
    await axe(page);

    await f.getByTestId('share').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
    const shared = (await page.evaluate(() => (window as unknown as { __shared: Record<string, unknown>[] }).__shared[0]))!;
    expect(shared.title).toBe('UAT report: P2-1 Pixel checks');
    expect(String(shared.text).length).toBeLessThanOrEqual(4000);
    expect(String(shared.text)).toContain('## Failures and blocked (1)');
    await expect(f.getByText('Shared.')).toBeVisible();

    await f.getByTestId('save').click();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click(); // files.write consent
    await expect(f.getByText(/Saved to your server as UAT_P2-1_\d{4}-\d{2}-\d{2}\.md\./)).toBeVisible({ timeout: 15_000 });
    const rec = [...server.fileRecords.values()][0]!;
    expect(rec).toMatchObject({ mime: 'text/markdown', sourceApp: 'uat' });
    expect(String(rec.name)).toMatch(/^UAT_P2-1_\d{4}-\d{2}-\d{2}\.md$/);
    const body = server.files.get(`core_files/${rec.id}/${rec.file}`)!.toString('utf8');
    expect(body).toContain('| F-2 | 26 MiB refused with a clear error | High | FAIL |');
  });

  test('keyboard order on an item: Back, heading, screenshot tick and label, results, note, Previous, Next', async ({ page, server }) => {
    await signIn(page);
    await openUat(page);
    await openItem(page, 'p2-1', 'F-2');
    const f = uat(page);
    const heading = f.getByRole('heading', { level: 1 });
    await expect.poll(() => heading.evaluate((el) => el === document.activeElement)).toBe(true);
    await heading.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(f.getByRole('button', { name: 'Back to list' })).toBeFocused();
    await page.keyboard.press('Tab'); // heading (tabindex -1 is skipped by Tab, so the next stop is the first control)
    for (const target of [f.getByLabel('Taken: P2-1_F-2.png'), f.getByLabel('Label for P2-1_F-2.png'), f.getByLabel('PASS'), f.getByLabel('Note'), f.getByRole('button', { name: 'Previous' }), f.getByRole('button', { name: 'Next' })]) {
      await expect(target).toBeFocused();
      await page.keyboard.press('Tab');
    }
    // Moving through an item writes nothing.
    expect(server.ops.liveRecords('uat_results')).toEqual([]);
    expect(server.ops.liveRecords('uat_runs')).toEqual([]);
  });

  // P2-2 D08 (Jane, UAT audit): D03 §C.2 focus order on the Checklist, Item (with numbers) and Report screens.
  test('keyboard order: Checklist, an item with numbers, and Report (D03 §C.2)', async ({ page, server }) => {
    await signIn(page);
    await openUat(page);
    const f = uat(page);
    const focused = (l: ReturnType<typeof f.getByRole>) => expect.poll(() => l.evaluate((el) => el === document.activeElement)).toBe(true);
    await f.getByTestId('open-p2-1').click();
    const heading = f.getByRole('heading', { level: 1, name: 'P2-1 Pixel checks' });
    await focused(heading);
    await page.keyboard.press('Shift+Tab');
    await expect(f.getByRole('button', { name: 'Back to checklists' })).toBeFocused();
    await page.keyboard.press('Tab');
    const firstItem = f.getByTestId('items').getByRole('button').first();
    for (const target of [f.getByLabel('Build under test'), f.getByTestId('open-report'), f.getByRole('button', { name: 'All', exact: true }), f.getByRole('button', { name: 'Not done', exact: true }), f.getByRole('button', { name: 'Failed or blocked', exact: true }), firstItem]) {
      await expect(target).toBeFocused();
      await page.keyboard.press('Tab');
    }

    // N-1 records two measurements of three runs each: every run field comes first, in order, before
    // the screenshot tick (D03 §C.2 row 3).
    await f.getByTestId('item-N-1').click();
    await focused(f.getByRole('heading', { level: 1 }));
    await page.keyboard.press('Shift+Tab');
    await expect(f.getByRole('button', { name: 'Back to list' })).toBeFocused();
    await page.keyboard.press('Tab');
    const runs = ['Ready at (Y)', 'adb TotalTime (optional)'].flatMap((m) => [1, 2, 3].map((i) => f.getByLabel(`${m}, run ${i} (ms)`)));
    const itemOrder = [...runs, f.getByLabel('Taken: P2-1_N-1.png'), f.getByLabel('Label for P2-1_N-1.png'), f.getByLabel('PASS'), f.getByLabel('Note')];
    for (const target of itemOrder) {
      await expect(target).toBeFocused();
      await page.keyboard.press('Tab');
    }
    await expect(f.getByRole('button', { name: 'Previous' })).toBeFocused();
    for (let i = 0; i < itemOrder.length + 1; i++) await page.keyboard.press('Shift+Tab'); // back through every stop to Back
    await expect(f.getByRole('button', { name: 'Back to list' })).toBeFocused();
    await page.keyboard.press('Enter');
    await focused(f.getByTestId('item-N-1')); // Back returns focus to the item's row

    // Report: Back → heading → Share as text → Save .md to my server → the preview.
    await f.getByTestId('open-report').click();
    await focused(f.getByRole('heading', { level: 1, name: 'Report: P2-1' }));
    await page.keyboard.press('Shift+Tab');
    await expect(f.getByRole('button', { name: 'Back to list' })).toBeFocused();
    await page.keyboard.press('Tab');
    for (const target of [f.getByTestId('share'), f.getByTestId('save'), f.getByTestId('report-preview')]) {
      await expect(target).toBeFocused();
      await page.keyboard.press('Tab');
    }
    await f.getByRole('button', { name: 'Back to list' }).click();
    await focused(f.getByTestId('open-report'));
    expect(server.ops.liveRecords('uat_results')).toEqual([]); // moving around writes nothing
  });

  // P2-2 D08 (Jane, UAT audit) U-1: WCAG 3.3.1, an entry that is not a number is named in text and
  // never replaces the saved value.
  test('a measurement that is not a number is explained and not saved', async ({ page, server }) => {
    await signIn(page);
    await openUat(page);
    await openItem(page, 'p2-1', 'N-1');
    const f = uat(page);
    const run1 = f.getByLabel('Ready at (Y), run 1 (ms)');
    await run1.fill('412');
    await run1.press('Tab');
    await expect.poll(() => server.ops.liveRecords('uat_results').find((r) => r.item === 'N-1')?.values, { timeout: 15_000 }).toEqual({ ready: [412, null, null] });
    await run1.fill('41O');
    await run1.press('Tab');
    await expect(run1).toHaveAttribute('aria-invalid', 'true');
    await expect(run1).toHaveAccessibleDescription('Numbers only, e.g. 412 or 1.5. Not saved.');
    await expect(f.locator('#m-ready-0-err')).toBeVisible();
    await axe(page);
    await f.getByLabel('Note').fill('typo check');
    await f.getByLabel('Note').blur();
    await expect.poll(() => server.ops.liveRecords('uat_results').find((r) => r.item === 'N-1')?.note, { timeout: 15_000 }).toBe('typo check');
    expect(server.ops.liveRecords('uat_results').find((r) => r.item === 'N-1')?.values).toEqual({ ready: [412, null, null] });
    await run1.fill('41.5');
    await run1.press('Tab');
    await expect(run1).toHaveAttribute('aria-invalid', 'false');
    await expect(f.locator('#m-ready-0-err')).toBeHidden();
    await expect.poll(() => server.ops.liveRecords('uat_results').find((r) => r.item === 'N-1')?.values, { timeout: 15_000 }).toEqual({ ready: [41.5, null, null] });
  });

  // P2-2 D08 (Jane, UAT audit): D03 §D asks for AA in both themes; the Pixel 7 profile renders light.
  for (const theme of ['dark', 'veridian'] as const) {
  test(`every screen meets WCAG 2.1 AA in the ${theme} theme`, async ({ page, server }) => {
    void server;
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await signIn(page);
    await openUat(page);
    const f = uat(page);
    await expect(f.locator('html')).toHaveAttribute('data-theme', 'dark');
    await paint(page, 'iframe[data-app-id="uat"]', theme);
    await axe(page);
    await f.getByTestId('open-p2-1').click();
    await expect(f.getByRole('heading', { level: 1, name: 'P2-1 Pixel checks' })).toBeVisible();
    await axe(page);
    await f.getByTestId('item-N-1').click();
    await f.getByLabel('FAIL').check();
    await f.getByLabel('Ready at (Y), run 1 (ms)').fill('x');
    await f.getByLabel('Ready at (Y), run 1 (ms)').press('Tab');
    await expect(f.locator('#m-ready-0-err')).toBeVisible();
    await axe(page);
    await f.getByRole('button', { name: 'Back to list' }).click();
    await f.getByTestId('open-report').click();
    await expect(f.getByRole('heading', { level: 1, name: 'Report: P2-1' })).toBeVisible();
    await axe(page);
  });
  }
});

async function openItemAfterRestart(page: Page): Promise<void> {
  const f = uat(page);
  await f.getByTestId('open-p2-1').click();
  await expect(f.getByLabel('Build under test')).toHaveValue('P2-1 S1 debug APK, run 1, 58f849b');
  await f.getByTestId('item-N-1').click();
  await expect(f.getByLabel('Ready at (Y), run 2 (ms)')).toHaveValue('398');
  await expect(f.getByLabel('PASS')).toBeChecked();
  await expect(f.getByLabel('Taken: P2-1_N-1.png')).toBeChecked();
  await expect(f.getByLabel('Note')).toHaveValue('Felt instant');
}
