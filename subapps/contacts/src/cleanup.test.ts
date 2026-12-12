import { describe, expect, it } from 'vitest';
import { buildModel, emptyRaw, findDuplicatePairs, findUnreadableNames, jaroWinkler, MAX_PAIRS_PER_RECORD, NAME_SKIP_FIELD, nameSimilarity, NOT_DUPLICATE_FIELD, notSameKeys, pairKey, parsePersonName, planNameFix, planNotSame, planSkipName, planWikilinkSync, type EnrichmentProposal, type Raw } from './model.ts';

// 0.11.0 (Cleanup false merges): the duplicate detector needs strong evidence, ignores blank, placeholder and
// shared values, never chains, and caps how many suggestions one record can be in. Fictional records only.
const T = '2026-12-12';
type P = { id: string; name: string; org?: string; email?: string | string[]; phone?: string; location?: string; ghost?: boolean };

function people(list: P[], extra: (raw: Raw) => void = () => undefined) {
  const raw = emptyRaw();
  const orgIds = new Set(list.map((p) => p.org).filter((x): x is string => !!x));
  raw.entities = [
    ...list.map((p) => ({ id: p.id, kind: 'person', title: p.name, is_ghost: p.ghost })),
    ...[...orgIds].map((o) => ({ id: o, kind: 'organization', title: o.replace(/^o-/, '').replace(/^./, (c) => c.toUpperCase()) })),
  ];
  raw.people = list.map((p) => ({ id: `p-${p.id}`, entity: p.id, display_name: p.name, current_org: p.org, location: p.location }));
  raw.organizations = [...orgIds].map((o) => ({ id: `r-${o}`, entity: o, name: o }));
  let n = 0;
  for (const p of list) {
    for (const e of [p.email ?? []].flat()) raw.points.push({ id: `k${++n}`, entity: p.id, channel: 'email', value: e, value_norm: e.trim().toLowerCase() });
    if (p.phone) raw.points.push({ id: `k${++n}`, entity: p.id, channel: 'phone', value: p.phone, value_norm: p.phone });
  }
  extra(raw);
  return buildModel(raw, T);
}
const keys = (m: ReturnType<typeof buildModel>) => findDuplicatePairs(m).map((x) => [x.a.id, x.b.id].sort().join('~')).sort();

describe('duplicate detector: false positives Nick saw', () => {
  it('a shared role inbox or a placeholder address is not evidence', () => {
    const m = people([
      { id: 'a', name: 'Ava Cole', email: 'info@northwind.example' },
      { id: 'b', name: 'Ben Shaw', email: 'info@northwind.example' },
      { id: 'c', name: 'Cara Dunn', email: 'none@none.com' },
      { id: 'd', name: 'Dee Frost', email: 'none@none.com' },
      { id: 'e', name: 'Eli Grant', email: 'noreply@lakeside.example' },
      { id: 'f', name: 'Finn Hale', email: 'noreply@lakeside.example' },
      { id: 'g', name: 'Gus Irwin', email: 'n/a' },
      { id: 'h', name: 'Hana Joyce', email: 'n/a' },
      { id: 'i', name: 'Ivy Kerr', email: '' },
      { id: 'j', name: 'Jon Lowe', email: ' ' },
    ]);
    expect(keys(m)).toEqual([]);
  });

  it('an address or phone held by more than three records is shared, not identifying', () => {
    const list: P[] = ['Ava', 'Ava', 'Ava', 'Ava', 'Ava'].map((f, i) => ({ id: `x${i}`, name: `${f} Mercer`, email: 'office@mercer.example', phone: '+15550100999' }));
    expect(keys(people(list))).toEqual([]);
  });

  it('different people with the same address are not the same person', () => {
    expect(keys(people([{ id: 'a', name: 'Dana Whitfield', email: 'home@whitfield.example' }, { id: 'b', name: 'Tom Baker', email: 'home@whitfield.example' }]))).toEqual([]);
  });

  it('names never collapse to a short or empty key: digits, underscores, ids and non-Latin names stay distinct', () => {
    const m = people([
      { id: 'a', name: 'Contact 12', org: 'o-acme' }, { id: 'b', name: 'Contact 13', org: 'o-acme' },
      { id: 'c', name: 'user_1', org: 'o-acme' }, { id: 'd', name: 'user_2', org: 'o-acme' },
      { id: 'e', name: '王伟', org: 'o-acme' }, { id: 'f', name: '李娜', org: 'o-acme' },
      { id: 'g', name: '(no name)', org: 'o-acme' }, { id: 'h', name: '???', org: 'o-acme' },
    ]);
    expect(keys(m)).toEqual([]);
  });

  it('a shared first name, a shared surname, or a first initial is not enough, even at the same company', () => {
    const m = people([
      { id: 'a', name: 'Mike', org: 'o-acme' }, { id: 'b', name: 'Mike', org: 'o-acme' }, { id: 'c', name: 'Mike', org: 'o-acme' },
      { id: 'd', name: 'Ava Cole', org: 'o-acme' }, { id: 'e', name: 'Abe Cole', org: 'o-acme' },
      { id: 'f', name: 'Ava Baird Cole', org: 'o-acme' }, { id: 'g', name: 'Ava Grant Cole', org: 'o-acme' },
    ]);
    expect(keys(m)).toEqual([]);
  });

  it('the same name alone is not evidence; qualifiers and Jr/Sr tell people apart', () => {
    const m = people([
      { id: 'a', name: 'Jon Shaw' }, { id: 'b', name: 'Jon Shaw' },
      { id: 'c', name: 'Pia Quill (Acme)', org: 'o-acme' }, { id: 'd', name: 'Pia Quill (Lakeside)', org: 'o-acme' },
      { id: 'e', name: 'Ned Price Jr.', org: 'o-acme' }, { id: 'f', name: 'Ned Price Sr.', org: 'o-acme' },
      { id: 'g', name: 'Rex Stone', org: 'o-acme' }, { id: 'h', name: 'Rex Stone Jr', org: 'o-acme' },
      { id: 'i', name: 'Smith, MBA', org: 'o-acme' }, { id: 'j', name: 'Jones, MBA', org: 'o-acme' },
    ]);
    expect(keys(m)).toEqual([]);
  });

  it('organizations: shared hosting sites, generic names and different branches are not duplicates', () => {
    const raw = emptyRaw();
    const orgs: [string, string, string?][] = [
      ['o1', 'Blue Harbor Labs', 'linkedin.com'], ['o2', 'Granite Freight', 'linkedin.com'], ['o3', 'Maple Dairy', 'linkedin.com'], ['o4', 'Oak Ventures', 'linkedin.com'],
      ['o5', 'The Group'], ['o6', 'Group Inc'], ['o7', 'Co.'], ['o8', 'Company'],
      ['o9', 'Acme (Boston)'], ['o10', 'Acme (Denver)'],
      ['o11', 'Pine Partners', 'gmail.com'], ['o12', 'Cedar Capital', 'gmail.com'],
      ['o13', 'Falcon Foods', 'falcon.example'], ['o14', 'Falcon Logistics', 'falcon.example'], ['o15', 'Falcon Robotics', 'falcon.example'],
    ];
    raw.entities = orgs.map(([id, title]) => ({ id, kind: 'organization', title }));
    raw.organizations = orgs.map(([id, name, domain]) => ({ id: `r${id}`, entity: id, name, domain }));
    expect(keys(buildModel(raw, T))).toEqual([]);
  });
});

describe('duplicate detector: no giant clusters, no chaining', () => {
  it('never chains A~B~C into A~C', () => {
    const m = people([
      { id: 'a', name: 'Dana Whitfield', email: 'dana@nw.example' },
      { id: 'b', name: 'Dana Whitfield', email: 'dana@nw.example', phone: '+15550100101' },
      { id: 'c', name: 'Dana Whitfield', phone: '+15550100101' },
    ]);
    expect(keys(m)).toEqual(['a~b', 'b~c']);
  });

  it(`one record is in at most ${MAX_PAIRS_PER_RECORD} suggestions, strongest first`, () => {
    const list: P[] = [{ id: 'hub', name: 'Dana Whitfield', org: 'o-nw', phone: '+15550100100', email: ['d1@nw.example', 'd2@nw.example', 'd3@nw.example', 'd4@nw.example', 'd5@nw.example', 'd6@nw.example'] }];
    for (let i = 1; i <= 6; i++) list.push({ id: `s${i}`, name: 'Dana Whitfield', email: `d${i}@nw.example`, phone: i === 1 ? '+15550100100' : undefined });
    const pairs = findDuplicatePairs(people(list));
    const per = new Map<string, number>();
    for (const p of pairs) for (const id of [p.a.id, p.b.id]) per.set(id, (per.get(id) ?? 0) + 1);
    expect(Math.max(...per.values())).toBeLessThanOrEqual(MAX_PAIRS_PER_RECORD);
    expect(per.get('hub')).toBe(MAX_PAIRS_PER_RECORD);
    // The strongest (same email and same phone) is kept.
    expect(pairs.some((p) => [p.a.id, p.b.id].sort().join() === 'hub,s1')).toBe(true);
  });

  it('on a realistic list (1,000 people, 48 first names × 48 surnames) every suggestion has strong evidence and nobody is in more than the cap', () => {
    const F = 'Ava Ben Cara Dana Eli Finn Gus Hana Ivy Jon Kai Lena Milo Nia Omar Pia Quinn Rosa Sam Tess Uma Vic Wes Xena Yara Zane Abe Bea Cal Dee Eve Fay Gil Hal Ida Jay Kit Lou Max Ned Ola Pat Rex Sue Ted Val Wyn'.split(' ');
    const L = 'Abbott Baird Cole Dunn Ennis Frost Grant Hale Irwin Joyce Kerr Lowe Mercer Nash Orr Pike Quill Reyes Shaw Toll Underhill Vance Webb Xu Yates Zorn Archer Brook Crane Doyle Ellis Flint Gale Hart Ives Judd Knox Lyle Moss Noble Oakes Price Rowe Stone Tate Usher Voss Wade'.split(' ');
    let s = 7;
    const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
    const pick = <X,>(a: X[]) => a[Math.floor(rnd() * a.length)]!;
    const list: P[] = [];
    for (let i = 0; i < 1000; i++) {
      const name = `${pick(F)} ${pick(L)}${rnd() < 0.5 ? '' : ` ${pick(L)}`}`;
      list.push({ id: `p${i}`, name, org: `o-${i % 12}`, email: i % 3 ? `${name.toLowerCase().replace(/ /g, '.')}@example.com` : i % 2 ? 'info@example.com' : '' });
    }
    const pairs = findDuplicatePairs(people(list));
    const per = new Map<string, number>();
    for (const p of pairs) for (const id of [p.a.id, p.b.id]) per.set(id, (per.get(id) ?? 0) + 1);
    expect(Math.max(0, ...per.values())).toBeLessThanOrEqual(MAX_PAIRS_PER_RECORD);
    for (const p of pairs) {
      expect(p.evidence.length).toBeGreaterThan(0);
      expect(p.evidence.join(' ')).toMatch(/Same email|Same phone|Same LinkedIn|similar \+ same|Same name \+ same/);
    }
  });
});

describe('duplicate detector: true duplicates are still found, with evidence', () => {
  it('same email, same phone and same LinkedIn profile', () => {
    const m = people([
      { id: 'a', name: 'Dana Whitfield', email: 'dana@nw.example' }, { id: 'b', name: 'Dana M. Whitfield', email: 'Dana@NW.example' },
      { id: 'c', name: 'Rosa Reyes', phone: '+1 (555) 010-0123' }, { id: 'd', name: 'Rosa Reyes-Hart', phone: '555.010.0123' },
      { id: 'e', name: 'Kit Knox' }, { id: 'f', name: 'Kit Knox' },
    ], (raw) => {
      raw.points.push({ id: 'li1', entity: 'e', channel: 'linkedin', value: 'https://www.linkedin.com/in/kit-knox-1a2b3c', value_norm: '' });
      raw.points.push({ id: 'li2', entity: 'f', channel: 'linkedin', value: 'https://linkedin.com/in/Kit-Knox-1a2b3c/', value_norm: '' });
    });
    const pairs = findDuplicatePairs(m);
    expect(pairs.map((x) => [x.a.id, x.b.id].sort().join('~')).sort()).toEqual(['a~b', 'c~d', 'e~f']);
    const by = (id: string) => pairs.find((x) => x.a.id === id || x.b.id === id)!;
    expect(by('a')).toMatchObject({ reason: 'Same email', kind: 'person' });
    expect(by('a').evidence[0]).toBe('Same email: dana@nw.example');
    expect(by('c').evidence[0]).toBe('Same phone: +15550100123');
    expect(by('e').evidence[0]).toBe('Same LinkedIn profile');
  });

  it('a very similar name plus a corroborating field', () => {
    const m = people([
      { id: 'a', name: 'Dana Whitfield', org: 'o-northwind' }, { id: 'b', name: 'Dana M. Whitfield', org: 'o-northwind' },
      { id: 'c', name: 'Rob Lyle', location: 'Boston' }, { id: 'd', name: 'Robert Lyle', location: 'boston ' },
      { id: 'e', name: 'Lyle, Robert', location: 'Denver' }, // the same name, but nothing else in common
      { id: 'f', name: 'Whitfield, Dana', email: 'dw@northwind.example' }, { id: 'g', name: 'Dana Whitfield', email: 'dana@northwind.example' },
    ]);
    const pairs = findDuplicatePairs(m);
    const ab = pairs.find((x) => [x.a.id, x.b.id].sort().join() === 'a,b')!;
    expect(ab.evidence[0]).toMatch(/^Name \d\d% similar \+ same company \(Northwind\)$/);
    const cd = pairs.find((x) => [x.a.id, x.b.id].sort().join() === 'c,d')!;
    expect(cd.evidence[0]).toMatch(/^Name \d\d% similar \+ same location \(Boston\)$/);
    expect(pairs.find((x) => [x.a.id, x.b.id].sort().join() === 'f,g')!.evidence[0]).toBe('Same name + same work email domain (northwind.example)');
    expect(pairs.some((x) => [x.a.id, x.b.id].includes('e'))).toBe(false);
  });

  it('organizations: same name once legal forms are ignored, and a shared website', () => {
    const raw = emptyRaw();
    raw.entities = [{ id: 'o1', kind: 'organization', title: 'Acme, Inc.' }, { id: 'o2', kind: 'organization', title: 'ACME' }, { id: 'o3', kind: 'organization', title: 'Solo Co' }, { id: 'o4', kind: 'organization', title: 'Solo Studio' }];
    raw.organizations = [{ id: 'r3', entity: 'o3', name: 'Solo Co', domain: 'solo.example' }, { id: 'r4', entity: 'o4', name: 'Solo Studio', website: 'https://www.solo.example/about' }];
    const pairs = findDuplicatePairs(buildModel(raw, T));
    expect(pairs.map((x) => [x.kind, x.reason, x.evidence[0]])).toEqual([
      ['organization', 'Same name', 'Same name: ACME = Acme, Inc.'],
      ['organization', 'Same website', 'Same website: solo.example'],
    ]);
  });

  it('ghosts and records of another kind are not offered', () => {
    const m = people([{ id: 'a', name: 'Dana Whitfield', email: 'dana@nw.example' }, { id: 'b', name: 'Dana Whitfield', email: 'dana@nw.example', ghost: true }]);
    expect(keys(m)).toEqual([]);
  });
});

describe('"Not the same" is remembered', () => {
  it('writes one rejected contacts_enrichment row; the pair never comes back; repeating it writes nothing', () => {
    const list: P[] = [{ id: 'a', name: 'Dana Whitfield', email: 'dana@nw.example' }, { id: 'b', name: 'Dana Whitfield', email: 'dana@nw.example' }];
    const m = people(list);
    expect(keys(m)).toEqual(['a~b']);
    const w = planNotSame(m, 'b', 'a', '2026-12-12T10:00:00Z');
    expect(w).toEqual([{ op: 'create', collection: 'contacts_enrichment', data: { entity: 'a', field: NOT_DUPLICATE_FIELD, value: 'b', mode: 'set', source: 'contacts-cleanup', status: 'rejected', decided_at: '2026-12-12T10:00:00Z', observed_at: '2026-12-12T10:00:00Z' } }]);
    const row = { id: 'en1', ...(w[0] as { data: Record<string, unknown> }).data } as unknown as EnrichmentProposal;
    const m2 = people(list, (raw) => (raw.enrichment = [row]));
    expect(notSameKeys(m2)).toEqual(new Set([pairKey('a', 'b')]));
    expect(keys(m2)).toEqual([]);
    expect(planNotSame(m2, 'a', 'b', 'x')).toEqual([]);
    // A deleted row (Undo) lets it come back.
    expect(keys(people(list, (raw) => (raw.enrichment = [{ ...row, deleted: true }])))).toEqual(['a~b']);
  });
});

describe('name parsing and similarity', () => {
  it('reads "Last, First", honorifics, suffixes and qualifiers', () => {
    expect(parsePersonName('Whitfield, Dana')).toMatchObject({ first: 'dana', last: 'whitfield', gen: '', qual: '' });
    expect(parsePersonName('Dr. Dana Whitfield, Jr.')).toMatchObject({ first: 'dana', last: 'whitfield', gen: 'jr' });
    expect(parsePersonName('Dana Whitfield, MBA')).toMatchObject({ first: 'dana', last: 'whitfield', gen: '' });
    expect(parsePersonName('Pia Quill (Acme)')).toMatchObject({ first: 'pia', last: 'quill', qual: 'acme' });
    expect(parsePersonName('user_12')).toMatchObject({ tokens: ['user', '12'] });
    expect(parsePersonName('José García')).toMatchObject({ first: 'jose', last: 'garcia' });
  });
  it('Jaro-Winkler', () => {
    expect(jaroWinkler('dana whitfield', 'dana whitfield')).toBe(1);
    expect(jaroWinkler('', 'x')).toBe(0);
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.961, 3);
    expect(jaroWinkler('dana whitfield', 'dana m whitfield')).toBeGreaterThan(0.9);
    expect(jaroWinkler('ava cole', 'abe cole')).toBeLessThan(0.9);
    expect(nameSimilarity(parsePersonName('Rob Lyle'), parsePersonName('Robert Lyle'))).toBeGreaterThan(0.9);
    expect(nameSimilarity(parsePersonName('Dana Whitfield'), parsePersonName('Dana M. Whitfield'))).toBeCloseTo(0.97, 2);
    expect(nameSimilarity(parsePersonName('Whitfield, Dana'), parsePersonName('Dana Whitfield'))).toBe(1);
  });
});

describe('name cleanup', () => {
  function fixture(extra: (raw: Raw) => void = () => undefined) {
    const raw = emptyRaw();
    raw.entities = [
      { id: 'p1', kind: 'person', title: 'john smith' },
      { id: 'p2', kind: 'person', title: 'Ava Torres' },
      { id: 'p3', kind: 'person', title: 'priya_new', is_ghost: true, aliases: ['P. New'] },
      { id: 'o1', kind: 'organization', title: 'acme_corp' },
      { id: 'o2', kind: 'organization', title: 'IBM' },
      { id: 'x1', kind: 'project', title: 'project_mars' },
      { id: 'r1', kind: 'role', title: 'regional manager' }, // not a contact, organization or project
    ];
    raw.people = [{ id: 'pp1', entity: 'p1', display_name: 'john smith', first_name: 'john', last_name: 'smith' }, { id: 'pp2', entity: 'p2', display_name: 'ava torres' }];
    raw.organizations = [{ id: 'oo1', entity: 'o1', name: 'acme_corp' }];
    extra(raw);
    return buildModel(raw, T);
  }

  it('lists people, organizations and projects whose name is all lowercase or underscored, with before → after', () => {
    expect(findUnreadableNames(fixture()).map((x) => [x.entity.id, x.before, x.after])).toEqual([
      ['o1', 'acme_corp', 'Acme Corp'],
      ['p2', 'ava torres', 'Ava Torres'], // the title is fine; the person record's display name is not
      ['p1', 'john smith', 'John Smith'],
      ['p3', 'priya_new', 'Priya New'],
      ['x1', 'project_mars', 'Project Mars'],
    ]);
  });

  it('fix writes the title, keeps the old one as an alias, updates the person or organization, and carries Undo', () => {
    const m = fixture();
    const w = planNameFix(m, 'o1', 'Acme Corp');
    expect(w).toEqual([
      { op: 'update', collection: 'contacts_entities', id: 'o1', data: { title: 'Acme Corp', title_key: 'acme corp', aliases: ['acme_corp'] }, undo: { title: 'acme_corp', title_key: 'acme_corp', aliases: [] } },
      { op: 'update', collection: 'contacts_organizations', id: 'oo1', data: { name: 'Acme Corp' }, undo: { name: 'acme_corp' } },
    ]);
    expect(planNameFix(m, 'p1', 'John Smith')).toEqual([
      { op: 'update', collection: 'contacts_entities', id: 'p1', data: { title: 'John Smith', title_key: 'john smith' }, undo: { title: 'john smith', title_key: 'john smith' } },
      { op: 'update', collection: 'contacts_people', id: 'pp1', data: { display_name: 'John Smith', first_name: 'John', last_name: 'Smith' }, undo: { display_name: 'john smith', first_name: 'john', last_name: 'smith' } },
    ]);
    expect(planNameFix(m, 'p3', 'Priya New')[0]).toMatchObject({ data: { aliases: ['P. New', 'priya_new'] }, undo: { aliases: ['P. New'] } });
    expect(planNameFix(m, 'p2', 'Ava Torres')).toEqual([{ op: 'update', collection: 'contacts_people', id: 'pp2', data: { display_name: 'Ava Torres' }, undo: { display_name: 'ava torres' } }]);
    expect(planNameFix(m, 'o1', '   ')).toEqual([]);
    expect(planNameFix(m, 'nope', 'X')).toEqual([]);
  });

  it('Skip is remembered until the name changes', () => {
    const m = fixture();
    const w = planSkipName(m, 'p1', 'now');
    expect(w).toEqual([{ op: 'create', collection: 'contacts_enrichment', data: { entity: 'p1', field: NAME_SKIP_FIELD, value: 'john smith', mode: 'set', source: 'contacts-cleanup', status: 'rejected', decided_at: 'now', observed_at: 'now' } }]);
    const row = { id: 'en1', ...(w[0] as { data: Record<string, unknown> }).data } as unknown as EnrichmentProposal;
    expect(findUnreadableNames(fixture((raw) => (raw.enrichment = [row]))).map((x) => x.entity.id)).not.toContain('p1');
    expect(findUnreadableNames(fixture((raw) => (raw.enrichment = [{ ...row, value: 'older name' }]))).map((x) => x.entity.id)).toContain('p1');
  });

  it('a [[wikilink]] stub gets a readable title, keeps the link text as an alias, and the link still resolves to it', () => {
    const raw = emptyRaw();
    raw.entities = [{ id: 'a', kind: 'person', title: 'Ava Torres' }, { id: 'o', kind: 'organization', title: 'Acme Corp' }];
    const m = buildModel(raw, T);
    const plan = planWikilinkSync(m, 'a', 'Met [[john_smith]] at [[acme_corp]] and [[Priya New]].');
    expect(plan.resolved.map((r) => r.targetId)).toEqual(['o']);
    expect(plan.createStubs).toEqual([
      { name: 'john_smith', kind: 'person', title: 'John Smith', title_key: 'john smith', is_ghost: true, aliases: ['john_smith'] },
      { name: 'Priya New', kind: 'person', title: 'Priya New', title_key: 'priya new', is_ghost: true },
    ]);
  });
});
