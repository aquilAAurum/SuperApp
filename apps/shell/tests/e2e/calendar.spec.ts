import AxeBuilder from '@axe-core/playwright';
import { expect, signIn, test } from './fixtures.ts';

// Refresh R3 S1 (ADR-013 #2): phone calendars exist only in the Android app. The mapping and the
// service are unit-tested with a fake calendar (src/calendar/*.test.ts); on the phone, D10.
test('Settings → Calendars explains that phone calendars are Android-only, and passes axe', async ({ page, server }) => {
  void server;
  await signIn(page);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByTestId('settings-nav-calendars').click();
  const c = page.getByTestId('settings-calendars');
  await expect(c.getByTestId('calendars-unavailable')).toHaveText('Phone calendars (Google, and Outlook synced through it) show in the Android app.');
  await expect(c.getByRole('checkbox')).toHaveCount(0);
  const v = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).include('[data-testid="settings-calendars"]').analyze()).violations;
  expect(v.map((x) => x.id)).toEqual([]);
});
