import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Stride R1 (SA-2026-012) inside the real shell, against the mocked server (ST-2, ST-4, ST-5, ST-9..ST-12).
// The clock is pinned: Mon 2026-12-07 (strength day) and Tue 2026-12-08 (outdoor Easy Run at 17:00).
const stride = (page: Page) => page.frameLocator('iframe[data-app-id="stride"]');
const MON = new Date(2026, 11, 7, 10, 0);
const TUE = new Date(2026, 11, 8, 10, 2);

let n = 0;
const rid = (prefix: string): string => `${prefix}${String(++n).padStart(15 - prefix.length, '0')}`;
function seed(server: MockServer, collection: string, payload: Record<string, unknown>): void {
  const recordId = rid('str');
  server.ops.apply({ opId: `stride-seed-${recordId}`, collection, recordId, op: 'create', payload });
}
const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (from: Date, k: number): string => ymd(new Date(from.getFullYear(), from.getMonth(), from.getDate() - k));

async function openStride(page: Page, at?: Date): Promise<void> {
  if (at) await page.clock.setFixedTime(at);
  await signIn(page);
  await page.getByTestId('tile-stride').click();
  await expect(stride(page).getByRole('heading', { level: 1, name: 'Boston Marathon 2028' })).toBeVisible({ timeout: 15_000 });
}

const tab = (page: Page, name: string) => stride(page).locator('#tabs').getByRole('button', { name, exact: true });

const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).include('iframe[data-app-id="stride"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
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

const set = (reps: number, lb: number, rpe: number) => ({ reps, load_kg: Math.round(lb * 0.45359237 * 1000) / 1000, rpe });

test.describe('Stride subapp', () => {
  test.use({ timezoneId: 'America/New_York' });

  test.beforeEach(async ({ page, server }) => {
    expect(server.ops).toBeDefined();
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });

  test('strength: prepopulated from the last session, forward progression cue and inline form cue (ST-9)', async ({ page, server }) => {
    seed(server, 'stride_workouts', {
      kind: 'log',
      name: 'Lower Body & Posterior Chain',
      date: '2026-11-30',
      sets: { templateId: 'lower-posterior', exercises: [{ exercise: 'Romanian Deadlift', regions: ['hamstring', 'lower back', 'glute'], onsets: [], sets: [set(8, 135, 6), set(8, 135, 6), set(8, 135, 6)] }] },
      onsets: [],
    });
    await openStride(page, MON);
    const f = stride(page);
    await expect(f.getByRole('heading', { name: 'Lower Body & Posterior Chain' })).toBeVisible();
    await f.getByRole('button', { name: 'Log it' }).click();
    await expect(f.getByRole('heading', { name: 'Romanian Deadlift' })).toBeVisible();
    await expect(f.getByText(/Carried forward from/)).toBeVisible();
    await expect(f.getByText(/Last: 3x8/)).toBeVisible();
    await expect(f.getByText(/Try /).first()).toBeVisible();
    // Form & Isolation cue is inline and open by default.
    await expect(f.getByText(/Soft knees, hinge hips straight back/)).toBeVisible();
    await f.getByRole('button', { name: 'Done' }).first().click();
    await expect(f.getByRole('button', { name: '✓ Done' }).first()).toBeVisible();
    await axe(page);
  });

  test('endurance: 2-tap quick-log, cadence, VDOT, 80/20 split and shoe mileage (ST-10)', async ({ page, server }) => {
    seed(server, 'stride_settings', { units: 'imperial', weather_swap: true, shoes: [{ id: 'shoe1', name: 'Pegasus 40', miles: 0, maxMiles: 400 }] });
    seed(server, 'stride_activities', { sport: 'run', category: 'cardio', start: `${ymd(MON)}T07:00:00`, duration_s: 3000, distance_m: 8047, shoe_id: 'shoe1', hr_zones: [2400, 400, 120, 60, 20], class_meta: { title: 'Easy Run', template: 'easy' }, sources: ['manual'] });
    await openStride(page, MON);
    const f = stride(page);
    await tab(page, 'Log').click();
    await f.getByRole('tab', { name: 'Endurance' }).click();
    await f.getByRole('button', { name: 'Easy Run', exact: true }).click();
    await f.getByLabel('Duration (min)').fill('40');
    await f.getByLabel('Distance (mi)').fill('4');
    await f.getByRole('button', { name: 'Details' }).click();
    await f.getByLabel('Cadence (spm)').fill('176');
    await f.getByLabel('This was a race or time trial (estimates VDOT)').check();
    await f.getByRole('button', { name: 'Log it' }).click();
    await expect.poll(() => server.ops.liveRecords('stride_activities').length, { timeout: 15_000 }).toBe(2);
    await expect(f.getByText(/spm/).first()).toBeVisible();
    await expect(f.getByRole('heading', { name: 'VDOT and Boston 2028 gap' })).toBeVisible();
    await expect(f.getByText(/Log a timed run or race to estimate VDOT/)).toHaveCount(0);
    await expect(f.getByRole('heading', { name: '80/20 split' })).toBeVisible();
    await expect(f.getByRole('img', { name: /Zones this week/ })).toBeVisible();
    await expect(f.getByText(/Pegasus 40:/)).toBeVisible();
    await axe(page);
  });

  test('4-state onset: Pain with timing, accessible region list and the clinician disclaimer at 7+ (ST-4, T-105)', async ({ page, server }) => {
    await openStride(page, MON);
    const f = stride(page);
    await tab(page, 'Check-in').click();
    await f.getByRole('button', { name: 'Add onset' }).click();
    const sheet = f.getByRole('dialog');
    for (const kind of ['Tiredness', 'Soreness', 'Discomfort', 'Pain']) await expect(sheet.getByRole('radio', { name: new RegExp(kind) })).toBeVisible();
    await sheet.getByRole('radio', { name: /Discomfort/ }).click();
    await sheet.getByRole('radio', { name: /Pain/ }).click();
    await sheet.getByRole('radio', { name: 'Warm-up' }).click();
    // The list is the keyboard / screen-reader path; the map is optional.
    await sheet.getByRole('checkbox', { name: /Hamstring/ }).check();
    await sheet.getByRole('radio', { name: 'Severity 6 of 10' }).click();
    await expect(sheet.getByText('If pain is sharp or lasts more than a few days, check with a clinician.')).toHaveCount(0);
    await sheet.getByRole('radio', { name: 'Severity 8 of 10' }).click();
    await expect(sheet.getByRole('note').getByText('If pain is sharp or lasts more than a few days, check with a clinician.')).toBeVisible();
    await axe(page);
    await sheet.getByRole('button', { name: 'Save onset' }).click();
    await expect(f.getByText(/Pain · .*Hamstring/)).toBeVisible();
    await f.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(f.getByRole('heading', { level: 1, name: 'Boston Marathon 2028' })).toBeVisible();
    await expect.poll(() => server.ops.liveRecords('stride_readiness').length, { timeout: 15_000 }).toBe(1);
    // Today glance stays neutral: a suggestion is waiting, never the region, kind or severity (T-105).
    await expect.poll(() => server.ops.liveRecords('core_glances').find((g) => g.app_id === 'stride')?.detail, { timeout: 15_000 }).toBe('A suggestion is waiting for you.');
    expect(JSON.stringify(server.ops.liveRecords('core_glances').filter((g) => g.app_id === 'stride'))).not.toMatch(/hamstring|pain|clinician/i);
  });

  test('Day-Flip costs 0 days; Skip shows a Goal-Horizon preview with no missed-workout banner (ST-11)', async ({ page, server }) => {
    await openStride(page, MON);
    const f = stride(page);
    await expect(f.getByText(/Moving within the week: 0 days impact/)).toBeVisible();
    await expect(f.getByText(/Skip: /).first()).toBeVisible();
    await f.getByRole('button', { name: 'Flip to Tomorrow' }).click();
    await expect(f.locator('#toast')).toContainText('Moved to Tue');
    await expect(f.locator('#toast')).toContainText('0 days impact');
    await f.getByRole('button', { name: 'Skip', exact: true }).first().click();
    await expect(f.locator('#toast')).toContainText('Skipped.');
    await expect(f.getByRole('button', { name: 'Undo' }).first()).toBeVisible();
    await expect(f.getByRole('alert')).toHaveCount(0);
    await expect(f.getByText(/missed|overdue|failed/i)).toHaveCount(0);
    await axe(page);
    // The skipped session leaves the soft agenda as skipped, not as an overdue task.
    await expect.poll(() => server.ops.liveRecords('core_agenda').filter((a) => a.source_app === 'stride').map((a) => a.status), { timeout: 15_000 }).toContain('skipped');
  });

  test('a flipped session moves its Agenda item, and Undo moves it back (0.1.1, Nick 2026-12-12)', async ({ page, server }) => {
    await openStride(page, MON);
    const f = stride(page);
    const rows = () => server.ops.liveRecords('core_agenda').filter((a) => a.source_app === 'stride');
    const dayOf = (title: string) => String(rows().find((a) => a.title === title)?.start ?? '').slice(0, 10);
    await expect.poll(() => dayOf('Lower Body & Posterior Chain'), { timeout: 15_000 }).toBe('2026-12-07');
    await f.getByRole('button', { name: 'Flip to Tomorrow' }).click();
    await expect(f.locator('#toast')).toContainText('Moved to Tue');
    // The Monday row follows its session to Tuesday instead of staying on Monday's Agenda.
    await expect.poll(() => dayOf('Lower Body & Posterior Chain'), { timeout: 15_000 }).toBe('2026-12-08');
    await expect.poll(() => rows().filter((a) => String(a.start).startsWith('2026-12-07')).map((a) => a.title), { timeout: 15_000 }).not.toContain('Lower Body & Posterior Chain');
    await axe(page);
    await f.getByRole('button', { name: 'Undo' }).first().click();
    await expect.poll(() => dayOf('Lower Body & Posterior Chain'), { timeout: 15_000 }).toBe('2026-12-07');
  });

  test('weather swaps an outdoor run indoors; EatWell weight and protein insights come from core_nutrition_day (ST-11, ST-12)', async ({ page, server }) => {
    const slots = Array.from({ length: 96 }, (_, k) => ({ t: `2026-12-08T${String(Math.floor(k / 4)).padStart(2, '0')}:${String((k % 4) * 15).padStart(2, '0')}-05:00`, temp: 38, pop: 80, type: 'rain', sky: 95, thunder: 0, gust: 8 }));
    seed(server, 'core_forecast', { app_id: 'weather', date: '2026-12-08', place_name: 'Milford', issued_at: '2026-12-08T09:45:00', slots });
    for (let i = 0; i < 14; i++) seed(server, 'core_nutrition_day', { date: daysAgo(TUE, i), intake_kcal: 2300, budget_kcal: 2400, protein_g: 130, carbs_g: 280, logged_meals: 3, weight_kg: 81 + i * 0.05, goal_weight_kg: 78 });
    await openStride(page, TUE);
    const f = stride(page);
    const card = f.locator('section.card', { has: f.getByRole('heading', { name: /Weather/ }) });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Based on: Forecast');
    await expect(card).toContainText('0 days impact on Boston 2028');
    await card.getByRole('button', { name: 'Swap' }).click();
    await expect(f.locator('#toast')).toContainText('Swapped.');
    await expect(f.getByRole('heading', { name: /Peloton Zone 2 ride/ })).toBeVisible();
    await tab(page, 'Trends').click();
    await expect(f.getByRole('heading', { name: 'Weight' })).toBeVisible();
    await expect(f.getByText(/-day trend/)).toBeVisible();
    await expect(f.getByRole('heading', { name: 'Protein and load' })).toBeVisible();
    await axe(page);
  });

  test('secondary Garmin and Peloton CSV import reviews, saves once and dedupes (ST-2)', async ({ page, server }) => {
    await openStride(page);
    const f = stride(page);
    await tab(page, 'Log').click();
    await f.getByRole('tab', { name: 'Endurance' }).click();
    const garmin = 'Activity Type,Date,Title,Distance,Calories,Time,Avg HR,Max HR,Avg Run Cadence\nRunning,2026-12-06 07:30:00,Morning Run,5.00,500,00:45:00,150,170,172\n';
    const peloton = 'Workout Timestamp,Length (minutes),Fitness Discipline,Title,Instructor Name,Total Output,Avg. Watts,Avg. Cadence,Distance (mi),Calories Burned,Avg. Heartrate\n2026-12-05 06:00 (EST),30,Cycling,30 min Power Zone,Matt Wilpers,300,150,85,10.5,300,140\n';
    const files = [
      { name: 'Activities.csv', mimeType: 'text/csv', buffer: Buffer.from(garmin) },
      { name: 'workouts.csv', mimeType: 'text/csv', buffer: Buffer.from(peloton) },
    ];
    const pick = async (expectConsent: boolean): Promise<void> => {
      const chooser = page.waitForEvent('filechooser');
      await f.getByRole('button', { name: 'Import a file' }).click();
      if (expectConsent) await page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true }).click();
      await (await chooser).setFiles(files);
    };
    await pick(true);
    await expect(f.getByRole('heading', { name: /Found 2 sessions, 0 already in Stride, 0 merged/ })).toBeVisible({ timeout: 10_000 });
    await expect(f.locator('#import-title')).toHaveText('Found 2 · 0 already in Stride · 0 merged');
    await axe(page);
    await f.getByRole('button', { name: 'Import 2 new' }).click();
    await expect.poll(() => server.ops.liveRecords('stride_activities').length, { timeout: 15_000 }).toBe(2);
    await expect(f.locator('#toast')).toContainText('Imported 2 new.');
    await pick(false);
    await expect(f.getByRole('heading', { name: /2 already in Stride/ })).toBeVisible({ timeout: 10_000 });
    await expect(f.getByText('Nothing new to import.')).toBeVisible();
    expect(server.ops.liveRecords('stride_activities')).toHaveLength(2);
  });

  test('Today glance and soft agenda, Building baseline ACWR and Open in EatWell (ST-5, T-105)', async ({ page, server }) => {
    await openStride(page, MON);
    const f = stride(page);
    await expect.poll(() => server.ops.liveRecords('core_glances').find((g) => g.app_id === 'stride'), { timeout: 15_000 }).toMatchObject({ key: 'today', title: 'Stride', detail: expect.stringMatching(/^Week \d+ of \d+ · 1 planned$/) });
    await expect.poll(() => server.ops.liveRecords('core_agenda').filter((a) => a.source_app === 'stride').length, { timeout: 15_000 }).toBe(1);
    expect(server.ops.liveRecords('core_agenda').find((a) => a.source_app === 'stride')).toMatchObject({ kind: 'focus', status: 'open', priority: 0, title: 'Lower Body & Posterior Chain' });
    // Neutral: nothing about weight, body composition or pain on the glance.
    expect(JSON.stringify(server.ops.liveRecords('core_glances').filter((g) => g.app_id === 'stride'))).not.toMatch(/weight|body|fat|pain|kg|lb/i);

    await tab(page, 'Trends').click();
    await expect(f.getByText('Building baseline')).toBeVisible();
    const eat = f.getByRole('button', { name: 'Open in EatWell' }).first();
    await expect(eat).toBeVisible();
    const box = await eat.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(48);
    await eat.click();
    const allow = page.getByRole('dialog').getByRole('button', { name: 'Allow', exact: true });
    if (await allow.isVisible({ timeout: 2000 }).catch(() => false)) await allow.click();
    await expect(page.locator('iframe[data-app-id="eatwell"]')).toBeVisible({ timeout: 10_000 });
  });

  for (const theme of ['light', 'dark', 'veridian'] as const) {
    test(`Today, Check-in and Trends meet WCAG 2.1 AA in the ${theme} theme with reduced motion (ST-5)`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: theme === 'light' ? 'light' : 'dark' });
      await openStride(page, MON);
      await paint(page, 'iframe[data-app-id="stride"]', theme);
      await axe(page);
      await tab(page, 'Check-in').click();
      await expect(stride(page).getByRole('heading', { level: 1, name: 'Check-in' })).toBeVisible();
      await axe(page);
      await tab(page, 'Trends').click();
      await expect(stride(page).getByRole('heading', { level: 1, name: 'Trends' })).toBeVisible();
      await axe(page);
      await tab(page, 'Plan').click();
      await axe(page);
    });
  }
});
