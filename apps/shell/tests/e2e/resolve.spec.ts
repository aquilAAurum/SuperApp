import AxeBuilder from '@axe-core/playwright';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Refresh R2 "One-tap resolution" (ADR-012 #3, #4; spec §6.2): the contact sheet on Today and
// swipe-to-resolve. Fictional people only.
const DAY = '2026-11-28';
const BEN = 'person000000001';
const NO_ADDR = 'person000000002';

function seed(server: MockServer) {
  let n = 0;
  const create = (collection: string, id: string, payload: Record<string, unknown>) => server.ops.apply({ opId: `seed-op-${++n}-xxxx`, collection, recordId: id, op: 'create', payload });
  create('core_people', BEN, {
    displayName: 'Ben Okafor',
    phones: [
      { e164: '+15550102030', type: 'phone', label: 'mobile', primary: true },
      { e164: '+447700900123', type: 'whatsapp', label: null, primary: false },
    ],
    emails: [{ address: 'ben@example.test', label: null, primary: true }],
    sourceIds: { contacts: BEN },
    preferredChannel: 'WhatsApp',
  });
  create('core_people', NO_ADDR, { displayName: 'Joey Li', phones: [], emails: [], sourceIds: { contacts: NO_ADDR } });
  create('core_agenda', 'reach0000000001', { kind: 'task', title: 'Reach out to Ben Okafor', start: '2026-11-25', all_day: true, source_app: 'contacts', person: BEN, deep_link: `superapp://contacts/person/${BEN}`, status: 'open', priority: 1 });
  create('core_agenda', 'reach0000000002', { kind: 'task', title: 'Reach out to Joey Li', start: DAY, all_day: true, source_app: 'contacts', person: NO_ADDR, deep_link: `superapp://contacts/person/${NO_ADDR}`, status: 'open', notes: 'No touch logged yet' });
  create('core_agenda', 'task00000000001', { kind: 'task', title: 'Pay rent', start: `${DAY}T11:00`, all_day: false, source_app: 'shell', status: 'open' });
  create('core_agenda', 'task00000000002', { kind: 'task', title: 'Renew passport', start: '2026-11-20', all_day: true, source_app: 'shell', status: 'open' });
}

test.describe('One-tap resolution (Refresh R2)', () => {
  test.beforeEach(async ({ page, server }) => {
    await page.clock.setFixedTime(new Date(2026, 10, 28, 10, 2));
    // The browser build hands off with window.open; record the links instead of opening tabs.
    await page.addInitScript(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = ((url: string) => {
        (window as unknown as { opened: string[] }).opened.push(url);
        return null;
      }) as typeof window.open;
    });
    seed(server);
    await signIn(page);
    await expect(page.getByTestId('reach-count')).toHaveText('2 overdue');
  });

  test('message hand-off on the preferred channel, then log the touch; the person leaves the pile', async ({ page, server }) => {
    await page.getByTestId('reach-aging').getByRole('button', { name: /Reach out to Ben Okafor/ }).click();
    const sheet = page.getByTestId('contact-sheet');
    await expect(sheet.getByRole('heading', { name: 'Ben Okafor' })).toBeVisible();
    await expect(sheet).toContainText('3 days overdue');
    const handoffs = sheet.getByRole('list', { name: 'Reach out' }).getByRole('button');
    await expect(handoffs).toHaveCount(4);
    await expect(handoffs.first()).toContainText('WhatsApp · preferred');
    await sheet.getByTestId('handoff-whatsapp').click();
    expect(await page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['https://wa.me/447700900123']);
    await expect(sheet.getByRole('button', { name: 'Message', exact: true })).toHaveAttribute('aria-pressed', 'true');

    await sheet.getByLabel('Note (optional)').fill('Asked about the move');
    await sheet.getByTestId('touch-save').click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('toasts')).toContainText('Message with Ben Okafor logged.');
    expect(server.touches).toHaveLength(1);
    expect(server.touches[0]).toMatchObject({ person: BEN, kind: 'Message', note: 'Asked about the move', day: DAY });
    expect(String(server.touches[0]!.opId)).toMatch(/^[0-9a-f-]{36}$/);
    await expect(page.getByTestId('reach-count')).toHaveText('1 overdue');
    await expect(page.getByTestId('reach-aging').getByRole('button', { name: /Ben Okafor/ })).toHaveCount(0);
  });

  test('a contact with no address still gets a log; offline saving explains itself and keeps the sheet', async ({ page, server }) => {
    await page.getByTestId('reach-aging').getByRole('button', { name: /Reach out to Joey Li/ }).click();
    const sheet = page.getByTestId('contact-sheet');
    await expect(sheet.getByTestId('no-handoffs')).toBeVisible();
    await expect(sheet).toContainText('No touch logged yet');
    await sheet.getByRole('button', { name: 'Call', exact: true }).click();
    server.offline = true;
    await sheet.getByTestId('touch-save').click();
    await expect(page.getByTestId('toasts')).toContainText('needs your server');
    await expect(sheet).toBeVisible();
    expect(server.touches).toHaveLength(0);
    server.offline = false;
    await sheet.getByTestId('touch-save').click();
    await expect(sheet).toBeHidden();
    expect(server.touches).toEqual([expect.objectContaining({ person: NO_ADDR, kind: 'Call' })]);
  });

  test('Close dismisses the sheet without logging', async ({ page, server }) => {
    await page.getByTestId('reach-aging').getByRole('button', { name: /Reach out to Ben Okafor/ }).click();
    await page.getByTestId('contact-sheet').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByTestId('contact-sheet')).toBeHidden();
    expect(server.touches).toHaveLength(0);
  });

  test('swipe right resolves your own task, with Undo; short drags do nothing', async ({ page, server }) => {
    const row = page.getByTestId('agenda-task00000000001');
    const box = (await row.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + 60, y);
    await page.mouse.down();
    for (let dx = 10; dx <= 180; dx += 10) await page.mouse.move(box.x + 60 + dx, y);
    await page.mouse.up();
    await expect(row).toHaveClass(/done/);
    await expect.poll(() => server.ops.liveRecords('core_agenda').find((r) => r.id === 'task00000000001')?.status).toBe('done');
    await page.getByTestId('toasts').getByRole('button', { name: 'Undo' }).click();
    await expect(row).not.toHaveClass(/done/);
    await expect.poll(() => server.ops.liveRecords('core_agenda').find((r) => r.id === 'task00000000001')?.status).toBe('open');

    // A short or vertical drag does nothing.
    await page.mouse.move(box.x + 60, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 90, y);
    await page.mouse.up();
    await expect(row).not.toHaveClass(/done/);

    // Still open (overdue) rows swipe too.
    const late = page.getByTestId('open-task00000000002');
    await late.scrollIntoViewIfNeeded(); // Still open now sits below the Agenda (P23-U1)
    const lb = (await late.boundingBox())!;
    await page.mouse.move(lb.x + 60, lb.y + lb.height / 2);
    await page.mouse.down();
    for (let dx = 10; dx <= 180; dx += 10) await page.mouse.move(lb.x + 60 + dx, lb.y + lb.height / 2);
    await page.mouse.up();
    await expect.poll(() => server.ops.liveRecords('core_agenda').find((r) => r.id === 'task00000000002')?.status).toBe('done');
  });

  // P23-U3 (D03 §C.3): Schedule reach-out sits beside Log a touch, which keeps working.
  test('Schedule reach-out: Tomorrow adds one all-day reminder linked to the person, with Undo', async ({ page, server }) => {
    const reminders = () => server.ops.liveRecords('core_agenda').filter((r) => r.title === 'Reach out to Ben Okafor' && r.source_app === 'shell');
    await page.getByTestId('reach-aging').getByRole('button', { name: /Reach out to Ben Okafor/ }).click();
    const sheet = page.getByTestId('contact-sheet');
    await expect(sheet.getByRole('heading', { name: 'Ben Okafor' })).toBeFocused();
    const group = sheet.getByRole('group', { name: 'Remind me to reach out' });
    await expect(group.getByRole('button')).toHaveText(['Today', 'Tomorrow', 'In 3 days', 'Next week', 'Pick date…']);
    await expect(group.getByRole('button', { name: /^Tomorrow, .*29/ })).toBeVisible();
    // Enter in the note logs nothing and schedules nothing.
    await sheet.getByLabel('Note (optional)').fill('hello');
    await sheet.getByLabel('Note (optional)').press('Enter');
    expect(reminders()).toHaveLength(0);
    await group.getByRole('button', { name: /^Tomorrow/ }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId('toasts')).toContainText('Reach-out for Ben set for Tomorrow.');
    await expect.poll(reminders).toHaveLength(1);
    expect(reminders()[0]).toMatchObject({ kind: 'reminder', start: '2026-11-29', all_day: true, person: BEN, status: 'open' });
    await page.getByTestId('toasts').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(reminders).toHaveLength(0);
  });

  test('Schedule reach-out: Next week is the next Monday, and Pick date… reveals a date field with Add', async ({ page, server }) => {
    const reminders = () => server.ops.liveRecords('core_agenda').filter((r) => r.title === 'Reach out to Ben Okafor' && r.source_app === 'shell');
    await page.getByTestId('reach-aging').getByRole('button', { name: /Reach out to Ben Okafor/ }).click();
    const sheet = page.getByTestId('contact-sheet');
    await sheet.getByTestId('sched-next-week').click();
    await expect.poll(reminders).toHaveLength(1);
    expect(reminders()[0]!.start).toBe('2026-11-30'); // Sat 28 Nov → Mon 30 Nov
    await page.getByTestId('reach-aging').getByRole('button', { name: /Reach out to Ben Okafor/ }).click();
    await sheet.getByTestId('sched-pick').click();
    await expect(sheet.getByLabel('Reach out on')).toBeFocused();
    await expect(sheet.getByTestId('sched-add')).toBeDisabled();
    await sheet.getByLabel('Reach out on').fill('2026-12-03');
    await sheet.getByTestId('sched-add').click();
    await expect(sheet).toBeHidden();
    await expect.poll(() => reminders().map((r) => r.start).sort()).toEqual(['2026-11-30', '2026-12-03']);
  });

  test('Schedule reach-out: Escape closes the picker first, then the sheet, and focus returns to the chip', async ({ page }) => {
    const chip = page.getByTestId('reach-aging').getByRole('button', { name: /Reach out to Ben Okafor/ });
    await chip.click();
    const sheet = page.getByTestId('contact-sheet');
    await sheet.getByTestId('sched-pick').click();
    await page.keyboard.press('Escape');
    await expect(sheet.getByLabel('Reach out on')).toHaveCount(0);
    await expect(sheet.getByTestId('sched-pick')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(chip).toBeFocused();
  });

  test('the contact sheet meets WCAG 2.1 AA in both themes (axe-core)', async ({ page }) => {
    await page.getByTestId('reach-aging').getByRole('button', { name: /Reach out to Ben Okafor/ }).click();
    await expect(page.getByTestId('handoff-whatsapp')).toBeVisible();
    const scan = async () =>
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).include('[data-testid="contact-sheet"]').analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
    expect(await scan()).toEqual([]);
    // Reduce motion turns off the 0.2 s background fade (tokens.css), so axe sees the settled dark
    // colours rather than a light background mid-transition under already-light text.
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    expect(await scan()).toEqual([]);
  });

  test('Settings: the daily reach-out reminder is off by default and can be turned on with a time (R3 S4)', async ({ page }) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByTestId('settings-nav-notifications').click();
    const r = page.getByTestId('reach-reminder');
    await expect(r.getByRole('checkbox')).not.toBeChecked();
    await r.getByRole('checkbox').check();
    await expect(page.getByText('Daily reach-out reminder at 10:00.')).toBeVisible();
    await page.getByLabel('At', { exact: true }).fill('09:15');
    await page.getByLabel('At', { exact: true }).dispatchEvent('change');
    await expect(page.getByLabel('At', { exact: true })).toHaveValue('09:15');
    await r.getByRole('checkbox').uncheck();
    await expect(page.getByText('Daily reach-out reminder off.')).toBeVisible();
  });
});
