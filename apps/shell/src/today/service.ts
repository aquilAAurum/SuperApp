/**
 * Today home data (SA-2026-009, ADR-011). Reads core_agenda and core_glances from the local mirror
 * (so the screen works offline), refreshes them from the server, and writes the shell's own items
 * (quick add, focus blocks) with source_app "shell". Health on Today is opt-in and read on demand:
 * aggregates only, never stored or logged (ADR-010 §8).
 */
import { HEALTH_READ_PERMISSION } from '@superapp/contracts';
import type { HealthPort } from '../bridge/device-handlers.ts';
import type { Logger } from '../core/logger.ts';
import { newRecordId } from '../core/ids.ts';
import type { SyncEngine } from '../sync/engine.ts';
import { writable, type Writable } from '../ui/store.ts';
import { snapshotOf, type Snapshot } from './snapshot.ts';
import { toForecastDays, type ForecastDay } from './forecast.ts';
import { DEFAULT_WX_PREFS, PREF_WX_AGENDA, parseWxPrefs, toWxAlerts, type WxAgendaPrefs, type WxAlert } from './weather-events.ts';
import { fmtClock24, isOpen, ymd, type AgendaCategory, type AgendaItem, type AgendaKind, type Commitment, type Glance } from './agenda.ts';

export const PREF_TODAY_HEALTH = 'today.health';

export interface HealthToday {
  steps: number | null;
  activeCalories: number | null;
}

export interface QuickAddInput {
  title: string;
  kind: Exclude<AgendaKind, 'date'>;
  day: string;
  /** Minutes after midnight, or null for all-day / untimed. */
  timeMin: number | null;
  durationMin: number;
  notes?: string;
  /** ADR-013 #1; defaults to `you` / `hard`. */
  category?: AgendaCategory;
  commitment?: Commitment;
  /** A contact this item is about (quick-add "call Ava", a suggested call); links to their card. */
  person?: string;
  deepLink?: string;
  /** "+15m drive": a block of this length ending when the item starts (timed items only). */
  buffer?: { minutes: number; label: string };
}

/** Suggestions dismissed today (ADR-012 #5): a local preference, reset each day, never synced. */
export const PREF_DISMISSED = 'today.suggest.dismissed';

export interface TodayDeps {
  sync: SyncEngine;
  health: HealthPort;
  isNative: () => boolean;
  getPref: (k: string) => Promise<string | null>;
  setPref: (k: string, v: string) => Promise<void>;
  logger: Logger;
  now?: () => Date;
  /** R3 S2: where the Today snapshot is kept (Keystore-backed secure storage). */
  saveSnapshot?: (json: string) => Promise<void>;
}

const iso = (day: string, min: number) => `${day}T${fmtClock24(min)}`;

export class TodayService {
  /** Synced core_agenda items plus read-only phone calendar events (ADR-013 #2), merged. */
  readonly items: Writable<AgendaItem[]> = writable([]);
  private synced: AgendaItem[] = [];
  private device: AgendaItem[] = [];
  readonly glances: Writable<Glance[]> = writable([]);
  readonly forecast: Writable<ForecastDay[]> = writable([]);
  /** CA-18/19: read-only mirror of `weather_alerts` (NWS alerts and aurora statements); never written here. */
  readonly wxAlerts: Writable<WxAlert[]> = writable([]);
  /** CA-20: which weather categories the agenda shows (phone-local, never synced). */
  readonly wxPrefs: Writable<WxAgendaPrefs> = writable({ ...DEFAULT_WX_PREFS });
  readonly health: Writable<HealthToday | null> = writable(null);
  readonly healthEnabled: Writable<boolean> = writable(false);
  readonly now: Writable<Date>;
  readonly dismissed: Writable<Set<string>> = writable(new Set());
  private offs: (() => void)[] = [];
  private readonly clock: () => Date;

  constructor(private readonly deps: TodayDeps) {
    this.clock = deps.now ?? (() => new Date());
    this.now = writable(this.clock());
  }

  /** Called when the Today screen mounts; returns a stop function. */
  start(): () => void {
    this.offs.push(this.deps.sync.watch('core_agenda', () => void this.reload()));
    this.offs.push(this.deps.sync.watch('core_glances', () => void this.reload()));
    // S2 (P23-W2): core_forecast is a read-only mirror; it loads only after Today has painted (P23-W7).
    this.offs.push(this.deps.sync.watch('core_forecast', () => void this.loadForecast()));
    this.offs.push(this.deps.sync.watch('weather_alerts', () => void this.loadWxAlerts()));
    void this.deps.sync.refresh('weather_alerts');
    void this.loadWxAlerts();
    void this.loadWxPrefs();
    const tick = setInterval(() => this.now.set(this.clock()), 30_000);
    this.offs.push(() => clearInterval(tick));
    void this.reload().then(() => this.loadForecast());
    void this.deps.sync.refresh('core_agenda');
    void this.deps.sync.refresh('core_glances');
    void this.deps.sync.refresh('core_forecast');
    void this.loadHealth();
    void this.loadDismissed();
    return () => {
      for (const off of this.offs.splice(0)) off();
    };
  }

  async reload(): Promise<void> {
    const [a, g] = await Promise.all([
      this.deps.sync.data.list('core_agenda', { perPage: 5000 }),
      this.deps.sync.data.list('core_glances', { filter: `date = '${ymd(this.clock())}'`, perPage: 100 }),
    ]);
    this.synced = a.items as unknown as AgendaItem[];
    this.live = true;
    this.items.set([...this.synced, ...this.device]);
    this.glances.set(g.items as unknown as Glance[]);
    this.now.set(this.clock());
    this.saveSnapshot();
  }

  /**
   * The mini PC's forecast for today and tomorrow, read from the local mirror (WX-14, T-60). Never
   * written by the shell; matching it to calendar events happens in the Today view (forecast.ts) and
   * its result is never stored, synced or logged (T-54, T-59).
   */
  async loadForecast(): Promise<void> {
    try {
      const f = await this.deps.sync.data.list('core_forecast', { perPage: 10 });
      this.forecast.set(toForecastDays(f.items as unknown as Record<string, unknown>[]));
    } catch {
      this.forecast.set([]); // no forecast is never an error row (D03 §C.10)
    }
  }

  /** Active severe-weather alerts and aurora statements from the local mirror; none is never an error row. */
  async loadWxAlerts(): Promise<void> {
    try {
      const a = await this.deps.sync.data.list('weather_alerts', { perPage: 100 });
      this.wxAlerts.set(toWxAlerts(a.items as unknown as Record<string, unknown>[]));
    } catch {
      this.wxAlerts.set([]);
    }
  }

  async loadWxPrefs(): Promise<void> {
    this.wxPrefs.set(parseWxPrefs(await this.deps.getPref(PREF_WX_AGENDA).catch(() => null)));
  }

  /** Persists one category toggle; on a save failure the toggle reverts and the error is thrown to the caller. */
  async setWxPref(key: keyof WxAgendaPrefs, on: boolean): Promise<void> {
    const before = this.wxPrefs.get();
    const next = { ...before, [key]: on };
    this.wxPrefs.set(next);
    try {
      await this.deps.setPref(PREF_WX_AGENDA, JSON.stringify(next));
    } catch (err) {
      this.wxPrefs.set(before);
      throw err;
    }
  }

  /** True once live data has replaced the snapshot. */
  private live = false;
  private lastSnapshot = '';

  /** R3 S2: paint Today from the snapshot at cold start; ignored once live data has arrived. */
  paint(s: Snapshot): void {
    if (this.live) return;
    this.synced = s.items;
    this.items.set([...this.synced, ...this.device]);
    this.glances.set(s.glances);
    this.now.set(this.clock());
  }

  private saveSnapshot(): void {
    if (!this.deps.saveSnapshot) return;
    const json = snapshotOf(this.synced, this.glances.get(), this.clock());
    if (json === this.lastSnapshot) return;
    this.lastSnapshot = json;
    void this.deps.saveSnapshot(json).catch(() => undefined);
  }

  /** Phone calendar events (in memory only; never written to the mirror or synced). */
  setDeviceItems(items: AgendaItem[]): void {
    this.device = items;
    this.items.set([...this.synced, ...this.device]);
  }

  async quickAdd(input: QuickAddInput): Promise<void> {
    const title = input.title.trim().slice(0, 200);
    if (!title) throw new Error('Give it a title.');
    const timed = input.timeMin !== null;
    const end = timed && input.durationMin > 0 && input.kind !== 'reminder' ? iso(input.day, Math.min(input.timeMin! + input.durationMin, 23 * 60 + 59)) : '';
    await this.deps.sync.data.create('shell', 'core_agenda', {
      kind: input.kind,
      title,
      start: timed ? iso(input.day, input.timeMin!) : input.day,
      end,
      all_day: !timed,
      status: 'open',
      priority: 0,
      source_app: 'shell',
      notes: (input.notes ?? '').slice(0, 2000),
      category: input.category ?? 'you',
      commitment: input.commitment ?? 'hard',
      ...(input.person ? { person: input.person } : {}),
      ...(input.deepLink ? { deep_link: input.deepLink } : {}),
    });
    const b = input.buffer;
    if (timed && b && b.minutes > 0) {
      const from = Math.max(0, input.timeMin! - b.minutes);
      await this.deps.sync.data.create('shell', 'core_agenda', {
        kind: 'event',
        title: `${b.label}: ${title}`.slice(0, 200),
        start: iso(input.day, from),
        end: iso(input.day, input.timeMin!),
        all_day: false,
        status: 'open',
        priority: 0,
        source_app: 'shell',
        category: input.category ?? 'you',
        commitment: input.commitment ?? 'hard',
      });
    }
    this.deps.logger.info('today.item_added', { kind: input.kind, timed, category: input.category ?? 'you', buffer: !!b, person: !!input.person });
  }

  /**
   * P2-3 S2b #3 (D03 §C.3): "Remind me to reach out" from the contact sheet. One all-day `reminder`
   * for the chosen day, linked to the person. `recordId` is made once per tap by the caller, so a
   * retry of the same tap is recognised (CONFLICT) instead of adding a second reminder. Returns the id
   * so the toast's Undo can delete exactly this item.
   */
  async scheduleReachOut(personId: string, name: string, day: string, recordId: string = newRecordId()): Promise<string> {
    const title = `Reach out to ${name.trim()}`.slice(0, 200);
    const { record } = await this.deps.sync.data.create(
      'shell',
      'core_agenda',
      { kind: 'reminder', title, start: day, end: '', all_day: true, status: 'open', priority: 0, source_app: 'shell', person: personId, deep_link: `superapp://contacts/person/${personId}` },
      recordId,
    );
    this.deps.logger.info('today.reachout_scheduled', { days: Math.round((Date.parse(day) - Date.parse(ymd(this.clock()))) / 86_400_000) });
    return String(record.id);
  }

  /** Undo of {@link scheduleReachOut}: deletes the reminder the shell just made. */
  async cancelReachOut(recordId: string): Promise<void> {
    await this.deps.sync.data.delete('shell', 'core_agenda', recordId);
  }

  /** Suggestions the owner dismissed (or accepted) today. */
  async loadDismissed(): Promise<void> {
    try {
      const raw = JSON.parse((await this.deps.getPref(PREF_DISMISSED)) ?? 'null') as { day?: string; keys?: string[] } | null;
      this.dismissed.set(new Set(raw && raw.day === ymd(this.clock()) && Array.isArray(raw.keys) ? raw.keys : []));
    } catch {
      this.dismissed.set(new Set());
    }
  }

  async dismissSuggestion(key: string): Promise<void> {
    const keys = new Set(this.dismissed.get());
    keys.add(key);
    if (key.startsWith('reach:')) keys.add('reach:*'); // one reach-out suggestion per day, no whac-a-mole
    this.dismissed.set(keys);
    await this.deps.setPref(PREF_DISMISSED, JSON.stringify({ day: ymd(this.clock()), keys: [...keys] }));
    this.deps.logger.info('today.suggestion_dismissed', { kind: key.split(':')[0] });
  }

  /** Undo of {@link dismissSuggestion}: restores exactly the given keys. */
  async undismissSuggestion(keysToRemove: readonly string[]): Promise<void> {
    const keys = new Set(this.dismissed.get());
    for (const k of keysToRemove) keys.delete(k);
    this.dismissed.set(keys);
    await this.deps.setPref(PREF_DISMISSED, JSON.stringify({ day: ymd(this.clock()), keys: [...keys] }));
  }

  /** Accept a suggested block: it becomes an ordinary shell item, and stops being suggested. */
  async acceptSuggestion(s: { key: string; title: string; kind: 'event' | 'task'; startMin: number; endMin: number; person?: string; deepLink?: string; day?: string; reminderId?: string }): Promise<void> {
    await this.quickAdd({ title: s.title, kind: s.kind, day: s.day ?? ymd(this.clock()), timeMin: s.startMin, durationMin: s.endMin - s.startMin, ...(s.person ? { person: s.person } : {}), ...(s.deepLink ? { deepLink: s.deepLink } : {}) });
    if (s.reminderId) await this.cancelReachOut(s.reminderId).catch(() => undefined);
    await this.dismissSuggestion(s.key);
    this.deps.logger.info('today.suggestion_accepted', { kind: s.key.split(':')[0] });
  }

  /** Protect a focus window: a "Focus" block from its start to its end, today. */
  async startFocus(startMin: number, endMin: number, title = 'Focus'): Promise<void> {
    const day = ymd(this.clock());
    await this.deps.sync.data.create('shell', 'core_agenda', {
      kind: 'focus',
      title,
      start: iso(day, startMin),
      end: iso(day, endMin),
      all_day: false,
      status: 'open',
      priority: 0,
      source_app: 'shell',
    });
    this.deps.logger.info('today.focus_started', { minutes: endMin - startMin });
  }

  /** The shell only completes its own items; other apps' items open their app instead. */
  async toggleDone(item: AgendaItem): Promise<void> {
    if (item.source_app !== 'shell') return;
    await this.deps.sync.data.update('shell', 'core_agenda', item.id, { status: isOpen(item) ? 'done' : 'open' });
  }

  async remove(item: AgendaItem): Promise<void> {
    if (item.source_app !== 'shell') return;
    await this.deps.sync.data.delete('shell', 'core_agenda', item.id);
  }

  async setHealthEnabled(on: boolean): Promise<void> {
    await this.deps.setPref(PREF_TODAY_HEALTH, on ? '1' : '0');
    this.healthEnabled.set(on);
    if (on) await this.loadHealth();
    else this.health.set(null);
  }

  /** Steps and active calories since midnight, when the owner opted in and Health Connect granted them. */
  async loadHealth(): Promise<void> {
    const on = (await this.deps.getPref(PREF_TODAY_HEALTH)) === '1';
    this.healthEnabled.set(on);
    if (!on || !this.deps.isNative()) return this.health.set(null);
    try {
      const status = await this.deps.health.status();
      if (!status.available) return this.health.set(null);
      const granted = new Set(status.granted);
      const metrics = (['steps', 'activeCalories'] as const).filter((m) => granted.has(HEALTH_READ_PERMISSION[m]));
      if (metrics.length === 0) return this.health.set({ steps: null, activeCalories: null });
      const now = this.clock();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const [bucket] = await this.deps.health.aggregate([...metrics], midnight.toISOString(), now.toISOString(), 'none');
      this.health.set({ steps: bucket?.values.steps ?? null, activeCalories: bucket?.values.activeCalories ?? null });
      this.deps.logger.info('today.health_read', { metrics: metrics.length });
    } catch (err) {
      this.deps.logger.warn('today.health_failed', { error: (err as Error).message });
      this.health.set(null);
    }
  }
}
