import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// The Aerie R1 S4 (SA-2026-014 AE-11..AE-18, P23-I3) inside the real shell, against the mocked server.
// Items and feeds are written by server hooks in production; here they are seeded the same way.
const NOW = new Date('2026-12-08T20:00:00Z'); // 3:00 PM in New York
const ago = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString();
const rid = (n: number) => `aerie${String(n).padStart(10, '0')}`;
const LONG = `https://news.google.com/rss/articles/${'CBMi'.repeat(80)}?oc=5`;
const androidLink = (page: Page, url: string) => page.evaluate((u) => window.dispatchEvent(new CustomEvent('superapp:link', { detail: u })), url);
const aerie = (page: Page) => page.frameLocator('iframe[data-app-id="aerie"]');

const ALERT = rid(1);
const NEWS_LONG = rid(2);
const MEETING = rid(3);
const NEWS_OTHER = rid(4);
const TOWN_NOTICE = rid(5);
const NEWS_OLD = rid(6);

function seed(server: MockServer) {
  const create = (n: number, collection: string, payload: Record<string, unknown>) => server.ops.apply({ opId: `seed-aerie-${n}-xxxx`, collection, recordId: rid(n), op: 'create', payload });
  create(1, 'aerie_items', { source: rid(10), source_name: 'Milford Alerts', section: 'alerts', kind: 'alert', alert_level: 'urgent', title: 'Water main break on Main Street', excerpt: 'Avoid the area.', link: 'https://www.milfordma.gov/alerts/1', link_host: 'milfordma.gov', published_at: ago(2), fetched_at: ago(1) });
  create(2, 'aerie_items', { source: rid(13), source_name: 'Milford Daily News', section: 'news', kind: 'article', title: 'Select Board approves the FY27 budget', excerpt: 'Plain text excerpt: the board voted 4-1 on Monday.', link: LONG, link_host: 'news.google.com', published_at: ago(3), fetched_at: ago(1) });
  create(3, 'aerie_items', { source: rid(12), source_name: 'Town of Milford', section: 'meetings', kind: 'meeting', title: 'School Committee meeting', excerpt: 'Agenda posted.', link: 'https://www.milfordma.gov/agenda/9', link_host: 'milfordma.gov', published_at: ago(4), fetched_at: ago(1) });
  create(4, 'aerie_items', { source: rid(11), source_name: 'Milford Free Press', section: 'news', kind: 'article', title: 'Library hours extended', excerpt: 'More evenings.', link: 'https://www.milfordfreepress.com/a/1', link_host: 'milfordfreepress.com', published_at: ago(5), fetched_at: ago(1) });
  create(5, 'aerie_items', { source: rid(14), source_name: 'Town of Milford', section: 'town', kind: 'notice', title: 'Leaf pickup begins', excerpt: 'Curbside.', link: 'https://www.milfordma.gov/n/2', link_host: 'milfordma.gov', published_at: ago(6), fetched_at: ago(1) });
  create(6, 'aerie_items', { source: rid(11), source_name: 'Milford Free Press', section: 'news', kind: 'article', title: 'Turkey trot results', excerpt: 'Records fell.', link: 'https://www.milfordfreepress.com/a/0', link_host: 'milfordfreepress.com', published_at: ago(30), fetched_at: ago(1) });
  // Real PocketBase: the feed record has its own projected id; `source` is the digest_sources id items carry.
  // Real PocketBase: the feed record has its own projected id; `source` is the digest_sources id items carry.
  create(7, 'aerie_feeds', { source: rid(10), name: 'Milford Alerts', section: 'alerts', status: 'working', last_checked: ago(1), last_ok: ago(1), items: 1 });
  create(8, 'aerie_feeds', { source: rid(11), name: 'Milford Free Press', section: 'news', status: 'working', last_checked: ago(1), last_ok: ago(1), items: 2 });
  create(9, 'aerie_feeds', { source: rid(12), name: 'Town of Milford', section: 'town', status: 'failing', last_checked: ago(1), last_ok: ago(30), last_error: 'HTTP 403', items: 2 });
}

/** The two feed ids a source id refers to: items link to a feed through `source`. */
async function openAerie(page: Page): Promise<void> {
  await page.getByTestId('tile-aerie').click();
  await expect(aerie(page).getByRole('heading', { level: 1, name: 'The Aerie' })).toBeVisible({ timeout: 10_000 });
  await expect(aerie(page).getByTestId('aerie-loading')).toHaveCount(0);
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).include('iframe[data-app-id="aerie"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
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

test.describe('The Aerie R1', () => {
  test.use({ timezoneId: 'America/New_York' });

  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(NOW);
    seed(server);
    await signIn(page);
  });

  test('AE-11: Town, News and Meetings tabs, day grouping, pinned TOWN ALERT', async ({ page }) => {
    await openAerie(page);
    const f = aerie(page);
    await expect(f.getByTestId('aerie-alert')).toContainText('TOWN ALERT');
    await expect(f.getByTestId('aerie-alert')).toContainText('Water main break on Main Street');
    await expect(f.getByTestId('aerie-item')).toHaveCount(1); // the notice; the alert is pinned, not listed
    await expect(f.getByTestId('aerie-item').first()).toContainText('Leaf pickup begins');

    await f.getByRole('button', { name: 'News', exact: true }).click();
    await expect(f.getByTestId('aerie-alert')).toHaveCount(0); // the banner belongs to Town
    await expect(f.getByTestId('aerie-item')).toHaveText([/Select Board approves/, /Library hours extended/, /Turkey trot results/]);
    await expect(f.getByRole('heading', { level: 2, name: /^(Today|Yesterday)$/ })).toHaveText(['Today', 'Yesterday']);

    await f.getByRole('button', { name: 'Meetings', exact: true }).click();
    await expect(f.getByTestId('aerie-item')).toHaveText([/School Committee meeting/]);
  });

  test('AE-12: shows the header status, reads offline from the mirror, and says when a section is empty', async ({ page, server }) => {
    await openAerie(page);
    const f = aerie(page);
    await expect(f.getByTestId('aerie-status')).toContainText('Updated');
    await page.context().setOffline(true);
    await expect(f.getByTestId('aerie-status')).toContainText('Offline · updated 1 h ago');
    await f.getByRole('button', { name: 'News', exact: true }).click();
    await expect(f.getByTestId('aerie-item')).toHaveCount(3); // read from the phone, no network
    await page.context().setOffline(false);
    // Empty section: hide the only Meetings source in Sources and settings, then look at the tab.
    await f.getByRole('button', { name: 'Sources and settings' }).click();
    await f.getByLabel('Hide Town of Milford').check();
    await expect.poll(() => server.ops.liveRecords('aerie_settings')[0]?.hidden_sources, { timeout: 15_000 }).toHaveLength(1);
    await f.getByRole('button', { name: 'Done' }).click();
    await f.getByRole('button', { name: 'Meetings', exact: true }).click();
    await expect(f.getByTestId('aerie-empty')).toContainText('Nothing new in Meetings this week.', { timeout: 15_000 });
  });

  test('AE-13/P23-I3: the item sheet shows plain text and opens a 300+ character Google News link on API 1.7', async ({ page }) => {
    await openAerie(page);
    const f = aerie(page);
    expect(LONG.length).toBeGreaterThan(300);
    await page.evaluate(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
    });
    await f.getByRole('button', { name: 'News', exact: true }).click();
    const row = f.locator('[data-k="item-' + NEWS_LONG + '"]');
    await row.click();
    await expect(f.getByRole('heading', { level: 2, name: 'Select Board approves the FY27 budget' })).toBeFocused();
    await expect(f.getByTestId('aerie-excerpt')).toHaveText('Plain text excerpt: the board voted 4-1 on Monday.');
    await axe(page);
    await f.getByRole('button', { name: 'Open article via Google News' }).click();
    await page.getByRole('button', { name: 'Allow', exact: true }).click(); // apps.launch consent
    await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([LONG]);
    await f.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(row).toBeFocused();
  });

  test('AE-15/16: hiding a source persists to aerie_settings and hides its items; Done restores focus', async ({ page, server }) => {
    await openAerie(page);
    const f = aerie(page);
    await f.getByRole('button', { name: 'News', exact: true }).click();
    await expect(f.getByTestId('aerie-item')).toHaveCount(3);
    await f.getByRole('button', { name: 'Sources and settings' }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Sources and settings' })).toBeFocused();
    await expect(f.getByTestId('aerie-source')).toHaveCount(3);
    await expect(f.getByTestId('aerie-source-status').filter({ hasText: 'failing' })).toContainText('HTTP 403');
    await axe(page);
    await f.getByLabel('Hide Milford Free Press').check();
    await expect.poll(() => server.ops.liveRecords('aerie_settings')[0]?.hidden_sources, { timeout: 15_000 }).toHaveLength(1);
    expect(server.ops.liveRecords('aerie_settings')).toHaveLength(1);
    await f.getByRole('button', { name: 'Done' }).click();
    await expect(f.getByRole('button', { name: 'Sources and settings' })).toBeFocused();
    await expect(f.getByTestId('aerie-item')).toHaveCount(1);
    await expect(f.getByTestId('aerie-item')).toContainText('Select Board approves');
  });

  test('AE-17: deep links open a section and an item', async ({ page }) => {
    const f = aerie(page);
    await androidLink(page, 'superapp://aerie/section/meetings');
    await expect(f.getByRole('button', { name: 'Meetings', exact: true })).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
    await expect(f.getByTestId('aerie-item')).toHaveText([/School Committee meeting/]);
    await page.clock.setFixedTime(new Date(NOW.getTime() + 10_000)); // past the shell's loop guard for repeated links
    await androidLink(page, `superapp://aerie/item/${NEWS_LONG}`);
    await expect(f.getByRole('heading', { level: 2, name: 'Select Board approves the FY27 budget' })).toBeVisible();
    await f.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(f.getByRole('button', { name: 'News', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  for (const theme of ['light', 'dark', 'veridian'] as const) {
    test(`meets WCAG 2.1 AA in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.emulateMedia({ colorScheme: theme === 'light' ? 'light' : 'dark' });
      await openAerie(page);
      await paint(page, 'iframe[data-app-id="aerie"]', theme);
      const f = aerie(page);
      await axe(page);
      await f.getByRole('button', { name: 'News', exact: true }).click();
      await axe(page);
      await f.getByRole('button', { name: 'Sources and settings' }).click();
      await axe(page);
    });
  }
});

test.describe('The Aerie R1: Today alert glance', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('AE-18: the aerie/alert glance opens the alert item sheet', async ({ page, server }) => {
    await page.clock.setFixedTime(NOW);
    seed(server);
    server.ops.apply({ opId: 'seed-aerie-glance-x', collection: 'core_glances', recordId: rid(30), op: 'create', payload: { app_id: 'aerie', key: 'alert', date: '2026-12-08', title: 'Town alert', detail: 'Water main break on Main Street', deep_link: `superapp://aerie/item/${ALERT}` } });
    await signIn(page);
    // Wait for the glance to hydrate (core_glances sync) so glanceRoute('aerie') never races it in CI.
    await expect(page.getByTestId('tile-aerie')).toContainText('Town alert', { timeout: 15_000 });
    await page.getByTestId('tile-aerie').click();
    await expect(aerie(page).getByRole('heading', { level: 2, name: 'Water main break on Main Street' })).toBeVisible({ timeout: 10_000 });
    await aerie(page).getByRole('button', { name: 'Back', exact: true }).click();
    await expect(aerie(page).getByTestId('aerie-alert')).toBeVisible();
  });
});

// ---- 0.2.0 (§18): item page or straight to the article, read and hidden items, swipe, filter -------------

const NO_SUMMARY = rid(15);
const NO_SUMMARY_LINK = 'https://www.milforddailynews.com/story/news/2026/12/08/x/1/';

/** Seeds the R1 fixtures plus a Google News style item without a summary (what the server stores today). */
function seedV2(server: MockServer) {
  seed(server);
  server.ops.apply({ opId: 'seed-aerie-15-xxxx', collection: 'aerie_items', recordId: NO_SUMMARY, op: 'create', payload: { source: rid(13), source_name: 'Milford Daily News', section: 'news', kind: 'news', title: 'New cafe opens downtown', excerpt: '', link: NO_SUMMARY_LINK, link_host: 'milforddailynews.com', via: 'Google News', published_at: ago(2.5), fetched_at: ago(1) } });
}

type Stored = { aerie_state?: number; read?: string; hidden?: string };
/** How many items the aerie_settings record holds as read and as hidden (8-character keys). */
const storedState = (server: MockServer) => {
  const v = server.ops.liveRecords('aerie_settings')[0]?.followed_bodies as Stored | string | undefined;
  const o = typeof v === 'string' ? (JSON.parse(v) as Stored) : v;
  return { read: (o?.read ?? '').length / 8, hidden: (o?.hidden ?? '').length / 8 };
};

const row = (page: Page, id: string) => aerie(page).locator(`[data-k="item-${id}"]`);

async function swipe(page: Page, id: string, dir: 'left' | 'right') {
  const box = (await row(page, id).boundingBox())!;
  const y = box.y + box.height / 2;
  const [from, to] = dir === 'left' ? [box.x + box.width * 0.85, box.x + box.width * 0.1] : [box.x + box.width * 0.15, box.x + box.width * 0.9];
  await page.mouse.move(from, y);
  await page.mouse.down();
  await page.mouse.move(to, y + 4, { steps: 12 });
  await page.mouse.up();
}

test.describe('The Aerie 0.2.0', () => {
  test.use({ timezoneId: 'America/New_York' });

  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(NOW);
    seedV2(server);
    await signIn(page);
  });

  test('an item with a summary opens its page (marked read, persisted); one without opens the article directly', async ({ page, server }) => {
    await openAerie(page);
    const f = aerie(page);
    await page.evaluate(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
    });
    await f.getByRole('button', { name: 'News', exact: true }).click();
    const lib = row(page, NEWS_OTHER);
    await expect(lib).toHaveAttribute('data-read', 'false');
    await expect(lib.locator('.t')).toHaveCSS('font-weight', '700');
    await expect(lib).toContainText('Unread.');

    // With a summary: the page shows it, the source, the date and Open article.
    await lib.click();
    await expect(f.getByRole('heading', { level: 2, name: 'Library hours extended' })).toBeFocused();
    const detail = f.getByTestId('aerie-detail');
    await expect(detail.getByTestId('aerie-excerpt')).toHaveText('More evenings.');
    await expect(detail).toContainText('Milford Free Press');
    await expect(detail).toContainText('Tue 8 Dec, 10:00 AM');
    await expect(f.getByRole('button', { name: 'Open article at milfordfreepress.com' })).toBeVisible();
    await expect(f.getByTestId('aerie-sheet-read')).toHaveText('Mark unread');
    await axe(page);
    await f.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(lib).toBeFocused();
    await expect(lib).toHaveAttribute('data-read', 'true');
    await expect(lib.locator('.t')).toHaveCSS('font-weight', '400');
    await expect.poll(() => storedState(server).read, { timeout: 15_000 }).toBe(1);

    // Without a summary (Google News today): no empty page, the article opens.
    const cafe = row(page, NO_SUMMARY);
    await cafe.click();
    await page.getByRole('button', { name: 'Allow', exact: true }).click(); // apps.launch consent
    await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual([NO_SUMMARY_LINK]);
    await expect(f.getByTestId('aerie-detail')).toHaveCount(0);
    await expect(cafe).toHaveAttribute('data-read', 'true');
    await expect.poll(() => storedState(server).read, { timeout: 15_000 }).toBe(2);
    expect(server.ops.liveRecords('aerie_settings')).toHaveLength(1);

    // Read state is a synced record: it holds after The Aerie is closed and opened again.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await openAerie(page);
    await f.getByRole('button', { name: 'News', exact: true }).click();
    await expect(row(page, NEWS_OTHER)).toHaveAttribute('data-read', 'true');
    await expect(row(page, NO_SUMMARY)).toHaveAttribute('data-read', 'true');
    await expect(row(page, NEWS_LONG)).toHaveAttribute('data-read', 'false');
  });

  test('swipe left hides and swipe right marks read, each with Undo; buttons and keys do the same', async ({ page, server }) => {
    await openAerie(page);
    const f = aerie(page);
    await f.getByRole('button', { name: 'News', exact: true }).click();
    await expect(f.getByTestId('aerie-item')).toHaveCount(4);

    // Swipe right: read, without opening the item.
    await swipe(page, NEWS_OLD, 'right');
    await expect(row(page, NEWS_OLD)).toHaveAttribute('data-read', 'true');
    await expect(f.getByTestId('aerie-detail')).toHaveCount(0);
    await expect(f.locator('#toast')).toContainText('Marked as read.');
    await f.getByTestId('aerie-undo').click();
    await expect(row(page, NEWS_OLD)).toHaveAttribute('data-read', 'false');

    // Swipe left: hidden, then Undo brings it back.
    await swipe(page, NEWS_OLD, 'left');
    await expect(row(page, NEWS_OLD)).toHaveCount(0);
    await expect(f.locator('#toast')).toContainText('Item hidden.');
    await expect.poll(() => storedState(server).hidden, { timeout: 15_000 }).toBe(1);
    await f.getByTestId('aerie-undo').click();
    await expect(row(page, NEWS_OLD)).toHaveCount(1);
    await expect.poll(() => storedState(server).hidden, { timeout: 15_000 }).toBe(0);

    // A short drag springs back and does not open the item.
    const box = (await row(page, NEWS_OLD).boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8 - 40, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(row(page, NEWS_OLD)).toHaveCount(1);
    await expect(f.getByTestId('aerie-detail')).toHaveCount(0);

    // Without a gesture: the Actions button, then the keyboard.
    await f.getByRole('button', { name: 'Actions for Turkey trot results' }).click();
    await expect(f.getByRole('button', { name: 'Actions for Turkey trot results' })).toHaveAttribute('aria-expanded', 'true');
    await f.getByRole('button', { name: 'Mark read: Turkey trot results' }).click();
    await expect(row(page, NEWS_OLD)).toHaveAttribute('data-read', 'true');
    await f.getByRole('button', { name: 'Hide: Turkey trot results' }).click();
    await expect(row(page, NEWS_OLD)).toHaveCount(0);
    await expect(f.getByTestId('aerie-item')).toHaveCount(3);
    await expect(row(page, NEWS_OTHER)).toBeFocused(); // focus moves to a neighbouring row
    await row(page, NEWS_OTHER).press('r');
    await expect(row(page, NEWS_OTHER)).toHaveAttribute('data-read', 'true');
    await row(page, NEWS_OTHER).press('Delete');
    await expect(row(page, NEWS_OTHER)).toHaveCount(0);
    await expect.poll(() => storedState(server), { timeout: 15_000 }).toEqual({ read: 2, hidden: 2 });
  });

  test('the compact filter narrows by date, source, read state and shows hidden items', async ({ page }) => {
    await openAerie(page);
    const f = aerie(page);
    await f.getByRole('button', { name: 'News', exact: true }).click();
    await expect(f.getByTestId('aerie-filter')).toHaveCount(0); // closed until asked
    await f.getByTestId('aerie-filter-toggle').click();
    await expect(f.getByTestId('aerie-filter-toggle')).toHaveAttribute('aria-expanded', 'true');
    await axe(page);

    await f.getByLabel('Date').selectOption('today');
    await expect(f.getByTestId('aerie-item')).toHaveText([/New cafe opens/, /Select Board approves/, /Library hours extended/]);
    await expect(f.getByTestId('aerie-filter-toggle')).toHaveText('Filter (1)');
    await f.getByLabel('Source').selectOption({ label: 'Milford Daily News' });
    await expect(f.getByTestId('aerie-item')).toHaveText([/New cafe opens/, /Select Board approves/]);
    await f.getByLabel('Date').selectOption('all');
    await f.getByLabel('Source').selectOption({ label: 'All sources' });

    await row(page, NEWS_OTHER).press('r');
    await f.getByLabel('Show', { exact: true }).selectOption('unread');
    await expect(f.getByTestId('aerie-item')).toHaveCount(3);
    await expect(row(page, NEWS_OTHER)).toHaveCount(0);
    await f.getByLabel('Show', { exact: true }).selectOption('read');
    await expect(f.getByTestId('aerie-item')).toHaveText([/Library hours extended/]);
    await f.getByLabel('Show', { exact: true }).selectOption('all');

    await row(page, NEWS_OLD).press('Delete');
    await expect(row(page, NEWS_OLD)).toHaveCount(0);
    await f.getByLabel('Show hidden items').check();
    await expect(row(page, NEWS_OLD)).toContainText('Hidden');
    await axe(page);
    await f.getByLabel('Date').selectOption('today');
    await f.getByLabel('Source').selectOption({ label: 'Milford Free Press' });
    await f.getByLabel('Show', { exact: true }).selectOption('unread');
    await expect(f.getByTestId('aerie-filter-empty')).toContainText('No items match this filter.');
    await f.getByRole('button', { name: 'Clear filter' }).first().click();
    await expect(f.getByTestId('aerie-item')).toHaveCount(3); // the hidden one is out again
    await expect(f.getByTestId('aerie-filter-toggle')).toHaveText('Filter');
  });

  test('the item page can mark unread and hide, with Undo back in the list', async ({ page }) => {
    await openAerie(page);
    const f = aerie(page);
    await row(page, TOWN_NOTICE).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Leaf pickup begins' })).toBeFocused();
    await f.getByTestId('aerie-sheet-read').click();
    await expect(f.getByTestId('aerie-sheet-read')).toHaveText('Mark read');
    await f.getByTestId('aerie-sheet-hide').click();
    await expect(f.getByRole('heading', { level: 1, name: 'The Aerie' })).toBeVisible();
    await expect(row(page, TOWN_NOTICE)).toHaveCount(0);
    await f.getByTestId('aerie-undo').click();
    await expect(row(page, TOWN_NOTICE)).toHaveAttribute('data-read', 'false');
  });
});

// Keep unused ids referenced for readers of the seed.
void [MEETING, NEWS_OTHER, TOWN_NOTICE, NEWS_OLD];
