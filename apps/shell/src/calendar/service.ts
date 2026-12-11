/**
 * Phone calendars (ADR-013 #2, Refresh R3 S1). Owns the on/off setting and the per-calendar
 * category map (a local preference), and reads events from the CalendarPort around the day being
 * viewed. Events are handed to Today as read-only items and kept in memory only: never written to
 * the encrypted mirror, never synced, never logged (counts only).
 */
import type { Logger } from '../core/logger.ts';
import type { CalendarPort } from '../native/CapabilityBroker.ts';
import { ymd, type AgendaCategory, type AgendaItem } from '../today/agenda.ts';
import { writable, type Writable } from '../ui/store.ts';
import { DEFAULT_CALENDAR_SETTINGS, MAX_EVENT_CHOICES, PREF_CALENDARS, eventRef, rangeAround, shownCalendars, toAgendaItems, validSettings, type Attendee, type CalendarChoice, type CalendarSettings, type DeviceCalendar } from './device.ts';

export type CalendarState = 'unavailable' | 'off' | 'on' | 'denied';

export interface CalendarDeps {
  port: CalendarPort;
  getPref: (k: string) => Promise<string | null>;
  setPref: (k: string, v: string) => Promise<void>;
  logger: Logger;
  onItems: (items: AgendaItem[]) => void;
  now?: () => Date;
}

export class CalendarService {
  readonly state: Writable<CalendarState> = writable('off');
  readonly settings: Writable<CalendarSettings> = writable(DEFAULT_CALENDAR_SETTINGS);
  readonly calendars: Writable<DeviceCalendar[]> = writable([]);
  /** Event colours seen per calendar in the loaded range (for Settings → Calendars → by colour). */
  readonly colorsSeen: Writable<Record<string, number[]>> = writable({});
  private lastDay: string | null = null;
  private inited: Promise<void> | null = null;

  constructor(private readonly deps: CalendarDeps) {}

  private today = () => ymd((this.deps.now ?? (() => new Date()))());

  init(): Promise<void> {
    this.inited ??= (async () => {
      if (!this.deps.port.available) return this.state.set('unavailable');
      try {
        this.settings.set(validSettings(JSON.parse((await this.deps.getPref(PREF_CALENDARS)) ?? 'null')));
      } catch {
        this.settings.set(DEFAULT_CALENDAR_SETTINGS);
      }
      if (!this.settings.get().enabled) return this.state.set('off');
      // Turned on earlier but the permission was since revoked in Android settings.
      this.state.set((await this.deps.port.granted()) ? 'on' : 'denied');
      if (this.state.get() === 'on') this.calendars.set(await this.deps.port.calendars());
    })();
    return this.inited;
  }

  private async save(s: CalendarSettings): Promise<void> {
    this.settings.set(s);
    await this.deps.setPref(PREF_CALENDARS, JSON.stringify(s));
  }

  /** Settings → Calendars → Show phone calendars. Asks READ_CALENDAR here, never at start. */
  async enable(): Promise<CalendarState> {
    await this.init();
    if (!this.deps.port.available) return 'unavailable';
    if (!(await this.deps.port.request())) {
      this.state.set('denied');
      this.deps.logger.info('calendar.denied', {});
      return 'denied';
    }
    await this.save({ ...this.settings.get(), enabled: true });
    this.calendars.set(await this.deps.port.calendars());
    this.state.set('on');
    this.deps.logger.info('calendar.enabled', { calendars: this.calendars.get().length });
    await this.load(this.lastDay ?? this.today());
    return 'on';
  }

  async disable(): Promise<void> {
    await this.save({ ...this.settings.get(), enabled: false });
    this.state.set('off');
    this.deps.onItems([]);
    this.deps.logger.info('calendar.disabled', {});
  }

  async setChoice(calendarId: string, choice: CalendarChoice): Promise<void> {
    const s = this.settings.get();
    await this.save({ ...s, map: { ...s.map, [calendarId]: choice } });
    await this.load(this.lastDay ?? this.today());
  }

  /**
   * The Show/Hide switch (D03 §C.6). Hiding stores `hidden` and remembers the prior category (the
   * per-colour choices are left in place); showing restores it (`you` if none). Returns the category
   * now in force, or `hidden`. Calling it when nothing changes is a no-op.
   */
  async setCalendarShown(calendarId: string, shown: boolean): Promise<CalendarChoice> {
    const s = this.settings.get();
    const cur = s.map[calendarId] ?? 'you';
    if (shown === (cur !== 'hidden')) return cur;
    const previous = { ...(s.previous ?? {}) };
    const map = { ...s.map };
    if (shown) {
      map[calendarId] = previous[calendarId] ?? 'you';
      delete previous[calendarId];
    } else {
      previous[calendarId] = cur as AgendaCategory;
      map[calendarId] = 'hidden';
    }
    const next: CalendarSettings = { ...s, map };
    if (Object.keys(previous).length) next.previous = previous;
    else delete next.previous;
    await this.save(next);
    await this.load(this.lastDay ?? this.today());
    return map[calendarId]!;
  }

  /** Reads events around `day` (two weeks back, four ahead) and hands them to Today. */
  async load(day: string = this.today()): Promise<void> {
    await this.init();
    this.lastDay = day;
    if (this.state.get() !== 'on') return this.deps.onItems([]);
    const shown = shownCalendars(this.calendars.get(), this.settings.get());
    try {
      const r = rangeAround(day);
      const events = await this.deps.port.events(r.from, r.to, shown.map((c) => c.id));
      const seen: Record<string, Set<number>> = {};
      for (const e of events) if (typeof e.color === 'number') (seen[e.calendarId] ??= new Set()).add(e.color);
      this.colorsSeen.set(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [...v].slice(0, 12)])));
      const items = toAgendaItems(events, this.settings.get());
      this.deps.onItems(items);
      this.deps.logger.info('calendar.loaded', { calendars: shown.length, events: items.length });
    } catch (err) {
      this.deps.logger.warn('calendar.load_failed', { error: (err as Error).message.slice(0, 120) });
      if (!(await this.deps.port.granted().catch(() => false))) this.state.set('denied');
    }
  }

  /** Category for one event colour in one calendar (`null` = same as the calendar). */
  async setColorChoice(calendarId: string, color: number, choice: CalendarChoice | null): Promise<void> {
    const s = this.settings.get();
    const forCal = { ...(s.colors[calendarId] ?? {}) };
    if (choice) forCal[String(color)] = choice;
    else delete forCal[String(color)];
    await this.save({ ...s, colors: { ...s.colors, [calendarId]: forCal } });
    await this.load(this.lastDay ?? this.today());
  }

  /** Category for one event (`null` = back to its colour / calendar rule). */
  async setEventChoice(eventId: string, choice: CalendarChoice | null): Promise<void> {
    const s = this.settings.get();
    const events = { ...s.events };
    delete events[eventId];
    if (choice) events[eventId] = choice;
    const kept = Object.entries(events).slice(-MAX_EVENT_CHOICES);
    await this.save({ ...s, events: Object.fromEntries(kept) });
    await this.load(this.lastDay ?? this.today());
  }

  /** Extra categories / contacts for one event (CA-9/CA-10); `null` clears them. Local to this phone. */
  async setEventExtras(eventId: string, extras: { categories: AgendaCategory[]; people: string[] } | null): Promise<void> {
    const s = this.settings.get();
    const all = { ...(s.extras ?? {}) };
    delete all[eventId];
    if (extras && (extras.categories.length || extras.people.length)) all[eventId] = extras;
    const kept = Object.fromEntries(Object.entries(all).slice(-MAX_EVENT_CHOICES));
    const next: CalendarSettings = { ...s };
    if (Object.keys(kept).length) next.extras = kept;
    else delete next.extras;
    await this.save(next);
    await this.load(this.lastDay ?? this.today());
  }

  /** Who is invited (read when the event sheet opens; never stored or logged). */
  async attendees(item: AgendaItem): Promise<Attendee[]> {
    const ref = eventRef(item);
    if (!ref) return [];
    try {
      return (await this.deps.port.attendees(ref.eventId)).filter((a) => a.name || a.email);
    } catch {
      return [];
    }
  }

  /** A tap on a calendar item opens it in the phone's calendar app. */
  async open(item: AgendaItem): Promise<boolean> {
    const ref = eventRef(item);
    return ref ? this.deps.port.open(ref.eventId, ref.begin) : false;
  }
}
