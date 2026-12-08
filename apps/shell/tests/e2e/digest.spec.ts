import AxeBuilder from '@axe-core/playwright';
import { expect, signIn, test } from './fixtures.ts';

// Refresh R2 S3 (ADR-014): Settings → Digest and the Local news block on Today.
test.describe('News digest (Refresh R2 S3)', () => {
  test.beforeEach(async ({ page, server }) => {
    void server; // starts the mocked server before sign-in
    await page.addInitScript(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
    });
    await signIn(page);
  });

  test('add the starter list, see each source status after a refresh, and open a headline from Today', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-digest').click();
    const d = page.getByTestId('settings-digest');
    await d.getByTestId('digest-starters').click();
    await expect(d.getByTestId('digest-sources').getByRole('listitem')).toHaveCount(5);
    await expect(d.getByTestId('digest-sources')).toContainText('Not checked yet');
    await d.getByTestId('digest-refresh').click();
    await expect(page.getByText('Checked 5 sources: 4 working.')).toBeVisible();
    await expect(d.getByTestId('digest-sources').getByRole('listitem').first()).toContainText('Failing');
    await expect(d.getByTestId('digest-sources').getByRole('listitem').first()).toContainText('HTTP 403');
    await expect(d.getByTestId('digest-sources').getByRole('listitem').nth(2)).toContainText('YouTube · Working · 10 items');

    await page.getByRole('button', { name: 'Today', exact: true }).click();
    const news = page.getByTestId('news');
    await expect(news.getByRole('button')).toHaveCount(2);
    await expect(news.getByRole('button').first()).toContainText('Milford TV');
    await news.getByRole('button', { name: /Select Board approves/ }).click();
    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['https://www.milfordfreepress.com/articles/select-board/']);
  });

  test('add and remove a source; only https addresses or @handles are accepted', async ({ page, server }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-digest').click();
    const d = page.getByTestId('settings-digest');
    await d.getByLabel('Name').fill('Community');
    await d.getByLabel('Feed, homepage or YouTube channel').fill('http://www.milfordfreepress.com/feed');
    await d.getByRole('button', { name: 'Add source' }).click();
    await expect(page.getByText('Enter a name and an https address or a YouTube @handle.')).toBeVisible();
    await d.getByLabel('Feed, homepage or YouTube channel').fill('https://www.milfordfreepress.com/categories/community-announcements/feed/');
    await d.getByRole('button', { name: 'Add source' }).click();
    await expect(d.getByTestId('digest-sources')).toContainText('Community');
    expect(server.digest[0]).toMatchObject({ name: 'Community', kind: 'feed' });
    await d.getByLabel('Name').fill('Raydio');
    await d.getByLabel('Feed, homepage or YouTube channel').fill('@LocalRaydio');
    await d.getByRole('button', { name: 'Add source' }).click();
    await expect.poll(() => server.digest.map((x) => x.kind)).toEqual(['feed', 'youtube']);
    await d.getByRole('button', { name: 'Remove Community' }).click();
    await expect(d.getByTestId('digest-sources').getByRole('listitem')).toHaveCount(1);
  });

  test('Digest settings and Local news meet WCAG 2.1 AA in both themes', async ({ page }) => {
    const scan = async () =>
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-digest').click();
    await page.getByTestId('digest-starters').click();
    await page.getByTestId('digest-refresh').click();
    await expect(page.getByTestId('digest-sources')).toContainText('Failing');
    expect(await scan()).toEqual([]);
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(page.getByTestId('news')).toBeVisible();
    expect(await scan()).toEqual([]);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    expect(await scan()).toEqual([]);
  });
});
