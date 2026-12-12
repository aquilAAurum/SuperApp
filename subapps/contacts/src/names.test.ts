import { describe, expect, it } from 'vitest';
import { needsReadableName, readableName } from './names.ts';
import { buildModel, emptyRaw, newContactWrites, parseNewRoute, planLinkedAdd } from './model.ts';

// 0.11.0: readable names for contacts, organizations and projects. Fictional names only.
describe('readableName', () => {
  it('turns underscores, and hyphens or dots in a slug, into spaces and title-cases', () => {
    expect(readableName('acme_corp')).toBe('Acme Corp');
    expect(readableName('john smith')).toBe('John Smith');
    expect(readableName('northwind-foods')).toBe('Northwind Foods');
    expect(readableName('ava.torres')).toBe('Ava Torres');
    expect(readableName('  blue__harbor_labs  ')).toBe('Blue Harbor Labs');
    expect(readableName('project_mars_2026')).toBe('Project Mars 2026');
  });

  it('keeps hyphens and dots inside a name that already has spaces', () => {
    expect(readableName('jean-luc picard')).toBe('Jean-Luc Picard');
    expect(readableName('st. louis bakers')).toBe('St. Louis Bakers');
    expect(readableName('mary-kate o\'neil')).toBe("Mary-Kate O'Neil");
  });

  it('handles particles, apostrophes, Mc/Mac and suffixes', () => {
    expect(readableName('ludwig van beethoven')).toBe('Ludwig van Beethoven');
    expect(readableName('maria de la cruz')).toBe('Maria de la Cruz');
    expect(readableName('van der berg')).toBe('Van der Berg'); // a particle that starts the name is capitalised
    expect(readableName('mai le')).toBe('Mai Le'); // …and so is one that ends it (a surname)
    expect(readableName("sean o'brien")).toBe("Sean O'Brien");
    expect(readableName("d'angelo ruiz")).toBe("D'Angelo Ruiz");
    expect(readableName("mike's bikes")).toBe("Mike's Bikes");
    expect(readableName('ronald mcdonald')).toBe('Ronald McDonald');
    expect(readableName('ian macdonald')).toBe('Ian MacDonald');
    expect(readableName('mack mason')).toBe('Mack Mason'); // "Mac" only for known names
    expect(readableName('john smith jr.')).toBe('John Smith Jr.');
    expect(readableName('john smith jr')).toBe('John Smith Jr.');
    expect(readableName('henry ford iii')).toBe('Henry Ford III');
    expect(readableName('dana lee phd')).toBe('Dana Lee PhD');
  });

  it('keeps known acronyms and legal forms readable', () => {
    expect(readableName('acme llc')).toBe('Acme LLC');
    expect(readableName('acme_inc')).toBe('Acme Inc.');
    expect(readableName('acme inc.')).toBe('Acme Inc.');
    expect(readableName('ibm research')).toBe('IBM Research');
    expect(readableName('usa_rowing')).toBe('USA Rowing');
    expect(readableName('open ai lab')).toBe('Open AI Lab');
    expect(readableName('bank of the west')).toBe('Bank of the West');
    expect(readableName('the river group')).toBe('The River Group');
    expect(readableName('r&d council')).toBe('R&D Council');
  });

  it('leaves mixed-case, all-caps, non-cased and non-name values untouched', () => {
    for (const s of ['Ava Torres', 'McDonald', 'iPhone Club', 'eBay', 'IBM', 'ACME', 'NASA JPL', '王伟', 'ava@northwind.example', 'https://acme.example', '+1 555 0100', '', '   ', '123']) {
      expect(readableName(s)).toBe(s);
      expect(needsReadableName(s)).toBe(false);
    }
  });

  it('flags only all-lowercase or underscored names', () => {
    expect(needsReadableName('acme_corp')).toBe(true);
    expect(needsReadableName('Acme_Corp')).toBe(true);
    expect(readableName('Acme_Corp')).toBe('Acme Corp');
    expect(needsReadableName('john smith')).toBe(true);
    expect(needsReadableName('John Smith')).toBe(false);
    expect(needsReadableName('josé garcía')).toBe(true);
    expect(readableName('josé garcía')).toBe('José García');
  });

  it('is idempotent', () => {
    for (const s of ['acme_corp', 'ludwig van beethoven', "sean o'brien", 'acme inc.', 'john smith jr']) expect(readableName(readableName(s))).toBe(readableName(s));
  });
});

describe('new records get readable names at the source', () => {
  it('the /new prefill, a new contact and "+ Add linked" use the readable name; mixed case is kept', () => {
    expect(parseNewRoute('/new?name=ava.torres&email=ava%40x.example')).toEqual({ name: 'Ava Torres', email: 'ava@x.example' });
    expect(parseNewRoute('/new?name=bell%20Hooks')).toEqual({ name: 'bell Hooks', email: '' });
    const w = newContactWrites('john smith', '');
    expect(w.ok && w.entity).toMatchObject({ title: 'John Smith', title_key: 'john smith' });
    const m = buildModel(Object.assign(emptyRaw(), { entities: [{ id: 'o', kind: 'organization', title: 'Acme Corp' }] }), '2026-12-12');
    expect(planLinkedAdd(m, null, 'blue_harbor_labs', 'organization', '')).toMatchObject({ ok: true, title: 'Blue Harbor Labs', existing: null });
    expect(planLinkedAdd(m, null, 'acme_corp', 'organization', '')).toEqual({ ok: false, error: 'Acme Corp is already in Contacts.' });
  });
});
