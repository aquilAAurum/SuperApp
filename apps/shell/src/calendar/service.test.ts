import { describe, expect, it } from 'vitest';
import { quietLogger } from '../test-helpers.ts';
import type { CalendarPort } from '../native/CapabilityBroker.ts';
import type { AgendaItem } from '../today/agenda.ts';
import { CalendarService } from './service.ts';
import { PREF_CALENDARS, type DeviceEvent } from './device.ts';

function setup(opts: { available?: boolean; grant?: boolean; stored?: string } = {}) {
  let granted = false;
  const asked: string[][] = [];
  const opened: string[] = [];
  const events: DeviceEvent[] = [
    { eventId: '1', title: 'Dentist', begin: new Date(2026, 11, 1, 15, 30).getTime(), end: new Date(2026, 11, 1, 16, 15).getTime(), allDay: false, calendarId: '3' },
    { eventId: '2', title: 'Soccer', begin: new Date(2026, 11, 1, 17).getTime(), end: new Date(2026, 11, 1, 18).getTime(), allDay: false, calendarId: '4' },
    { eventId: '3', title: 'Declined sync', begin: new Date(2026, 11, 1, 11).getTime(), end: new Date(2026, 11, 1, 12).getTime(), allDay: false, calendarId: '3', selfStatus: 2 },
  ];
  const port: CalendarPort = {
    available: opts.available ?? true,
    granted: async () => granted,
    request: async () => (granted = opts.grant ?? true),
    calendars: async () => [{ id: '3', name: 'nick@gmail.com', account: 'nick@gmail.com' }, { id: '4', name: 'Kids', account: 'nick@gmail.com' }],
    events: async (_f, _t, ids) => {
      asked.push(ids);
      return events.filter((e) => ids.includes(e.calendarId));
    },
    attendees: async () => [{ name: 'Ava Torres', email: 'ava@northwind.example', status: 1, organizer: true }, { name: '', email: '', status: 0, organizer: false }],
    open: async (id) => {
      opened.push(id);
      return true;
    },
  };
  const prefs = new Map<string, string>(opts.stored ? [[PREF_CALENDARS, opts.stored]] : []);
  let items: AgendaItem[] = [];
  const { logger, lines } = quietLogger();
  const svc = new CalendarService({ port, getPref: async (k) => prefs.get(k) ?? null, setPref: async (k, v) => void prefs.set(k, v), logger, onItems: (i) => (items = i), now: () => new Date(2026, 11, 1, 10) });
  return { svc, prefs, asked, opened, items: () => items, lines, setGranted: (g: boolean) => (granted = g) };
}

describe('CalendarService (ADR-013 #2)', () => {
  it('starts off, asks permission only when turned on, then shows events from shown calendars', async () => {
    const t = setup();
    await t.svc.init();
    expect(t.svc.state.get()).toBe('off');
    await t.svc.load();
    expect(t.items()).toEqual([]);
    expect(await t.svc.enable()).toBe('on');
    expect(t.items().map((i) => i.title)).toEqual(['Dentist', 'Soccer']); // declined one left out
    expect(JSON.parse(t.prefs.get(PREF_CALENDARS)!)).toEqual({ enabled: true, map: {}, colors: {}, events: {} });
    await t.svc.setChoice('4', 'kid1');
    await t.svc.setChoice('3', 'hidden');
    expect(t.items().map((i) => [i.title, i.category])).toEqual([['Soccer', 'kid1']]);
    expect(t.asked.at(-1)).toEqual(['4']);
  });

  it('colour and single-event choices re-categorise events; attendees are read on demand', async () => {
    const t = setup();
    await t.svc.enable();
    const soccer = t.items().find((i) => i.title === 'Soccer')!;
    await t.svc.setEventChoice('2', 'kid2');
    expect(t.items().find((i) => i.title === 'Soccer')!.category).toBe('kid2');
    await t.svc.setEventChoice('2', null);
    expect(t.items().find((i) => i.title === 'Soccer')!.category).toBe('you');
    expect(await t.svc.attendees(soccer)).toEqual([{ name: 'Ava Torres', email: 'ava@northwind.example', status: 1, organizer: true }]);
  });

  it('logs counts only, never titles', async () => {
    const t = setup();
    await t.svc.enable();
    expect(JSON.stringify(t.lines)).not.toMatch(/Dentist|Soccer|gmail/);
  });

  it('reports denied, unavailable on the web, and revoked permission after a restart', async () => {
    expect(await setup({ grant: false }).svc.enable()).toBe('denied');
    const web = setup({ available: false });
    await web.svc.init();
    expect(web.svc.state.get()).toBe('unavailable');
    const revoked = setup({ stored: JSON.stringify({ enabled: true, map: {} }) });
    revoked.setGranted(false);
    await revoked.svc.init();
    expect(revoked.svc.state.get()).toBe('denied');
  });

  it('P23-U8: the Show/Hide switch hides a calendar and shows it again as its previous category', async () => {
    const t = setup();
    await t.svc.enable();
    await t.svc.setChoice('4', 'kid1');
    await t.svc.setColorChoice('4', -16776961, 'partner');
    expect(await t.svc.setCalendarShown('4', false)).toBe('hidden');
    expect(t.items().map((i) => i.title)).toEqual(['Dentist']);
    expect(t.asked.at(-1)).toEqual(['3']);
    expect(t.svc.settings.get().map['4']).toBe('hidden');
    expect(t.svc.settings.get().previous).toEqual({ '4': 'kid1' });
    expect(t.svc.settings.get().colors['4']).toEqual({ '-16776961': 'partner' }); // colour choices kept
    // A second "hide" must not overwrite the remembered category with `hidden`.
    expect(await t.svc.setCalendarShown('4', false)).toBe('hidden');
    expect(t.svc.settings.get().previous).toEqual({ '4': 'kid1' });
    expect(await t.svc.setCalendarShown('4', true)).toBe('kid1');
    expect(t.items().map((i) => [i.title, i.category])).toEqual([['Dentist', 'you'], ['Soccer', 'kid1']]);
    expect(t.svc.settings.get().previous).toBeUndefined();
    // The stored value survives a restart, and `previous` is validated on load.
    expect(JSON.parse(t.prefs.get(PREF_CALENDARS)!)).toMatchObject({ map: { '4': 'kid1' } });
  });

  it('P23-U8: a calendar with no stored choice comes back as `you`; stored `hidden` stays valid', async () => {
    const t = setup({ stored: JSON.stringify({ enabled: true, map: { '3': 'hidden' }, previous: { '3': 'hidden', '4': 'kid2' } }) });
    await t.svc.enable();
    expect(t.svc.settings.get().previous).toEqual({ '4': 'kid2' }); // `hidden` is never a remembered category
    expect(await t.svc.setCalendarShown('3', true)).toBe('you');
    expect(t.items().map((i) => i.title)).toEqual(['Dentist', 'Soccer']);
  });

  it('turning it off clears the events; a tap opens the event in the calendar app', async () => {
    const t = setup();
    await t.svc.enable();
    expect(await t.svc.open(t.items()[0]!)).toBe(true);
    expect(t.opened).toEqual(['1']);
    await t.svc.disable();
    expect(t.items()).toEqual([]);
    expect(t.svc.state.get()).toBe('off');
  });
});
