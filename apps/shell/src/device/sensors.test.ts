import { describe, expect, it } from 'vitest';
import { ContactsQueryError, selectContacts, shapeLocation, type RawContact } from './sensors.ts';

describe('location (T-46)', () => {
  const fix = { lat: 42.139871, lon: -71.516234, accuracy: 12.4, timestamp: Date.UTC(2026, 10, 29, 12) };

  it('is coarse by default: 0.01° and never better than 1 km', () => {
    expect(shapeLocation(fix, false)).toEqual({ lat: 42.14, lon: -71.52, accuracy: 1000, timestamp: '2026-11-29T12:00:00.000Z', precision: 'coarse' });
  });

  it('is exact only when the app asked for high accuracy', () => {
    expect(shapeLocation(fix, true)).toMatchObject({ lat: 42.139871, lon: -71.516234, accuracy: 12, precision: 'fine' });
  });

  it('rejects impossible readings', () => {
    expect(() => shapeLocation({ ...fix, lat: 123 }, false)).toThrow('Invalid position');
    expect(() => shapeLocation({ ...fix, lon: Number.NaN }, true)).toThrow('Invalid position');
  });
});

describe('contacts (T-47)', () => {
  const c = (id: string, name: string | null, phones: (string | null)[] = [], emails: (string | null)[] = []): RawContact => ({ id, name, phones, emails });
  const book = [
    c('1', 'Ava Torres', ['+1 (508) 555-0100', '+1 (508) 555-0100'], ['ava@northwind.example']),
    c('2', 'Ben Okafor', ['617-555-0199']),
    c('3', null, [], ['noname@example.test']),
    c('4', '', [null], [null]),
    c('5', 'Cleo Park', [], ['cleo@park.example']),
  ];

  it('searches names, emails and phone digits; drops empty and duplicate entries', () => {
    expect(selectContacts(book, 'ava').contacts).toEqual([{ id: '1', name: 'Ava Torres', phones: ['+1 (508) 555-0100'], emails: ['ava@northwind.example'] }]);
    expect(selectContacts(book, 'park.example').contacts.map((x) => x.id)).toEqual(['5']);
    expect(selectContacts(book, '5550199').contacts.map((x) => x.id)).toEqual(['2']);
    expect(selectContacts(book, '55').contacts).toEqual([]); // too few digits to match phones
    const all = selectContacts(book, undefined);
    expect(all.contacts.map((x) => x.id)).toEqual(['1', '2', '5', '3']);
    expect(all).toMatchObject({ total: 4, truncated: false });
  });

  it('refuses to list a large address book without a query, and caps results at 200', () => {
    const big = Array.from({ length: 600 }, (_, i) => c(String(i), `Person ${String(i).padStart(3, '0')}`, [`555-${String(1000 + i)}`]));
    expect(() => selectContacts(big, '')).toThrow(ContactsQueryError);
    const r = selectContacts(big, 'person');
    expect(r.contacts).toHaveLength(200);
    expect(r).toMatchObject({ total: 600, truncated: true });
  });
});
