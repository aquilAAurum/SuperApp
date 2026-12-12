import { describe, expect, it } from 'vitest';
import { extrasOf, familyLabel, isFor, plainNotes, setFamilyLabels, toggleCat, togglePerson, whoOf, withExtras, withWho, type Who } from './family.ts';
import type { HomeTask } from './model.ts';

const t = (o: Partial<HomeTask> = {}): HomeTask => ({ id: 't1', kind: 'task', title: 'Rake leaves', status: 'open', ...o });
const P1 = 'ppl000000000001';
const P2 = 'ppl000000000002';

describe('family assignment, Agenda-compatible (HD-12)', () => {
  it('writes the exact Agenda extras tag and reads it back', () => {
    expect(withExtras('', ['partner', 'kid1'], [P1])).toBe(`⟦x cat:partner,kid1 ppl:${P1}⟧`);
    expect(withExtras('Bring gloves', ['kid2'], [])).toBe('Bring gloves\n⟦x cat:kid2⟧');
    expect(extrasOf(`hi\n⟦x cat:partner,fyi,bogus ppl:${P1},bad⟧`)).toEqual({ categories: ['partner'], people: [P1] });
    expect(plainNotes(`Bring gloves\n⟦x cat:kid2⟧`)).toBe('Bring gloves');
  });

  it('maps the primary category onto the existing assignee field', () => {
    const a = withWho(t({ notes: 'Bring gloves' }), { cats: ['kid1', 'partner', 'you'], people: [P1] });
    expect(a.assignee).toBe('kid1');
    expect(a.notes).toBe(`Bring gloves\n⟦x cat:partner,you ppl:${P1}⟧`);
    expect(whoOf(a)).toEqual({ cats: ['kid1', 'partner', 'you'], people: [P1] });
    expect(isFor(a, 'you')).toBe(true);
    expect(isFor(a, 'kid2')).toBe(false);
  });

  it('reads older single-assignee rows (nick, either) as You and Family', () => {
    expect(whoOf(t({ assignee: 'nick' })).cats).toEqual(['you']);
    expect(whoOf(t({ assignee: 'either' })).cats).toEqual(['family']);
    expect(whoOf(t({ assignee: 'outsource' })).cats).toEqual([]);
  });

  it('clearing everyone removes the tag and the assignee, but keeps an outsource owner', () => {
    const cleared = withWho(t({ assignee: 'kid1', notes: '⟦x cat:kid2⟧' }), { cats: [], people: [] });
    expect(cleared.assignee).toBeUndefined();
    expect(cleared.notes).toBeUndefined();
    expect(withWho(t({ assignee: 'outsource' }), { cats: [], people: [] }).assignee).toBe('outsource');
  });

  it('toggles categories and people like Agenda (primary promotes the next)', () => {
    let w: Who = { cats: ['kid1', 'kid2'], people: [] };
    w = toggleCat(w, 'kid1');
    expect(w.cats).toEqual(['kid2']);
    w = togglePerson(togglePerson(w, P1), P2);
    expect(w.people).toEqual([P1, P2]);
    expect(togglePerson(w, P1).people).toEqual([P2]);
    expect(togglePerson(w, 'not-an-id').people).toEqual([P1, P2]);
  });

  it('uses shell-provided names when present, defaults otherwise', () => {
    expect(familyLabel('kid1')).toBe('Kid 1');
    setFamilyLabels({ kid1: 'Maya', kid2: `x${String.fromCharCode(0x202e)}`, partner: 42 });
    expect(familyLabel('kid1')).toBe('Maya');
    expect(familyLabel('kid2')).toBe('x');
    expect(familyLabel('partner')).toBe('Partner');
    setFamilyLabels(null);
    expect(familyLabel('kid1')).toBe('Kid 1');
  });
});
