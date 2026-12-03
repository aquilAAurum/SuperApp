import AxeBuilder from '@axe-core/playwright';
import { strFromU8, unzipSync } from 'fflate';
import type { Page } from '@playwright/test';
import { SERVER, expect, signIn, test } from './fixtures.ts';

// SA-2026-005 M5-28, M5-30 (D03 §C.1 (4), §C.5): Settings → Diagnostics → Export logs uploads one
// redacted zip to the owner's `diagnostics` collection; Share sends the text summary only.

async function expectNoAxeViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

async function openExport(page: Page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Diagnostics' }).click();
  await page.getByRole('button', { name: 'Export logs' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Export logs' })).toBeFocused();
}

test.describe('log export (M5-28)', () => {
  test.beforeEach(async ({ page }) => {
    // Web Share stand-in: records what the shell hands the share sheet.
    await page.addInitScript(() => {
      const w = window as unknown as { __shared: unknown[] };
      w.__shared = [];
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: unknown) => void w.__shared.push(data) });
    });
  });

  test('shows the contents, uploads one diagnostics record, then shares the text summary only', async ({ page, server }) => {
    await signIn(page);
    await openExport(page);
    const contents = page.getByTestId('export-contents');
    await expect(contents.getByRole('listitem')).toHaveText([/^Shell log \(last \d+ lines\)$/, /^Rejected calls \(\d+\)$/, /^Bridge inspector \(\d+\)$/, 'Versions and app states']);
    await expect(page.getByText('Never included: tokens, web and app links, email addresses, phone numbers, health values.')).toBeVisible();
    await expect(page.getByTestId('export-share')).toHaveCount(0);
    await expectNoAxeViolations(page);

    await page.getByTestId('export-upload').click();
    await expect(page.getByTestId('export-done')).toContainText('record diag00000000001');
    await expect(page.getByText('Logs uploaded to your server (record diag00000000001).')).toBeVisible();
    // Focus moves to the next step (D03 §C.2).
    await expect(page.getByTestId('export-share')).toBeFocused();
    await expectNoAxeViolations(page); // with Share summary shown (P2-2 D08 J-3)
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expectNoAxeViolations(page);
    await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });

    expect(server.requests.filter((r) => r === 'POST /api/collections/diagnostics/records')).toHaveLength(1);
    expect(server.diagnostics).toHaveLength(1);
    const [rec] = server.diagnostics;
    expect(rec).toMatchObject({ owner: 'user00000000001', device: 'device000000001' });
    // Multipart text fields travel with CRLF line breaks (HTML form encoding).
    const summary = rec!.summary.replace(/\r\n/g, '\n');
    expect(summary).toMatch(/^Supra \S+ · bridge \d+\.\d+ · \S+\nApps: .+\nLog lines: \d+ info · \d+ warn · \d+ error · rejected calls \d+$/);
    expect(rec!.filename).toMatch(/^supra-diagnostics-\d{4}-\d{2}-\d{2}\.zip$/);
    const files = Object.fromEntries(Object.entries(unzipSync(new Uint8Array(rec!.zip))).map(([k, v]) => [k, strFromU8(v)]));
    expect(Object.keys(files).sort()).toEqual(['health.json', 'inspector.jsonl', 'logs.jsonl', 'rejections.jsonl']);
    // T-73: the server address and the account email never leave in the export.
    const everything = [...Object.values(files), summary].join('\n');
    for (const secret of [SERVER, '127.0.0.1', 'http://', 'nick@example.test', 'example.test', 'file-token']) expect(everything, secret).not.toContain(secret);
    expect(files['logs.jsonl']).toContain('"msg":"auth.');

    await page.getByTestId('export-share').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
    const shared = (await page.evaluate(() => (window as unknown as { __shared: Record<string, unknown>[] }).__shared[0]))!;
    expect(Object.keys(shared).filter((k) => shared[k] !== undefined).sort()).toEqual(['text', 'title']);
    expect(shared.title).toBe('Supra logs');
    const text = String(shared.text);
    expect(text.split('\n').slice(0, 2)).toEqual([expect.stringMatching(/^Supra logs · \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), 'Record: diag00000000001 (on my server)']);
    expect(text).toContain(summary);
    expect(text).not.toMatch(/https?:|127\.0\.0\.1|@example/);
  });

  test('offline: Upload is aria-disabled with "Needs your server" and sends nothing', async ({ page, server }) => {
    await signIn(page);
    server.offline = true;
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Diagnostics' }).click(); // re-probes reachability
    await page.getByRole('button', { name: 'Export logs' }).click();
    const upload = page.getByTestId('export-upload');
    await expect(upload).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('#upload-note')).toHaveText('Needs your server.');
    await upload.click({ force: true }); // aria-disabled stays focusable and clickable (D03)
    await expect(page.getByText('Needs your server.', { exact: true }).first()).toBeVisible();
    expect(server.requests.filter((r) => r.includes('/api/collections/diagnostics/'))).toHaveLength(0);
    await expect(page.getByTestId('export-share')).toHaveCount(0);
  });

  test('keyboard order: Upload → Share; focus moves to Share after upload and returns to Export logs (D09 §D.6, D03 §C.2)', async ({ page, server }) => {
    void server;
    await signIn(page);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Diagnostics' }).click();
    await page.locator('[data-nav="exportlogs"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Export logs' })).toBeFocused();
    // Back → Upload to my server (Share summary only after an upload).
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Back to Diagnostics' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('export-upload')).toBeFocused();
    await expect(page.getByTestId('export-share')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('export-share')).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('export-upload')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('export-share')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __shared: unknown[] }).__shared.length)).toBe(1);
    await page.getByRole('button', { name: 'Back to Diagnostics' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-nav="exportlogs"]')).toBeFocused();
  });
});
