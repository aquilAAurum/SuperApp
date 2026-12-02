import { describe, expect, it } from 'vitest';
import { choiceFor, eventRef, hexColor, rangeAround, shownCalendars, toAgendaItems, validSettings, type CalendarChoice, type CalendarSettings, type DeviceEvent } from './device.ts';

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const utc = (y: number, mo: number, d: number) => Date.UTC(y, mo - 1, d);
const S = (map: Record<string, CalendarChoice> = {}): CalendarSettings => ({ enabled: true, map, colors: {}, events: {} });
const ev = (over: Partial<DeviceEvent>): DeviceEvent => ({ eventId: '501', title: 'Standup', begin: local(2026, 12, 1, 9), end: local(2026, 12, 1, 9, 30), allDay: false, calendarId: '3', ...over });

describe('phone calendars (ADR-013 #2, §2.1)', () => {
  it('maps a timed event to a read-only agenda item in the calendar category', () => {
    const [i] = toAgendaItems([ev({})], S({ '3': 'partner' }));
    expect(i).toMatchObject({ id: `cal-501-${local(2026, 12, 1, 9)}`, kind: 'event', title: 'Standup', start: '2026-12-01T09:00', end: '2026-12-01T09:30', all_day: false, source_app: 'calendar', category: 'partner', commitment: 'hard' });
    expect(eventRef(i!)).toEqual({ eventId: '501', begin: local(2026, 12, 1, 9), calendarId: '3', color: null });
  });

  it('hides declined, cancelled and hidden-calendar events; tentative ones are FYI', () => {
    const s = S({ '9': 'hidden' });
    expect(toAgendaItems([ev({ selfStatus: 2 }), ev({ status: 2 }), ev({ calendarId: '9' })], s)).toEqual([]);
    expect(toAgendaItems([ev({ selfStatus: 4 })], s)[0]).toMatchObject({ commitment: 'fyi', category: 'you' });
  });

  it('puts an all-day event on each day it covers (UTC dates), capped at two weeks', () => {
    const two = toAgendaItems([ev({ allDay: true, begin: utc(2026, 12, 24), end: utc(2026, 12, 26) })], S());
    expect(two.map((x) => [x.start, x.all_day])).toEqual([['2026-12-24', true], ['2026-12-25', true]]);
    expect(toAgendaItems([ev({ allDay: true, begin: utc(2026, 7, 1), end: utc(2026, 9, 1) })], S())).toHaveLength(14);
  });

  it('validates stored settings and lists the calendars that show', () => {
    expect(validSettings({ enabled: true, map: { '3': 'kid1', x: 'you', '4': 'boss' }, colors: { '3': { '-16776961': 'partner', red: 'you' }, x: {} }, events: { '77': 'family', '78': 'nope' } })).toEqual({ enabled: true, map: { '3': 'kid1' }, colors: { '3': { '-16776961': 'partner' } }, events: { '77': 'family' } });
    expect(validSettings(null)).toEqual({ enabled: false, map: {}, colors: {}, events: {} });
    const cals = [{ id: '3', name: 'Family', account: 'a' }, { id: '4', name: 'Holidays', account: 'b' }];
    expect(shownCalendars(cals, S({ '4': 'hidden' })).map((c) => c.id)).toEqual(['3']);
  });

  it('a shared calendar colour-codes whose event it is; one event can be set on its own (Nick, 2026-12-01)', () => {
    const blue = -16776961;
    const pink = -1499549;
    const s = { enabled: true, map: { '3': 'family' as const }, colors: { '3': { [String(blue)]: 'you' as const, [String(pink)]: 'partner' as const } }, events: { '9': 'kid1' as const } };
    expect(choiceFor({ eventId: '1', calendarId: '3', color: blue }, s)).toBe('you');
    expect(choiceFor({ eventId: '2', calendarId: '3', color: pink }, s)).toBe('partner');
    expect(choiceFor({ eventId: '3', calendarId: '3', color: 123 }, s)).toBe('family'); // other colour → the calendar's choice
    expect(choiceFor({ eventId: '9', calendarId: '3', color: pink }, s)).toBe('kid1'); // the event's own choice wins
    expect(toAgendaItems([ev({ calendarId: '3', color: pink })], s)[0]).toMatchObject({ category: 'partner' });
    expect(hexColor(blue)).toBe('#0000ff');
  });

  it('reads at most two weeks back and four ahead', () => {
    const r = rangeAround('2026-12-01');
    expect(new Date(r.from)).toEqual(new Date(2026, 10, 17));
    expect((r.to - r.from) / 86_400_000).toBeLessThanOrEqual(62);
  });
});
