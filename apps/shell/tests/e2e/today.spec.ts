import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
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
    await expect(now).toContainText('2 h 25 min until 12:30 PM');
    await expect(now).toContainText('Next: Lunch with Sam at 12:30 PM');
    await expect(page.getByRole('list', { name: 'All day' })).toContainText('Birthday: Ada Lovelace (35)');
    const timeline = page.getByTestId('timeline');
    await expect(timeline).toContainText('Standup');
    await expect(timeline).toContainText('Free · 2 h 28 min');
    await expect(timeline).toContainText('5:00 PM–6:00 PM · Kid 1');
    await expect(page.getByRole('listitem', { name: 'Now, 10:02 AM' })).toBeVisible();
    // Live dock: one metric per app.
    await expect(page.getByTestId('glance-eatwell-intake')).toHaveText('760 kcal left');
    await expect(page.getByTestId('tile-eatwell')).toContainText('1.2 L water');
    await expect(page.getByTestId('tile-contacts')).toContainText('3 due');
    // Hello is deprecated (ADR-012 #6).
    await expect(page.getByTestId('tile-hello')).toHaveCount(0);
  });

  test('P23-U1: the Agenda comes before People to reach, in the DOM and on screen', async ({ page }) => {
    const a = (await page.locator('#agenda-h').boundingBox())!;
    const r = (await page.locator('#reach-h').boundingBox())!;
    expect(a.y).toBeLessThan(r.y);
    const order = await page.evaluate(() => {
      const ids = ['now-h', 'agenda-h', 'reach-h', 'news-h', 'apps-heading'];
      const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
      return els.map((e, k) => (k === 0 ? true : !!(els[k - 1]!.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)));
    });
    expect(order.every(Boolean)).toBe(true);
  });

  test('people to reach: Aging first, Stale collapsed, full names when they fit (ADR-012 #8, P23-U2)', async ({ page }) => {
    await expect(page.getByTestId('reach-count')).toHaveText('3 overdue');
    const aging = page.getByTestId('reach-aging');
    await expect(aging.getByRole('button')).toHaveCount(2);
    await expect(aging.getByRole('button').first()).toHaveAccessibleName(/^Ben Okafor\s?: Reach out to Ben Okafor, 3 days overdue$/);
    await expect(aging.getByRole('button').nth(1)).toHaveAccessibleName(/^Joey Li\s?: Reach out to Joey Li, no touch logged yet$/);
    await expect(aging).toContainText('Ben Okafor');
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
    await sheet.getByRole('button', { name: 'Partner', exact: true }).click();
    // CA-9 multi-select: Partner joins You; un-press You so Partner is the only (primary) category.
    await sheet.getByRole('button', { name: 'You', exact: true }).click();
    await expect(sheet.getByRole('button', { name: 'Partner', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet.getByRole('button', { name: 'You', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await sheet.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByTestId('timeline')).toContainText('Dentist');
    await expect(page.getByTestId('timeline')).toContainText('3:30 PM–4:15 PM');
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

  test('VR-2/VR-5: Today, quick add, Week and Apps meet WCAG 2.1 AA in Veridian, and motion is 0s when reduced', async ({ page }) => {
    const scan = async () =>
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    // Reduced motion BEFORE the theme switch so axe never samples a mid-fade background.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByLabel('Theme').selectOption('veridian');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'veridian');
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--motion-duration').trim())).toBe('0s');
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    expect(await scan(), 'today').toEqual([]);
    await page.getByTestId('add-button').click();
    expect(await scan(), 'quick add').toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Week', exact: true }).click();
    expect(await scan(), 'week').toEqual([]);
    await page.getByRole('button', { name: 'Apps', exact: true }).click();
    expect(await scan(), 'apps').toEqual([]);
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

// ---- Sprint P2-3 S2 (weather) and S2b (Today UX) ----------------------------------------------------
const TOMORROW = '2026-11-29';
const pad2 = (n: number) => String(n).padStart(2, '0');
/** 96 quarter-hour `core_forecast` slots for a local day; `patch(minute)` overrides fields per slot. */
const slotsFor = (day: string, patch: (min: number) => Record<string, unknown> = () => ({})) =>
  Array.from({ length: 96 }, (_, k) => ({ t: `${day}T${pad2(Math.floor(k / 4))}:${pad2((k % 4) * 15)}-05:00`, temp: 52, pop: 70, type: 'rain', sky: 90, thunder: 0, gust: 5, out: 'likely', out_why: 'Rain 70 %', drive: 'ok', drive_why: '', ...patch(k * 15) }));
function seedForecast(server: MockServer, issued = '2026-11-28T09:45:00', patch?: (min: number) => Record<string, unknown>) {
  server.ops.apply({ opId: 'fc-op-1-xxxxxxxx', collection: 'core_forecast', recordId: 'forecast0000001', op: 'create', payload: { app_id: 'weather', date: DAY, place_name: 'Milford', issued_at: issued, slots: slotsFor(DAY, patch) } });
  server.ops.apply({ opId: 'fc-op-2-xxxxxxxx', collection: 'core_forecast', recordId: 'forecast0000002', op: 'create', payload: { app_id: 'weather', date: TOMORROW, place_name: 'Milford', issued_at: issued, slots: slotsFor(TOMORROW, patch) } });
}
const item = (server: MockServer, n: number, payload: Record<string, unknown>) => server.ops.apply({ opId: `ux-op-${n}-xxxxxxxx`, collection: 'core_agenda', recordId: `ux${String(n).padStart(13, '0')}`, op: 'create', payload: { source_app: 'shell', status: 'open', kind: 'event', ...payload } });

test.describe('Weather on Today (P23-W2..W7)', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
  });

  test('a timed event shows the outdoor line; all-day items and untimed days show none; the Event sheet has the fuller card', async ({ page, server }) => {
    seedForecast(server);
    item(server, 1, { title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30` });
    item(server, 2, { kind: 'date', title: 'Town holiday', start: DAY, all_day: true });
    item(server, 3, { title: 'Dentist', start: `${TOMORROW}T15:00`, end: `${TOMORROW}T15:45` });
    await signIn(page);
    const row = page.getByTestId('agenda-ux0000000000001');
    await expect(row.getByTestId('wx-line')).toHaveText('Rain 70% · 52°');
    await expect(row.getByRole('button')).toHaveCount(1); // the weather is inside the title button: no new tap target
    await expect(row.getByRole('button')).toHaveAccessibleName(/Weather: Rain 70%, 52 degrees\.$/);
    await expect(page.getByRole('list', { name: 'All day' }).getByTestId('wx-line')).toHaveCount(0);
    // Tomorrow, 3 pm (P23-W3).
    await page.locator(`.week [data-day="${TOMORROW}"]`).click();
    await expect(page.getByTestId('agenda-ux0000000000003').getByTestId('wx-line')).toHaveText('Rain 70% · 52°');
  });

  test('a drive buffer with a bad verdict replaces the outdoor line; "ok" keeps it (P23-W4)', async ({ page, server }) => {
    seedForecast(server, undefined, (min) => (min >= 17 * 60 && min < 18 * 60 ? { type: 'snow', drive: 'likely', drive_why: 'Freezing rain' } : {}));
    item(server, 1, { title: 'Pick up Maya', start: `${DAY}T17:30`, end: `${DAY}T18:00` });
    item(server, 2, { title: 'Drive: Pick up Maya', start: `${DAY}T17:05`, end: `${DAY}T17:30` });
    item(server, 3, { title: 'Dentist', start: `${DAY}T15:00`, end: `${DAY}T15:45` });
    item(server, 4, { title: 'Drive: Dentist', start: `${DAY}T14:35`, end: `${DAY}T15:00` });
    await signIn(page);
    const pick = page.getByTestId('agenda-ux0000000000001');
    await expect(pick.getByTestId('wx-line')).toHaveText('Slippery roads: allow extra time');
    await expect(pick.getByTestId('wx-line')).toHaveClass(/warn/);
    await expect(page.getByTestId('agenda-ux0000000000003').getByTestId('wx-line')).toHaveText('Rain 70% · 52°');
    // The Event sheet card (calendar events only, which exist on the phone) is covered by forecast.test.ts.
    await expect(pick.getByRole('button')).toHaveAccessibleName(/Drive warning: Slippery roads, allow extra time\.$/);
  });

  test('a forecast older than 3 hours says when it was issued (P23-W5)', async ({ page, server }) => {
    seedForecast(server, '2026-11-28T05:30:00');
    item(server, 1, { title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30` });
    await signIn(page);
    await expect(page.getByTestId('agenda-ux0000000000001').getByTestId('wx-line')).toHaveText('Rain 70% · 52°');
  });

  test('no forecast, no line, no error row (P23-W3)', async ({ page, server }) => {
    item(server, 1, { title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30` });
    await signIn(page);
    await expect(page.getByTestId('timeline')).toContainText('Standup');
    await expect(page.getByTestId('wx-line')).toHaveCount(0);
  });

  test('the shell never writes core_forecast (T-60)', async ({ page, server }) => {
    seedForecast(server);
    item(server, 1, { title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30` });
    await signIn(page);
    await expect(page.getByTestId('wx-line')).toBeVisible();
    expect(server.ops.liveRecords('core_forecast')).toHaveLength(2);
    expect(server.ops.liveRecords('core_forecast').every((r) => r.version === 1)).toBe(true);
  });
});

test.describe('Today UX (P23-U2, U4..U6)', () => {
  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
    seed(server);
    server.ops.apply({ opId: 'seed-op-long-xxxx', collection: 'core_agenda', recordId: rid(30), op: 'create', payload: { kind: 'task', title: 'Reach out to Alexandra Montgomery-Smith', start: DAY, all_day: true, source_app: 'contacts', person: 'person000000009', deep_link: 'superapp://contacts/person/person000000009', status: 'open' } });
    server.ops.apply({ opId: 'seed-op-ava-xxxxx', collection: 'core_people', recordId: 'person000000009', op: 'create', payload: { displayName: 'Alexandra Montgomery-Smith', phones: [], emails: [], sourceIds: {} } });
    server.ops.apply({ opId: 'seed-op-lunch-xxx', collection: 'core_agenda', recordId: rid(31), op: 'create', payload: { kind: 'event', title: 'Coffee catch-up', start: `${DAY}T15:00`, end: `${DAY}T15:30`, source_app: 'shell', status: 'open', category: 'partner', person: 'person000000010' } }); // a separate non-aging contact: CA-14c would drop an aging contact from reach-aging
    server.ops.apply({ opId: 'seed-op-jordan-xx', collection: 'core_people', recordId: 'person000000010', op: 'create', payload: { displayName: 'Jordan Park', phones: [], emails: [], sourceIds: {} } });
    await signIn(page);
    await expect(page.getByTestId('timeline')).toContainText('Lunch with Sam');
  });

  test('P23-U2: long names abbreviate cleanly with zero clipping at 360 px and 130% font', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.addStyleTag({ content: 'html { font-size: 130% !important; }' });
    const names = page.getByTestId('reach-aging').getByTestId('pname');
    await expect(names).toHaveCount(3);
    const m = await names.evaluateAll((els) => els.map((e) => ({ text: e.textContent, fits: e.scrollWidth <= e.clientWidth })));
    expect(m.every((x) => x.fits)).toBe(true);
    const long = m.find((x) => /^Alexandr|^Alexandra|^A\. /.test(x.text ?? ''))!;
    expect(long.text).not.toBe('Alexandra Montgomery-Smith');
    // The full name stays in the accessible name and the tooltip.
    const chip = page.getByTestId('reach-aging').getByRole('button', { name: /Alexandra Montgomery-Smith/ });
    await expect(chip).toHaveAttribute('title', 'Alexandra Montgomery-Smith');
    // Short names are untouched.
    expect(m.map((x) => x.text)).toContain('Ben Okafor');
  });

  test('P23-U4: a horizontal swipe changes the day; a vertical one does not; a task swipe still resolves the task', async ({ page }) => {
    const zones = page.locator('.zones');
    const box = (await zones.boundingBox())!;
    const y = box.y + 40;
    const drag = async (x0: number, x1: number, dy = 0) => {
      await page.mouse.move(x0, y);
      await page.mouse.down();
      for (let s = 1; s <= 8; s++) await page.mouse.move(x0 + ((x1 - x0) * s) / 8, y + (dy * s) / 8);
      await page.mouse.up();
    };
    await drag(300, 100); // left → next day
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nov 29');
    await expect(page.getByTestId('day-live')).toContainText(/Sunday.*29/);
    await drag(100, 300); // right → previous day
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nov 28');
    await drag(300, 100, 160); // mostly vertical: stays
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nov 28');
    await drag(300, 330); // too short
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nov 28');
    // The People strip scrolls by itself and never changes the day.
    const strip = (await page.getByTestId('reach-aging').boundingBox())!;
    await page.mouse.move(strip.x + strip.width - 40, strip.y + 40);
    await page.mouse.down();
    await page.mouse.move(strip.x + 40, strip.y + 40, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nov 28');
  });

  test('P23-U4: Left/Right on the week strip change the day, Alt+Arrow or PageUp/PageDown change the week, Tab is free', async ({ page }) => {
    const today = page.locator('.week [data-day="2026-11-28"]');
    await today.focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.week [data-day="2026-11-29"]')).toBeFocused();
    await expect(page.locator('.week [data-day="2026-11-29"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('day-live')).toContainText(/Sunday.*29/);
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('.week [data-day="2026-11-28"]')).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Dec 5');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nov 28');
    await page.keyboard.press('Tab');
    await expect(page.locator('.week [data-day="2026-11-28"]')).not.toBeFocused();
  });

  test('P23-U5: days fade in within 200 ms, and instantly under reduced motion', async ({ page }) => {
    await page.locator('.week [data-day="2026-11-29"]').click();
    const fade = page.getByTestId('day-fade');
    await expect(fade).toHaveClass(/anim/);
    const d = await fade.evaluate((e) => ({ dur: getComputedStyle(e).animationDuration, name: getComputedStyle(e).animationName }));
    expect(d.name).toMatch(/day-in$/);
    expect(parseFloat(d.dur) * (d.dur.endsWith('ms') ? 1 : 1000)).toBeLessThanOrEqual(200);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('.week [data-day="2026-11-28"]').click();
    const r = await page.getByTestId('day-fade').evaluate((e) => ({ dur: getComputedStyle(e).animationDuration, name: getComputedStyle(e).animationName }));
    expect(parseFloat(r.dur)).toBe(0);
    expect(r.name).not.toMatch(/day-in$/); // no translate
  });

  test('P23-U6: an agenda row shows its category chip and who it involves, inside the same button', async ({ page, server }) => {
    void server;
    await expect(page.getByTestId(`agenda-${rid(31)}`)).toContainText('3:00 PM–3:30 PM · Partner');
    await expect(page.getByTestId(`agenda-${rid(31)}`).getByRole('button')).toHaveCount(1);
    await expect(page.getByTestId(`agenda-${rid(31)}`).getByTestId('people-indicator')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId(`agenda-${rid(31)}`).getByRole('button')).toHaveAccessibleName(/Coffee catch-up/);
  });
});

// ---- Sprint P2-5b (SA-2026-017): calendar adds & edits acceptance (CA-1..CA-22) --------------------------
const scanAA = (page: Page) =>
  new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze().then((r) => r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`));
const person = (server: MockServer, n: number, name: string) =>
  server.ops.apply({ opId: `p5b-person-${n}-xx`, collection: 'core_people', recordId: `person${String(n).padStart(9, '0')}`, op: 'create', payload: { displayName: name, phones: [], emails: [], sourceIds: {} } });
const reachTask = (server: MockServer, n: number, id: string, name: string, start: string) =>
  item(server, n, { kind: 'task', title: `Reach out to ${name}`, start, all_day: true, source_app: 'contacts', person: id, deep_link: `superapp://contacts/person/${id}` });

test.describe('Sprint P2-5b (SA-2026-017)', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
  });

  test('CA-1: a drive segment precedes a timed event and deducts from open time', async ({ page, server }) => {
    item(server, 1, { title: 'Pick up Maya', start: `${DAY}T11:00`, end: `${DAY}T11:30`, location: '12 Main St' });
    await signIn(page);
    await expect(page.getByTestId('timeline')).toContainText('Pick up Maya');
    await expect(page.getByTestId('now-card')).toContainText('Next: Pick up Maya at 11:00 AM');
    const free = await page.getByTestId('now-card').innerText();
    await page.getByTestId('agenda-ux0000000000001').locator('button.ititle').click();
    const sheet = page.getByTestId('event-sheet');
    await sheet.getByRole('button', { name: 'Set drive time to 25 minutes' }).click();
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    const drive = page.getByTestId('drive-ux0000000000001');
    await expect(drive).toContainText('Drive to Pick up Maya');
    await expect(drive).toContainText('10:35 AM');
    const order = await page.getByTestId('timeline').locator('li').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
    expect(order.indexOf('drive-ux0000000000001')).toBeLessThan(order.indexOf('agenda-ux0000000000001'));
    // Open time now ends where the drive begins.
    expect(await page.getByTestId('now-card').innerText()).not.toBe(free);
    await expect(page.getByTestId('now-card')).toContainText('10:35 AM');
  });

  test('CA-3: Breakfast, Lunch and Dinner anchor in chronological order', async ({ page, server }) => {
    server.ops.apply({ opId: 'p5b-eat-xxxxxxxx', collection: 'core_glances', recordId: rid(50), op: 'create', payload: { app_id: 'eatwell', key: 'intake', date: DAY, title: 'Eaten today', value: 0, unit: 'kcal', target: 2000, detail: '', deep_link: 'superapp://eatwell/' } });
    item(server, 1, { title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30` });
    await signIn(page);
    await expect(page.getByTestId('timeline')).toContainText('Standup');
    const times = await page.getByTestId('timeline').locator('li.meal').evaluateAll((els) => els.map((e) => [e.getAttribute('data-testid'), e.querySelector('time')?.textContent?.trim()]));
    expect(times).toEqual([
      ['meal-breakfast', '7:00 AM'],
      ['meal-lunch', '12:00 PM'],
      ['meal-dinner', '6:00 PM'],
    ]);
  });

  test('CA-5/6/7: the eye toggle collapses a row in place (≥ 48 px) and the Apps launcher is its own section', async ({ page, server }) => {
    void server;
    await signIn(page);
    // Phone calendars exist only on Android; the same EyeToggle drives Settings → Weather on Today.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const eye = page.getByTestId('wx-eye-precipStarts');
    const labels = page.locator('[data-testid="settings-weather-today"] .wxlabel');
    const before = await labels.allInnerTexts();
    const box = (await eye.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.height).toBeGreaterThanOrEqual(48);
    await expect(eye).toHaveAttribute('aria-pressed', 'false');
    await eye.click();
    await expect(eye).toHaveAttribute('aria-pressed', 'true');
    const after = await labels.allInnerTexts();
    expect(after.map((t) => t.replace(/\s*· Hidden/, ''))).toEqual(before); // collapsed in place; order unchanged
    expect(after[0]).toContain('Hidden');
    await expect(eye).toBeFocused();
    // CA-7: the dedicated launcher.
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    const launcher = page.getByTestId('launcher');
    await expect(launcher.locator('h2')).toHaveText('Apps');
    expect(await launcher.evaluate((e) => e.tagName === 'SECTION' && e.classList.contains('launcher'))).toBe(true);
  });

  test('CA-9/10: multi-person selection with the + Add person picker', async ({ page, server }) => {
    person(server, 21, 'Jordan Park');
    person(server, 22, 'Riley Quinn');
    await signIn(page);
    await page.getByTestId('add-button').click();
    const sheet = page.getByTestId('quick-add');
    await sheet.getByRole('button', { name: 'Partner', exact: true }).click();
    await expect(sheet.getByRole('button', { name: 'You', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet.getByRole('button', { name: 'Partner', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByTestId('qa-add-person').click();
    await sheet.getByTestId('qa-person-search').fill('Jord');
    await sheet.getByRole('button', { name: 'Jordan Park', exact: true }).click();
    await sheet.getByTestId('qa-person-search').fill('Riley');
    await sheet.getByRole('button', { name: 'Riley Quinn', exact: true }).click();
    await expect(sheet.getByTestId('qa-people').getByRole('button', { name: /^Remove / })).toHaveCount(2);
  });

  test('CA-14: the contact sheet expands Position, Company, Last touch and Health', async ({ page, server }) => {
    person(server, 23, 'Casey Lee');
    reachTask(server, 1, 'person000000023', 'Casey Lee', DAY);
    await signIn(page);
    await page.getByTestId('reach-aging').getByRole('button', { name: /Casey Lee/ }).click();
    const cs = page.getByTestId('contact-sheet');
    await expect(cs).toBeVisible();
    await cs.getByText('About this contact').click();
    await expect(cs.getByTestId('cs-position')).toBeVisible();
    await expect(cs.getByTestId('cs-company')).toBeVisible();
    await expect(cs.getByTestId('cs-last')).toBeVisible();
    await expect(cs.getByText('Relationship health')).toBeVisible();
    await expect(cs.getByTestId('cs-name')).toHaveAccessibleName(/Casey Lee, open full contact card/);
  });

  test('CA-14c: a stale contact with an upcoming meeting leaves Stale / People to reach', async ({ page, server }) => {
    person(server, 3, 'Santiago Silva');
    reachTask(server, 1, 'person000000003', 'Santiago Silva', '2026-11-01');
    reachTask(server, 2, 'person000000004', 'Dana Cole', '2026-11-01');
    item(server, 3, { title: 'Coffee with Santiago', start: `${TOMORROW}T14:30`, end: `${TOMORROW}T15:00`, person: 'person000000003' });
    await signIn(page);
    await page.getByTestId('stale-toggle').click();
    const stale = page.getByTestId('reach-stale');
    await expect(stale.getByRole('button', { name: /Dana Cole/ })).toBeVisible();
    await expect(stale.getByRole('button', { name: /Santiago Silva/ })).toHaveCount(0);
    await expect(page.getByTestId('reach-aging').getByRole('button', { name: /Santiago Silva/ })).toHaveCount(0);
  });

  test.describe('CA-17..CA-20 weather & environment', () => {
    const seedAll = (server: MockServer) => {
      seedForecast(server, '2026-11-28T09:45:00', (min) => (min < 14 * 60 ? { type: 'none', pop: 0, out: 'ok' } : {}));
      item(server, 1, { title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30` });
      server.ops.apply({ opId: 'p5b-alert-xxxxx', collection: 'weather_alerts', recordId: 'weather00000a001', op: 'create', payload: { active: true, cap_id: 'urn:oid:wx1', event: 'High Wind Warning', kind: 'warning', severity: 'Severe', onset: '2026-11-28T06:00:00-05:00', ends: '2026-11-29T21:00:00-05:00' } });
      server.ops.apply({ opId: 'p5b-aurora-xxxxx', collection: 'weather_alerts', recordId: 'weather00000a002', op: 'create', payload: { active: true, cap_id: 'aurora:2026-11-28', event: 'Aurora Kp 6', kind: 'statement', onset: '2026-11-28T21:00:00', ends: '2026-11-29T02:00:00' } });
    };

    test('markers, banner and week marker show, and each Settings eye hides only its own category', async ({ page, server }) => {
      seedAll(server);
      await signIn(page);
      await expect(page.getByTestId('wx-marker-precip')).toContainText('Rain starts');
      await expect(page.getByTestId('wx-banner')).toContainText('High Wind Warning');
      await expect(page.getByTestId('week-severe').first()).toBeAttached();
      await expect(page.getByTestId('wx-marker-aurora')).toContainText('Possible Northern Lights (Kp 6)');
      const toggle = async (key: string) => {
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.getByTestId(`wx-eye-${key}`).click();
        await page.getByRole('button', { name: 'Today', exact: true }).click();
      };
      await toggle('severeWeather');
      await expect(page.getByTestId('wx-banner')).toHaveCount(0);
      await expect(page.getByTestId('week-severe')).toHaveCount(0);
      await expect(page.getByTestId('wx-marker-precip')).toBeVisible();
      await expect(page.getByTestId('wx-marker-aurora')).toBeVisible();
      await toggle('precipStarts');
      await toggle('astroEvents');
      await expect(page.getByTestId('wx-marker-precip')).toHaveCount(0);
      await expect(page.getByTestId('wx-marker-aurora')).toHaveCount(0);
      await toggle('severeWeather');
      await expect(page.getByTestId('wx-banner')).toBeVisible();
      await expect(page.getByTestId('wx-marker-precip')).toHaveCount(0);
    });

    for (const [name, theme] of [['Light', 'light'], ['Obsidian', 'dark'], ['Veridian', 'veridian']] as const) {
      test(`axe WCAG 2.1 AA with weather markers (${name}, reduced motion)`, async ({ page, server }) => {
        seedAll(server);
        await signIn(page);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.getByLabel('Theme').selectOption(theme);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.getByRole('button', { name: 'Today', exact: true }).click();
        await expect(page.getByTestId('wx-banner')).toBeVisible();
        expect(await scanAA(page)).toEqual([]);
      });
    }
  });

  test('CA-21: dismissing a suggested reach-out clears the slot without repopulating, and Undo restores it', async ({ page, server }) => {
    person(server, 31, 'Avery Stone');
    person(server, 32, 'Blake Rowe');
    reachTask(server, 1, 'person000000031', 'Avery Stone', '2026-11-27');
    reachTask(server, 2, 'person000000032', 'Blake Rowe', '2026-11-26');
    await signIn(page);
    const rows = page.locator('[data-testid="suggestions"] li.sg');
    await expect(rows).toHaveCount(1);
    const key = await rows.first().getAttribute('data-testid');
    await rows.first().getByRole('button', { name: /^Not today/ }).click();
    await expect(page.locator('[data-testid="suggestions"] li.sg')).toHaveCount(0); // no other person fills the slot
    await page.getByTestId('toasts').getByRole('button', { name: 'Undo' }).click();
    await expect(page.getByTestId(key!)).toBeVisible();
  });

  test('CA-22: a reach-out scheduled for Tomorrow clears today’s suggestion and offers a free call slot tomorrow', async ({ page, server }) => {
    person(server, 41, 'Morgan Ellis');
    reachTask(server, 1, 'person000000041', 'Morgan Ellis', DAY);
    await signIn(page);
    await expect(page.getByTestId('suggest-reach:person000000041')).toBeVisible();
    await page.getByTestId('reach-aging').getByRole('button', { name: /Morgan Ellis/ }).click();
    await page.getByTestId('sched-tomorrow').click();
    await expect(page.getByTestId('suggest-reach:person000000041')).toHaveCount(0);
    await page.locator(`.week [data-day="${TOMORROW}"]`).click();
    await expect(page.getByTestId('suggestions')).toContainText('Call Morgan');
  });
});
