import AxeBuilder from '@axe-core/playwright';
import { expect, SERVER, signIn, test, type MockServer } from './fixtures.ts';

// SA-2026-009 P2-3 S2b (D03 §C.5-§C.7): editable family labels (P23-U7), calendar Show/Hide (P23-U8)
// and the Settings hub with sub-screens (P23-U9).
const DAY = '2026-11-28';
const rid = (n: number) => `setng${String(n).padStart(10, '0')}`;

function seed(server: MockServer) {
  server.ops.apply({ opId: 'seed-op-1-xxxx', collection: 'core_agenda', recordId: rid(1), op: 'create', payload: { kind: 'event', title: 'Coffee catch-up', start: `${DAY}T15:00`, end: `${DAY}T15:30`, source_app: 'shell', status: 'open', category: 'partner' } });
  server.ops.apply({ opId: 'seed-op-2-xxxx', collection: 'core_agenda', recordId: rid(2), op: 'create', payload: { kind: 'event', title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30`, source_app: 'shell', status: 'open' } });
}

const scan = async (page: import('@playwright/test').Page) =>
  (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);

test.describe('Settings hub, labels and calendars (P2-3 S2b)', () => {
  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
    seed(server);
    await signIn(page);
    await expect(page.getByTestId('timeline')).toContainText('Coffee catch-up');
  });

  test('P23-U7: a renamed family label shows on Today, Week, Quick add and Calendars, also after a reload', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-calendars').click();
    const names = page.getByTestId('settings-names');
    await names.getByLabel('Partner', { exact: true }).fill('  Sam   Jones  ');
    await names.getByLabel('Partner', { exact: true }).press('Tab');
    await expect(page.getByText('Names saved.')).toBeVisible();
    await expect(names.locator('#name-partner')).toHaveValue('Sam Jones'); // trimmed, whitespace collapsed

    // A name another category already uses (even a default) is refused and the old value kept.
    await names.locator('#name-kid1').fill('sam jones');
    await names.locator('#name-kid1').press('Tab');
    await expect(names.locator('#name-kid1-msg')).toHaveText('Already used by Partner.');
    await expect(names.locator('#name-kid1')).toHaveValue('Kid 1');
    await names.locator('#name-kid2').fill('fyi');
    await names.locator('#name-kid2').press('Tab');
    await expect(names.locator('#name-kid2-msg')).toHaveText('Already used by FYI.');

    for (const phase of ['live', 'reload'] as const) {
      if (phase === 'reload') {
        await page.reload();
        // Web builds keep the session in memory only: sign in again; the names persisted on the phone.
        await page.getByLabel('Server URL').fill(SERVER);
        await page.getByLabel('Email').fill('nick@example.test');
        await page.getByLabel('Password').fill('correct-horse');
        await page.getByRole('button', { name: /sign in/i }).click();
        await expect(page.getByTestId('timeline')).toContainText('Coffee catch-up');
      }
      await page.getByRole('button', { name: 'Today', exact: true }).click();
      await expect(page.getByTestId(`agenda-${rid(1)}`)).toContainText('15:00–15:30 · Sam Jones');
      await page.getByTestId('add-button').click();
      await expect(page.getByTestId('quick-add').getByLabel('Sam Jones')).toBeVisible();
      await expect(page.getByTestId('quick-add').getByLabel('Partner', { exact: true })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Week', exact: true }).click();
      await expect(page.getByTestId('week-items').filter({ hasText: 'Coffee catch-up' })).toContainText('Sam Jones');
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByTestId('settings-nav-calendars').click();
      await expect(page.locator('#name-partner')).toHaveValue('Sam Jones');
      await page.getByRole('button', { name: 'Back to Settings' }).click();
    }

    await page.getByTestId('settings-nav-calendars').click();
    await page.getByTestId('names-reset').click();
    await expect(page.locator('#name-partner')).toHaveValue('Partner');
  });

  // Phone calendars exist only in the Android app, so the browser build has no switches to flip. The
  // one-tap Show/Hide (category kept in `previous`, restored on Show, Hide from the EventSheet, focus
  // and announcement) is covered against a fake device calendar in src/calendar/service.test.ts.
  test('P23-U8: on the web the Calendars screen has no switches, still has the Names, and passes axe', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByTestId('settings-nav-calendars')).toContainText('Not available here');
    await page.getByTestId('settings-nav-calendars').click();
    await expect(page.getByTestId('calendars-unavailable')).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(0);
    await expect(page.getByTestId('settings-names').getByRole('textbox')).toHaveCount(5);
    expect(await scan(page)).toEqual([]);
  });

  test('P23-U9: hub rows carry a one-line summary; sub-screens open with focus on the heading and Back restores the row', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    for (const nav of ['calendars', 'digest', 'notifications', 'server']) {
      const row = page.locator(`[data-nav="${nav}"]`);
      await expect(row.locator('.nv')).toHaveCount(1);
      await expect(row.locator('.nv')).not.toHaveText('');
      expect(await row.locator('.nv').evaluate((e) => getComputedStyle(e).whiteSpace)).toBe('nowrap'); // one line
    }
    await expect(page.getByTestId('settings-nav-notifications')).toContainText('Quiet 22:00');
    await expect(page.getByTestId('settings-nav-server')).toContainText('127.0.0.1:8090');

    for (const [nav, title] of [['calendars', 'Calendars & Labels'], ['digest', 'Local news & Digest'], ['notifications', 'Notifications'], ['server', 'Server & Account']] as const) {
      await page.locator(`[data-nav="${nav}"]`).click();
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeFocused();
      await page.getByRole('button', { name: 'Back to Settings' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
      await expect(page.locator(`[data-nav="${nav}"]`)).toBeFocused();
    }
    // One level only: Back from a sub-screen goes to the hub, then the hub's Back goes to the launcher.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await expect(page.getByTestId('tile-contacts')).toBeVisible();
  });

  test('P23-U9: the hub and every sub-screen meet WCAG 2.1 AA in the light and dark themes', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const theme of ['light', 'dark']) {
      await page.getByLabel('Theme').selectOption(theme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await scan(page), `hub ${theme}`).toEqual([]);
      for (const nav of ['calendars', 'digest', 'notifications', 'server']) {
        await page.locator(`[data-nav="${nav}"]`).click();
        await expect(page.getByRole('button', { name: 'Back to Settings' })).toBeVisible();
        expect(await scan(page), `${nav} ${theme}`).toEqual([]);
        await page.getByRole('button', { name: 'Back to Settings' }).click();
      }
    }
  });
});
