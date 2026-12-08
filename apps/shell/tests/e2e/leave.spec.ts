import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Sprint P2-4 S1/S2 "Leave on time" (ADR-020, D03 §A, D09 P24-L2, P24-L3, P24-L6). Fictional data only.
// The browser build has no phone calendar, so the Event sheet is opened from Supra events (and from an
// agenda row that looks like a phone-calendar one, source_app "calendar", to see its phone-only note).
const DAY = '2026-11-28';
const PICKUP = 'ux0000000000001';
const NOWHERE = 'ux0000000000002';
const DENTIST = 'ux0000000000003';

const item = (server: MockServer, n: number, payload: Record<string, unknown>) =>
  server.ops.apply({ opId: `lv-op-${n}-xxxxxxxx`, collection: 'core_agenda', recordId: `ux${String(n).padStart(13, '0')}`, op: 'create', payload: { source_app: 'shell', status: 'open', kind: 'event', ...payload } });

function seed(server: MockServer) {
  item(server, 1, { title: 'Pick up Maya', start: `${DAY}T15:00`, end: `${DAY}T15:30`, location: '12 Main St, Milford' });
  item(server, 2, { title: 'Book club', start: `${DAY}T19:00`, end: `${DAY}T20:00` });
  // Looks like a phone-calendar row: notes carry eventId:begin:calendarId (never shown).
  item(server, 3, { title: 'Dentist', source_app: 'calendar', start: `${DAY}T16:30`, end: `${DAY}T17:15`, notes: '4411:1795000000000:7:', location: '1 Elm Street, Hopedale' });
}

const row = (page: Page, id: string) => page.getByTestId(`agenda-${id}`);
const sheet = (page: Page) => page.getByTestId('event-sheet');
async function openSheet(page: Page, id: string) {
  await row(page, id).locator('button.ititle').click();
  await expect(sheet(page)).toBeVisible();
}
const closeSheet = async (page: Page) => {
  await sheet(page).getByRole('button', { name: 'Close', exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
};

test.describe('Leave on time (ADR-020)', () => {
  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
    // Maps hand-off in the browser build is window.open; record what would be launched.
    await page.addInitScript(() => {
      (window as unknown as { __opened: string[] }).__opened = [];
      window.open = ((url?: string | URL) => {
        (window as unknown as { __opened: string[] }).__opened.push(String(url));
        return null;
      }) as typeof window.open;
    });
    seed(server);
    await signIn(page);
    await expect(page.getByTestId('timeline')).toContainText('Pick up Maya');
  });

  test('P24-L2: a preset chip sets the drive time, Today shows the leave line, Undo restores it', async ({ page }) => {
    await expect(row(page, PICKUP).getByTestId('leave-line')).toHaveCount(0); // nothing set: the row is as before
    await openSheet(page, PICKUP);
    await expect(sheet(page).getByTestId('leave-result')).toHaveText('Set a drive time to see when to leave.');
    await expect(sheet(page).getByTestId('leave-phone-only')).toHaveCount(0); // Supra items sync like any item
    await sheet(page).getByRole('button', { name: 'Set drive time to 25 minutes' }).click();
    await expect(sheet(page).getByRole('button', { name: 'Set drive time to 25 minutes' })).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet(page).getByTestId('leave-result')).toHaveText('Leave 2:35 PM · 25 min drive (fixed)');
    await expect(page.getByTestId('toasts')).toContainText('Drive time 25 min. Leave 2:35.');
    // Undo (6 s toast) restores the previous value: none.
    await page.getByTestId('toasts').getByRole('button', { name: 'Undo' }).click();
    await expect(sheet(page).getByTestId('leave-result')).toHaveText('Set a drive time to see when to leave.');
    await sheet(page).getByRole('button', { name: 'Set drive time to 25 minutes' }).click();
    await closeSheet(page);

    const line = row(page, PICKUP).getByTestId('leave-line');
    await expect(line).toHaveText('Leave 2:35 · 25m drive (fixed)');
    await expect(row(page, PICKUP).getByRole('button')).toHaveCount(1); // inside the title button: no new tap target
    await expect(row(page, PICKUP).getByRole('button')).toHaveAccessibleName(/Leave at 2:35 PM\. 25 minute drive, fixed estimate\./);

    // Persists across a reload (phone-local store), and the Today line returns.
    await openSheet(page, PICKUP);
    await sheet(page).getByRole('button', { name: 'Set drive time to 40 minutes' }).click();
    await closeSheet(page);
    await page.reload();
    await signIn(page); // web builds keep the session in memory only; the drive time persisted on the phone
    await expect(page.getByTestId('timeline')).toContainText('Pick up Maya');
    await expect(row(page, PICKUP).getByTestId('leave-line')).toHaveText('Leave 2:20 · 40m drive (fixed)');
  });

  test('P24-L2: Other… takes 1–240 minutes, prep time is added, and Remove clears the drive time', async ({ page }) => {
    await openSheet(page, PICKUP);
    await sheet(page).getByTestId('leave-other').click();
    const input = sheet(page).getByLabel('Drive minutes');
    await expect(input).toBeFocused();
    await input.fill('300');
    await sheet(page).getByTestId('leave-other-add').click();
    await expect(sheet(page)).toContainText('Enter 1 to 240 minutes.');
    await expect(sheet(page).getByTestId('leave-result')).toHaveText('Set a drive time to see when to leave.');
    await input.fill('18');
    await input.press('Enter');
    await expect(sheet(page).getByTestId('leave-other')).toHaveText('Other: 18');
    await expect(sheet(page).getByTestId('leave-other')).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet(page).getByTestId('leave-result')).toHaveText('Leave 2:42 PM · 18 min drive (fixed)');

    await sheet(page).getByTestId('leave-prep').click();
    await sheet(page).getByLabel('Prep minutes').fill('15');
    await sheet(page).getByTestId('leave-prep-add').click();
    await expect(sheet(page).getByTestId('leave-prep')).toHaveText('Prep: 15 min');
    await expect(sheet(page).getByTestId('leave-result')).toHaveText('Leave 2:27 PM · 18 min drive + 15 min prep (fixed)');
    await closeSheet(page);
    await expect(row(page, PICKUP).getByTestId('leave-line')).toHaveText('Leave 2:27 · 18m drive + 15m prep (fixed)');

    await openSheet(page, PICKUP);
    await sheet(page).getByRole('button', { name: 'Remove drive time and leave-by' }).click();
    await expect(sheet(page).getByRole('button', { name: 'Set drive time to 10 minutes' })).toBeFocused();
    await expect(sheet(page).getByTestId('leave-result')).toHaveText('Leave 2:45 PM · 15 min prep (fixed)');
  });

  test('P24-L2: a phone-calendar event says the drive time is saved on this phone only', async ({ page }) => {
    await openSheet(page, DENTIST);
    await expect(sheet(page).getByTestId('leave-phone-only')).toHaveText('Saved on this phone only.');
    await sheet(page).getByRole('button', { name: 'Set drive time to 15 minutes' }).click();
    await closeSheet(page);
    await expect(row(page, DENTIST).getByTestId('leave-line')).toHaveText('Leave 4:15 · 15m drive (fixed)');
  });

  test('P24-L3: without exact alarms the sheet says so, "Not now" keeps the note, and Settings shows the group', async ({ page }) => {
    await openSheet(page, PICKUP);
    await expect(sheet(page).getByTestId('leave-exact-notice')).toHaveCount(0); // nothing saved yet
    await sheet(page).getByRole('button', { name: 'Set drive time to 25 minutes' }).click();
    const notice = sheet(page).getByTestId('leave-exact-notice');
    await expect(notice).toContainText('For exact timing, allow Alarms & reminders for Supra.');
    await expect(notice.getByRole('button', { name: 'Open settings' })).toBeVisible();
    await expect(sheet(page).getByTestId('leave-late-note')).toHaveText('Alert may arrive up to 10 minutes late.');
    await notice.getByRole('button', { name: 'Not now' }).click();
    await expect(notice).toHaveCount(0);
    await expect(sheet(page).getByTestId('leave-late-note')).toHaveText('Alert may arrive up to 10 minutes late.');
    await closeSheet(page);

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-notifications').click();
    const n = page.getByTestId('settings-notifications');
    await expect(n.getByRole('heading', { name: 'Departure alerts' })).toBeVisible();
    await expect(n.getByTestId('departure-exact')).toHaveText('Exact timing: Off · may arrive up to 10 minutes late');
    await expect(n.getByRole('button', { name: 'Allow exact timing' })).toBeVisible();
    await expect(n).toContainText('Departure alerts ignore quiet hours.');
  });

  test('P24-L6: Navigate launches google.navigation: for the place, and is disabled with a reason when there is none', async ({ page }) => {
    await openSheet(page, PICKUP);
    const nav = sheet(page).getByTestId('leave-navigate');
    await expect(nav).toHaveAccessibleName('Navigate to 12 Main St, Milford');
    await expect(nav).not.toHaveAttribute('aria-disabled', 'true');
    await nav.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(['google.navigation:q=12%20Main%20St%2C%20Milford']);
    await closeSheet(page);

    await openSheet(page, NOWHERE);
    const none = sheet(page).getByTestId('leave-navigate');
    await expect(none).toHaveAttribute('aria-disabled', 'true');
    await expect(sheet(page)).toContainText('No place on this event.');
    await none.click({ force: true }); // aria-disabled (not disabled): focusable, clickable, does nothing
    expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.length)).toBe(1);
  });

  test('P24-L6: the alert links open the sheet, and ?go=navigate also hands off to Maps', async ({ page }) => {
    const link = (url: string) => page.evaluate((u) => window.dispatchEvent(new CustomEvent('superapp:link', { detail: u })), url);
    await link(`superapp://today/leave/${PICKUP}`);
    await expect(sheet(page)).toBeVisible();
    await expect(sheet(page).getByRole('heading', { name: 'Pick up Maya' })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened.length)).toBe(0); // Open never launches
    await closeSheet(page);
    await page.waitForTimeout(2100); // the same link inside 2 s counts as a re-delivered intent
    await link(`superapp://today/leave/${PICKUP}?go=navigate`);
    await expect(sheet(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(['google.navigation:q=12%20Main%20St%2C%20Milford']);
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`axe: Leave on time and Settings → Notifications meet WCAG 2.1 AA (${scheme})`, async ({ page }) => {
      // Reduced motion first, so axe sees the settled colours rather than a mid-fade background.
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
      const scan = async () => (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(', ')}`);
      await openSheet(page, PICKUP);
      await sheet(page).getByRole('button', { name: 'Set drive time to 25 minutes' }).click();
      await sheet(page).getByTestId('leave-prep').click();
      await expect(sheet(page).getByTestId('leave-exact-notice')).toBeVisible();
      expect(await scan()).toEqual([]);
      await closeSheet(page);
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByTestId('settings-nav-notifications').click();
      await expect(page.getByTestId('departure-exact')).toHaveText(/Exact timing: Off/);
      expect(await scan()).toEqual([]);
    });
  }
});
