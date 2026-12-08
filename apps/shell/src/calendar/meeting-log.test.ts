import { describe, expect, it } from 'vitest';
import type { AgendaItem } from '../today/agenda.ts';
import { AUTO_LOG_CAP, addToLedger, meetingEvents, meetingKey, opIdOf, parseLedger, planMeetingLog, sanitizeTitle } from './meeting-log.ts';

const pid = (n: number) => String(n).padStart(15, 'a');
const NOW = new Date(2026, 11, 8, 15, 0).getTime();

const ev = (over: Partial<AgendaItem> & { id?: string } = {}): AgendaItem => ({
  id: 'cal-77-1',
  kind: 'event',
  title: 'Design review',
  start: '2026-12-08T13:00',
  end: '2026-12-08T14:00',
  all_day: false,
  status: 'open',
  source_app: 'calendar',
  notes: '77:1:1:',
  ...over,
});

describe('meetingEvents (CA-12)', () => {
  it('keeps finished timed calendar events with matched people', () => {
    const r = meetingEvents([ev()], () => [pid(1)], NOW);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ eventId: '77', day: '2026-12-08', personIds: [pid(1)] });
  });
  it('skips events still running or in the future (endMs > nowMs)', () => {
    expect(meetingEvents([ev({ end: '2026-12-08T15:30' })], () => [pid(1)], NOW)).toEqual([]);
    expect(meetingEvents([ev({ start: '2026-12-09T10:00', end: '2026-12-09T11:00' })], () => [pid(1)], NOW)).toEqual([]);
  });
  it('treats endMs === nowMs as finished', () => {
    expect(meetingEvents([ev({ end: '2026-12-08T15:00' })], () => [pid(1)], NOW)).toHaveLength(1);
  });
  it('skips all-day, non-calendar, deleted and unmatched events', () => {
    expect(meetingEvents([ev({ all_day: true })], () => [pid(1)], NOW)).toEqual([]);
    expect(meetingEvents([ev({ source_app: 'shell', notes: '' })], () => [pid(1)], NOW)).toEqual([]);
    expect(meetingEvents([ev({ deleted: true })], () => [pid(1)], NOW)).toEqual([]);
    expect(meetingEvents([ev()], () => [], NOW)).toEqual([]);
  });
  it('ignores meetings that ended long ago (the touch route only accepts about a day)', () => {
    expect(meetingEvents([ev({ start: '2026-12-01T10:00', end: '2026-12-01T11:00' })], () => [pid(1)], NOW)).toEqual([]);
  });
});

describe('planMeetingLog', () => {
  const events = meetingEvents([ev()], () => [pid(1), pid(2)], NOW);
  it('writes one Meeting per matched person with only id, day, kind, summary and source', () => {
    const { writes } = planMeetingLog(events, new Set());
    expect(writes).toHaveLength(2);
    expect(writes[0]).toMatchObject({ key: meetingKey('77', '2026-12-08', pid(1)), entity: pid(1), occurred_on: '2026-12-08', kind: 'Meeting', summary: 'Design review', source: 'supra-meeting' });
    expect(JSON.stringify(writes)).not.toMatch(/@/);
  });
  it('is idempotent against the phone-local ledger', () => {
    const first = planMeetingLog(events, new Set());
    const processed = new Set(first.writes.map((w) => w.key));
    expect(planMeetingLog(events, processed).writes).toEqual([]);
  });
  it('is idempotent against interactions already in Contacts', () => {
    const existing = [{ entity: pid(1), occurred_on: '2026-12-08', kind: 'Meeting', source: 'supra-meeting', summary: 'Design review' }];
    expect(planMeetingLog(events, new Set(), existing).writes.map((w) => w.entity)).toEqual([pid(2)]);
  });
  it('a hand-logged meeting with another source does not suppress the auto-log', () => {
    const existing = [{ entity: pid(1), occurred_on: '2026-12-08', kind: 'Meeting', source: 'supra-today', summary: 'Design review' }];
    expect(planMeetingLog(events, new Set(), existing).writes).toHaveLength(2);
  });
  it('caps auto-log at 12: all-hands go to the 1-tap button', () => {
    const many = Array.from({ length: AUTO_LOG_CAP + 1 }, (_, i) => pid(i + 1));
    const big = meetingEvents([ev()], () => many, NOW);
    const plan = planMeetingLog(big, new Set());
    expect(plan.writes).toEqual([]);
    expect(plan.manual).toEqual([{ eventId: '77', count: 13 }]);
    const exactly = meetingEvents([ev()], () => many.slice(0, AUTO_LOG_CAP), NOW);
    expect(planMeetingLog(exactly, new Set()).writes).toHaveLength(12);
  });
  it('sanitises and clips the summary to 80 characters', () => {
    expect(sanitizeTitle(`a\n\tb ${'x'.repeat(200)}`)).toHaveLength(80);
    expect(sanitizeTitle('a\nb')).toBe('a b');
  });
});

describe('opId and ledger', () => {
  it('derives a stable server-valid opId from the key', () => {
    const k = meetingKey('77', '2026-12-08', pid(1));
    expect(opIdOf(k)).toBe(opIdOf(k));
    expect(opIdOf(k)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(opIdOf(k)).not.toBe(opIdOf(meetingKey('77', '2026-12-08', pid(2))));
  });
  it('parses and caps the ledger, dropping junk', () => {
    expect(parseLedger('nope')).toEqual([]);
    expect(parseLedger(JSON.stringify(['meeting:1:d:p', 5, 'x']))).toEqual(['meeting:1:d:p']);
    expect(addToLedger(['meeting:a'], ['meeting:a', 'meeting:b'])).toEqual(['meeting:a', 'meeting:b']);
  });
});
