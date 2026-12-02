import AxeBuilder from '@axe-core/playwright';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Refresh R2 S2: quick-add grammar and context chips (I-14), suggested blocks (ADR-012 #5).
const DAY = '2026-11-28';
const AVA = 'person000000009';
const BEN = 'person000000001';

function seed(server: MockServer) {
  let n = 0;
  const create = (collection: string, id: string, payload: Record<string, unknown>) => server.ops.apply({ opId: `seed-op-${++n}-xxxx`, collection, recordId: id, op: 'create', payload });
  create('core_people', AVA, { displayName: 'Ava Torres', phones: [], emails: [], sourceIds: { contacts: AVA } });
  create('core_people', BEN, { displayName: 'Ben Okafor', phones: [], emails: [], sourceIds: { contacts: BEN } });
  create('core_agenda', 'reach0000000001', { kind: 'task', title: 'Reach out to Ben Okafor', start: '2026-11-20', all_day: true, source_app: 'contacts', person: BEN, deep_link: `superapp://contacts/person/${BEN}`, status: 'open' });
  create('core_agenda', 'event0000000001', { kind: 'event', title: 'Standup', start: `${DAY}T09:00`, end: `${DAY}T09:30`, source_app: 'shell', status: 'open' });
  create('core_glances', 'glance000000001', { app_id: 'eatwell', key: 'intake', date: DAY, title: 'Eaten today', value: 400, unit: 'kcal', target: 2000 });
}

const live = (server: MockServer, title: string) => server.ops.liveRecords('core_agenda').find((r) => r.title === title);

test.describe('Quick add and suggestions (Refresh R2 S2)', () => {
  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
    seed(server);
    await signIn(page);
    await expect(page.getByTestId('timeline')).toContainText('Standup');
  });

  test('typing a sentence fills the form and saves the item with its drive buffer', async ({ page, server }) => {
    await page.getByTestId('add-button').click();
    const sheet = page.getByTestId('quick-add');
    await sheet.getByLabel('What').fill('Dentist tomorrow 3:30pm for 45m +15m drive #partner');
    await expect(sheet.getByTestId('qa-understood')).toHaveText(/Tomorrow\s*15:30\s*45 min\s*\+15 min drive\s*#partner/);
    await expect(sheet.getByLabel('Day')).toHaveValue('2026-11-29');
    await expect(sheet.getByLabel('Time')).toHaveValue('15:30');
    await expect(sheet.getByLabel('Length')).toHaveValue('45');
    await expect(sheet.getByLabel('Partner')).toBeChecked();
    await sheet.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => live(server, 'Dentist')).toMatchObject({ kind: 'event', start: '2026-11-29T15:30', end: '2026-11-29T16:15', category: 'partner' });
    await expect.poll(() => live(server, 'Drive: Dentist')).toMatchObject({ start: '2026-11-29T15:15', end: '2026-11-29T15:30', category: 'partner' });
  });

  test('"call ava friday" becomes a task linked to her card; a field you set by hand is kept', async ({ page, server }) => {
    await page.getByTestId('add-button').click();
    const sheet = page.getByTestId('quick-add');
    await sheet.getByLabel(/^Time/).fill('08:30');
    await sheet.getByLabel('What').fill('call ava friday 5pm');
    await expect(sheet.getByTestId('qa-understood')).toContainText('→ Ava Torres');
    await expect(sheet.getByLabel(/^Time/)).toHaveValue('08:30'); // set by hand first, so 5pm does not override it
    await expect(sheet.getByLabel('Task')).toBeChecked();
    await sheet.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => live(server, 'Call Ava Torres')).toMatchObject({ kind: 'task', start: '2026-12-04T08:30', person: AVA, deep_link: `superapp://contacts/person/${AVA}` });
  });

  test('an empty box offers starters from context', async ({ page }) => {
    await page.getByTestId('add-button').click();
    const sheet = page.getByTestId('quick-add');
    const starters = sheet.getByTestId('qa-starters');
    await expect(starters.getByRole('button')).toHaveText(['Call Ben O.', 'Lunch', 'Focus 1 h']);
    await starters.getByRole('button', { name: 'Call Ben O.' }).click();
    await expect(sheet.getByLabel('What')).toHaveValue('call Ben Okafor');
    await expect(sheet.getByTestId('qa-understood')).toContainText('→ Ben Okafor');
  });

  test('suggested blocks: Add makes a real item, Not today hides one for the day', async ({ page, server }) => {
    const list = page.getByTestId('suggestions');
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await expect(page.getByTestId('suggest-reach:person000000001')).toContainText('10:10');
    await expect(page.getByTestId('suggest-reach:person000000001')).toContainText('Call Ben O.');
    await expect(page.getByTestId('suggest-lunch')).toContainText('12:00');
    await page.getByRole('button', { name: 'Add Lunch at 12:00' }).click();
    await expect.poll(() => live(server, 'Lunch')).toMatchObject({ kind: 'event', start: `${DAY}T12:00`, end: `${DAY}T12:30`, source_app: 'shell' });
    await expect(page.getByTestId('suggest-lunch')).toHaveCount(0);
    await expect(page.getByTestId('timeline')).toContainText('Lunch');
    await page.getByRole('button', { name: 'Not today: Call Ben O.' }).click();
    await expect(page.getByTestId('suggestions')).toHaveCount(0);
    // Remembered for the day when Today is opened again (read back from the stored preference);
    // nothing about suggestions reached the server.
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Today', exact: true }).click();
    await expect(page.getByTestId('timeline')).toContainText('Standup');
    await expect(page.getByTestId('suggestions')).toHaveCount(0);
    expect(server.ops.liveRecords('core_agenda').filter((r) => r.title === 'Call Ben O.')).toHaveLength(0);
  });

  test('quick add with chips and the suggestions meet WCAG 2.1 AA in both themes', async ({ page }) => {
    const scan = async () =>
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('iframe').analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    await expect(page.getByTestId('suggestions')).toBeVisible();
    expect(await scan()).toEqual([]);
    await page.getByTestId('add-button').click();
    expect(await scan()).toEqual([]);
    await page.getByTestId('quick-add').getByLabel('What').fill('Dentist tomorrow 3pm #kid1');
    expect(await scan()).toEqual([]);
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    expect(await scan()).toEqual([]);
  });
});
