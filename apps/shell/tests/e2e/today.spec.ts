import AxeBuilder from '@axe-core/playwright';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

const DAY = '2026-11-28';
const rid = (n: number) => `today${String(n).padStart(10, '0')}`;

function seed(server: MockServer) {
  const create = (n: number, collection: string, payload: Record<string, unknown>) =>
    server.ops.apply({ opId: `seed-op-${n}-xxxx`, collection, recordId: rid(n), op: 'create', payload });
  create(1, 'core_agenda', { kind: 'event', title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30`, source_app: 'shell', status: 'open' });
  create(2, 'core_agenda', { kind: 'event', title: 'Lunch with Sam', start: `${DAY}T12:30`, end: `${DAY}T13:30`, source_app: 'shell', status: 'open' });
  create(3, 'core_agenda', { kind: 'date', title: 'Birthday: Ada Lovelace (35)', start: DAY, all_day: true, source_app: 'contacts', deep_link: 'superapp://contacts/person/p1', status: 'open' });
  create(4, 'core_agenda', { kind: 'task', title: 'Reach out to Ben Okafor', start: '2026-11-25', all_day: true, source_app: 'contacts', person: 'person000000001', deep_link: 'superapp://contacts/person/person000000001', status: 'open', priority: 1 });
  // People to reach (ADR-012 #8): one aging, one never-touched, one stale.
  create(6, 'core_agenda', { kind: 'task', title: 'Reach out to Joey Li', start: DAY, all_day: true, source_app: 'contacts', person: 'person000000002', deep_link: 'superapp://contacts/person/person000000002', status: 'open', notes: 'No touch logged yet' });
  create(7, 'core_agenda', { kind: 'task', title: 'Reach out to Santiago Silva', start: '2026-11-01', all_day: true, source_app: 'contacts', person: 'person000000003', deep_link: 'superapp://contacts/person/person000000003', status: 'open' });
  create(8, 'core_agenda', { kind: 'event', title: 'Soccer practice', start: `${DAY}T17:00`, end: `${DAY}T18:00`, source_app: 'shell', status: 'open', category: 'kid1' });
  create(9, 'core_agenda', { kind: 'event', title: 'Patriots vs Jets', start: '2026-11-29T13:00', end: '2026-11-29T16:00', source_app: 'shell', status: 'open', category: 'fyi', commitment: 'fyi' });
  create(5, 'core_glances', { app_id: 'eatwell', key: 'intake', date: DAY, title: 'Eaten today', value: 1240, unit: 'kcal', target: 2000, detail: '1.2 L water', deep_link: 'superapp://eatwell/' });
}

test.describe('Today home (SA-2026-009)', () => {
  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
    seed(server);
    await signIn(page);
    await expect(page.getByTestId('timeline')).toContainText('Lunch with Sam');
  });

  test('brings agenda, people, dates and glances from every app into one day', async ({ page }) => {
    // Compact header (ADR-012 #1): the date, no greeting block; the sync indicator is hidden while healthy.
    await expect(page.getByRole('heading', { level: 1, name: /~Supra~.*Sat, Nov 28/ })).toBeVisible();
    await expect(page.getByTestId('sync-status')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Sync centre', exact: true })).toHaveCount(0);
    const now = page.getByTestId('now-card');
    await expect(now).toContainText('Free time');
    await expect(now).toContainText('2 h 25 min until 12:30');
    await expect(now).toContainText('Next: Lunch with Sam at 12:30');
    await expect(page.getByRole('list', { name: 'All day' })).toContainText('Birthday: Ada Lovelace (35)');
    const timeline = page.getByTestId('timeline');
    await expect(timeline).toContainText('Standup');
    await expect(timeline).toContainText('Free · 2 h 28 min');
    await expect(timeline).toContainText('17:00–18:00 · Kid 1');
    await expect(page.getByRole('listitem', { name: 'Now, 10:02' })).toBeVisible();
    // Live dock: one metric per app.
    await expect(page.getByTestId('glance-eatwell-intake')).toHaveText('760 kcal left');
    await expect(page.getByTestId('tile-eatwell')).toContainText('1.2 L water');
    await expect(page.getByTestId('tile-contacts')).toContainText('3 due');
    // Hello is deprecated (ADR-012 #6).
    await expect(page.getByTestId('tile-hello')).toHaveCount(0);
  });

  test('people to reach: Aging first, Stale collapsed, names as First L. (ADR-012 #8)', async ({ page }) => {
    await expect(page.getByTestId('reach-count')).toHaveText('3 overdue');
    const aging = page.getByTestId('reach-aging');
    await expect(aging.getByRole('button')).toHaveCount(2);
    await expect(aging.getByRole('button').first()).toHaveAccessibleName(/^Ben O\.\s?: Reach out to Ben Okafor, 3 days overdue$/);
    await expect(aging.getByRole('button').nth(1)).toHaveAccessibleName(/^Joey L\.\s?: Reach out to Joey Li, no touch logged yet$/);
    await expect(aging).toContainText('Ben O.');
    await expect(page.getByTestId('reach-stale')).toBeHidden();
    await page.getByTestId('stale-toggle').click();
    await expect(page.getByTestId('stale-toggle')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('reach-stale').getByRole('button', { name: /Reach out to Santiago Silva, 27 days overdue$/ })).toBeVisible();
  });

  test('the page never scrolls sideways at 360 px, even at 130% font size (spec §7.1, §9)', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.addStyleTag({ content: 'html { font-size: 130% !important; }' });
    for (const tab of ['Week', 'Apps', 'Settings', 'Today']) {
      await page.getByRole('button', { name: tab, exact: true }).click();
      const overflow = await page.evaluate(() => [document.documentElement.scrollWidth, document.querySelector('main')!.scrollWidth, window.innerWidth]);
      expect(overflow[0], `${tab}: page width`).toBeLessThanOrEqual(overflow[2]!);
      expect(overflow[1], `${tab}: main width`).toBeLessThanOrEqual(overflow[2]!);
    }
  });

  test('protects free time as a focus block that syncs to the server', async ({ page, server }) => {
    await page.getByTestId('start-focus').click();
    await expect(page.getByTestId('now-card')).toContainText('Now');
    await expect(page.getByTestId('now-card')).toContainText('Focus');
    await expect.poll(() => server.ops.liveRecords('core_agenda').find((r) => r.kind === 'focus')).toMatchObject({ start: `${DAY}T10:05`, end: `${DAY}T12:30`, source_app: 'shell' });
  });

  test('quick add puts an item on the day and the week', async ({ page, server }) => {
    await page.getByTestId('add-button').click();
    const sheet = page.getByTestId('quick-add');
    await sheet.getByLabel('What').fill('Dentist');
    await sheet.getByLabel('Time').fill('15:30');
    await sheet.getByLabel('Length').selectOption('45');
    await sheet.getByLabel('Partner').check();
    await sheet.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByTestId('timeline')).toContainText('Dentist');
    await expect(page.getByTestId('timeline')).toContainText('15:30–16:15');
    await expect.poll(() => server.ops.liveRecords('core_agenda').find((r) => r.title === 'Dentist')).toMatchObject({ kind: 'event', source_app: 'shell', category: 'partner', commitment: 'hard' });

    await page.getByRole('button', { name: 'Week', exact: true }).click();
    await expect(page.getByTestId('week-items').filter({ hasText: 'Dentist' })).toBeVisible();
    // Filter chips (spec §4.4): Kids shows Kid 1 / Kid 2 items only; FYI shows passive items.
    await page.getByTestId('filter-kids').click();
    await expect(page.getByTestId('week-items')).toHaveCount(1);
    await expect(page.getByTestId('week-items')).toContainText('Soccer practice');
    await page.getByTestId('filter-fyi').click();
    await expect(page.getByTestId('week-items')).toContainText('Patriots vs Jets');
    await expect(page.getByTestId('week-items')).not.toContainText('Dentist');
    await page.getByTestId('filter-all').click();
    await page.getByRole('button', { name: /Sunday.*show this day/ }).click();
    await expect(page.getByTestId('now-card')).toContainText('items');
    await expect(page.getByRole('button', { name: /^Sunday, November 29/ })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a task added by you can be checked off', async ({ page }) => {
    await page.getByTestId('add-button').click();
    const sheet = page.getByTestId('quick-add');
    await sheet.getByLabel('What').fill('Pay rent');
    await sheet.getByLabel('Task').check();
    await sheet.getByLabel('Time (optional)').fill('17:00');
    await sheet.getByRole('button', { name: 'Add', exact: true }).click();
    const done = page.getByRole('checkbox', { name: 'Done: Pay rent' });
    await done.check();
    await expect(page.locator('li.item.done')).toContainText('Pay rent');
    // P2-1: the local-write frame time is recorded for Diagnostics.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /Diagnostics/ }).click();
    await expect(page.getByTestId('diag-write')).toHaveText(/^Done shown \d+ ms after the tap \(budget: one frame\)$/);
  });

  test('Today, Week and quick add meet WCAG 2.1 AA (axe-core)', async ({ page }) => {
    const scan = async () =>
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect(await scan()).toEqual([]);
    await page.getByTestId('add-button').click();
    expect(await scan()).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    expect(await scan()).toEqual([]);
    // Dark-first palette (tokens v2) must pass too.
    // Reduce motion turns off the 0.2 s background fade (tokens.css), so axe sees the settled dark
    // colours rather than a light background mid-transition under already-light text.
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    expect(await scan()).toEqual([]);
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await page.getByTestId('stale-toggle').click();
    expect(await scan()).toEqual([]);
    await page.getByTestId('add-button').click();
    expect(await scan()).toEqual([]);
  });
});

test('a vault-sized queue stays readable: 12 cards then "+N more", and the page itself never scrolls', async ({ page, server }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
  for (let n = 0; n < 40; n++)
    server.ops.apply({ opId: `bulk-op-${n}-xxxx`, collection: 'core_agenda', recordId: `bulk${String(n).padStart(11, '0')}`, op: 'create', payload: { kind: 'task', title: `Reach out to Person Number${n}`, start: DAY, all_day: true, source_app: 'contacts', person: `person${String(n).padStart(9, '0')}`, status: 'open', notes: 'No touch logged yet' } });
  await signIn(page);
  const aging = page.getByTestId('reach-aging');
  await expect(aging.getByRole('listitem')).toHaveCount(13);
  await expect(page.getByTestId('aging-more')).toContainText('28 more');
  // Cards keep their width (no squeezing) and the strip scrolls inside itself.
  const widths = await aging.locator('.person').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
  expect(Math.min(...widths)).toBeGreaterThan(60);
  // Only the content area scrolls: the document stays put in both directions.
  const doc = await page.evaluate(() => {
    window.scrollTo(500, 500);
    const se = document.scrollingElement!;
    return { x: window.scrollX, y: window.scrollY, w: se.scrollWidth - se.clientWidth, h: se.scrollHeight - se.clientHeight };
  });
  expect(doc).toEqual({ x: 0, y: 0, w: 0, h: 0 });
});

test('the week strip pages to other weeks by arrows and by swipe', async ({ page, server }) => {
  void server;
  await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
  await signIn(page);
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Dec 5');
  await expect(page.getByRole('button', { name: /^Monday, November 30/ })).toBeVisible();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await page.getByRole('button', { name: 'Previous week' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Nov 21');
  // Swipe left on the strip → next week.
  const strip = page.getByRole('navigation', { name: 'Week' }).locator('ol');
  const box = (await strip.boundingBox())!;
  const y = box.y + box.height / 2;
  await strip.dispatchEvent('pointerdown', { clientX: box.x + box.width - 20, clientY: y, pointerType: 'touch', bubbles: true });
  await strip.dispatchEvent('pointerup', { clientX: box.x + 20, clientY: y + 4, pointerType: 'touch', bubbles: true });
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Nov 28');
  await expect(page.getByRole('button', { name: 'Today', exact: true }).first()).toBeVisible();
});

test('health on Today is off by default and can be switched on in Settings', async ({ page, server }) => {
  void server;
  await signIn(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const toggle = page.getByLabel('Show steps and active calories on Today');
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await expect(page.getByText('Steps and active calories will show on Today.')).toBeVisible();
  // The browser build has no Health Connect: nothing is read and no Activity card appears.
  await page.getByRole('button', { name: 'Back to launcher' }).click();
  await expect(page.getByText('Activity')).toHaveCount(0);
});

test('Diagnostics shows how long the last start took (R3 S2)', async ({ page, server }) => {
  void server;
  await signIn(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /Diagnostics/ }).click();
  await expect(page.getByTestId('diag-boot')).toHaveText(/^Today shown at \d+ ms; ready at \d+ ms$/);
  await expect(page.getByTestId('diag-write')).toHaveText('Mark a task done on Today to measure');

});

// T-75 (SA-2026-005 M5-11): an item written for one app opens that app, whatever its link says.
test('a foreign agenda link opens its own app', async ({ page, server }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
  seed(server);
  // Written straight on the server (bypassing the shell's T-75 write check), as a stale or hostile record would be.
  server.ops.apply({ opId: 'seed-op-foreign-xxxx', collection: 'core_agenda', recordId: rid(20), op: 'create', payload: { kind: 'date', title: 'Weigh-in day', start: DAY, all_day: true, source_app: 'eatwell', deep_link: 'superapp://contacts/person/p1', status: 'open' } });
  await signIn(page);
  await page.getByRole('list', { name: 'All day' }).getByRole('button', { name: /Weigh-in day/ }).click();
  await expect(page.locator('iframe[data-app-id="eatwell"]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('iframe[data-app-id="contacts"]')).toHaveCount(0);
});
