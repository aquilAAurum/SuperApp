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
    await f.getByRole('button', { name: 'Open via Google News' }).click();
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

  for (const theme of ['light', 'dark'] as const) {
    test(`meets WCAG 2.1 AA in the ${theme} theme`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.emulateMedia({ colorScheme: theme });
      await openAerie(page);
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

// Keep unused ids referenced for readers of the seed.
void [MEETING, NEWS_OTHER, TOWN_NOTICE, NEWS_OLD];
