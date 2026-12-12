import { readdirSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Home Director (SA-2026-018) inside the real shell, against the mocked server (HD-1..HD-16). 0.3.0 is the simple
// Checklist: add by title, one-touch repeat, long-press details with steps, family assignment like Agenda, Appliances
// with Amazon links and parsed manuals. The clock is pinned: Wed 2026-12-09 10:00 America/New_York; it keeps running
// (install, never pause), so long-press timers and file choosers behave as on a phone.
const hd = (page: Page) => page.frameLocator('iframe[data-app-id="tasks"]');
const NOW = new Date('2026-12-09T10:00:00-05:00');
const TODAY = '2026-12-09';
const SAFETY = 'Follow manufacturer safety instructions; contact a licensed technician for gas, electrical, or structural issues.';

let n = 0;
const rid = (prefix: string): string => `${prefix}${String(++n).padStart(15 - prefix.length, '0')}`;
function seed(server: MockServer, collection: string, payload: Record<string, unknown>, prefix = 'hd'): string {
  const recordId = rid(prefix);
  server.ops.apply({ opId: `hd-seed-${recordId}`, collection, recordId, op: 'create', payload });
  return recordId;
}
const task = (server: MockServer, title: string, o: Record<string, unknown> = {}): string => seed(server, 'tasks_items', { kind: 'task', title, status: 'open', soft_window: 'today', assignee: 'either', recurrence_mode: 'none', ...o }, 'tsk');
const asset = (server: MockServer, o: Record<string, unknown>): string => seed(server, 'tasks_assets', { status: 'running', consumables: [], manual_file_ids: [], ...o }, 'ast');
const items = (server: MockServer) => server.ops.liveRecords('tasks_items');
const byTitle = (server: MockServer, title: string) => items(server).filter((t) => t.title === title);

const wxState = (server: MockServer) => server.ops.liveRecords('tasks_weather_state');

/** Wed 2026-12-09 .. Tue 12-15: Thu wet, Fri dry + freezing, Sat/Sun wet; one active High Wind Warning (hostile event text). */
function seedForecast(server: MockServer): void {
  const day = (date: string, pop: number, qpf: number, hi: number, lo: number) => ({ date, pop, qpf, hi, lo });
  seed(
    server,
    'core_forecast',
    {
      app_id: 'weather',
      date: TODAY,
      place_name: 'Milford',
      issued_at: `${TODAY}T07:00:00`,
      daily: [day('2026-12-09', 10, 0, 45, 38), day('2026-12-10', 60, 0.3, 42, 36), day('2026-12-11', 10, 0, 36, 28), day('2026-12-12', 80, 0.6, 40, 34), day('2026-12-13', 70, 0.4, 41, 35), day('2026-12-14', 20, 0, 43, 36), day('2026-12-15', 20, 0, 44, 37)],
      alerts: [{ cap_id: 'urn:oid:test-wind-1', event: 'High Wind Warning<script>window.__pwned=1</script>', kind: 'warning', severity: 'Severe', active: true }],
    },
    'fcs',
  );
}

async function openTasks(page: Page): Promise<void> {
  await page.clock.install({ time: NOW });
  await signIn(page);
  await page.getByTestId('tile-tasks').click();
  await expect(hd(page).getByRole('heading', { level: 1, name: 'Checklist' })).toBeVisible({ timeout: 15_000 });
}

const tab = (page: Page, name: string) => hd(page).locator('#tabs').getByRole('button', { name, exact: true });
const toast = (page: Page) => hd(page).locator('#toast');
const dialog = (page: Page, name: string | RegExp, exact = false) => hd(page).getByRole('dialog', { name, exact });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).include('iframe[data-app-id="tasks"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(', ')}`)).toEqual([]);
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

/** Holds a press on a row for longer than the 500 ms long-press threshold, with a real mouse (pointer events). */
async function longPressRow(page: Page, title: string): Promise<void> {
  const box = await hd(page).locator('.task h3', { hasText: title }).boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + 10, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
}

/** A real manufacturer-style PDF made by Chromium (Type 0 fonts, positioned runs, bookmarks). */
async function manualPdf(page: Page): Promise<Buffer> {
  const p = await page.context().newPage();
  await p.setContent(`<style>body{font:12pt Arial,sans-serif}.pg{break-before:page}</style>
<h1>Use &amp; Care Guide</h1><p>Model WRF555SDFZ Refrigerator</p>
<h2>CARE AND CLEANING</h2><p>Replace the water filter every 6 months.</p><p>Clean the condenser coils twice a year with a vacuum brush.</p><p>Wipe the door gaskets monthly with warm soapy water.</p>
<h2 class="pg">REPLACEMENT PARTS</h2><p>Water filter ........ W10295370</p><p>Air filter ........ W10311524</p>
<h2>TROUBLESHOOTING</h2><p>Ice maker not making ice</p><p>Check that the ice maker is turned on.</p>
<h2 class="pg">LIMITED WARRANTY</h2><p>This refrigerator has a 1 year limited warranty. For service call 1-800-555-0123.</p>`);
  const pdf = await p.pdf({ outline: true, tagged: true });
  await p.close();
  return pdf;
}

const recordOpened = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
  });
const opened = (page: Page) => page.evaluate(() => (window as unknown as { opened: string[] }).opened);

const noHScroll = async (page: Page) => expect(await hd(page).locator('html').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);

test.describe('Home Director subapp', () => {
  test.use({ timezoneId: 'America/New_York' });

  test.beforeEach(async ({ page, server }) => {
    expect(server.ops).toBeDefined();
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('Soft target window vs Hard Deadline, yesterday stays on the list, Day-Flip from Details and floating every! recurrence (HD-1, HD-2)', async ({ page, server }) => {
    task(server, 'Take out recycling', { planned_day: '2026-12-08', soft_window: 'planned' });
    task(server, 'Book dentist', { hard_due_on: '2026-12-31', estimated_min: 20 });
    task(server, 'Call plumber');
    task(server, 'Wipe down grill', { recurrence_mode: 'after_completion', interval_days: 7, estimated_min: 15 });
    await openTasks(page);
    const f = hd(page);
    const todo = f.getByRole('region', { name: 'To do' });

    // Yesterday's soft item simply stays on the list; no red overdue language anywhere.
    await expect(todo.locator('.task', { hasText: 'Take out recycling' })).toBeVisible();
    await expect(f.locator('body')).not.toContainText(/overdue|missed|late\b|failed/i);
    await expect(f.locator('.chip.danger, .hard-past')).toHaveCount(0);

    // Soft window and the optional Hard Deadline are separate facts.
    await expect(todo.locator('.task', { hasText: 'Book dentist' })).toContainText('Due Dec 31');

    await f.getByRole('button', { name: 'Details for Take out recycling' }).click();
    await dialog(page, 'Take out recycling', true).getByRole('button', { name: 'Today, move Take out recycling' }).click();
    await expect(toast(page)).toContainText('Moved to today.');
    await expect.poll(() => byTitle(server, 'Take out recycling')[0]?.planned_day, { timeout: 15_000 }).toBe(TODAY);
    await dialog(page, 'Take out recycling', true).getByRole('button', { name: 'Close Take out recycling' }).click();

    // Day-Flip from the item's details: the row moves to Coming up.
    await f.getByRole('button', { name: 'Details for Call plumber' }).click();
    await dialog(page, 'Call plumber', true).getByRole('button', { name: 'Tomorrow, move Call plumber' }).click();
    await expect(toast(page)).toContainText('Moved to tomorrow.');
    await dialog(page, 'Call plumber', true).getByRole('button', { name: 'Close Call plumber' }).click();
    await expect(todo.locator('.task', { hasText: 'Call plumber' })).toHaveCount(0);
    await expect.poll(() => byTitle(server, 'Call plumber')[0]?.planned_day, { timeout: 15_000 }).toBe('2026-12-10');
    await f.getByRole('button', { name: /Coming up \(1\)/ }).click();
    await expect(f.getByRole('region', { name: 'Coming up' }).locator('.task', { hasText: 'Call plumber' })).toContainText('Thu Dec 10');

    await f.getByRole('button', { name: 'Details for Book dentist' }).click();
    await dialog(page, 'Book dentist', true).getByRole('button', { name: 'This Weekend, move Book dentist' }).click();
    await expect(toast(page)).toContainText('Moved to this weekend.');
    await expect.poll(() => byTitle(server, 'Book dentist')[0]?.planned_day, { timeout: 15_000 }).toMatch(/^2026-12-1[23]$/);
    expect(byTitle(server, 'Book dentist')[0]?.hard_due_on).toBe('2026-12-31'); // the flip never touches the hard deadline
    await dialog(page, 'Book dentist', true).getByRole('button', { name: 'Close Book dentist' }).click();

    // Floating every! 7 (Weekly): the next due date is counted from the real completion day; exactly one open copy.
    await f.getByRole('checkbox', { name: 'Done: Wipe down grill' }).click();
    await expect(toast(page)).toContainText('Done · Wipe down grill.');
    await expect(toast(page)).toContainText('Next: Dec 16.');
    await expect.poll(() => byTitle(server, 'Wipe down grill').length, { timeout: 15_000 }).toBe(2);
    const grill = byTitle(server, 'Wipe down grill');
    expect(grill.filter((t) => t.status === 'open')).toHaveLength(1);
    expect(grill.find((t) => t.status === 'open')?.planned_day).toBe('2026-12-16');
    expect(grill.find((t) => t.status === 'done')?.completed_on).toBe(TODAY);
  });

  test('Checklist: add by title only, one-touch repeat with custom, long-press and Details open the item, steps carry to the next turn (HD-11, HD-16)', async ({ page, server }) => {
    await openTasks(page);
    const f = hd(page);
    await expect(f.getByText('Nothing on the list. Type an item above and tap Add.')).toBeVisible();

    // An empty title adds nothing.
    await f.getByRole('button', { name: 'Add', exact: true }).click();
    expect(items(server)).toHaveLength(0);

    // Title only: nothing else is asked for.
    await f.getByLabel('New item').fill('Test smoke detectors');
    await f.getByLabel('New item').press('Enter');
    await expect(toast(page)).toContainText('Added · Test smoke detectors.');
    await expect.poll(() => byTitle(server, 'Test smoke detectors').length, { timeout: 15_000 }).toBe(1);
    expect(byTitle(server, 'Test smoke detectors')[0]).toMatchObject({ kind: 'task', status: 'open', soft_window: 'today', recurrence_mode: 'none' });
    await expect(f.getByLabel('New item')).toHaveValue('');
    const row = f.locator('.task', { hasText: 'Test smoke detectors' });
    await expect(row).toBeVisible();

    // One-touch repeat: one tap saves and closes.
    await row.getByRole('button', { name: 'Repeat Test smoke detectors' }).click();
    const rep = dialog(page, 'Repeat Test smoke detectors');
    await expect(rep.getByRole('group', { name: 'How often' })).toBeVisible();
    for (const label of ['Does not repeat', 'Daily', 'Weekly', 'Monthly', 'Seasonal / Quarterly', 'Yearly', 'Custom…']) await expect(rep.getByRole('button', { name: label, exact: true })).toBeVisible();
    await rep.getByRole('button', { name: 'Weekly', exact: true }).click();
    await expect(rep).toHaveCount(0);
    await expect(toast(page)).toContainText('Repeats: Weekly.');
    await expect.poll(() => byTitle(server, 'Test smoke detectors')[0], { timeout: 15_000 }).toMatchObject({ recurrence_mode: 'after_completion', interval_days: 7 });
    await row.getByRole('button', { name: 'Repeats Weekly. Change how often Test smoke detectors repeats' }).click();
    await expect(dialog(page, 'Repeat Test smoke detectors').getByRole('button', { name: 'Weekly', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await dialog(page, 'Repeat Test smoke detectors').getByRole('button', { name: 'Seasonal / Quarterly', exact: true }).click();
    await expect.poll(() => byTitle(server, 'Test smoke detectors')[0]?.interval_days, { timeout: 15_000 }).toBe(91);
    await expect(row.getByRole('button', { name: /^Repeats Seasonal \/ Quarterly\./ })).toBeVisible();
    // Custom: every 2 weeks.
    await row.getByRole('button', { name: /^Repeats Seasonal/ }).click();
    const rep2 = dialog(page, 'Repeat Test smoke detectors');
    await rep2.getByRole('button', { name: 'Custom…' }).click();
    await rep2.getByLabel('Every').fill('0');
    await rep2.getByRole('button', { name: 'Save custom' }).click();
    await expect(rep2.getByText('Use a whole number')).toBeVisible();
    await rep2.getByLabel('Every').fill('2');
    await rep2.getByLabel('Unit').selectOption('weeks');
    await rep2.getByRole('button', { name: 'Save custom' }).click();
    await expect(toast(page)).toContainText('Repeats: Every 2 weeks.');
    await expect.poll(() => byTitle(server, 'Test smoke detectors')[0]?.interval_days, { timeout: 15_000 }).toBe(14);

    // Long-press opens the deeper view; the Details button is the same thing without a long press.
    await longPressRow(page, 'Test smoke detectors');
    const det = dialog(page, 'Test smoke detectors', true);
    await expect(det).toBeVisible();
    await expect(det.getByRole('region', { name: 'Steps' })).toBeVisible();
    await det.getByRole('button', { name: 'Close Test smoke detectors' }).click();
    await expect(det).toHaveCount(0);
    await row.getByRole('button', { name: 'Details for Test smoke detectors' }).click();
    await expect(det).toBeVisible();

    // Steps (subtasks) are items with parent_task.
    const parent = byTitle(server, 'Test smoke detectors')[0]!.id;
    for (const step of ['Buy 9V batteries', 'Press each test button']) {
      await det.getByLabel('New step').fill(step);
      await det.getByRole('button', { name: 'Add step' }).click();
      await expect(det.getByRole('checkbox', { name: `Step done: ${step}` })).toBeVisible();
    }
    await expect.poll(() => items(server).filter((t) => t.parent_task === parent).length, { timeout: 15_000 }).toBe(2);
    await det.getByRole('checkbox', { name: 'Step done: Buy 9V batteries' }).click();
    await expect.poll(() => byTitle(server, 'Buy 9V batteries')[0]?.status, { timeout: 15_000 }).toBe('done');
    await det.getByRole('button', { name: 'Close Test smoke detectors' }).click();
    await expect(row).toContainText('1 of 2 steps');
    // Steps never show as their own rows.
    await expect(f.locator('.task h3', { hasText: 'Buy 9V batteries' })).toHaveCount(0);

    // Checking off the repeating item queues the next turn with fresh copies of its steps.
    await f.getByRole('checkbox', { name: 'Done: Test smoke detectors' }).click();
    await expect(toast(page)).toContainText('Next: Dec 23.');
    await expect.poll(() => byTitle(server, 'Test smoke detectors').length, { timeout: 15_000 }).toBe(2);
    const next = byTitle(server, 'Test smoke detectors').find((t) => t.status === 'open')!;
    expect(next.planned_day).toBe('2026-12-23');
    await expect.poll(() => items(server).filter((t) => t.parent_task === next.id).map((t) => [t.title, t.status]).sort(), { timeout: 15_000 }).toEqual([['Buy 9V batteries', 'open'], ['Press each test button', 'open']]);
    await f.getByRole('button', { name: /Done today \(1\)/ }).click();
    await expect(f.getByRole('region', { name: 'Done today' })).toContainText('Test smoke detectors');
  });

  test('Who: Agenda-style family chips write the assignee and the hidden tag, Contacts people join, and the Whose filter narrows the list (HD-12)', async ({ page, server }) => {
    const rose = seed(server, 'core_people', { displayName: 'Rose Gardner', phones: [], emails: [], sourceIds: {} }, 'ppl');
    task(server, 'Rake leaves', { notes: 'Use the big rake.' });
    task(server, 'Clean gutters', { assignee: 'nick' });
    await openTasks(page);
    const f = hd(page);

    await f.getByRole('button', { name: 'Details for Rake leaves' }).click();
    const det = dialog(page, 'Rake leaves', true);
    const whose = det.getByRole('group', { name: 'Whose item' });
    for (const name of ['You', 'Partner', 'Kid 1', 'Kid 2', 'Family']) await expect(whose.getByRole('button', { name, exact: true })).toBeVisible();
    // Older items default to "either", shown as Family; un-pressing it clears the assignment.
    await expect(whose.getByRole('button', { name: 'Family', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await whose.getByRole('button', { name: 'Family', exact: true }).click();
    await expect.poll(() => byTitle(server, 'Rake leaves')[0]?.assignee, { timeout: 15_000 }).toBe(''); // a cleared select
    await whose.getByRole('button', { name: 'Kid 1', exact: true }).click();
    await expect(whose.getByRole('button', { name: 'Kid 1', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => byTitle(server, 'Rake leaves')[0]?.assignee, { timeout: 15_000 }).toBe('kid1');
    await whose.getByRole('button', { name: 'Partner', exact: true }).click();
    await expect.poll(() => byTitle(server, 'Rake leaves')[0]?.notes, { timeout: 15_000 }).toMatch(/⟦x cat:partner⟧/);
    expect(byTitle(server, 'Rake leaves')[0]?.assignee).toBe('kid1'); // the first pick stays primary

    // A person from Contacts, like Agenda's "+ Add person".
    await det.getByRole('button', { name: '+ Add person' }).click();
    await det.getByLabel('Find a person').fill('rose');
    await det.getByRole('group', { name: 'Contacts matching your search' }).getByRole('button', { name: 'Rose Gardner' }).click();
    await expect(det.getByRole('button', { name: 'Remove Rose Gardner' })).toBeVisible();
    await expect.poll(() => byTitle(server, 'Rake leaves')[0]?.notes, { timeout: 15_000 }).toBe(`Use the big rake.\n⟦x cat:partner ppl:${rose}⟧`);
    // The tag is never shown as text: the notes field holds only what the person wrote.
    await expect(det.getByRole('textbox', { name: 'Notes' })).toHaveValue('Use the big rake.');
    await det.getByRole('button', { name: 'Close Rake leaves' }).click();
    await expect(f.locator('.task', { hasText: 'Rake leaves' })).toContainText('Kid 1 + Partner + Rose Gardner');
    await expect(f.locator('body')).not.toContainText('⟦');

    // Whose filter.
    const filter = f.getByRole('radiogroup', { name: 'Whose items' });
    await filter.getByRole('radio', { name: 'Kid 2' }).click();
    await expect(f.locator('.task')).toHaveCount(0);
    await filter.getByRole('radio', { name: 'Partner' }).click();
    await expect(f.locator('.task h3')).toHaveText(['Rake leaves']);
    await filter.getByRole('radio', { name: 'You' }).click();
    await expect(f.locator('.task h3')).toHaveText(['Clean gutters']);
    // Adding while filtered assigns the new item to that person.
    await f.getByLabel('New item').fill('Sweep porch');
    await f.getByRole('button', { name: 'Add', exact: true }).click();
    await expect.poll(() => byTitle(server, 'Sweep porch')[0]?.assignee, { timeout: 15_000 }).toBe('nick');
    await filter.getByRole('radio', { name: 'Everyone' }).click();
    await expect(f.locator('.task')).toHaveCount(3);
  });

  test('Who chips use the people palette (Sage, Peacock, Amethyst, Banana, Pumpkin): a pressed chip fills with the person\'s colour; axe is clean in Light, Dark and Veridian (0.4.1, mapping confirmed by Nick)', async ({ page, server }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    task(server, 'Take out recycling', { assignee: 'kid1', notes: '⟦x cat:partner⟧' });
    await openTasks(page);
    const f = hd(page);
    await f.getByRole('button', { name: 'Details for Take out recycling' }).click();
    const det = dialog(page, 'Take out recycling', true);
    const whose = det.getByRole('group', { name: 'Whose item' });
    const bg = (name: string) => whose.getByRole('button', { name, exact: true }).evaluate((el) => getComputedStyle(el).backgroundColor);
    const paint = (p: 'light' | 'dark' | 'veridian') =>
      f.locator('html').evaluate((el, v) => {
        el.dataset.theme = v === 'light' ? 'light' : 'dark';
        if (v === 'veridian') el.dataset.palette = 'veridian';
        else delete el.dataset.palette;
      }, p);
    const want = {
      light: { 'Kid 1': 'rgb(162, 111, 179)', Partner: 'rgb(3, 155, 229)' },
      dark: { 'Kid 1': 'rgb(158, 105, 175)', Partner: 'rgb(3, 155, 229)' },
      veridian: { 'Kid 1': 'rgb(164, 114, 181)', Partner: 'rgb(3, 155, 229)' },
    } as const;
    for (const p of ['light', 'dark', 'veridian'] as const) {
      await paint(p);
      expect(await bg('Kid 1')).toBe(want[p]['Kid 1']);
      expect(await bg('Partner')).toBe(want[p].Partner);
      // Distinct: the five swatches (and the five edges) are five different colours.
      const swatches = await whose.locator('.chip-btn.cat').evaluateAll((els) => els.map((el) => getComputedStyle(el).getPropertyValue('--cat-fill').trim()));
      const edges = await whose.locator('.chip-btn.cat').evaluateAll((els) => els.map((el) => getComputedStyle(el).borderLeftColor));
      expect(new Set(edges).size).toBe(5);
      expect(new Set(swatches).size).toBe(5);
      await axe(page);
    }
  });

  test('Appliances (formerly Home Assets): CRUD, Amazon links from the model and part with no serial leaking, Starter Kit opt-in by tier (HD-4, HD-5, HD-13)', async ({ page, server }) => {
    await openTasks(page);
    const f = hd(page);
    await tab(page, 'Appliances').click();
    await expect(f.getByRole('heading', { level: 1, name: 'Appliances' })).toBeVisible();
    await expect(f.locator('body')).not.toContainText(/Home Assets?|equipment/i);
    await f.getByRole('button', { name: '+ Add appliance' }).click();
    const form = dialog(page, 'Add appliance');
    await expect(form).toBeVisible();
    await form.getByLabel('Name (required)').fill('Furnace');
    await form.getByLabel('Category').selectOption('hvac');
    await form.getByLabel('Location').fill('Basement');
    await form.getByLabel('Make', { exact: true }).fill('Carrier');
    await form.getByLabel('Model #').fill('F96');
    await form.getByLabel('Serial #').fill('SN-SECRET-123');
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(toast(page)).toContainText('Added.');
    await expect.poll(() => server.ops.liveRecords('tasks_assets').length, { timeout: 15_000 }).toBe(1);
    const furnace = server.ops.liveRecords('tasks_assets')[0]!;
    expect(furnace).toMatchObject({ name: 'Furnace', category: 'hvac', make: 'Carrier', model_number: 'F96', serial_number: 'SN-SECRET-123' });

    // Detail: identity + consumables (part name only).
    await f.getByRole('button', { name: /^Furnace/ }).click();
    const detail = dialog(page, 'Furnace', true);
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('SN-SECRET-123');
    await detail.getByRole('button', { name: '+ Add part' }).click();
    const add = dialog(page, 'Add part');
    await add.getByLabel('Part name').fill('20x25x1 MERV-11 filter');
    await add.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(detail).toContainText('20x25x1 MERV-11 filter');
    await expect.poll(() => server.ops.liveRecords('tasks_assets')[0]?.consumables, { timeout: 15_000 }).toEqual(['20x25x1 MERV-11 filter']);
    // Amazon (HD-13): the appliance, its parts and filters by make + model; a part by its name only (T-111).
    await recordOpened(page);
    const shop = detail.getByRole('region', { name: 'Buy on Amazon' });
    await shop.getByRole('button', { name: 'Buy this model on Amazon: Carrier F96' }).click();
    await page.getByRole('button', { name: 'Allow', exact: true }).click(); // apps.launch consent
    await expect.poll(() => opened(page)).toEqual(['https://www.amazon.com/s?k=Carrier%20F96']);
    await shop.getByRole('button', { name: 'Parts for this model on Amazon: Carrier F96 replacement parts' }).click();
    await shop.getByRole('button', { name: 'Filters for this model on Amazon: Carrier F96 filter' }).click();
    await detail.getByRole('button', { name: 'Buy on Amazon: 20x25x1 MERV-11 filter' }).click();
    await expect.poll(() => opened(page)).toEqual([
      'https://www.amazon.com/s?k=Carrier%20F96',
      'https://www.amazon.com/s?k=Carrier%20F96%20replacement%20parts',
      'https://www.amazon.com/s?k=Carrier%20F96%20filter',
      'https://www.amazon.com/s?k=20x25x1%20MERV-11%20filter',
    ]);
    expect((await opened(page)).join(' ')).not.toMatch(/SN-SECRET|Basement/);
    // The serial is never in a link, glance or calendar row.
    expect(JSON.stringify([...server.ops.liveRecords('core_glances'), ...server.ops.liveRecords('core_agenda')])).not.toMatch(/SN-SECRET|Basement/);
    expect(server.requests.join('\n')).not.toMatch(/SN-SECRET/);
    await detail.getByRole('button', { name: 'Close Furnace' }).click();

    // Starter Kit: proposals only until "Add selected".
    await f.getByRole('button', { name: 'Starter Kit' }).click();
    const kit = dialog(page, /Starter maintenance kit/);
    await expect(kit).toBeVisible();
    for (const tier of ['Protect the House', 'Keep It Running', 'Nice to Have']) await expect(kit.getByRole('heading', { name: tier })).toBeVisible();
    expect(server.ops.liveRecords('tasks_pm_rules')).toHaveLength(0);
    const addBtn = kit.getByRole('button', { name: /^Add selected \((\d+)\)$/ });
    const wanted = Number(/(\d+)/.exec((await addBtn.textContent()) ?? '')![1]);
    await addBtn.click();
    await expect(toast(page)).toContainText(/Added \d+ maintenance tasks?\./);
    // Wait for ALL selected rules and PM items to flush (not just the first batch).
    await expect.poll(() => server.ops.liveRecords('tasks_pm_rules').length, { timeout: 15_000 }).toBe(wanted);
    await expect.poll(() => items(server).filter((t) => t.kind === 'pm').length, { timeout: 15_000 }).toBe(wanted);
    const pm = items(server).filter((t) => t.kind === 'pm');
    expect(pm.length).toBe(server.ops.liveRecords('tasks_pm_rules').length);
    expect(pm.some((t) => t.criticality === 'protect')).toBe(true);
    expect(pm.some((t) => t.asset === furnace.id)).toBe(true); // an HVAC rule links to the single HVAC asset
    // Added items show as Added when the kit is reopened.
    await f.getByRole('button', { name: 'Starter Kit' }).click();
    await expect(dialog(page, /Starter maintenance kit/).locator('.chip', { hasText: 'Added' }).first()).toBeVisible();
  });


  test('Appliance manual: pick a PDF, read it on the phone, sidecar summary / sections / full text, routines onto the checklist, parts to Amazon (HD-14, HD-15)', async ({ page, server }) => {
    const fridge = asset(server, { name: 'Fridge', category: 'appliances', location: 'Kitchen', make: 'Whirlpool', model_number: 'WRF555SDFZ', serial_number: 'SN-FR-42' });
    const pdf = await manualPdf(page);
    await openTasks(page);
    const f = hd(page);
    await tab(page, 'Appliances').click();
    await f.getByRole('button', { name: /^Fridge/ }).click();
    const detail = dialog(page, 'Fridge', true);
    const manuals = detail.getByRole('region', { name: 'Manuals' });
    await expect(manuals.getByRole('button', { name: 'Find it online: web search for the WRF555SDFZ manual' })).toBeVisible();

    const chooser = page.waitForEvent('filechooser');
    await manuals.getByRole('button', { name: 'Add manual (PDF) or photo' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click(); // files.read
    await (await chooser).setFiles({ name: 'WRF555SDFZ-manual.pdf', mimeType: 'application/pdf', buffer: pdf });
    await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click(); // files.write
    await expect(toast(page)).toContainText('Manual read: 3 maintenance items, 2 parts.', { timeout: 20_000 });

    // The original and the parsed JSON both live in the subapp's own files; the appliance keeps both refs.
    await expect.poll(() => [...server.fileRecords.values()].map((r) => [r.name, r.mime, r.sourceApp]), { timeout: 15_000 }).toEqual([
      ['WRF555SDFZ-manual.pdf', 'application/pdf', 'tasks'],
      ['WRF555SDFZ-manual (parsed).json', 'application/json', 'tasks'],
    ]);
    const [origId, parsedId] = [...server.fileRecords.keys()];
    await expect.poll(() => server.ops.liveRecords('tasks_assets').find((a) => a.id === fridge)?.manual_file_ids, { timeout: 15_000 }).toEqual([
      expect.objectContaining({ id: origId, name: 'WRF555SDFZ-manual.pdf', parsed: parsedId, summary: expect.objectContaining({ maintenance: 3, parts: 2 }) }),
    ]);
    const parsed = JSON.parse(server.files.get(`core_files/${parsedId}/${server.fileRecords.get(parsedId!)!.file}`)!.toString('utf8'));
    expect(parsed.v).toBe(1);
    expect(JSON.stringify(parsed)).not.toMatch(/SN-FR-42|Kitchen/);

    // Sidecar panel.
    await manuals.getByRole('button', { name: 'Open manual panel: WRF555SDFZ-manual.pdf' }).click();
    const panel = dialog(page, 'Manual: WRF555SDFZ-manual.pdf', true);
    await expect(panel).toBeVisible();
    const show = panel.getByRole('radiogroup', { name: 'Show' });
    for (const name of ['Summary', 'Maintenance', 'Parts', 'Warranty & service', 'Troubleshooting', 'Contents', 'Full text']) await expect(show.getByRole('radio', { name })).toBeVisible();
    await expect(panel.getByRole('region', { name: 'Summary' })).toContainText('3 pages');
    await axe(page);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    await axe(page);
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });

    await show.getByRole('radio', { name: 'Maintenance' }).click();
    const maint = panel.getByRole('region', { name: 'Maintenance' });
    await expect(maint).toContainText('Replace the water filter every 6 months');
    await maint.getByRole('button', { name: 'Add to checklist: Wipe the door gaskets monthly with warm soapy water' }).click();
    await expect(toast(page)).toContainText('Added to the checklist: repeats Monthly.');
    await expect.poll(() => byTitle(server, 'Wipe the door gaskets monthly with warm soapy water')[0], { timeout: 15_000 }).toMatchObject({ kind: 'pm', asset: fridge, recurrence_mode: 'after_completion', interval_days: 30 });
    await expect(maint.locator('li', { hasText: 'Wipe the door gaskets' })).toContainText('On the checklist');
    await maint.getByRole('button', { name: /^Add all \d+ with an interval/ }).click();
    await expect.poll(() => items(server).filter((t) => t.kind === 'pm' && t.asset === fridge).length, { timeout: 15_000 }).toBe(3);
    expect(byTitle(server, 'Wipe the door gaskets monthly with warm soapy water')).toHaveLength(1); // never twice

    await show.getByRole('radio', { name: 'Parts' }).click();
    await recordOpened(page);
    await panel.getByRole('button', { name: 'Buy on Amazon: Water filter W10295370' }).click();
    await page.getByRole('button', { name: 'Allow', exact: true }).click(); // apps.launch consent
    await expect.poll(() => opened(page)).toEqual(['https://www.amazon.com/s?k=Whirlpool%20W10295370']);

    await show.getByRole('radio', { name: 'Warranty & service' }).click();
    await expect(panel.getByRole('region', { name: 'Warranty & service' })).toContainText('1 year limited warranty');
    await show.getByRole('radio', { name: 'Troubleshooting' }).click();
    await expect(panel.getByRole('region', { name: 'Troubleshooting' })).toContainText('Check that the ice maker is turned on.');
    await show.getByRole('radio', { name: 'Contents' }).click();
    await panel.getByRole('region', { name: 'Contents' }).getByRole('button', { name: /^LIMITED WARRANTY · page 3$/i }).click();
    await expect(show.getByRole('radio', { name: 'Full text' })).toHaveAttribute('aria-checked', 'true');
    const text = panel.getByRole('region', { name: 'Full text' });
    await expect(text.getByRole('region', { name: 'Page 3' })).toContainText('LIMITED WARRANTY');
    await axe(page);

    // The new routines are on the checklist, linked to the appliance.
    await panel.getByRole('button', { name: 'Close', exact: true }).click();
    await detail.getByRole('button', { name: 'Close Fridge' }).click();
    await tab(page, 'Checklist').click();
    await expect(f.locator('.task', { hasText: 'Wipe the door gaskets' })).toContainText('Fridge');
  });

  test('Complete PM, flag an issue from the toast, pre-use badge, Out of service with safety note, resolve logs lightly (HD-6)', async ({ page, server }) => {
    const furnace = asset(server, { name: 'Furnace', category: 'hvac', location: 'Basement', make: 'Carrier', model_number: 'F96', serial_number: 'SN-FURN-001' });
    task(server, 'Replace furnace filter', { kind: 'pm', asset: furnace, recurrence_mode: 'after_completion', interval_days: 90, criticality: 'keep_running', estimated_min: 10 });
    await openTasks(page);
    const f = hd(page);

    await f.getByRole('checkbox', { name: 'Done: Replace furnace filter' }).click();
    await expect(toast(page)).toContainText('Done · Replace furnace filter.');
    await toast(page).getByRole('button', { name: '+ Flag issue' }).click();
    const flag = dialog(page, /Flag an issue with Furnace/);
    await expect(flag).toBeVisible();
    await flag.getByLabel('What happened?').fill('Filter rack was bent');
    await flag.getByRole('radio', { name: /Repetitive/ }).click();
    await flag.getByRole('radio', { name: /Check before next use/ }).click();
    await expect(flag.getByRole('note')).toContainText(SAFETY);
    await flag.getByRole('button', { name: 'Save issue' }).click();
    await expect(toast(page)).toContainText('Issue saved.');
    await expect.poll(() => items(server).filter((t) => t.kind === 'issue').length, { timeout: 15_000 }).toBe(1);
    expect(items(server).find((t) => t.kind === 'issue')).toMatchObject({ asset: furnace, issue_pattern: 'repetitive', impact: 'check_before_next_use' });

    // The next recurrence (Coming up) carries the pre-use heads-up.
    await f.getByRole('button', { name: /Coming up \(1\)/ }).click();
    await expect(f.getByRole('region', { name: 'Coming up' }).locator('.task', { hasText: 'Replace furnace filter' }).getByRole('button', { name: /Open issue:.*Furnace/ })).toBeVisible();

    // Appliances: repetitive chip, then Out of service from the appliance detail.
    await tab(page, 'Appliances').click();
    await expect(f.getByRole('button', { name: /^Furnace/ })).toContainText('Repetitive');
    await f.getByRole('button', { name: /^Furnace/ }).click();
    const detail = dialog(page, 'Furnace', true);
    await detail.getByRole('button', { name: '+ Flag issue' }).click();
    const flag2 = dialog(page, /Flag an issue with Furnace/);
    await flag2.getByLabel('What happened?').fill('Pilot will not light');
    await flag2.getByRole('radio', { name: /Out of service/ }).click();
    await flag2.getByRole('button', { name: 'Save issue' }).click();
    await expect(toast(page)).toContainText('Marked out of service.');
    await expect(detail.getByText('Out of service').first()).toBeVisible();
    await expect(detail.getByText(SAFETY)).toBeVisible();
    await expect.poll(() => server.ops.liveRecords('tasks_assets')[0]?.status, { timeout: 15_000 }).toBe('out_of_service');

    // Resolve the newest issue: a light, dated Service Log row (no root cause, cost or receipt fields).
    await detail.locator('.card.inner', { hasText: 'Pilot will not light' }).getByRole('button', { name: 'Resolve', exact: true }).click();
    await dialog(page, 'Resolve issue').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(toast(page)).toContainText('Resolved. Added to the Service Log.');
    await expect.poll(() => server.ops.liveRecords('tasks_service_logs').find((l) => String(l.summary).startsWith('Fixed:')), { timeout: 15_000 }).toMatchObject({ asset: furnace, occurred_on: TODAY, summary: 'Fixed: Pilot will not light' });
    for (const l of server.ops.liveRecords('tasks_service_logs')) expect(Object.keys(l).join(' ')).not.toMatch(/root|cause|cost|receipt|price/i);
  });

  test('2-step Outsource from Details: Phone-Ready Brief, Mark Scheduled writes core_agenda, 1-tap close-out logs service (HD-8)', async ({ page, server }) => {
    const pat = seed(server, 'core_people', { displayName: 'Pat Plumber', phones: [{ e164: '+15085550123', primary: true }], emails: [], sourceIds: {} }, 'ppl');
    const heater = asset(server, { name: 'Water Heater', category: 'plumbing', make: 'Rheem', model_number: 'XE50', serial_number: 'SN-WH-77', preferred_contractor_id: pat, preferred_contractor_name: 'Pat Plumber' });
    task(server, 'Flush water heater', { kind: 'pm', asset: heater, criticality: 'keep_running' });
    await openTasks(page);
    const f = hd(page);

    await f.getByRole('button', { name: 'Details for Flush water heater' }).click();
    const det = dialog(page, 'Flush water heater', true);
    await det.getByRole('region', { name: 'More' }).getByRole('button', { name: 'Outsource Flush water heater' }).click();
    const brief = dialog(page, 'Phone-ready brief');
    await expect(brief).toBeVisible();
    await expect(brief).toContainText('Pat Plumber');
    for (const spec of ['Water Heater', 'Rheem', 'XE50', 'SN-WH-77']) await expect(brief.locator('dl.brief')).toContainText(spec);
    await expect.poll(() => items(server).filter((t) => t.kind === 'outsource_call').length, { timeout: 15_000 }).toBe(1);

    await brief.getByRole('button', { name: 'Mark Scheduled', exact: true }).click();
    const sched = dialog(page, 'Mark Scheduled', true);
    await sched.getByRole('radio').first().click();
    await sched.getByRole('button', { name: 'Confirm' }).click();
    await expect(toast(page)).toContainText('Scheduled ·');
    await expect.poll(() => server.ops.liveRecords('core_agenda').find((a) => a.source_app === 'tasks'), { timeout: 15_000 }).toMatchObject({ kind: 'event', status: 'open', person: pat });
    expect(byTitle(server, 'Flush water heater')[0]?.status).toBe('scheduled');
    await det.getByRole('button', { name: 'Close Flush water heater' }).click();

    // The visit time (09:00) is before the pinned 10:00, so the row asks how it went: 1 tap closes it out.
    const row = f.locator('.task', { hasText: 'Flush water heater' });
    await expect(row).toContainText('Visit time passed');
    await row.getByRole('button', { name: 'Mark done', exact: true }).click();
    await dialog(page, 'How did the visit go?').getByRole('button', { name: 'Mark done', exact: true }).click();
    await expect(toast(page)).toContainText('Logged.');
    await expect.poll(() => server.ops.liveRecords('tasks_service_logs').find((l) => l.asset === heater), { timeout: 15_000 }).toMatchObject({ occurred_on: TODAY });
    await expect.poll(() => byTitle(server, 'Flush water heater')[0]?.status, { timeout: 15_000 }).toBe('done');
  });

  test('Today glance stays neutral, no innerHTML in the subapp, no horizontal scroll at 360 px (HD-10)', async ({ page, server }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    const furnace = asset(server, { name: 'Furnace', category: 'hvac', serial_number: 'SN-SECRET-9', notes: 'Private note about the contractor', preferred_contractor_name: 'Pat Plumber' });
    task(server, 'Water plants');
    task(server, 'Sort mail');
    task(server, 'Furnace: Private pilot issue', { kind: 'issue', asset: furnace, impact: 'check_before_next_use', issue_pattern: 'specific', notes: 'Private pilot issue', soft_window: 'this_week' });
    await openTasks(page);
    const f = hd(page);
    await expect.poll(() => server.ops.liveRecords('core_glances').find((g) => g.app_id === 'tasks'), { timeout: 15_000 }).toMatchObject({ key: 'today', title: 'Home Director', value: 2, unit: 'tasks', date: TODAY, deep_link: 'superapp://tasks/today', detail: expect.stringMatching(/^Next: /) });
    const glance = JSON.stringify(server.ops.liveRecords('core_glances').filter((g) => g.app_id === 'tasks'));
    expect(glance).not.toMatch(/SN-SECRET|Private|pilot|serial|contractor|Pat Plumber|issue/i);

    await noHScroll(page);
    await f.getByRole('button', { name: 'Details for Water plants' }).click();
    await expect(dialog(page, 'Water plants', true)).toBeVisible();
    await noHScroll(page);
    await dialog(page, 'Water plants', true).getByRole('button', { name: 'Close Water plants' }).click();
    for (const name of ['Chores', 'Appliances', 'Checklist']) {
      await tab(page, name).click();
      await expect(f.getByRole('heading', { level: 1 })).toBeVisible();
      await noHScroll(page);
    }
    await tab(page, 'Appliances').click();
    await f.getByRole('button', { name: /^Furnace/ }).click();
    await expect(dialog(page, 'Furnace', true)).toBeVisible();
    await noHScroll(page);

    // The subapp source never writes markup from text or blocks on browser dialogs.
    const dir = new URL('../../../../subapps/tasks/src/', import.meta.url);
    for (const file of readdirSync(dir).filter((x) => x.endsWith('.ts') && !x.endsWith('.test.ts'))) {
      expect(readFileSync(new URL(file, dir), 'utf8'), file).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|\balert\(|\bconfirm\(/);
    }
  });

  test('Weather proposals: dry-window flip, first-freeze suppression, cap_id-deduped pre-storm tip and per-rule Eye-Icon toggle (HD-9, T-112)', async ({ page, server }) => {
    seedForecast(server);
    const mow = task(server, 'Mow lawn', { needs_dry: true, planned_day: '2026-12-12', soft_window: 'planned' });
    await openTasks(page);
    const f = hd(page);
    const tips = f.getByRole('region', { name: 'Weather tips' });
    await expect(tips).toBeVisible({ timeout: 15_000 });
    const flipCard = tips.locator('li', { hasText: 'Mow lawn' });
    const freezeCard = tips.locator('li', { hasText: 'Winterize exterior spigots' });
    const stormCard = tips.locator('li', { hasText: 'Pre-storm check' });
    await expect(flipCard).toHaveCount(1);
    await expect(freezeCard).toHaveCount(1);
    await expect(stormCard).toHaveCount(1);
    // The hostile alert text is never rendered or executed; only the fixed allowlist label shows.
    await expect(f.locator('body')).not.toContainText(/<script|__pwned/);
    expect(await f.locator('body').evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    // Nothing is auto-added.
    expect(byTitle(server, 'Pre-storm check: secure patio items & charge backups')).toHaveLength(0);
    expect(byTitle(server, 'Winterize exterior spigots & hoses')).toHaveLength(0);

    // Eye-Icon: switch one rule off and on again.
    await f.getByRole('button', { name: 'Weather rules' }).click();
    const sheet = dialog(page, 'Weather insights');
    await expect(sheet).toBeVisible();
    const stormSwitch = sheet.getByRole('switch', { name: /Pre-storm prep/ });
    await expect(stormSwitch).toHaveAttribute('aria-checked', 'true');
    await stormSwitch.click();
    await expect(stormSwitch).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => wxState(server).find((r) => r.key === 'rule:pre_storm')?.status, { timeout: 15_000 }).toBe('suppressed');
    await expect(stormCard).toHaveCount(0);
    await stormSwitch.click();
    await expect(stormSwitch).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => wxState(server).filter((r) => r.key === 'rule:pre_storm').length, { timeout: 15_000 }).toBe(0);
    await sheet.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(stormCard).toHaveCount(1);

    // The row keeps the weather input: Mow lawn needs dry weather and Saturday looks wet.
    await f.getByRole('button', { name: /Coming up \(1\)/ }).click();
    await expect(f.getByRole('region', { name: 'Coming up' }).locator('.task', { hasText: 'Mow lawn' })).toContainText('Needs dry weather · rain likely Saturday');
    // Dry-Window Flip: Saturday is wet, Friday is dry.
    await flipCard.getByRole('button', { name: /^Flip to Fri/ }).click();
    await expect(toast(page)).toContainText('Moved to Friday.');
    await expect.poll(() => items(server).find((t) => t.id === mow)?.planned_day, { timeout: 15_000 }).toBe('2026-12-11');
    await expect(flipCard).toHaveCount(0);

    // First freeze: "Already winterized" silences it for the whole 2026 season.
    await freezeCard.getByRole('button', { name: 'Already winterized' }).click();
    await expect.poll(() => wxState(server).find((r) => r.key === 'winterized'), { timeout: 15_000 }).toMatchObject({ season_year: 2026, status: 'suppressed' });
    await expect(freezeCard).toHaveCount(0);
    expect(byTitle(server, 'Winterize exterior spigots & hoses')).toHaveLength(0);

    // Pre-storm: 1-tap add, deduplicated by cap_id.
    await stormCard.getByRole('button', { name: /^Add task/ }).click();
    await expect.poll(() => byTitle(server, 'Pre-storm check: secure patio items & charge backups').length, { timeout: 15_000 }).toBe(1);
    await expect.poll(() => wxState(server).find((r) => r.key === 'storm:urn:oid:test-wind-1'), { timeout: 15_000 }).toMatchObject({ status: 'dismissed', cap_id: 'urn:oid:test-wind-1' });
    await expect(stormCard).toHaveCount(0);
    await tab(page, 'Chores').click();
    await tab(page, 'Checklist').click();
    await expect(f.getByRole('heading', { level: 1, name: 'Checklist' })).toBeVisible();
    await expect(stormCard).toHaveCount(0);
    expect(byTitle(server, 'Pre-storm check: secure patio items & charge backups')).toHaveLength(1);

    // Re-enabling winterization from the Eye-Icon sheet brings the freeze tip back.
    await f.getByRole('button', { name: 'Weather rules' }).click();
    await dialog(page, 'Weather insights').getByRole('button', { name: 'Reset seasonal winterization' }).click();
    await expect.poll(() => wxState(server).filter((r) => r.key === 'winterized').length, { timeout: 15_000 }).toBe(0);
  });

  test("Kids' chores: 48 px checklist, optional Parent checks off verify step, positive weekly streak (HD-7)", async ({ page, server }) => {
    task(server, 'Make the bed', { kind: 'chore', assignee: 'kid1', soft_window: 'this_week' });
    await openTasks(page);
    const f = hd(page);
    await tab(page, 'Chores').click();
    await expect(f.getByRole('heading', { level: 1, name: 'Chores' })).toBeVisible();
    const box = await f.getByRole('checkbox', { name: 'Make the bed' }).boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(48);

    const parent = f.getByRole('switch', { name: 'Parent checks off' });
    await expect(parent).toHaveAttribute('aria-checked', 'false');
    expect((await parent.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
    await parent.click();
    await expect(parent).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => wxState(server).find((r) => r.key === 'chores:parent_check')?.status, { timeout: 15_000 }).toBe('enabled');

    await f.getByRole('checkbox', { name: 'Make the bed' }).click();
    await expect(f.locator('.chip', { hasText: 'Waiting for parent check' })).toBeVisible();
    await expect.poll(() => byTitle(server, 'Make the bed')[0]?.status, { timeout: 15_000 }).toBe('pending_check');
    await expect(f.locator('.streak')).toHaveCount(0);

    await f.getByRole('button', { name: 'Verify Make the bed' }).click();
    await expect.poll(() => byTitle(server, 'Make the bed')[0]?.status, { timeout: 15_000 }).toBe('done');
    await expect(f.locator('.chore')).toContainText('Done');
    await expect(f.locator('.streak')).toContainText('1 day this week');
    await expect(f.locator('body')).not.toContainText(/overdue|missed|late\b|failed|broken/i);
    await expect(f.locator('.chip.danger, .hard-past')).toHaveCount(0);
  });


  for (const theme of ['light', 'dark', 'veridian'] as const) {
    test(`Checklist, item details, repeat sheet, Who picker, Chores, Appliances, sheets and the starter kit meet WCAG 2.1 AA in the ${theme} theme with reduced motion (HD-10)`, async ({ page, server }) => {
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme === 'light' ? 'light' : 'dark' });
      const furnace = asset(server, { name: 'Furnace', category: 'hvac', location: 'Basement', make: 'Carrier', model_number: 'F96', serial_number: 'SN-1', warranty_until: '2027-01-15', installed_on: '2005-01-01', expected_life_years: 15 });
      seed(server, 'core_people', { displayName: 'Rose Gardner', phones: [], emails: [], sourceIds: {} }, 'ppl');
      seedForecast(server);
      task(server, 'Mow lawn', { needs_dry: true, planned_day: '2026-12-12', soft_window: 'planned' });
      task(server, 'Take out recycling', { planned_day: '2026-12-08', soft_window: 'planned', assignee: 'kid1', notes: '⟦x cat:partner⟧' });
      task(server, 'Book dentist', { hard_due_on: '2026-12-31', estimated_min: 20, needs_dry: true });
      const filter = task(server, 'Replace furnace filter', { kind: 'pm', asset: furnace, criticality: 'keep_running', recurrence_mode: 'after_completion', interval_days: 90 });
      task(server, 'Buy filter', { parent_task: filter });
      task(server, 'Furnace: Pilot weak', { kind: 'issue', asset: furnace, impact: 'check_before_next_use', issue_pattern: 'repetitive', notes: 'Pilot weak', soft_window: 'this_week' });
      task(server, 'Make the bed', { kind: 'chore', assignee: 'kid1', soft_window: 'this_week' });
      task(server, 'Sweep porch', { status: 'done', completed_on: TODAY });
      await openTasks(page);
      await paint(page, 'iframe[data-app-id="tasks"]', theme);
      const f = hd(page);
      await expect(f.getByRole('region', { name: 'Weather tips' })).toBeVisible({ timeout: 15_000 });
      await f.getByRole('button', { name: /Coming up \(1\)/ }).click();
      await f.getByRole('button', { name: /Done today \(1\)/ }).click();
      await expect(f.getByRole('radiogroup', { name: 'Whose items' })).toBeVisible();
      await expect(f.locator('.task', { hasText: 'Replace furnace filter' })).toContainText('0 of 1 steps');
      await axe(page);
      await f.getByRole('button', { name: 'Weather rules' }).click();
      await expect(dialog(page, 'Weather insights')).toBeVisible();
      await axe(page);
      await dialog(page, 'Weather insights').getByRole('button', { name: 'Done', exact: true }).click();

      // Item details with steps, the Who picker searching Contacts, and the repeat sheet with Custom open.
      await f.getByRole('button', { name: 'Details for Replace furnace filter' }).click();
      const det = dialog(page, 'Replace furnace filter', true);
      await expect(det.getByRole('checkbox', { name: 'Step done: Buy filter' })).toBeVisible();
      await det.getByRole('button', { name: '+ Add person' }).click();
      await expect(det.getByRole('button', { name: 'Rose Gardner' })).toBeVisible();
      await axe(page);
      await det.getByRole('button', { name: 'Close Replace furnace filter' }).click();
      await f.getByRole('button', { name: 'Repeats Seasonal / Quarterly. Change how often Replace furnace filter repeats' }).click();
      const rep = dialog(page, 'Repeat Replace furnace filter');
      await rep.getByRole('button', { name: /^Custom/ }).click();
      await expect(rep.getByRole('button', { name: 'Save custom' })).toBeVisible();
      await axe(page);
      await rep.getByRole('button', { name: 'Close Repeat Replace furnace filter' }).click();

      await tab(page, 'Chores').click();
      await axe(page);
      await f.getByRole('switch', { name: 'Parent checks off' }).click();
      await expect(f.getByRole('switch', { name: 'Parent checks off' })).toHaveAttribute('aria-checked', 'true');
      await f.getByRole('checkbox', { name: 'Make the bed' }).click();
      await expect(f.locator('.chip', { hasText: 'Waiting for parent check' })).toBeVisible();
      await axe(page);
      await f.getByRole('button', { name: '+ Add chore' }).click();
      await expect(dialog(page, 'Add chore')).toBeVisible();
      await axe(page);
      await dialog(page, 'Add chore').getByRole('button', { name: 'Close Add chore' }).click();
      await tab(page, 'Appliances').click();
      await expect(f.getByRole('heading', { level: 1, name: 'Appliances' })).toBeVisible();
      await expect(f.getByRole('region', { name: 'Health horizon' })).toContainText('Warranty ending soon');
      await axe(page);
      await f.getByRole('button', { name: /^Furnace/ }).click();
      await expect(dialog(page, 'Furnace', true).getByRole('region', { name: 'Buy on Amazon' })).toBeVisible();
      await expect(dialog(page, 'Furnace', true).getByRole('region', { name: 'Manuals' })).toBeVisible();
      await axe(page);
      await dialog(page, 'Furnace', true).getByRole('button', { name: 'Close Furnace' }).click();
      await f.getByRole('button', { name: 'Starter Kit' }).click();
      await expect(dialog(page, /Starter maintenance kit/)).toBeVisible();
      await axe(page);
    });
  }
});
