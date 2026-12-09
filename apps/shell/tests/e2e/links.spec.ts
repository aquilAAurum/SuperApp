import { readFileSync, readdirSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, launchHello, signIn, test, type MockServer } from './fixtures.ts';

// SA-2026-005 S1 Links: nav.open, inbound Android links (simulated appUrlOpen), refusals.
// Fictional records only.
const id = (s: string) => s.padEnd(15, '0').slice(0, 15);
const AVA = id('ava');
const frame = (page: Page, appId: string) => page.frameLocator(`iframe[data-app-id="${appId}"]`);
const hello = (page: Page) => frame(page, 'hello');
const contacts = (page: Page) => frame(page, 'contacts');

/** What Android delivers through @capacitor/app `appUrlOpen`; the browser build listens for this event. */
const androidLink = (page: Page, url: string) => page.evaluate((u) => window.dispatchEvent(new CustomEvent('superapp:link', { detail: u })), url);

function seed(server: MockServer): void {
  let clock = 0;
  const put = (collection: string, rec: Record<string, unknown>) =>
    server.ops.records.set(`${collection}/${rec.id}`, { owner: 'user00000000001', deleted: false, version: 1, updated: new Date(1_690_000_000_000 + ++clock * 1000).toISOString(), ...rec } as never);
  put('contacts_entities', { id: AVA, kind: 'person', title: 'Ava Torres' });
  put('contacts_people', { id: id('pava'), entity: AVA, display_name: 'Ava Torres', cadence_days: 30 });
}

/** WCAG 2.1 AA on the shell's own page (the subapp frames have their own scans). */
async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

/** Ops the server applied and requests that change something (realtime subscriptions are reads). */
const writes = (server: MockServer) => ({
  ops: server.ops.processed.size,
  requests: server.requests.filter((r) => !/^(GET|OPTIONS) /.test(r) && r !== 'POST /api/realtime').length,
});

test.describe('Links between apps (SA-2026-005 S1)', () => {
  test.beforeEach(async ({ page, server }) => {
    seed(server);
    await signIn(page);
  });

  test('nav.open opens the target with openedBy', async ({ page }) => {
    await launchHello(page);
    await hello(page).getByLabel('Link', { exact: true }).fill(`superapp://contacts/person/${AVA}`);
    await hello(page).getByRole('button', { name: 'Open link' }).click();
    await expect(contacts(page).getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByRole('heading', { level: 1, name: 'Contacts' })).toBeVisible();
    // The caller's refusals come back to the caller as typed errors, with no shell toast (D03 §C.4).
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await launchHello(page);
    await hello(page).getByLabel('Link', { exact: true }).fill('superapp://contacts/secret/1');
    await hello(page).getByRole('button', { name: 'Open link' }).click();
    await expect(hello(page).getByTestId('result-link').last()).toHaveText('Link refused: NOT_FOUND');
    await expect(page.getByRole('status').filter({ hasText: "can't open" })).toHaveCount(0);
  });

  test('a running target receives app.navigate instead of restarting', async ({ page }) => {
    await launchHello(page);
    await expect(hello(page).getByTestId('link-by')).toHaveText('nobody (plain launch)');
    // Mark the running document; a restart would lose it.
    const inner = page.locator('iframe[data-app-id="hello"]');
    const handle = await (await inner.elementHandle())!.contentFrame();
    await handle!.evaluate(() => ((window as unknown as { __alive: number }).__alive = 42));
    await androidLink(page, `superapp://hello/echo?text=${encodeURIComponent('<b>bold?</b> & more')}`);
    await expect(hello(page).getByTestId('link-by')).toHaveText('android');
    await expect(hello(page).getByTestId('link-route')).toHaveText('/echo?text=%3Cb%3Ebold%3F%3C%2Fb%3E+%26+more');
    // Values arrive as text, never markup (T-67).
    await expect(hello(page).getByTestId('link-echo')).toHaveText('<b>bold?</b> & more');
    await expect(hello(page).locator('b')).toHaveCount(0);
    expect(await handle!.evaluate(() => (window as unknown as { __alive?: number }).__alive)).toBe(42);
    await expect(page.locator('iframe[data-app-id="hello"]')).toHaveCount(1);
  });

  test('an Android link opens the card cold with openedBy android; an undeclared one is refused with a toast', async ({ page }) => {
    await androidLink(page, `superapp://contacts/person/${AVA}`);
    await expect(contacts(page).getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await androidLink(page, 'superapp://contacts/secret/1');
    await expect(page.getByText("Supra can't open that link.")).toBeVisible();
    await expect(page.getByTestId('subapp-host')).toBeHidden();
    await expectNoAxeViolations(page); // the refusal toast (D03 §C.4; P2-2 D08 J-3)
    await androidLink(page, 'superapp://nosuchapp/');
    await expect(page.getByText("Supra can't open that link.").first()).toBeVisible();
    // A cold start reads openedBy from app.getContext().
    await androidLink(page, 'superapp://hello/echo?text=hi');
    await expect(hello(page).getByTestId('link-by')).toHaveText('android');
    await expect(hello(page).getByTestId('link-echo')).toHaveText('hi');
  });

  test('links are refused in safe mode', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByLabel(/safe mode/i).check();
    await androidLink(page, `superapp://contacts/person/${AVA}`);
    await expect(page.getByText("Safe mode is on, so apps can't open.")).toBeVisible();
    await expect(page.locator('iframe[data-app-id]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Open Settings' }).click();
    await expect(page.getByLabel(/safe mode/i)).toBeChecked();
  });

  test('links to a turned-off app are refused', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^App manager/ }).click();
    await page.getByTestId('settings-subapps').locator('[data-app-id="contacts"]').getByRole('button').click();
    await page.getByTestId('toggle-app').click();
    await expect(page.getByTestId('detail-state')).toHaveText('Off');
    await androidLink(page, `superapp://contacts/person/${AVA}`);
    await expect(page.getByText('Contacts is off. Turn it on in App manager.')).toBeVisible();
    await expect(page.locator('iframe[data-app-id]')).toHaveCount(0);
    await expectNoAxeViolations(page); // the toast with its "Open App manager" action (P2-2 D08 J-3)
    // Another app's nav.open gets UNAVAILABLE, with no toast (the caller shows its own message).
    await page.getByRole('button', { name: 'Back to App manager' }).click();
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('button', { name: 'Diagnostics' }).click();
    await page.getByTestId('tile-hello').click();
    await hello(page).getByLabel('Link', { exact: true }).fill(`superapp://contacts/person/${AVA}`);
    await hello(page).getByRole('button', { name: 'Open link' }).click();
    await expect(hello(page).getByTestId('result-link').last()).toHaveText('Link refused: UNAVAILABLE');
  });

  test('the turned-off toast opens the App manager (D03 §C.4)', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^App manager/ }).click();
    await page.getByTestId('settings-subapps').locator('[data-app-id="contacts"]').getByRole('button').click();
    await page.getByTestId('toggle-app').click();
    await expect(page.getByTestId('detail-state')).toHaveText('Off');
    // Leave the App manager so the action has to bring it back.
    await page.getByRole('button', { name: 'Back to App manager' }).click();
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(page.getByLabel(/safe mode/i)).toBeVisible();

    await androidLink(page, `superapp://contacts/person/${AVA}`);
    await expect(page.getByText('Contacts is off. Turn it on in App manager.')).toBeVisible();
    await page.getByRole('button', { name: 'Open App manager' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'App manager' })).toBeFocused();
    await expect(page.getByTestId('settings-subapps').locator('[data-app-id="contacts"]')).toContainText('Off');
    await expect(page.getByText('Contacts is off. Turn it on in App manager.')).toHaveCount(0);
    await expect(page.locator('iframe[data-app-id]')).toHaveCount(0);

    // Opened from App detail it shows the list, not the detail; Back goes to Settings, its parent.
    await page.getByTestId('settings-subapps').locator('[data-app-id="contacts"]').getByRole('button').click();
    await expect(page.getByTestId('detail-state')).toHaveText('Off');
    // Another link: the same URL again within 2 s is dropped as a re-delivered intent.
    await androidLink(page, 'superapp://contacts/new?name=Bo');
    await expect(page.getByText('Contacts is off. Turn it on in App manager.')).toBeVisible();
    await page.getByRole('button', { name: 'Open App manager' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'App manager' })).toBeVisible();
    await expect(page.getByTestId('detail-state')).toHaveCount(0);
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await expect(page.getByLabel(/safe mode/i)).toBeVisible();
  });

  test('an inbound link never writes', async ({ page, server }) => {
    // Every pattern declared by a built-in subapp (from the manifests, not a hand list). Roots are a
    // plain launch (Weather writes its default settings on first run, link or not), so not listed here.
    const root = new URL('../../../../', import.meta.url).pathname;
    const links: string[] = [];
    for (const dir of readdirSync(`${root}subapps`)) {
      const m = JSON.parse(readFileSync(`${root}subapps/${dir}/app.json`, 'utf8')) as { id: string; deepLinks: string[] };
      for (const p of m.deepLinks) {
        const [path, query] = p.split('?');
        const filled = path!.replace(/:[A-Za-z0-9_-]+/g, AVA);
        const qs = query ? `?${query.split('&').map((n) => `${n}=${n === 'kcal' ? '550' : 'Test value'}`).join('&')}` : '';
        links.push(`superapp://${m.id}${filled}${qs}`);
      }
    }
    expect(links.length).toBeGreaterThanOrEqual(4);
    test.slow();
    const before = writes(server);
    for (const [i, link] of links.entries()) {
      await androidLink(page, link);
      const app = /^superapp:\/\/([a-z0-9]+)/.exec(link)![1]!;
      await expect(page.locator(`iframe[data-app-id="${app}"]`)).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(400);
      await page.getByRole('button', { name: 'Back to launcher' }).click();
      // The loop guard refuses the same caller → app within 2 s (T-70); space repeats out.
      const next = links[i + 1];
      if (next !== undefined && /^superapp:\/\/([a-z0-9]+)/.exec(next)![1] === app) await page.waitForTimeout(2100);
    }
    await page.waitForTimeout(1000);
    expect(writes(server)).toEqual(before);
  });
});

// D03 §C.4 "Signed out" and SA-2026-005 §5.3 rule 8: a link that arrives while nobody is signed in
// is dropped with one toast, and is not opened later by signing in (P2-2 threat review TR-6).
test('a link that arrives signed out is dropped with a toast and does not open after sign-in', async ({ page, server }) => {
  seed(server);
  await page.goto('/');
  await expect(page.getByLabel('Server URL')).toBeVisible();
  await androidLink(page, `superapp://contacts/person/${AVA}`);
  await expect(page.getByText('Sign in first, then open the link again.')).toBeVisible();
  await expect(page.locator('iframe[data-app-id]')).toHaveCount(0);
  await expectNoAxeViolations(page);
  await signIn(page);
  await page.waitForTimeout(500);
  await expect(page.locator('iframe[data-app-id]')).toHaveCount(0);
});

// Top level, not in the describe above: the clock must be pinned BEFORE signIn (shell.today.now is set at
// sign-in and ticks every 30 s), and a frozen Date.now() would trip the 2 s T-70 loop guard in the describe's
// tests. After 21:00 with no timed items the Today timeline renders empty (hidden), so the hour is pinned.
test('superapp://shell/ opens Today; superapp://weather (undeclared root) opens Weather', async ({ page, server }) => {
  await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
  seed(server);
  await signIn(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await androidLink(page, 'superapp://shell/');
  await expect(page.getByTestId('timeline')).toBeVisible();
  await androidLink(page, 'superapp://weather');
  await expect(page.locator('iframe[data-app-id="weather"]')).toBeVisible({ timeout: 10_000 });
});
