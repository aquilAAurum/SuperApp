import { describe, expect, it } from 'vitest';
import { MemoryKv } from '../sync/kv.ts';
import { SyncEngine } from '../sync/engine.ts';
import { quietLogger } from '../test-helpers.ts';
import { TodayService, PREF_TODAY_HEALTH, PREF_DISMISSED } from './service.ts';
import type { HealthPort } from '../bridge/device-handlers.ts';
import type { AgendaItem } from './agenda.ts';

function setup(opts: { native?: boolean; granted?: string[]; snaps?: string[] } = {}) {
  const engine = new SyncEngine({
    kv: new MemoryKv(),
    logger: quietLogger().logger,
    deviceId: () => null,
    emit: () => undefined,
    server: { sendOp: async () => ({ kind: 'offline' }), listSince: async () => [], getRecord: async () => null },
  });
  const prefs = new Map<string, string>();
  const reads: string[][] = [];
  const health: HealthPort = {
    status: async () => ({ available: true, granted: opts.granted ?? ['READ_STEPS', 'READ_ACTIVE_CALORIES_BURNED'] }),
    requestPermissions: async () => [],
    aggregate: async (metrics) => {
      reads.push([...metrics]);
      return [{ start: 's', end: 'e', values: { steps: 6543, activeCalories: 321 } }];
    },
    insert: async () => 0,
    delete: async () => 0,
  };
  const today = new TodayService({
    sync: engine,
    health,
    isNative: () => opts.native ?? true,
    getPref: async (k) => prefs.get(k) ?? null,
    setPref: async (k, v) => void prefs.set(k, v),
    logger: quietLogger().logger,
    now: () => new Date(2026, 10, 28, 10, 2),
    saveSnapshot: async (json) => void opts.snaps?.push(json),
  });
  return { engine, today, prefs, reads };
}

describe('TodayService', () => {
  it('quick-adds timed and all-day items as the shell, visible after reload', async () => {
    const { today } = setup();
    await today.quickAdd({ title: ' Dentist ', kind: 'event', day: '2026-11-30', timeMin: 9 * 60 + 30, durationMin: 45 });
    await today.quickAdd({ title: 'Pay rent', kind: 'task', day: '2026-11-28', timeMin: null, durationMin: 0 });
    await today.reload();
    const items = today.items.get();
    expect(items.find((i) => i.title === 'Dentist')).toMatchObject({ kind: 'event', start: '2026-11-30T09:30', end: '2026-11-30T10:15', all_day: false, source_app: 'shell', status: 'open' });
    expect(items.find((i) => i.title === 'Pay rent')).toMatchObject({ start: '2026-11-28', all_day: true, end: '', category: 'you', commitment: 'hard' });
    await today.quickAdd({ title: 'Soccer practice', kind: 'event', day: '2026-11-30', timeMin: 16 * 60 + 30, durationMin: 90, category: 'kid1' });
    await today.quickAdd({ title: 'Town fair', kind: 'event', day: '2026-11-30', timeMin: 10 * 60, durationMin: 120, category: 'family', commitment: 'fyi' });
    await today.reload();
    expect(today.items.get().find((i) => i.title === 'Soccer practice')).toMatchObject({ category: 'kid1', commitment: 'hard' });
    expect(today.items.get().find((i) => i.title === 'Town fair')).toMatchObject({ category: 'family', commitment: 'fyi' });
    await expect(today.quickAdd({ title: '  ', kind: 'task', day: '2026-11-28', timeMin: null, durationMin: 0 })).rejects.toThrow('title');
  });

  it('adds a drive/prep buffer before a timed item, and links a contact (R2 S2)', async () => {
    const { today } = setup();
    await today.quickAdd({ title: 'Dentist', kind: 'event', day: '2026-11-29', timeMin: 15 * 60 + 30, durationMin: 45, category: 'partner', buffer: { minutes: 15, label: 'Drive' } });
    await today.quickAdd({ title: 'Call Ava Torres', kind: 'task', day: '2026-11-28', timeMin: null, durationMin: 0, person: 'abcdefghij12345', deepLink: 'superapp://contacts/person/abcdefghij12345' });
    await today.reload();
    const items = today.items.get();
    expect(items.find((i) => i.title === 'Drive: Dentist')).toMatchObject({ kind: 'event', start: '2026-11-29T15:15', end: '2026-11-29T15:30', category: 'partner', source_app: 'shell' });
    expect(items.find((i) => i.title === 'Call Ava Torres')).toMatchObject({ person: 'abcdefghij12345', deep_link: 'superapp://contacts/person/abcdefghij12345' });
  });

  it('accepting a suggestion adds it and stops suggesting it; dismissals last only for the day (ADR-012 #5)', async () => {
    const { today, prefs } = setup();
    await today.acceptSuggestion({ key: 'lunch', title: 'Lunch', kind: 'event', startMin: 720, endMin: 750 });
    await today.dismissSuggestion('reach:person000000001');
    await today.reload();
    expect(today.items.get().find((i) => i.title === 'Lunch')).toMatchObject({ start: '2026-11-28T12:00', end: '2026-11-28T12:30', source_app: 'shell' });
    expect([...today.dismissed.get()]).toEqual(['lunch', 'reach:person000000001', 'reach:*']);
    expect(JSON.parse(prefs.get(PREF_DISMISSED)!)).toEqual({ day: '2026-11-28', keys: ['lunch', 'reach:person000000001', 'reach:*'] });
    await today.undismissSuggestion(['reach:person000000001', 'reach:*']);
    expect([...today.dismissed.get()]).toEqual(['lunch']);
    expect(JSON.parse(prefs.get(PREF_DISMISSED)!)).toEqual({ day: '2026-11-28', keys: ['lunch'] });
    prefs.set(PREF_DISMISSED, JSON.stringify({ day: '2026-11-27', keys: ['lunch'] }));
    await today.loadDismissed();
    expect(today.dismissed.get().size).toBe(0);
  });

  it('saves a snapshot after live reloads (only when it changes) and paints from one until live data arrives (R3 S2)', async () => {
    const snaps: string[] = [];
    const { today } = setup({ snaps });
    today.paint({ items: [{ id: 'snap00000000001', kind: 'event', title: 'From snapshot', start: '2026-11-28T09:00', source_app: 'shell' }], glances: [] });
    expect(today.items.get().map((i) => i.title)).toEqual(['From snapshot']);
    await today.quickAdd({ title: 'Live item', kind: 'event', day: '2026-11-28', timeMin: 600, durationMin: 30 });
    await today.reload();
    expect(today.items.get().map((i) => i.title)).toEqual(['Live item']);
    expect(snaps).toHaveLength(1);
    expect(JSON.parse(snaps[0]!)).toMatchObject({ v: 1, day: '2026-11-28', items: [expect.objectContaining({ title: 'Live item' })] });
    await today.reload();
    expect(snaps).toHaveLength(1); // unchanged, not rewritten
    today.paint({ items: [], glances: [] }); // too late: live data wins
    expect(today.items.get().map((i) => i.title)).toEqual(['Live item']);
    today.setDeviceItems([{ id: 'cal-1-1', kind: 'event', title: 'Phone calendar', start: '2026-11-28T11:00', source_app: 'calendar' }]);
    await today.quickAdd({ title: 'Second', kind: 'task', day: '2026-11-28', timeMin: null, durationMin: 0 });
    await today.reload();
    expect(snaps.at(-1)).not.toContain('Phone calendar'); // calendar events never reach the snapshot (T-54)
  });

  it('P23-U3: schedules a reach-out reminder linked to the person, once per tap, and Undo deletes it', async () => {
    const { today } = setup();
    const id = await today.scheduleReachOut('abcdefghij12345', 'Ava Torres', '2026-11-29', 'reachout000001');
    expect(id).toBe('reachout000001');
    await expect(today.scheduleReachOut('abcdefghij12345', 'Ava Torres', '2026-11-29', 'reachout000001')).rejects.toThrow(/already exists/); // a retried tap
    await today.reload();
    expect(today.items.get().filter((i) => i.title === 'Reach out to Ava Torres')).toEqual([
      expect.objectContaining({ kind: 'reminder', start: '2026-11-29', all_day: true, status: 'open', source_app: 'shell', person: 'abcdefghij12345' }),
    ]);
    await today.cancelReachOut(id);
    await today.reload();
    expect(today.items.get()).toHaveLength(0);
  });

  it('CA-22: accepting a scheduled free-slot suggestion books the timed call on its day and removes the all-day reminder', async () => {
    const { today } = setup();
    const rid = await today.scheduleReachOut('abcdefghij12345', 'Ava Torres', '2026-11-29', 'reachout000002');
    await today.reload();
    expect(today.items.get().find((i) => i.id === rid)).toMatchObject({ deep_link: 'superapp://contacts/person/abcdefghij12345' });
    await today.acceptSuggestion({
      key: `sched:2026-11-29:${rid}`,
      title: 'Call Ava T.',
      kind: 'task',
      startMin: 9 * 60,
      endMin: 9 * 60 + 15,
      day: '2026-11-29',
      reminderId: rid,
      person: 'abcdefghij12345',
      deepLink: 'superapp://contacts/person/abcdefghij12345',
    });
    await today.reload();
    const items = today.items.get();
    expect(items.find((i) => i.id === rid)).toBeUndefined();
    expect(items.filter((i) => i.title === 'Call Ava T.')).toEqual([expect.objectContaining({ start: '2026-11-29T09:00', end: '2026-11-29T09:15', all_day: false })]);
  });

  it('P23-W2/W7: forecast stays empty until Today has loaded it; a failed read is simply no forecast', async () => {
    const { today, engine } = setup();
    today.paint({ items: [{ id: 'snap00000000001', kind: 'event', title: 'From snapshot', start: '2026-11-28T09:00', source_app: 'shell' }], glances: [] });
    expect(today.forecast.get()).toEqual([]); // the snapshot paint never waits for or needs the forecast
    await engine.data.create('weather', 'core_forecast', { app_id: 'weather', date: '2026-11-28', issued_at: '2026-11-28T09:00:00-05:00', slots: [{ t: '2026-11-28T10:00-05:00', temp: 40, pop: 10, type: 'none' }] });
    await today.reload();
    expect(today.forecast.get()).toEqual([]); // reload() (the paint path) does not match the forecast
    await today.loadForecast();
    expect(today.forecast.get()).toHaveLength(1);
    expect(today.forecast.get()[0]!.slots[0]).toMatchObject({ temp: 40 });
  });

  it('P23-W6: phone-calendar titles never reach the outbox, the snapshot or the logs while the forecast is matched (T-54, T-59)', async () => {
    const snaps: string[] = [];
    const { today, engine } = setup({ snaps });
    today.setDeviceItems([{ id: 'cal-1-1', kind: 'event', title: 'Therapy with Dr Rivera', start: '2026-11-28T15:00', end: '2026-11-28T16:00', source_app: 'calendar', notes: '1:1:2:' }]);
    await engine.data.create('weather', 'core_forecast', { app_id: 'weather', date: '2026-11-28', issued_at: '2026-11-28T09:00:00-05:00', slots: [{ t: '2026-11-28T15:00-05:00', temp: 40, pop: 80, type: 'rain', out: 'likely' }] });
    await today.reload();
    await today.loadForecast();
    const { forecastFor } = await import('./forecast.ts');
    const f = forecastFor(today.items.get().find((i) => i.source_app === 'calendar')!, today.forecast.get(), today.items.get(), new Date(2026, 10, 28, 10, 2));
    expect(f?.text).toMatch(/^Rain/);
    const outbox = JSON.stringify(await engine.store.outbox());
    expect(outbox).not.toMatch(/Therapy|Rivera/);
    expect(snaps.join()).not.toMatch(/Therapy|Rivera/);
  });

  it('protects a focus window as a focus block today', async () => {
    const { today } = setup();
    await today.startFocus(605, 750);
    await today.reload();
    expect(today.items.get()[0]).toMatchObject({ kind: 'focus', title: 'Focus', start: '2026-11-28T10:05', end: '2026-11-28T12:30' });
  });

  it('completes and removes only its own items', async () => {
    const { today, engine } = setup();
    await today.quickAdd({ title: 'Mine', kind: 'task', day: '2026-11-28', timeMin: null, durationMin: 0 });
    await engine.data.create('contacts', 'core_agenda', { kind: 'task', title: 'Reach out to Ada', start: '2026-11-28', source_app: 'contacts', status: 'open' });
    await today.reload();
    const mine = today.items.get().find((i) => i.title === 'Mine') as AgendaItem;
    const theirs = today.items.get().find((i) => i.title === 'Reach out to Ada') as AgendaItem;
    await today.toggleDone(mine);
    await today.toggleDone(theirs);
    await today.remove(theirs);
    await today.reload();
    expect(today.items.get().find((i) => i.id === mine.id)?.status).toBe('done');
    expect(today.items.get().find((i) => i.id === theirs.id)).toMatchObject({ status: 'open' });
  });

  it('reads health only after opt-in, only granted metrics, and never stores it', async () => {
    const { today, prefs, reads, engine } = setup({ granted: ['READ_STEPS'] });
    await today.loadHealth();
    expect(today.health.get()).toBeNull();
    expect(reads).toEqual([]);
    await today.setHealthEnabled(true);
    expect(prefs.get(PREF_TODAY_HEALTH)).toBe('1');
    expect(reads).toEqual([['steps']]);
    expect(today.health.get()).toEqual({ steps: 6543, activeCalories: 321 });
    expect((await engine.store.kv.list('mirror')).length).toBe(0);
    await today.setHealthEnabled(false);
    expect(today.health.get()).toBeNull();
  });

  it('never reads health on the web build', async () => {
    const { today, reads } = setup({ native: false });
    await today.setHealthEnabled(true);
    expect(reads).toEqual([]);
    expect(today.health.get()).toBeNull();
  });
});
