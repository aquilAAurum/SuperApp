import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { zipSync } from 'fflate';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { SERVER, expect, launchHello, signIn, test, type MockServer } from './fixtures.ts';

// ADR-009: subapps pulled from the server's `subapps` collection, verified on the phone, applied on
// the next start, rolled back when an update keeps crashing. The builtin Hello (1.1.0) is the base.
const BUILTIN = new URL('../../public/builtin/hello/1.1.0/', import.meta.url).pathname;
const hello = (page: Page) => page.frameLocator('iframe[data-app-id="hello"]');

function publish(server: MockServer, version: string, html: string, opts: { sha?: string } = {}): void {
  const manifest = { ...JSON.parse(readFileSync(`${BUILTIN}app.json`, 'utf8')), version };
  const zip = zipSync({ 'app.json': new TextEncoder().encode(JSON.stringify(manifest)), 'index.html': new TextEncoder().encode(html) });
  const id = `hello${version.replace(/\D/g, '')}`.padEnd(15, '0');
  const name = `hello_${id.slice(0, 6)}.zip`;
  server.ops.records.set(`subapps/${id}`, { id, appId: 'hello', version, sha256: opts.sha ?? createHash('sha256').update(zip).digest('hex'), bundle: name, channel: 'stable', updated: new Date().toISOString() } as never);
  server.files.set(`subapps/${id}/${name}`, Buffer.from(zip));
}
const builtinHtml = () => readFileSync(`${BUILTIN}index.html`, 'utf8');

/** SA-2026-005 S2 (D03): the subapp list and "Check for updates" live in Settings → System → App manager. */
async function openAppManager(page: Page): Promise<void> {
  if (await page.getByRole('button', { name: 'Back to launcher' }).isVisible()) await page.getByRole('button', { name: 'Back to launcher' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /^App manager/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'App manager' })).toBeFocused();
}

/** From the App manager list back to Settings, where the tab bar (and launchHello) work. */
async function leaveAppManager(page: Page): Promise<void> {
  if (await page.getByRole('button', { name: 'Back to App manager' }).isVisible()) await page.getByRole('button', { name: 'Back to App manager' }).click();
  await page.getByRole('button', { name: 'Back to Settings' }).click();
}

async function checkForUpdates(page: Page): Promise<void> {
  await openAppManager(page);
  await page.getByRole('button', { name: 'Check for updates' }).click();
}

/**
 * After sign-in the shell runs one update check of its own (the end of `onResume`). A version
 * published before that check reads the list is installed by it, not by the test's tap, and the tap
 * then says "All subapps are up to date." (P2-2 D08 J-4). So tests publish only after the start-up
 * check has read the list; a tap while it is still running waits for it and reads again
 * (`Shell.checkForUpdatesNow`).
 */
async function startupCheckRead(server: MockServer): Promise<void> {
  await expect.poll(() => server.requests.includes('GET /api/collections/subapps/records')).toBe(true);
}

const managerRow = (page: Page, appId: string) => page.getByTestId('settings-subapps').locator(`[data-app-id="${appId}"]`);

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test.describe('subapp updates by pull', () => {
  test.beforeEach(async ({ page, server }) => {
    await signIn(page);
    await startupCheckRead(server);
  });

  test('a newer published version is downloaded, verified and runs on the next start', async ({ page, server }) => {
    publish(server, '1.2.0', builtinHtml().replace('Hello from a subapp', 'Hello from a pulled update'));
    await checkForUpdates(page);
    await expect(page.getByText('Hello updated to 1.2.0.')).toBeVisible();
    await expect(managerRow(page, 'hello')).toContainText('1.2.0 · published');
    await leaveAppManager(page);
    await launchHello(page);
    await expect(hello(page).getByRole('heading', { level: 1 })).toHaveText('Hello from a pulled update');
    await expect(hello(page).locator('#status[data-connected="true"]')).toBeVisible();
  });

  test('a bundle whose hash does not match is rejected and the builtin keeps running', async ({ page, server }) => {
    publish(server, '1.2.0', builtinHtml().replace('Hello from a subapp', 'TAMPERED'), { sha: 'a'.repeat(64) });
    await checkForUpdates(page);
    await expect(page.getByText(/Update rejected: hello 1\.2\.0 \(SHA-256 does not match/)).toBeVisible();
    await expect(managerRow(page, 'hello')).toContainText('1.1.0 · built-in');
  });

  test('an update that crashes twice within 60 s is rolled back to the builtin version', async ({ page, server }) => {
    test.setTimeout(60_000);
    publish(server, '1.3.0', '<!doctype html><title>broken</title><p>never says hello</p>');
    await checkForUpdates(page);
    await expect(page.getByText('Hello updated to 1.3.0.')).toBeVisible();
    await leaveAppManager(page);
    for (let i = 0; i < 2; i++) {
      await launchHello(page);
      await expect(page.getByTestId('tile-contacts')).toBeVisible({ timeout: 15_000 }); // handshake timeout → back on the launcher
    }
    await expect(page.getByText(/rolled back to the built-in version/)).toBeVisible({ timeout: 5_000 });
    await launchHello(page);
    await expect(hello(page).getByRole('heading', { level: 1 })).toHaveText('Hello from a subapp');
  });
});

test.describe('App manager (SA-2026-005 S2)', () => {
  test.beforeEach(async ({ page, server }) => {
    await signIn(page);
    await startupCheckRead(server);
  });

  test('App manager shows every installed app (M5-20)', async ({ page }) => {
    await openAppManager(page);
    const list = page.getByTestId('settings-subapps');
    for (const id of ['contacts', 'eatwell', 'hello']) await expect(list.locator(`[data-app-id="${id}"]`)).toBeVisible();
    await expect(managerRow(page, 'hello')).toContainText('1.1.0 · built-in');
    // Hello is a bridge test app (ADR-012 #6): listed under its own sub-heading.
    await expect(page.getByRole('heading', { level: 2, name: 'Bridge test apps' })).toBeVisible();
    await expectNoAxeViolations(page);

    await managerRow(page, 'hello').getByRole('button').click();
    const detail = page.getByTestId('app-detail');
    await expect(page.getByRole('heading', { level: 1, name: 'Hello' })).toBeFocused();
    await expect(detail.getByTestId('detail-running')).toHaveText('1.1.0 · built-in');
    await expect(detail.getByTestId('detail-previous')).toHaveText('None kept');
    await expect(detail.getByTestId('detail-sdk')).toContainText('OK');
    await expect(detail.getByTestId('detail-never')).toHaveText('—');
    // M5-22: no kept published version, no rollback button.
    await expect(detail.getByTestId('rollback')).toHaveCount(0);
    await expectNoAxeViolations(page);
    // Back returns focus to the app's row (D03 §C.2).
    await page.getByRole('button', { name: 'Back to App manager' }).click();
    await expect(page.locator('[data-manager-app="hello"]')).toBeFocused();
    // Both themes (tokens are redefined for dark; P2-2 D08 J-3).
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expectNoAxeViolations(page);
    await managerRow(page, 'hello').getByRole('button').click();
    await expectNoAxeViolations(page);
  });

  test('roll back by hand from the App manager (M5-21)', async ({ page, server }) => {
    publish(server, '1.2.0', builtinHtml().replace('Hello from a subapp', 'Hello from 1.2.0'));
    await checkForUpdates(page);
    await expect(page.getByText('Hello updated to 1.2.0.')).toBeVisible();
    publish(server, '1.3.0', builtinHtml().replace('Hello from a subapp', 'Hello from 1.3.0'));
    await page.getByRole('button', { name: 'Check for updates' }).click();
    await expect(page.getByText('Hello updated to 1.3.0.')).toBeVisible();
    await expect(managerRow(page, 'hello')).toContainText('1.3.0 · published');

    await managerRow(page, 'hello').getByRole('button').click();
    await expect(page.getByTestId('detail-previous')).toHaveText('1.2.0');
    const before = server.requests.filter((r) => r === 'GET /api/collections/subapps/records').length;
    await page.getByTestId('rollback').click(); // one tap (K5)
    await expect(page.getByText("Hello rolled back to 1.2.0. 1.3.0 won't be offered again.")).toBeVisible();
    // T-74: the server's list was read at tap time.
    expect(server.requests.filter((r) => r === 'GET /api/collections/subapps/records').length).toBeGreaterThan(before);
    await expect(page.getByTestId('detail-running')).toHaveText('1.2.0 · published');
    await expect(page.getByTestId('detail-never')).toHaveText('1.3.0');
    await expect(page.getByTestId('toggle-app')).toBeFocused();

    // Q-2 (a): 1.3.0 is not offered again.
    await page.getByRole('button', { name: 'Back to App manager' }).click();
    await page.getByRole('button', { name: 'Check for updates' }).click();
    await expect(page.getByText('All subapps are up to date.')).toBeVisible();
    await expect(managerRow(page, 'hello')).toContainText('1.2.0 · published');

    await leaveAppManager(page);
    await launchHello(page);
    await expect(hello(page).getByRole('heading', { level: 1 })).toHaveText('Hello from 1.2.0');
  });

  test('offline: Roll back is aria-disabled with its reason and changes nothing (M5-22, Q-3)', async ({ page, server }) => {
    publish(server, '1.2.0', builtinHtml().replace('Hello from a subapp', 'Hello from 1.2.0'));
    await checkForUpdates(page);
    await expect(page.getByText('Hello updated to 1.2.0.')).toBeVisible();
    publish(server, '1.3.0', builtinHtml().replace('Hello from a subapp', 'Hello from 1.3.0'));
    await page.getByRole('button', { name: 'Check for updates' }).click();
    await expect(page.getByText('Hello updated to 1.3.0.')).toBeVisible();

    server.offline = true;
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('button', { name: 'Diagnostics' }).click(); // re-probes reachability
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^App manager/ }).click();
    await expect(page.getByRole('button', { name: 'Check for updates' })).toHaveAttribute('aria-disabled', 'true');
    await managerRow(page, 'hello').getByRole('button').click();
    const rollback = page.getByTestId('rollback');
    await expect(rollback).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#rollback-note')).toHaveText('Needs your server.');
    await expectNoAxeViolations(page); // aria-disabled with its visible reason (P2-2 D08 J-3)
    await rollback.click({ force: true }); // aria-disabled stays focusable and clickable (D03)
    await expect(page.getByText('Needs your server. Roll back when you are connected.')).toBeVisible();
    await expect(page.getByTestId('detail-running')).toHaveText('1.3.0 · published');
  });

  test('roll back by hand to the built-in copy, offline, when no published version is kept (D03 A-1)', async ({ page, server }) => {
    publish(server, '1.2.0', builtinHtml().replace('Hello from a subapp', 'Hello from 1.2.0'));
    await checkForUpdates(page);
    await expect(page.getByText('Hello updated to 1.2.0.')).toBeVisible();

    // Offline: the built-in copy is covered by the APK signature, so no server is needed (T-74 as amended).
    server.offline = true;
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('button', { name: 'Diagnostics' }).click(); // re-probes reachability
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^App manager/ }).click();
    await expect(page.getByRole('button', { name: 'Check for updates' })).toHaveAttribute('aria-disabled', 'true');
    await managerRow(page, 'hello').getByRole('button').click();
    await expect(page.getByTestId('detail-previous')).toHaveText('None kept');
    const rollback = page.getByTestId('rollback');
    await expect(rollback).toHaveText('Roll back to built-in 1.1.0');
    await expect(rollback).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#rollback-note')).toHaveText('Uses the copy built into Supra. Works offline.');
    const before = server.requests.filter((r) => r === 'GET /api/collections/subapps/records').length;
    await rollback.click(); // one tap (K5)
    await expect(page.getByText("Hello rolled back to built-in 1.1.0. 1.2.0 won't be offered again.")).toBeVisible();
    expect(server.requests.filter((r) => r === 'GET /api/collections/subapps/records').length).toBe(before); // no server check
    await expect(page.getByTestId('detail-running')).toHaveText('1.1.0 · built-in');
    await expect(page.getByTestId('detail-never')).toHaveText('1.2.0');
    await expect(page.getByTestId('rollback')).toHaveCount(0); // nothing further back
    await expect(page.getByTestId('toggle-app')).toBeFocused();

    // Back online: 1.2.0 is not offered again (Q-2 (a)); the built-in copy runs.
    server.offline = false;
    await page.getByRole('button', { name: 'Back to App manager' }).click();
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('button', { name: 'Diagnostics' }).click();
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await openAppManager(page);
    await page.getByRole('button', { name: 'Check for updates' }).click();
    await expect(page.getByText('All subapps are up to date.')).toBeVisible();
    await expect(managerRow(page, 'hello')).toContainText('1.1.0 · built-in');
    await leaveAppManager(page);
    await launchHello(page);
    await expect(hello(page).getByRole('heading', { level: 1 })).toHaveText('Hello from a subapp');
  });

  test('turned-off app is hidden from the launcher and stays off after reload (M5-23)', async ({ page }) => {
    await openAppManager(page);
    await managerRow(page, 'contacts').getByRole('button').click();
    await page.getByTestId('toggle-app').click();
    await expect(page.getByText("Contacts is off. It's hidden from Apps and links to it won't open.")).toBeVisible();
    await expect(page.getByTestId('detail-state')).toHaveText('Off');
    await expect(page.getByTestId('toggle-app')).toHaveText('Turn on');

    await page.getByRole('button', { name: 'Back to App manager' }).click();
    await expect(managerRow(page, 'contacts')).toContainText('Off');
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('button', { name: 'Apps', exact: true }).click();
    await expect(page.getByTestId('tile-eatwell')).toBeVisible();
    await expect(page.getByTestId('tile-contacts')).toHaveCount(0);

    // Restart: web builds keep the session in memory, so sign in again; the choice persisted.
    await page.reload();
    await page.getByLabel('Server URL').fill(SERVER);
    await page.getByLabel('Email').fill('nick@example.test');
    await page.getByLabel('Password').fill('correct-horse');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByTestId('tile-eatwell')).toBeVisible();
    await expect(page.getByTestId('tile-contacts')).toHaveCount(0);

    await openAppManager(page);
    await managerRow(page, 'contacts').getByRole('button').click();
    await expect(page.getByTestId('detail-state')).toHaveText('Off');
    await page.getByTestId('toggle-app').click();
    await expect(page.getByText('Contacts is on.')).toBeVisible();
    await page.getByRole('button', { name: 'Back to App manager' }).click();
    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('button', { name: 'Apps', exact: true }).click();
    await expect(page.getByTestId('tile-contacts')).toBeVisible();
  });

  test('keyboard order: Settings → App manager, App manager and detail; focus returns to the row (D09 §D.6, D03 §C.2)', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    // Settings → Apps & System rows: App manager → Inbox → Sync centre → Permissions → Diagnostics → Server & Account.
    await page.locator('[data-nav="appmanager"]').focus();
    for (const nav of ['inbox', 'sync', 'permissions', 'diagnostics']) {
      await page.keyboard.press('Tab');
      await expect(page.locator(`[data-nav="${nav}"]`)).toBeFocused();
    }
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: /^App manager/ })).toBeFocused();
    await page.keyboard.press('Enter');

    // App manager: focus on the heading; Back → Check for updates → each app row → bridge test app rows.
    await expect(page.getByRole('heading', { level: 1, name: 'App manager' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Back to Settings' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Check for updates' })).toBeFocused();
    await expect(page.locator('[data-manager-app="hello"]')).toBeVisible(); // rows loaded before reading their order
    const rows = page.locator('[data-manager-app]');
    const ids = await rows.evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.managerApp!));
    expect(ids.slice(-2)).toEqual(['hello', 'uat']); // bridge test & deprecated apps come last (ADR-012 #6, CA-8)
    const main = await page.getByTestId('settings-subapps').locator('ul').first().locator('[data-manager-app] .nl').evaluateAll((els) => els.map((e) => e.firstChild!.textContent!.trim()));
    expect(main).toEqual([...main].sort((a, b) => a.localeCompare(b))); // alphabetical, as the launcher
    for (const id of ids) {
      await page.keyboard.press('Tab');
      await expect(page.locator(`[data-manager-app="${id}"]`)).toBeFocused();
    }
    // Focus ended on the last row ('uat'); step back to 'hello' before opening it.
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('[data-manager-app="hello"]')).toBeFocused();

    // App detail: focus on the app's heading; Back → (Roll back, not shown for a built-in copy) → Turn off.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Hello' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Back to App manager' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('toggle-app')).toBeFocused();
    await expect(page.getByTestId('toggle-app')).toHaveText('Turn off');

    // Back with the keyboard: focus returns to the app's row, then to the App manager row in Settings.
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Back to App manager' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-manager-app="hello"]')).toBeFocused();
    await page.getByRole('button', { name: 'Back to Settings' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-nav="appmanager"]')).toBeFocused();
  });
});
