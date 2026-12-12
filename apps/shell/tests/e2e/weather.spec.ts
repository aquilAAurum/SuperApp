import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Weather subapp (SA-2026-011 R1) inside the real shell, against the mocked server. The snapshot and
// brief are real records written by the weather hooks from live NWS data (Boston, 2026-12-02 03:06 EST).
const fx = JSON.parse(readFileSync(new URL('./weather-fixture.json', import.meta.url), 'utf8')) as { snapshot: Record<string, unknown>; brief: Record<string, unknown> };
const weather = (page: Page) => page.frameLocator('iframe[data-app-id="weather"]');
const rid = (n: number) => `weather${String(n).padStart(8, '0')}`;

function seed(server: MockServer, withAlert = true) {
  const create = (n: number, collection: string, payload: Record<string, unknown>) => server.ops.apply({ opId: `seed-weather-${n}-xx`, collection, recordId: rid(n), op: 'create', payload });
  create(1, 'weather_snapshots', { ...fx.snapshot, changes: [{ kind: 'precip_start', at: 0, text: 'Rain likely from about 3 pm (70 %)' }] });
  create(2, 'weather_briefs', fx.brief);
  create(3, 'weather_places', { name: 'Current location', lat: 42.36, lon: -71.06, current: true, source: 'gps', located_at: '2026-12-02T08:00:00Z' });
  create(4, 'weather_settings', { timezone: 'America/New_York', brief_enabled: true, brief_time: '19:00', quiet_start: '22:00', quiet_end: '07:00', notify_warnings: true, notify_watches: true, notify_outlook: true });
  if (withAlert)
    create(5, 'weather_alerts', { cap_id: 'urn:oid:test', event: 'Wind Advisory', kind: 'advisory', severity: 'Moderate', headline: 'Wind Advisory until 6 PM EST', description: 'West winds 20 to 30 mph with gusts up to 50 mph.', instruction: 'Secure outdoor objects.', onset: '2026-12-02T08:00:00Z', ends: '2026-12-02T23:00:00Z', active: true });
}

async function openWeather(page: Page): Promise<void> {
  await page.getByTestId('tile-weather').click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toContainText('use your location', { timeout: 10_000 });
  await sheet.getByRole('button', { name: 'Allow once' }).click();
  await expect(weather(page).getByTestId('weather-now')).toBeVisible({ timeout: 10_000 });
}

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).include('iframe[data-app-id="weather"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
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

test.describe('Weather subapp', () => {
  test.use({ timezoneId: 'America/New_York' });

  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(new Date('2026-12-02T08:20:00Z'));
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 42.3601, longitude: -71.0589, accuracy: 10 });
    seed(server);
    await signIn(page);
  });

  test('home puts changes and alerts first, then now, hourly and 7 days, with sources', async ({ page }) => {
    await openWeather(page);
    const f = weather(page);
    await expect(f.getByTestId('weather-source')).toContainText('Current location · NWS forecast, updated 14 min ago');
    await expect(f.getByTestId('weather-changes')).toContainText('Rain likely from about 3 pm');
    await expect(f.getByText('Wind Advisory', { exact: true })).toBeVisible();
    await expect(f.getByTestId('weather-now')).toContainText('34°');
    await expect(f.getByTestId('weather-now')).toContainText('Station KBOS');
    await expect(f.getByTestId('weather-daily').getByRole('listitem')).toHaveCount(7);
    await expect(f.getByTestId('weather-daily')).toContainText('Today');
    await axe(page);
    await page.screenshot({ path: 'test-results/weather-home.png', fullPage: true });
  });

  test('home meets WCAG 2.1 AA in Dark and in Veridian (CD-14 readiness)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await openWeather(page);
    const f = weather(page);
    // Today the shell sends 'dark' while Veridian is showing (SA-2026-015 V-5); the subapp is ready for the palette.
    await expect(f.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(f.locator('html')).not.toHaveAttribute('data-palette', /./);
    for (const p of ['dark', 'veridian'] as const) {
      await paint(page, 'iframe[data-app-id="weather"]', p);
      await expect(f.getByText('Wind Advisory', { exact: true })).toBeVisible();
      await axe(page);
    }
    expect(await f.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(26, 30, 23)');
  });

  test('reports the phone position rounded to 0.01° through ops (§3.3, WX-7)', async ({ page, server }) => {
    await openWeather(page);
    await expect.poll(() => server.ops.liveRecords('weather_places').find((p) => p.current)?.lat, { timeout: 15_000 }).toBe(42.36);
    const p = server.ops.liveRecords('weather_places').find((x) => x.current)!;
    expect(p).toMatchObject({ lat: 42.36, lon: -71.06, source: 'gps' });
  });

  test('shows the evening brief and saves settings', async ({ page, server }) => {
    await openWeather(page);
    const f = weather(page);
    await f.getByRole('button', { name: 'Brief' }).click();
    await expect(f.getByTestId('weather-brief')).toContainText('Tomorrow');
    await expect(f.getByRole('heading', { name: 'Week ahead: rain and snow' })).toBeVisible();
    await axe(page);
    await page.screenshot({ path: 'test-results/weather-brief.png', fullPage: true });
    await f.getByRole('button', { name: 'Back to weather' }).click();
    await f.getByRole('button', { name: 'Settings' }).click();
    await f.getByLabel('Watches and advisories').uncheck();
    await expect.poll(() => server.ops.liveRecords('weather_settings')[0]?.notify_watches, { timeout: 15_000 }).toBe(false);
    expect(server.ops.liveRecords('weather_settings')).toHaveLength(1); // no duplicate made on first open
    await axe(page);
  });

  test('marks a forecast older than 2 h as out of date (WX-8)', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-02T11:00:00Z'));
    await openWeather(page);
    await expect(weather(page).getByTestId('weather-source')).toContainText('Out of date.');
  });
});
