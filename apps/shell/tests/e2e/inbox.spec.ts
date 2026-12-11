import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, launchHello, signIn, test, type MockServer } from './fixtures.ts';

// SA-2026-005 M5-24, M5-25 (D03 §C.1–C.3): the notification inbox. Rows are `core_notifications`
// records the phone wrote through the ops route; the inbox reads them from the local mirror.
const HOUR = 60 * 60 * 1000;
const hello = (page: Page) => page.frameLocator('iframe[data-app-id="hello"]');

let seq = 0;
function seed(server: MockServer, id: string, row: { appId: string; title: string; body?: string; deepLink?: string; at: Date; readAt?: string }): void {
  const res = server.ops.apply({
    opId: `inbox-seed-${++seq}-${id}`,
    collection: 'core_notifications',
    recordId: id,
    op: 'create',
    payload: { appId: row.appId, title: row.title, body: row.body ?? '', deepLink: row.deepLink ?? '', channel: 'nudges', at: row.at.toISOString(), readAt: row.readAt ?? '', targetDevice: 'device000000001' },
  });
  expect(res.status).toBe(200);
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

async function openInboxFromSettings(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByTestId('settings-inbox').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeFocused();
}

test.describe('notification inbox (M5-25)', () => {
  test('due rows newest first, hidden until delivered, tap marks read and opens the app, Mark all read', async ({ page, server }) => {
    const now = Date.now();
    seed(server, 'inboxrow0000001', { appId: 'hello', title: 'Hello: Older one', at: new Date(now - 26 * HOUR) });
    seed(server, 'inboxrow0000002', { appId: 'hello', title: 'Hello: Newest', body: 'Tap to open Hello.', deepLink: 'superapp://hello/', at: new Date(now - 1 * HOUR) });
    seed(server, 'inboxrow0000003', { appId: 'eatwell', title: 'EatWell: Middle', at: new Date(now - 3 * HOUR) });
    seed(server, 'inboxrow0000004', { appId: 'hello', title: 'Hello: Held for quiet hours', at: new Date(now + 6 * HOUR) }); // not due yet
    seed(server, 'inboxrow0000005', { appId: 'hello', title: 'Hello: Too old', at: new Date(now - 31 * 24 * HOUR) }); // past 30 days
    seed(server, 'inboxrow0000006', { appId: 'eatwell', title: 'EatWell: Already read', at: new Date(now - 2 * HOUR), readAt: new Date(now - HOUR).toISOString() });
    await signIn(page);

    // Today shows the inbox button only while something is unread (D03 §C.1).
    const todayBtn = page.getByTestId('today-inbox');
    await expect(todayBtn).toBeVisible();
    await expect(todayBtn).toHaveAccessibleName('Inbox, 3 unread');
    await todayBtn.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeFocused();

    const rows = page.getByTestId('inbox-item');
    await expect(rows).toHaveCount(4);
    await expect(rows.locator('.title')).toHaveText(['Hello: Newest', 'EatWell: Already read', 'EatWell: Middle', 'Hello: Older one']);
    await expect(rows.first()).toHaveAttribute('data-read', 'false');
    await expect(rows.nth(1)).toHaveAttribute('data-read', 'true');
    await expect(rows.first()).toHaveAccessibleName(/^Unread\. Hello, \d{2}:\d{2}\. Hello: Newest\. Tap to open Hello\.$/);
    await expect(page.getByText('Items are removed after 30 days.')).toBeVisible();
    await expectNoAxeViolations(page);
    // Both themes (P2-2 D08 J-3); reduced motion so axe reads settled colours, as today.spec.ts does.
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expectNoAxeViolations(page);
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });

    // Tap: marked read (synced through ops) and the app opens where the row points.
    await rows.first().click();
    await expect(hello(page).locator('#status[data-connected="true"]')).toBeVisible();
    await expect.poll(() => server.ops.records.get('core_notifications/inboxrow0000002')?.readAt).not.toBe('');
    await page.getByRole('button', { name: 'Back to launcher' }).click();

    await expect(todayBtn).toHaveAccessibleName('Inbox, 2 unread');
    await todayBtn.click();
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.getByText('Marked 2 as read.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark all read' })).toHaveAttribute('aria-disabled', 'true');
    await expect(rows.and(page.locator('[data-read="false"]'))).toHaveCount(0);
    await expect.poll(() => ['inboxrow0000001', 'inboxrow0000003'].map((id) => server.ops.records.get(`core_notifications/${id}`)?.readAt === '')).toEqual([false, false]);

    // Back returns to Today with focus where it was; nothing unread, so the header button is gone.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(todayBtn).toHaveCount(0);
  });

  test('works offline from the local mirror', async ({ page, server }) => {
    seed(server, 'inboxrow0000011', { appId: 'eatwell', title: 'EatWell: Lunch not logged yet', at: new Date(Date.now() - HOUR) });
    await signIn(page);
    await expect(page.getByTestId('today-inbox')).toBeVisible();
    server.offline = true;
    await openInboxFromSettings(page);
    await expect(page.getByTestId('inbox-item')).toHaveText(/EatWell: Lunch not logged yet/);
    await page.getByRole('button', { name: 'Mark all read' }).click();
    await expect(page.getByText('Marked 1 as read.')).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByTestId('settings-inbox')).toBeFocused();
    await expect(page.getByTestId('settings-inbox')).toContainText('Nothing new');
    // The read mark waits in the outbox and reaches the server once it is back.
    expect(server.ops.records.get('core_notifications/inboxrow0000011')?.readAt).toBe('');
    server.offline = false;
    await page.getByRole('button', { name: 'Sync centre', exact: true }).click();
    await page.getByRole('button', { name: 'Sync now' }).click();
    await expect.poll(() => server.ops.records.get('core_notifications/inboxrow0000011')?.readAt, { timeout: 15_000 }).not.toBe('');
  });

  test("a subapp's notify.post lands in the inbox; the shell's own test notification does not (M5-24, Q-4)", async ({ page, server }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 29, 12, 0));
    await signIn(page);
    await launchHello(page);
    await expect(hello(page).locator('#status[data-connected="true"]')).toBeVisible();
    await hello(page).getByRole('button', { name: 'Notify me' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click();
    await expect(hello(page).getByTestId('result-notify')).toHaveText('Notify: posted (hello-test)');
    await page.getByRole('button', { name: 'Back to launcher' }).click();

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-notifications').click();
    await page.getByTestId('settings-notifications').getByRole('button', { name: 'Send a test notification' }).click();
    await expect(page.getByText('Supra: Test notification: Notifications from Supra work.')).toBeVisible();

    await expect.poll(() => server.ops.liveRecords('core_notifications').length).toBe(1);
    expect(server.ops.liveRecords('core_notifications')[0]).toMatchObject({ appId: 'hello', title: 'Hello: Hello there', deepLink: 'superapp://hello/', readAt: '' });
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByTestId('settings-inbox').click();
    await expect(page.getByTestId('inbox-item')).toHaveCount(1);
    await expect(page.getByTestId('inbox-item')).toContainText('Hello: Hello there');
  });

  test('empty inbox', async ({ page, server }) => {
    void server;
    await signIn(page);
    await expect(page.getByTestId('today-inbox')).toHaveCount(0);
    await openInboxFromSettings(page);
    await expect(page.getByTestId('inbox-empty')).toHaveText("Nothing yet. Apps' notifications appear here.");
    await expect(page.getByRole('button', { name: 'Mark all read' })).toHaveAttribute('aria-disabled', 'true');
    await expectNoAxeViolations(page);
  });

  test('keyboard order and focus return (D09 §D.6, D03 §C.2)', async ({ page, server }) => {
    const now = Date.now();
    seed(server, 'inboxrow0000041', { appId: 'hello', title: 'Hello: Yesterday', at: new Date(now - 26 * HOUR) });
    seed(server, 'inboxrow0000042', { appId: 'eatwell', title: 'EatWell: Newest', at: new Date(now - 1 * HOUR) });
    seed(server, 'inboxrow0000043', { appId: 'hello', title: 'Hello: Read', at: new Date(now - 2 * HOUR), readAt: new Date(now - HOUR).toISOString() });
    await signIn(page);

    // From the Today header button (shown while something is unread).
    const todayBtn = page.getByTestId('today-inbox');
    await expect(todayBtn).toHaveAccessibleName('Inbox, 2 unread');
    await todayBtn.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeFocused();
    await expect(page.getByTestId('inbox-item')).toHaveCount(3); // rows read from the mirror before traversing
    // Back → Mark all read → rows newest first; day headings are not focusable.
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Mark all read' })).toBeFocused();
    const expected = [/^Unread\. EatWell, \d{2}:\d{2}\. EatWell: Newest\.?$/, /^Hello, \d{2}:\d{2}\. Hello: Read\.?$/, /^Unread\. Hello, \d{2}:\d{2}\. Hello: Yesterday\.?$/];
    for (const name of expected) {
      await page.keyboard.press('Tab');
      await expect(page.locator(':focus')).toHaveAttribute('data-testid', 'inbox-item');
      await expect(page.locator(':focus')).toHaveAccessibleName(name);
    }
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(todayBtn).toBeFocused(); // focus returns to the opener

    // From Settings → System → Inbox: Mark all read keeps focus (now aria-disabled); Back returns to the row.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-inbox').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Inbox' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Mark all read' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Marked 2 as read.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Mark all read' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Mark all read' })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('settings-inbox')).toBeFocused();
  });
});
