import { readdirSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Home Director P3-1 (SA-2026-018) inside the real shell, against the mocked server (HD-1..HD-6, HD-8, HD-10).
// The clock is pinned: Wed 2026-12-09 10:00 America/New_York (clock is never frozen around file choosers: none are used).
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
  await expect(hd(page).getByRole('heading', { level: 1, name: /^Today · / })).toBeVisible({ timeout: 15_000 });
}

const tab = (page: Page, name: string) => hd(page).locator('#tabs').getByRole('button', { name, exact: true });
const toast = (page: Page) => hd(page).locator('#toast');
const dialog = (page: Page, name: string | RegExp, exact = false) => hd(page).getByRole('dialog', { name, exact });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).include('iframe[data-app-id="tasks"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target.join(' ')).join(', ')}`)).toEqual([]);
};

const noHScroll = async (page: Page) => expect(await hd(page).locator('html').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);

test.describe('Home Director subapp', () => {
  test.use({ timezoneId: 'America/New_York' });

  test.beforeEach(async ({ page, server }) => {
    expect(server.ops).toBeDefined();
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('Soft target window vs Hard Deadline, Morning Triage carry-over, 1-tap Day-Flip and floating every! recurrence (HD-1, HD-2)', async ({ page, server }) => {
    task(server, 'Take out recycling', { planned_day: '2026-12-08', soft_window: 'planned' });
    task(server, 'Book dentist', { hard_due_on: '2026-12-31', estimated_min: 20 });
    task(server, 'Call plumber');
    task(server, 'Wipe down grill', { recurrence_mode: 'after_completion', interval_days: 7, estimated_min: 15 });
    await openTasks(page);
    const f = hd(page);

    // Morning Triage: yesterday's soft task rolls into a quiet tray; no red overdue language anywhere.
    await expect(f.getByRole('button', { name: /Carry over from yesterday \(1\)/ })).toBeVisible();
    await expect(f.locator('body')).not.toContainText(/overdue|missed|late\b|failed/i);
    await expect(f.locator('.chip.danger, .hard-past')).toHaveCount(0);

    // Soft window and the optional Hard Deadline are separate facts on the row.
    const dentist = f.locator('.task', { hasText: 'Book dentist' });
    await expect(dentist).toContainText('Today');
    await expect(dentist).toContainText('Due Dec 31');

    await f.getByRole('button', { name: 'Today, move Take out recycling' }).click();
    await expect(toast(page)).toContainText('Moved to today.');
    await expect(f.locator('.task', { hasText: 'Take out recycling' })).toBeVisible();
    await expect(f.getByRole('button', { name: /Carry over from yesterday/ })).toHaveCount(0);

    // 1-tap Day-Flip.
    await f.getByRole('button', { name: 'Tomorrow, move Call plumber' }).click();
    await expect(toast(page)).toContainText('Moved to tomorrow.');
    await expect(f.locator('.task', { hasText: 'Call plumber' })).toHaveCount(0);
    await expect.poll(() => byTitle(server, 'Call plumber')[0]?.planned_day, { timeout: 15_000 }).toBe('2026-12-10');

    await f.getByRole('button', { name: 'This Weekend, move Book dentist' }).click();
    await expect(toast(page)).toContainText('Moved to this weekend.');
    await expect.poll(() => byTitle(server, 'Book dentist')[0]?.planned_day, { timeout: 15_000 }).toMatch(/^2026-12-1[23]$/);
    expect(byTitle(server, 'Book dentist')[0]?.hard_due_on).toBe('2026-12-31'); // the flip never touches the hard deadline

    // Floating every! 7: the next due date is counted from the real completion day; exactly one open copy.
    await f.getByRole('checkbox', { name: 'Done: Wipe down grill' }).click();
    await expect(toast(page)).toContainText('Done · Wipe down grill.');
    await expect(toast(page)).toContainText('Next: Dec 16.');
    await expect.poll(() => byTitle(server, 'Wipe down grill').length, { timeout: 15_000 }).toBe(2);
    const grill = byTitle(server, 'Wipe down grill');
    expect(grill.filter((t) => t.status === 'open')).toHaveLength(1);
    expect(grill.find((t) => t.status === 'open')?.planned_day).toBe('2026-12-16');
    expect(grill.find((t) => t.status === 'done')?.completed_on).toBe(TODAY);
  });

  test('capacity bar reads today\'s core_agenda free time against estimated task minutes (HD-3)', async ({ page, server }) => {
    for (const [title, start, end] of [['Dentist for Ava', '10:00', '12:00'], ['Soccer pickup', '13:00', '14:00']] as const) {
      seed(server, 'core_agenda', { kind: 'event', title, start: `${TODAY}T${start}:00`, end: `${TODAY}T${end}:00`, all_day: false, status: 'open', priority: 1, source_app: 'calendar' }, 'agd');
    }
    task(server, 'Paint touch-up', { estimated_min: 30 });
    await openTasks(page);
    const f = hd(page);
    // Window 08:00-21:00 = 13h, minus 3h of events = 10h free.
    await expect(f.locator('.cap')).toContainText('10h free today · 1 task (~30m)', { timeout: 15_000 });
    await expect(f.getByRole('region', { name: 'On your calendar' })).toContainText('Dentist for Ava');
    await expect(f.locator('.cap')).not.toContainText('Consider moving');
  });

  test('Home Asset CRUD, New England Starter Kit opt-in by tier and a consumables list with no serial leaking (HD-4, HD-5)', async ({ page, server }) => {
    await openTasks(page);
    const f = hd(page);
    await tab(page, 'Home Assets').click();
    await expect(f.getByRole('heading', { level: 1, name: 'Home Assets' })).toBeVisible();
    await f.getByRole('button', { name: '+ Add equipment' }).click();
    const form = dialog(page, 'Add equipment');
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
    // T-111: the part search carries the part name only. The serial is never in a link, glance or calendar row.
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

    // The next recurrence carries the pre-use heads-up.
    await tab(page, 'Upcoming').click();
    await expect(f.locator('.task', { hasText: 'Replace furnace filter' }).getByRole('button', { name: /Open issue:.*Furnace/ })).toBeVisible();

    // Assets: repetitive chip, then Out of service from the equipment detail.
    await tab(page, 'Home Assets').click();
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

  test('2-step Outsource: Phone-Ready Brief, Mark Scheduled writes core_agenda, 1-tap close-out logs service (HD-8)', async ({ page, server }) => {
    const pat = seed(server, 'core_people', { displayName: 'Pat Plumber', phones: [{ e164: '+15085550123', primary: true }], emails: [], sourceIds: {} }, 'ppl');
    const heater = asset(server, { name: 'Water Heater', category: 'plumbing', make: 'Rheem', model_number: 'XE50', serial_number: 'SN-WH-77', preferred_contractor_id: pat, preferred_contractor_name: 'Pat Plumber' });
    task(server, 'Flush water heater', { kind: 'pm', asset: heater, criticality: 'keep_running' });
    await openTasks(page);
    const f = hd(page);

    await f.getByRole('button', { name: 'Outsource Flush water heater' }).click();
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

    // The visit time (09:00) is before the pinned 10:00, so Today asks how it went: 1 tap closes it out.
    await expect(f.getByRole('region', { name: 'Scheduled visits' })).toContainText('Flush water heater');
    await expect(f.getByText(/Visit time passed/)).toBeVisible();
    await f.getByRole('button', { name: 'Mark done', exact: true }).click();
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
    for (const name of ['Upcoming', 'Chores', 'Home Assets', 'Today']) {
      await tab(page, name).click();
      await expect(f.getByRole('heading', { level: 1 })).toBeVisible();
      await noHScroll(page);
    }
    await tab(page, 'Home Assets').click();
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
    await tab(page, 'Upcoming').click();
    await tab(page, 'Today').click();
    await expect(f.getByRole('heading', { level: 1, name: /^Today · / })).toBeVisible();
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

  for (const theme of ['light', 'dark'] as const) {
    test(`Today, Upcoming, Chores, Assets, sheets and the starter kit meet WCAG 2.1 AA in the ${theme} theme with reduced motion (HD-10)`, async ({ page, server }) => {
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme });
      const furnace = asset(server, { name: 'Furnace', category: 'hvac', location: 'Basement', make: 'Carrier', model_number: 'F96', serial_number: 'SN-1', warranty_until: '2027-01-15', installed_on: '2005-01-01', expected_life_years: 15 });
      seedForecast(server);
      task(server, 'Mow lawn', { needs_dry: true, planned_day: '2026-12-12', soft_window: 'planned' });
      task(server, 'Take out recycling', { planned_day: '2026-12-08', soft_window: 'planned' });
      task(server, 'Book dentist', { hard_due_on: '2026-12-31', estimated_min: 20 });
      task(server, 'Replace furnace filter', { kind: 'pm', asset: furnace, criticality: 'keep_running', recurrence_mode: 'after_completion', interval_days: 90 });
      task(server, 'Furnace: Pilot weak', { kind: 'issue', asset: furnace, impact: 'check_before_next_use', issue_pattern: 'repetitive', notes: 'Pilot weak', soft_window: 'this_week' });
      task(server, 'Make the bed', { kind: 'chore', assignee: 'kid1', soft_window: 'this_week' });
      seed(server, 'core_agenda', { kind: 'event', title: 'Dentist for Ava', start: `${TODAY}T11:00:00`, end: `${TODAY}T12:00:00`, all_day: false, status: 'open', priority: 1, source_app: 'calendar' }, 'agd');
      await openTasks(page);
      const f = hd(page);
      await expect(f.locator('.cap')).toBeVisible();
      await expect(f.getByRole('region', { name: 'Weather tips' })).toBeVisible({ timeout: 15_000 });
      await axe(page);
      await f.getByRole('button', { name: 'Weather rules' }).click();
      await expect(dialog(page, 'Weather insights')).toBeVisible();
      await axe(page);
      await dialog(page, 'Weather insights').getByRole('button', { name: 'Done', exact: true }).click();
      await tab(page, 'Upcoming').click();
      await expect(f.getByRole('heading', { level: 1, name: 'Upcoming' })).toBeVisible();
      await axe(page);
      await tab(page, 'Chores').click();
      await axe(page);
      await f.getByRole('switch', { name: 'Parent checks off' }).click();
      await expect(f.getByRole('switch', { name: 'Parent checks off' })).toHaveAttribute('aria-checked', 'true');
      await f.getByRole('checkbox', { name: 'Make the bed' }).click();
      await expect(f.locator('.chip', { hasText: 'Waiting for parent check' })).toBeVisible();
      await axe(page);
      await tab(page, 'Home Assets').click();
      await expect(f.getByRole('heading', { level: 1, name: 'Home Assets' })).toBeVisible();
      await expect(f.getByRole('region', { name: 'Health horizon' })).toContainText('Warranty ending soon');
      await axe(page);
      await f.getByRole('button', { name: /^Furnace/ }).click();
      await expect(dialog(page, 'Furnace', true)).toBeVisible();
      await axe(page);
      await dialog(page, 'Furnace', true).getByRole('button', { name: 'Close Furnace' }).click();
      await f.getByRole('button', { name: 'Starter Kit' }).click();
      await expect(dialog(page, /Starter maintenance kit/)).toBeVisible();
      await axe(page);
      await dialog(page, /Starter maintenance kit/).getByRole('button', { name: 'Not now' }).click();
      await tab(page, 'Today').click();
      await f.getByRole('button', { name: '+ Add task' }).first().click();
      await expect(dialog(page, 'Add task')).toBeVisible();
      await axe(page);
    });
  }
});
