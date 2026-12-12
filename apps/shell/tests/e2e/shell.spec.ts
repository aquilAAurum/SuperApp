import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { SERVER, expect, launchHello, signIn, test } from './fixtures.ts';

const helloFrame = (page: Page) => page.frameLocator('iframe[data-app-id="hello"]');

async function openHello(page: Page) {
  await launchHello(page);
  await expect(helloFrame(page).locator('#status[data-connected="true"]')).toBeVisible();
}

async function openDiagnostics(page: Page) {
  await page.getByRole('button', { name: 'Back to launcher' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Diagnostics' }).click();
}

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

test.describe('first run', () => {
  test('refuses plain HTTP to a public host and wrong passwords', async ({ page, server }) => {
    await page.goto('/');
    await page.getByLabel('Server URL').fill('http://example.com');
    await page.getByLabel('Email').fill('nick@example.test');
    await page.getByLabel('Password').fill('correct-horse');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByTestId('setup-error')).toContainText('Plain HTTP');

    await page.getByLabel('Server URL').fill(SERVER);
    await page.getByLabel('Password').fill('wrong');
    await page.getByRole('button', { name: /sign in/i }).click();
    await expect(page.getByTestId('setup-error')).toContainText('incorrect');
    expect(server.devicesCreated).toHaveLength(0);
  });

  test('signs in once and registers this device in core_devices', async ({ page, server }) => {
    await signIn(page);
    expect(server.devicesCreated).toHaveLength(1);
    expect(server.devicesCreated[0]).toMatchObject({ kind: 'phone', formFactor: 'phone', owner: 'user00000000001' });
    await expect(page.getByTestId('sync-status')).toHaveAttribute('data-state', 'Synced');
  });
});

test.describe('M2 acceptance', () => {
  test.beforeEach(async ({ page, server }) => {
    void server;
    await signIn(page);
  });

  test('hello launches and completes the handshake in under 500 ms', async ({ page }) => {
    await openHello(page);
    await expect(helloFrame(page).getByText('Granted scopes')).toBeVisible();
    await openDiagnostics(page);
    const cell = page.getByTestId('diag-handshake-hello');
    await expect(cell).not.toHaveAttribute('data-ms', '');
    const ms = Number(await cell.getAttribute('data-ms'));
    expect(ms).toBeGreaterThanOrEqual(0);
    expect(ms).toBeLessThan(500);
  });

  test('hello paints Veridian once the shell sends the palette (CD-14 readiness)', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openHello(page);
    const html = helloFrame(page).locator('html');
    // Today the shell sends 'dark' for both dark palettes (SA-2026-015 V-5).
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await html.evaluate((el) => (el.dataset.palette = 'veridian'));
    expect(await html.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgb(26, 30, 23)');
    const r = await new AxeBuilder({ page }).include('iframe[data-app-id="hello"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => v.id)).toEqual([]);
  });

  test('a forged hello from another frame is rejected and logged', async ({ page }) => {
    await openHello(page);
    // An attacker frame the shell did not create claims to be "hello".
    await page.evaluate(() => {
      const f = document.createElement('iframe');
      f.name = 'attacker';
      document.body.append(f);
    });
    const attacker = page.frame({ name: 'attacker' })!;
    await attacker.evaluate(() => {
      (window as unknown as { __welcomed: boolean }).__welcomed = false;
      window.addEventListener('message', (e) => {
        if (e.origin !== window.location.origin) return;
        if ((e.data as { type?: string })?.type === 'welcome') (window as unknown as { __welcomed: boolean }).__welcomed = true;
      });
      window.parent.postMessage({ type: 'hello', appId: 'hello', sdkVersion: '1.0.0' }, '*');
    });
    // The real hello frame also tries a second handshake on window.postMessage.
    const helloInner = page.frames().find((f) => f.parentFrame() === page.mainFrame() && f.name() !== 'attacker')!;
    await helloInner.evaluate(() => window.parent.postMessage({ type: 'hello', appId: 'hello', sdkVersion: '1.0.0' }, '*'));

    await openDiagnostics(page);
    const log = page.getByTestId('error-log');
    await expect(log).toContainText('forged frame');
    await expect(log).toContainText('Handshake already complete');
    expect(await attacker.evaluate(() => (window as unknown as { __welcomed: boolean }).__welcomed)).toBe(false);
    await expect(page.getByTestId('diag-sessions')).toHaveText('1');
  });

  test('the subapp cannot reach the network, the shell DOM, storage or cookies', async ({ page }) => {
    await openHello(page);
    await helloFrame(page).getByRole('button', { name: 'Run isolation check' }).click();
    for (const probe of ['network', 'parent-dom', 'storage', 'cookies']) {
      await expect(helloFrame(page).getByTestId(`isolation-${probe}`)).toContainText('blocked');
    }
  });

  test('app and sys methods work; undeclared scopes are denied and logged', async ({ page }) => {
    await openHello(page);
    const frame = helloFrame(page);
    await frame.getByRole('button', { name: 'Set title' }).click();
    await expect(page.getByRole('heading', { name: 'Hello ✓' })).toBeVisible();
    await frame.getByRole('button', { name: 'Show capabilities' }).click();
    await expect(frame.getByTestId('result-caps')).toContainText('sys.capabilities');
    await frame.getByRole('button', { name: 'Try a denied call' }).click();
    await expect(frame.getByTestId('result-denied')).toContainText('SCOPE_DENIED');
    await openDiagnostics(page);
    await expect(page.getByTestId('error-log')).toContainText('device.contacts.list SCOPE_DENIED');
    await expect(page.getByTestId('bridge-inspector')).toContainText('app.setTitle');
  });

  test('app.close destroys the iframe and returns to the launcher', async ({ page }) => {
    await openHello(page);
    await helloFrame(page).getByRole('button', { name: 'Close app' }).click();
    await expect(page.getByTestId('tile-contacts')).toBeVisible();
    await expect(page.locator('iframe[data-app-id]')).toHaveCount(0);
  });

  test('safe mode disables every subapp', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel(/safe mode/i).check();
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await expect(page.getByTestId('tile-contacts')).toBeDisabled();
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel(/safe mode/i).uncheck();
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await expect(page.getByTestId('tile-contacts')).toBeEnabled();
  });

  test('shell screens meet WCAG 2.1 AA (axe-core)', async ({ page }) => {
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Diagnostics' }).click();
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByRole('button', { name: 'Apps', exact: true }).click();
    await expectNoAxeViolations(page);
  });
});

test.describe('M4 acceptance (SA-2026-004 S1)', () => {
  test.beforeEach(async ({ page, server }) => {
    void server;
    // No real network: the launched page is aborted, the popup is what we check.
    await page.context().route('https://www.netflix.com/**', (r) => r.abort());
    await signIn(page);
  });

  test('a consent-gated call asks first; revoking it in the Permissions centre ends the session and it asks again', async ({ page }) => {
    await openHello(page);
    const popup = page.waitForEvent('popup');
    await helloFrame(page).getByRole('button', { name: 'Open netflix.com' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText('Hello');
    await expect(sheet).toContainText('open other apps');
    await sheet.getByRole('button', { name: 'Allow', exact: true }).click();
    await popup;
    await expect(helloFrame(page).getByTestId('result-launch')).toContainText('Launch: opened');
    await expect(page.locator('iframe[data-app-id="hello"]')).toHaveCount(1);

    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^Permissions/ }).click();
    const card = page.getByTestId('perm-hello');
    await expect(card).toContainText('Open other apps');
    await expect(card).toContainText('Allowed');
    await expectNoAxeViolations(page);
    await card.getByRole('button', { name: 'Revoke: Hello (test app), Open other apps' }).click();
    await expect(card).toContainText('Not asked yet');
    // The suspended session was ended, not just the decision forgotten.
    await expect(page.locator('iframe[data-app-id="hello"]')).toHaveCount(0);

    await page.getByRole('button', { name: 'Back to Settings' }).click();
    await page.getByRole('button', { name: 'Diagnostics' }).click();
    await page.getByTestId('tile-hello').click();
    await expect(helloFrame(page).locator('#status[data-connected="true"]')).toBeVisible();
    await helloFrame(page).getByRole('button', { name: 'Open netflix.com' }).click();
    await expect(page.getByRole('dialog')).toContainText('open other apps');
  });

  test('location asks first and is coarse by default (S2, T-46)', async ({ page }) => {
    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 42.139871, longitude: -71.516234, accuracy: 10 });
    await openHello(page);
    await helloFrame(page).getByRole('button', { name: 'Where am I?' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText('use your location');
    await sheet.getByRole('button', { name: 'Allow once' }).click();
    await expect(helloFrame(page).getByTestId('result-location')).toHaveText('Location: 42.14, -71.52 (coarse)');
    // Allow once is not remembered: the Permissions centre shows it as this session only.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: /^Permissions/ }).click();
    await expect(page.getByTestId('perm-hello')).toContainText('This session only');
  });

  test('when the browser refuses location, the app gets UNAVAILABLE, not a hang', async ({ page }) => {
    await page.context().clearPermissions();
    await openHello(page);
    await helloFrame(page).getByRole('button', { name: 'Where am I?' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click();
    await expect(helloFrame(page).getByTestId('result-location')).toHaveText('Location rejected: UNAVAILABLE', { timeout: 20_000 });
  });

  test('a notification asks first, carries the app name, and is limited to one new nudge per 3 h (S3, ADR-015)', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 29, 12, 0));
    await openHello(page);
    await helloFrame(page).getByRole('button', { name: 'Notify me' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText('send you notifications');
    await sheet.getByRole('button', { name: 'Allow', exact: true }).click();
    await expect(helloFrame(page).getByTestId('result-notify')).toHaveText('Notify: posted (hello-test)');
    // The browser build shows it as a toast, prefixed with the app's name (T-48).
    await expect(page.getByText('Hello: Hello there: Tap to open Hello.')).toBeVisible();
    // Same id again replaces rather than counting against the budget.
    await helloFrame(page).getByRole('button', { name: 'Notify me' }).click();
    await expect(helloFrame(page).getByTestId('result-notify').last()).toHaveText('Notify: posted (hello-test)');
    await expect(helloFrame(page).getByTestId('result-notify')).toHaveCount(2);
  });

  test('quiet hours hold a nudge until they end', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 29, 23, 15));
    await openHello(page);
    await helloFrame(page).getByRole('button', { name: 'Notify me' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click();
    await expect(helloFrame(page).getByTestId('result-notify')).toHaveText('Notify: held for quiet hours (hello-test)');
  });

  test('Settings → Notifications: quiet hours, a local test, and the push subscription', async ({ page }) => {
    // The test notification follows quiet hours (D10 2026-11-29), so pin the clock to midday.
    await page.clock.setFixedTime(new Date(2026, 10, 29, 12, 0));
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-notifications').click();
    const n = page.getByTestId('settings-notifications');
    await expect(n.getByLabel('Quiet from')).toHaveValue('22:00');
    await n.getByLabel('Quiet from').fill('21:30');
    await expect(page.getByText('Quiet hours start at 21:30.')).toBeVisible();
    await n.getByRole('button', { name: 'Send a test notification' }).click();
    await expect(page.getByText('Supra: Test notification: Notifications from Supra work.')).toBeVisible();
    // Inside quiet hours it is held, like any nudge, and Settings says when it will arrive.
    await page.clock.setFixedTime(new Date(2026, 10, 29, 23, 15));
    await n.getByRole('button', { name: 'Send a test notification' }).click();
    await expect(page.getByText('Quiet hours: the test notification will arrive at 07:00.')).toBeVisible();
    await n.getByRole('button', { name: 'Set up push' }).click();
    await expect(n.getByTestId('ntfy-subscription')).toHaveText('https://pc.tailnet.ts.net:8443/supra-e2etopic00000000000000');
    await n.getByRole('button', { name: 'Send a test push' }).click();
    await expect(page.getByText('Test push sent to 1 of 1 device(s).')).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('files: pick through the phone picker, upload to the server, read back intact (S4)', async ({ page, server }) => {
    await openHello(page);
    const chooser = page.waitForEvent('filechooser');
    await helloFrame(page).getByRole('button', { name: 'Pick and upload' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click(); // files.read
    await (await chooser).setFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello file') });
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click(); // files.write
    await expect(helloFrame(page).getByTestId('result-file')).toHaveText('File: note.txt, 10 bytes, read back intact');
    expect([...server.fileRecords.values()][0]).toMatchObject({ name: 'note.txt', mime: 'text/plain', sourceApp: 'hello' });
  });

  test('files: a 26 MiB pick is refused with a clear message, not a silent "none picked" (P2-1)', async ({ page, server }) => {
    await openHello(page);
    const chooser = page.waitForEvent('filechooser');
    await helloFrame(page).getByRole('button', { name: 'Pick and upload' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click(); // files.read
    await (await chooser).setFiles({ name: 'big.txt', mimeType: 'text/plain', buffer: Buffer.alloc(26 * 1024 * 1024, 0x61) });
    await expect(page.getByText('That file is too big for Hello. Files are limited to 25 MB (26,214,400 bytes).')).toBeVisible();
    expect(server.fileRecords.size).toBe(0);
  });

  test('share out without a share sheet says so instead of failing', async ({ page }) => {
    await openHello(page);
    await helloFrame(page).getByRole('button', { name: 'Share' }).click();
    await expect(helloFrame(page).getByTestId('result-share')).toHaveText(/Share: (shared|no share sheet here)/);
  });

  test('sys.capabilities lists the M4 methods now implemented', async ({ page }) => {
    await openHello(page);
    await helloFrame(page).getByRole('button', { name: 'Show capabilities' }).click();
    const caps = helloFrame(page).getByTestId('result-caps');
    await expect(caps).toContainText('launcher.open');
    await expect(caps).toContainText('device.info');
    await expect(caps).toContainText('device.battery');
    await expect(caps).toContainText('device.location');
    await expect(caps).toContainText('device.contacts.list');
    await expect(caps).toContainText('notify.post');
    await expect(caps).toContainText('files.pick');
    await expect(caps).toContainText('nav.share');
  });
});

test('setup screen meets WCAG 2.1 AA (axe-core)', async ({ page, server }) => {
  void server;
  await page.goto('/');
  await expect(page.getByLabel('Server URL')).toBeVisible();
  await expectNoAxeViolations(page);
});
