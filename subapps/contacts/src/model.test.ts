import { describe, expect, it } from 'vitest';
import { profileRows, yamlText, editableYamlFields, planQuickEdit, planLinkedAdd, linkRelations, linkEdge, bulkCadencePatches, similarPeople, parsePersonRoute, addEmailWrite, nameFromEmail, personNameKey, type QuickEdit, suggestContext, inLens, primaryContext, matchPhoneContact, toE164, exportCsv, exportMarkdown, mdInline, entityWithEmail, newContactWrites, parseNewRoute, addDays, alumniOf, buildModel, cadenceLabel, reachTargets, launchUrl, identityFor, fromReminder, openerApp, departmentOf, withDepartment, sharedBackground, seniorityOf, vaultAttributes, cardView, consolidatedLinks, sharedWork, dueList, emptyRaw, graphData, healthOf, linkGroups, nextScheduled, search, sharedContext, touchWrites, upcomingDates, validatePersonEdit, type Raw } from './model.ts';

// Fictional people and organisations only (Supra---Contacts AGENTS.md rule 5).
const id = (s: string) => s.padEnd(15, '0').slice(0, 15);
const E = { ava: id('ava'), ben: id('ben'), cy: id('cy'), dee: id('dee'), nw: id('northwind'), uni: id('lakeside'), mars: id('projmars'), ghost: id('ghostco') };

function fixture(): Raw {
  const raw = emptyRaw();
  raw.entities = [
    { id: E.ava, kind: 'person', title: 'Ava Torres', aliases: ['A. Torres'], body: 'Met at the expo.' },
    { id: E.ben, kind: 'person', title: 'Ben Okafor' },
    { id: E.cy, kind: 'person', title: 'Cy Lund' },
    { id: E.dee, kind: 'person', title: 'Dee Marsh' },
    { id: E.nw, kind: 'organization', title: 'Northwind Foods' },
    { id: E.uni, kind: 'organization', title: 'Lakeside University' },
    { id: E.mars, kind: 'project', title: 'Project MARS' },
    { id: E.ghost, kind: 'organization', title: 'Ghost Co', is_ghost: true },
  ];
  raw.people = [
    { id: id('p-ava'), entity: E.ava, display_name: 'Ava Torres', job_title: 'Director of Ops', current_org: E.nw, cadence_days: 30, last_touch: '2026-10-01' },
    { id: id('p-ben'), entity: E.ben, display_name: 'Ben Okafor', next_touch: '2026-11-28' },
    { id: id('p-cy'), entity: E.cy, display_name: 'Cy Lund', cadence_days: 14, last_touch: '2026-10-01' },
    { id: id('p-dee'), entity: E.dee, display_name: 'Dee Marsh', cadence_days: 90, last_touch: '2026-11-01' },
  ];
  raw.organizations = [{ id: id('o-nw'), entity: E.nw, name: 'Northwind Foods', industry: 'Food' }];
  raw.nodes = [{ id: id('n-mars'), entity: E.mars, node_type: 'project', org: E.nw }];
  raw.points = [
    { id: id('cp1'), entity: E.ava, channel: 'email', value: 'Ava@Northwind.example', value_norm: 'ava@northwind.example', is_primary: true, is_valid: true },
    { id: id('cp2'), entity: E.ava, channel: 'phone', value: '(555) 010-0101', value_norm: '+15550100101', is_valid: true },
  ];
  raw.dates = [
    { id: id('d1'), entity: E.ben, kind: 'birthday', year: 1990, month: 12, day: 5, recurring: true },
    { id: id('d2'), entity: E.cy, kind: 'birthday', month: 3, day: 14, recurring: true },
    { id: id('d3'), entity: E.mars, kind: 'meeting', label: 'Kick-off', year: 2026, month: 12, day: 1, recurring: false },
  ];
  // Cy's interaction log is newer than last_touch: the cadence counts from it.
  raw.interactions = [
    { id: id('i1'), entity: E.cy, occurred_on: '2026-11-20', kind: 'Call', summary: 'Caught up' },
    { id: id('i2'), entity: E.dee, occurred_on: '2026-11-27', kind: 'Created' },
  ];
  raw.edges = [
    { id: id('g1'), source: E.ava, target: E.nw, relation: 'works_at', origin: 'frontmatter' },
    { id: id('g2'), source: E.cy, target: E.nw, relation: 'worked_at', origin: 'frontmatter' },
    { id: id('g3'), source: E.ava, target: E.mars, relation: 'involved_in', origin: 'outline', section: 'Stakeholders' },
    { id: id('g4'), source: E.ben, target: E.mars, relation: 'involved_in', origin: 'outline', context_note: E.mars },
    { id: id('g5'), source: E.ava, target: E.uni, relation: 'alumnus_of', origin: 'frontmatter' },
    { id: id('g6'), source: E.ava, target: E.mars, relation: 'mentions', origin: 'body' },
  ];
  raw.mentions = [{ id: id('m1'), entity: E.mars, text: 'Pat Rivera', section: 'Vendors' }];
  return raw;
}

const TODAY = '2026-11-28';

describe('reach-out schedule', () => {
  const m = buildModel(fixture(), TODAY);

  it('uses next_touch first, else latest touch + cadence (interaction log included, Created ignored)', () => {
    expect(m.reach.get(E.ava)).toMatchObject({ due: '2026-10-31', days: -28, health: 'overdue', org: 'Northwind Foods' });
    expect(m.reach.get(E.ben)).toMatchObject({ due: '2026-11-28', days: 0, health: 'due' });
    expect(m.reach.get(E.cy)).toMatchObject({ lastTouch: '2026-11-20', due: '2026-12-04', days: 6, health: 'soon' });
    expect(m.reach.get(E.dee)).toMatchObject({ lastTouch: '2026-11-01', due: '2027-01-30', health: 'ok' });
  });

  it('Today lists overdue first, then due within a week; the empty state names the next person', () => {
    expect(dueList(m).map((r) => r.entity.title)).toEqual(['Ava Torres', 'Ben Okafor', 'Cy Lund']);
    expect(nextScheduled(m)?.entity.title).toBe('Dee Marsh');
  });

  it('health thresholds', () => {
    expect([healthOf(null), healthOf(-1), healthOf(0), healthOf(7), healthOf(8)]).toEqual(['none', 'overdue', 'due', 'soon', 'ok']);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('dates', () => {
  it('rolls recurring dates to the next occurrence and keeps one-off dates on their day', () => {
    const d = upcomingDates(buildModel(fixture(), TODAY), 30);
    expect(d.map((x) => [x.title, x.on, x.years])).toEqual([
      ['Project MARS', '2026-12-01', null],
      ['Ben Okafor', '2026-12-05', 36],
    ]);
    const march = upcomingDates(buildModel(fixture(), '2027-03-01'), 30);
    expect(march.map((x) => x.title)).toEqual(['Cy Lund']);
  });
});

describe('search', () => {
  const m = buildModel(fixture(), TODAY);
  it('matches names, aliases, orgs, titles, emails and phones; every term must match', () => {
    expect(search(m, 'ava')[0]?.entity.title).toBe('Ava Torres');
    expect(search(m, 'torres director').map((h) => h.entity.title)).toEqual(['Ava Torres']);
    expect(search(m, 'northwind', { kinds: ['person'] }).map((h) => h.entity.title)).toEqual(['Ava Torres']);
    expect(search(m, '+1555010').map((h) => h.entity.title)).toEqual(['Ava Torres']);
    expect(search(m, 'ava@northwind').length).toBe(1);
    expect(search(m, 'zzz')).toEqual([]);
  });
  it('ranks title prefix matches above other matches and real notes above ghosts', () => {
    const titles = search(m, 'north').map((h) => h.entity.title);
    expect(titles[0]).toBe('Northwind Foods');
    expect(search(m, 'co', { kinds: ['organization'] }).at(-1)?.entity.title).toBe('Ghost Co');
  });
  it('is fast enough for NFR-2 on 5,000 people (< 100 ms)', () => {
    const raw = fixture();
    for (let i = 0; i < 5000; i++) {
      const eid = `x${String(i).padStart(14, '0')}`;
      raw.entities.push({ id: eid, kind: 'person', title: `Person ${i} Example` });
      raw.people.push({ id: `p${String(i).padStart(14, '0')}`, entity: eid, display_name: `Person ${i}`, current_org: E.nw });
    }
    const big = buildModel(raw, TODAY);
    const t0 = performance.now();
    search(big, 'person 4999');
    expect(performance.now() - t0).toBeLessThan(100);
  });
});

describe('card', () => {
  const m = buildModel(fixture(), TODAY);
  it('groups outgoing links and backlinks by relation', () => {
    const g = linkGroups(m, E.nw);
    expect(g.map((x) => [x.label, x.items.map((i) => i.entity.title)])).toEqual([
      ['People here', ['Ava Torres']],
      ['Former people', ['Cy Lund']],
    ]);
    const ava = linkGroups(m, E.ava).map((x) => x.label);
    expect(ava).toEqual(['Works at', 'Involved in', 'Alumnus of', 'Mentions']);
    const mars = linkGroups(m, E.mars).find((x) => x.label === 'Involved');
    expect(mars?.items.map((i) => i.entity.title)).toEqual(['Ava Torres', 'Ben Okafor']);
    expect(mars?.items[0]?.detail).toBe('Stakeholders');
  });
  it('finds shared background (warm intros)', () => {
    expect(sharedContext(m, E.ava).map((s) => [s.entity.title, s.via])).toEqual([
      ['Ben Okafor', ['Project MARS']],
      ['Cy Lund', ['Northwind Foods']],
    ]);
  });
});

describe('graph data', () => {
  it('has the shape of the desktop export: one link per pair with every relation, ghosts, unlinked names', () => {
    const g = graphData(buildModel(fixture(), TODAY));
    const idx = (t: string) => g.nodes.findIndex((n) => n.t === t);
    expect(g.nodes[0]?.t).toBe('Ava Torres'); // highest degree first
    const avaMars = g.links.find((l) => [l.s, l.t].sort().join() === [idx('Ava Torres'), idx('Project MARS')].sort().join());
    expect(avaMars).toMatchObject({ w: 2, r: 'involved_in,mentions' });
    expect(g.nodes.find((n) => n.t === 'Ghost Co')).toMatchObject({ g: 1, d: 0 });
    expect(g.nodes.find((n) => n.t === 'Pat Rivera')).toMatchObject({ k: 'mention', d: 1 });
    expect(g.nodes.find((n) => n.t === 'Ava Torres')).toMatchObject({ email: 'ava@northwind.example', phone: '+15550100101', org: 'Northwind Foods', due: '2026-10-31' });
    expect(graphData(buildModel(fixture(), TODAY), { contactInfo: false }).nodes.some((n) => n.email || n.phone)).toBe(false);
  });
});

describe('edits', () => {
  it('validates the edit form and builds a patch', () => {
    const ok = validatePersonEdit({ job_title: ' VP ', department: ' Plant 3 ', location: '', preferred_channel: 'email', cadence_days: '30', next_touch: '2026-12-01', how_met: '' });
    expect(ok).toEqual({ ok: true, patch: { job_title: 'VP', department: 'Plant 3', location: '', preferred_channel: 'email', cadence_days: 30, next_touch: '2026-12-01', how_met: '' } });
    const bad = validatePersonEdit({ job_title: '', department: '', location: '', preferred_channel: '', cadence_days: 'monthly', next_touch: '12/01/2026', how_met: '' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(['cadence_days', 'next_touch']);
    expect(validatePersonEdit({ job_title: '', department: '', location: '', preferred_channel: '', cadence_days: '', next_touch: '2026-02-30', how_met: '' }).ok).toBe(false);
  });
  it('logging a touch sets last_touch and clears a next_touch that has passed', () => {
    const p = fixture().people[1]!; // Ben, next_touch today
    const w = touchWrites(p.entity, p, TODAY, 'Call', '  Talked about Q1  ');
    expect(w.interaction).toEqual({ entity: E.ben, occurred_on: TODAY, kind: 'Call', summary: 'Talked about Q1', source: 'contacts-app' });
    expect(w.personPatch).toEqual({ last_touch: TODAY, next_touch: '' });
    expect(touchWrites(E.ava, fixture().people[0]!, TODAY, 'Email', '').personPatch).toEqual({ last_touch: TODAY });
    // A linked name with no contact record can still be logged (interaction only).
    expect(touchWrites(E.ghost, undefined, TODAY, 'Call', '')).toEqual({ interaction: { entity: E.ghost, occurred_on: TODAY, kind: 'Call', summary: '', source: 'contacts-app' }, personPatch: null });
  });
});

describe('cards v0.2', () => {
  // Santiago-style case: works at B37, is its primary contact and is mentioned in its note.
  function v2(): Raw {
    const raw = fixture();
    const S = id('santiago'), B = id('b37'), ROLE = id('dirstrat'), BBU = id('bbu'), PLANT = id('plantlead');
    raw.entities.push(
      { id: S, kind: 'person', title: 'Santiago Sanchez Badia' },
      { id: B, kind: 'organization', title: 'B37' },
      { id: ROLE, kind: 'role', title: 'Director of Strategy (BBU)' },
      { id: BBU, kind: 'organization', title: 'Bimbo Bakeries' },
      { id: PLANT, kind: 'person', title: 'Pia Plant' },
    );
    raw.people.push(
      { id: id('psant'), entity: S, display_name: 'Santiago Sanchez Badia', job_title: 'CEO', current_org: B },
      { id: id('ppia'), entity: PLANT, display_name: 'Pia Plant', job_title: 'Plant Manager', department: 'Manufacturing', current_org: BBU, alma_mater: E.uni },
    );
    raw.people[0] = { ...raw.people[0]!, department: 'Operations' };
    raw.nodes.push({ id: id('nrole'), entity: ROLE, node_type: 'role', org: BBU, start_date: '2015-01-01', end_date: '2018-06-30' });
    raw.edges.push(
      { id: id('s1'), source: S, target: B, relation: 'works_at', origin: 'frontmatter' },
      { id: id('s2'), source: B, target: S, relation: 'primary_contact', origin: 'frontmatter' },
      { id: id('s3'), source: B, target: S, relation: 'mentions', origin: 'body' },
      { id: id('s4'), source: S, target: ROLE, relation: 'listed_under', origin: 'outline' },
      { id: id('s5'), source: PLANT, target: BBU, relation: 'works_at', origin: 'frontmatter' },
      { id: id('s6'), source: E.ava, target: BBU, relation: 'worked_at', origin: 'frontmatter' },
      { id: id('s7'), source: PLANT, target: ROLE, relation: 'listed_under', origin: 'outline' },
    );
    return raw;
  }
  const S = id('santiago'), B = id('b37'), BBU = id('bbu'), PLANT = id('plantlead');

  it('one row per person per organization, relations merged, "mentioned" dropped next to stronger links', () => {
    const m = buildModel(v2(), TODAY);
    const rows = consolidatedLinks(m, B);
    expect(rows.map((r) => [r.entity.title, r.labels])).toEqual([['Santiago Sanchez Badia', ['current', 'primary contact']]]);
    const card = cardView(m, B);
    expect(card.sections.find((x) => x.key === 'people')?.items).toEqual([{ entity: m.entities.get(S), sub: 'CEO · current · primary contact' }]);
  });

  it('company cards show titles and group people by department when any have one; former people last', () => {
    const m = buildModel(v2(), TODAY);
    const people = cardView(m, BBU).sections.find((x) => x.key === 'people')!.items;
    expect(people.map((i) => [i.entity.title, i.sub, i.group])).toEqual([
      ['Pia Plant', 'Plant Manager · current', 'Manufacturing'],
      ['Ava Torres', 'Director of Ops · former', 'Former'],
    ]);
  });

  it('roles are a "Known from" note with dates, not a relationship section', () => {
    const m = buildModel(v2(), TODAY);
    const card = cardView(m, S);
    expect(card.knownFrom.map((k) => [k.entity.title, k.when])).toEqual([['Director of Strategy (BBU)', '2015–2018']]);
    expect(card.sections.flatMap((x) => x.items.map((i) => i.entity.kind))).not.toContain('role');
  });

  it('person cards: organizations, alma mater with fellow alumni, projects in their own section', () => {
    const m = buildModel(v2(), TODAY);
    const ava = cardView(m, E.ava);
    expect(ava.sections.map((x) => x.key)).toEqual(['orgs', 'projects']);
    expect(ava.sections[0]!.items.map((i) => [i.entity.title, i.sub])).toEqual([['Northwind Foods', 'current · Operations'], ['Bimbo Bakeries', 'former']]);
    expect(ava.sections[1]!.items.map((i) => i.entity.title)).toEqual(['Project MARS']);
    expect(ava.almaMater.map((a) => [a.school.title, a.fellows.map((f) => f.title)])).toEqual([['Lakeside University', ['Pia Plant']]]);
    expect(alumniOf(m, E.uni).map((e) => e.title)).toEqual(['Ava Torres', 'Pia Plant']);
  });

  it('shared background covers work, not schools or roles', () => {
    const m = buildModel(v2(), TODAY);
    const pia = sharedWork(m, PLANT);
    expect(pia.map((s) => [s.entity.title, s.via])).toEqual([['Ava Torres', ['Bimbo Bakeries']]]); // not via Lakeside, not via the role
  });
});

describe('cadence presets', () => {
  it('labels presets and custom values', () => {
    expect([cadenceLabel(0), cadenceLabel(null), cadenceLabel(14), cadenceLabel(90), cadenceLabel(365), cadenceLabel(45)]).toEqual(['Off', 'Off', '2 weeks', 'Quarterly', 'Yearly', 'Every 45 days']);
  });
});

describe('0.3.0', () => {
  it('a logged touch clears any pending next touch, not only a past one', () => {
    const p = { ...fixture().people[0]!, next_touch: addDays(TODAY, 3) };
    expect(touchWrites(p.entity, p, TODAY, 'Call', '').personPatch).toEqual({ last_touch: TODAY, next_touch: '' });
  });

  it('"Off" takes a contact out of the queue even with a next touch set; next-touch dates are not repeated under dates', () => {
    const raw = fixture();
    raw.people[1] = { ...raw.people[1]!, no_reach_out: true }; // Ben: next_touch today
    raw.dates.push({ id: id('dnext'), entity: E.cy, kind: 'next_touch', year: 2026, month: 12, day: 3, recurring: false });
    const m = buildModel(raw, TODAY);
    expect(m.reach.get(E.ben)).toMatchObject({ due: null, health: 'none' });
    expect(dueList(m).map((r) => r.entity.title)).toEqual(['Ava Torres', 'Cy Lund']);
    expect(upcomingDates(m, 30).map((d) => d.title)).not.toContain('Cy Lund');
  });

  it('departments live on the organization; a person can be in different departments at different organizations', () => {
    const raw = fixture();
    let depts = withDepartment(null, E.ava, 'Operations');
    depts = withDepartment(depts, E.cy, 'Sales');
    depts = withDepartment(depts, E.cy, 'operations'); // moves Cy, matches the existing name
    expect(depts).toEqual([{ name: 'Operations', people: [E.ava, E.cy] }]);
    raw.organizations[0] = { ...raw.organizations[0]!, departments: depts };
    raw.people[0] = { ...raw.people[0]!, department: 'Old field' };
    const m = buildModel(raw, TODAY);
    expect(departmentOf(m, E.nw, E.ava)).toBe('Operations'); // the organization's list wins
    expect(departmentOf(m, E.uni, E.ava)).toBeNull();
    expect(withDepartment(depts, E.ava, null)).toEqual([{ name: 'Operations', people: [E.cy] }]);
  });

  it('shared background: department/project first, then organization; a far-away shared school is surprising', () => {
    const raw = fixture();
    const Z = id('zoe'), Q = id('quinn');
    raw.entities.push({ id: Z, kind: 'person', title: 'Zoe Far' }, { id: Q, kind: 'person', title: 'Quinn Near' });
    raw.people.push({ id: id('pzoe'), entity: Z, display_name: 'Zoe Far' }, { id: id('pquinn'), entity: Q, display_name: 'Quinn Near' });
    raw.edges.push(
      { id: id('z1'), source: Z, target: E.uni, relation: 'alumnus_of', origin: 'frontmatter' }, // Zoe only shares the school
      { id: id('q1'), source: Q, target: E.uni, relation: 'alumnus_of', origin: 'frontmatter' },
      { id: id('q2'), source: Q, target: E.mars, relation: 'involved_in', origin: 'outline' }, // Quinn also shares a project
      { id: id('c1'), source: E.cy, target: E.nw, relation: 'works_at', origin: 'frontmatter' },
    );
    raw.organizations[0] = { ...raw.organizations[0]!, departments: [{ name: 'Operations', people: [E.ava, E.cy] }] };
    const rows = sharedBackground(buildModel(raw, TODAY), E.ava);
    const by = Object.fromEntries(rows.map((r) => [r.entity.title, r]));
    const rank = rows.map((r) => (r.tier === 1 ? 0 : r.surprising ? 1 : 2));
    expect(rank).toEqual([...rank].sort()); // department/project first, then surprising, then the rest
    expect(by['Cy Lund']).toMatchObject({ tier: 1, reasons: expect.arrayContaining(['Operations at Northwind Foods']) });
    expect(by['Quinn Near']).toMatchObject({ tier: 1, surprising: null });
    expect(by['Zoe Far']).toMatchObject({ tier: 2, surprising: 'went to Lakeside University' });
  });

  it('seniority and vault extras (pets etc.) are shown as written', () => {
    expect(seniorityOf({ id: 'x', kind: 'person', title: 'A', seniority: 'C-Suite' })).toBe('C-Suite');
    expect(seniorityOf({ id: 'x', kind: 'person', title: 'A', seniority: 'manager' })).toBe('Manager');
    expect(seniorityOf({ id: 'x', kind: 'person', title: 'A', tier_raw: 'Mamager' })).toBe('Mamager');
    expect(vaultAttributes({ id: 'x', kind: 'person', title: 'A', attributes: [{ key: 'pets', ordinal: 1, value: 'Biscuit (dog)' }, { key: 'pets', ordinal: 0, value: '[[Milo]]' }, { key: 'favorite_food', ordinal: 0, value: 'Tacos' }] })).toEqual([['Pets', 'Milo, Biscuit (dog)'], ['Favorite food', 'Tacos']]);
  });
});

describe('0.4.0 reach', () => {
  it('offers call/text/WhatsApp from a valid E.164 phone, LinkedIn from a linkedin.com URL, email from a valid address', () => {
    const raw = fixture();
    raw.points.push(
      { id: id('cp3'), entity: E.ava, channel: 'linkedin', value: 'https://www.linkedin.com/in/ava', value_norm: 'https://www.linkedin.com/in/ava', is_valid: true },
      { id: id('cp4'), entity: E.ben, channel: 'phone', value: '555', value_norm: '555', is_valid: true }, // not E.164: nothing offered
    );
    const m = buildModel(raw, TODAY);
    expect(reachTargets(m, E.ava).map((t) => t.channel)).toEqual(['call', 'text', 'whatsapp', 'linkedin', 'email']);
    expect(reachTargets(m, E.ben)).toEqual([]);
    expect(launchUrl({ channel: 'whatsapp', label: 'WhatsApp', value: '+1 (555) 010-0101' })).toBe('https://wa.me/15550100101');
    expect(launchUrl({ channel: 'email', label: 'Email', value: 'ava@northwind.example' }, null)).toBe('mailto:ava@northwind.example');
  });
  it('opens every account through the mail app chooser and says which app and From to pick (D10 2026-11-29)', () => {
    const t = { channel: 'email', label: 'Email', value: 'ava@northwind.example' } as const;
    const gmail = { id: 'i1', label: 'Baypath', kind: 'email', address: 'b@baypath.example', opener: 'gmail_app' } as const;
    const outlook = { id: 'i2', label: 'Milford', kind: 'email', address: 'm@milford.example', opener: 'outlook_app' } as const;
    for (const acct of [gmail, outlook, { ...outlook, opener: 'outlook_web' as const }]) expect(launchUrl(t, acct)).toBe('mailto:ava@northwind.example');
    expect([openerApp('gmail_web'), openerApp('outlook_web'), openerApp('mailto')]).toEqual(['gmail', 'outlook', 'default']);
    expect(fromReminder(outlook)).toBe('Pick Outlook, then set From to m@milford.example before you send.');
    expect(fromReminder(gmail)).toBe('Pick Gmail, then set From to b@baypath.example before you send.');
    expect(fromReminder({ ...gmail, opener: 'mailto' })).toBe('Opens your mail app. Set From to b@baypath.example before you send.');
    expect(fromReminder(null)).toBeNull();
  });
  it('preselects the account remembered for the person, else the first', () => {
    const raw = fixture();
    raw.identities = [
      { id: 'i2', label: 'Milford', kind: 'email', address: 'm@milford.example', opener: 'outlook_web', sort: 1 },
      { id: 'i1', label: 'Baypath', kind: 'email', address: 'b@baypath.example', opener: 'gmail_web', sort: 0 },
    ];
    raw.people[1] = { ...raw.people[1]!, preferred_identity: 'i2' };
    const m = buildModel(raw, TODAY);
    expect(identityFor(m, E.ava)?.label).toBe('Baypath');
    expect(identityFor(m, E.ben)?.label).toBe('Milford');
  });
});

describe('0.4.3 new contact from a calendar attendee', () => {
  it('reads the prefill route, trimming and refusing a bad email', () => {
    expect(parseNewRoute('/new?name=%20Ava%20Torres%20&email=AVA%40Northwind.example')).toEqual({ name: 'Ava Torres', email: 'ava@northwind.example' });
    expect(parseNewRoute('/new?name=Bob&email=not-an-email')).toEqual({ name: 'Bob', email: '' });
    expect(parseNewRoute('/new')).toEqual({ name: '', email: '' });
    expect(parseNewRoute('/person/abc')).toBeNull();
  });

  it('builds entity, person and primary email records; finds an existing email first', () => {
    const w = newContactWrites('  Mia   Lund ', 'Mia@Example.com');
    if (!w.ok) throw new Error(w.error);
    expect(w.entity).toEqual({ kind: 'person', kind_source: 'default', title: 'Mia Lund', title_key: 'mia lund' });
    expect(w.person('e1')).toEqual({ entity: 'e1', display_name: 'Mia Lund' });
    expect(w.point!('e1')).toMatchObject({ entity: 'e1', channel: 'email', value_norm: 'mia@example.com', is_primary: true, is_valid: true });
    expect(newContactWrites('', 'x@y.z')).toEqual({ ok: false, error: 'Enter a name.' });
    expect(newContactWrites('X', 'bad')).toMatchObject({ ok: false });
    const ok = newContactWrites('No Email', '');
    expect(ok.ok && ok.point).toBeNull();
    const raw = fixture();
    raw.points.push({ id: 'cpx000000000001', entity: E.ava, channel: 'email', value: 'Ava@Home.example', value_norm: 'ava@home.example', is_valid: true });
    const m = buildModel(raw, TODAY);
    expect(entityWithEmail(m, 'AVA@home.example')).toBe(E.ava);
    expect(entityWithEmail(m, 'nobody@x.example')).toBeNull();
  });
});


describe('0.5.0 contexts, phone contacts, export', () => {
  const ctx = (id: string, name: string, network: 'work' | 'professional' | 'personal', orgs: string[] = [], sort = 0) => ({ id, name, network, orgs, sort });
  function withContexts(): Raw {
    const raw = fixture();
    raw.contexts = [ctx('cwork', 'Northwind', 'work', [E.nw], 0), ctx('cgen', 'General', 'professional', [], 5), ctx('cper', 'Personal', 'personal', [], 6)];
    raw.memberships = [{ id: 'm1', person: E.dee, context: 'cper', primary: true }, { id: 'm2', person: E.dee, context: 'cgen', primary: false }];
    return raw;
  }
  it('suggests the first context whose organizations a person is linked to, else General; never for someone already placed', () => {
    const m = buildModel(withContexts(), TODAY);
    expect(suggestContext(m, E.ava)?.name).toBe('Northwind'); // works at Northwind
    expect(suggestContext(m, E.cy)?.name).toBe('Northwind'); // worked there
    expect(suggestContext(m, E.ben)?.name).toBe('General');
    expect(suggestContext(m, E.dee)).toBeNull();
    expect(primaryContext(m, E.dee)?.name).toBe('Personal');
  });
  it('the lens filters people by membership and organizations by context', () => {
    const m = buildModel(withContexts(), TODAY);
    const ent = (id: string) => m.entities.get(id)!;
    expect(inLens(m, ent(E.dee), { network: 'personal', context: null })).toBe(true);
    expect(inLens(m, ent(E.dee), { network: 'work', context: null })).toBe(false);
    expect(inLens(m, ent(E.dee), { network: null, context: 'cgen' })).toBe(true);
    expect(inLens(m, ent(E.nw), { network: 'work', context: null })).toBe(true);
    expect(inLens(m, ent(E.mars), { network: 'work', context: null })).toBe(false);
    expect(inLens(m, ent(E.mars), { network: null, context: null })).toBe(true);
  });
  it('matches phone contacts by phone, then email, then exact name, and lists only what is new', () => {
    const m = buildModel(fixture(), TODAY);
    expect([toE164('(555) 010-0101'), toE164('+44 20 7946 0000'), toE164('12345')]).toEqual(['+15550100101', '+442079460000', null]);
    const byPhone = matchPhoneContact(m, { id: '1', name: 'A T', phones: ['555-010-0101', '508 555 0199'], emails: ['AVA@northwind.example'] });
    expect(byPhone).toMatchObject({ matchedBy: 'phone', newPhones: ['+15085550199'], newEmails: [] });
    expect(byPhone.person?.title).toBe('Ava Torres');
    expect(matchPhoneContact(m, { id: '2', name: 'x', phones: [], emails: ['ava@northwind.example'] }).matchedBy).toBe('email');
    expect(matchPhoneContact(m, { id: '3', name: 'Cy  Lund', phones: ['555 010 0303'], emails: [] })).toMatchObject({ matchedBy: 'name', newPhones: ['+15550100303'] });
    expect(matchPhoneContact(m, { id: '4', name: 'Nobody New', phones: [], emails: [] }).person).toBeNull();
  });
  it('exports CSV safe for spreadsheets, and Markdown', () => {
    const raw = withContexts();
    raw.entities.push({ id: id('evil'), kind: 'person', title: '=HYPERLINK("x")' });
    const m = buildModel(raw, TODAY);
    const csv = exportCsv(m);
    expect(csv.split('\r\n')[0]).toBe('Name,Job title,Organization,Department,Contexts,Seniority,Emails,Phones,LinkedIn,Cadence (days),Last touch,Next due');
    expect(csv).toContain('"\'=HYPERLINK(""x"")"');
    expect(csv).toContain('Ava Torres,Director of Ops,Northwind Foods,,,,ava@northwind.example,+15550100101,,30,2026-10-01,2026-10-31');
    expect(csv).toContain('Dee Marsh,,,,Personal › Personal; Professional › General');
    const md = exportMarkdown(m);
    expect(md).toContain('## Ava Torres');
    expect(md).toContain('- **email:** ava@northwind.example');
  });
  it('escapes Markdown in the export: backslash first, then emphasis, code, links, HTML, pipes and line breaks', () => {
    const raw = withContexts();
    raw.entities.push({ id: id('evil5'), kind: 'person', title: 'Zed **Bold** [x](https://evil.example) <img src=x> `c` \\| #1\nLine2' });
    raw.points.push({ id: id('cp9'), entity: id('evil5'), channel: 'email', value: 'z\\_q@x.example\r\n<script>', value_norm: '', is_valid: true });
    const md = exportMarkdown(buildModel(raw, TODAY));
    expect(md).toContain('## Zed \\*\\*Bold\\*\\* \\[x\\](https://evil.example) \\<img src=x\\> \\`c\\` \\\\\\|  1 Line2\n');
    expect(md).toContain('- **email:** z\\\\\\_q@x.example \\<script\\>\n');
    expect(mdInline('a\\|b')).toBe('a\\\\\\|b');
  });
});

describe('0.5.0 CSV guard', () => {
  it('keeps phone numbers intact and neutralizes formula payloads', () => {
    const raw = fixture();
    raw.entities.push({ id: id('evil2'), kind: 'person', title: '+cmd|calc' }, { id: id('evil3'), kind: 'person', title: '-2+3' }, { id: id('evil4'), kind: 'person', title: '@SUM(A1)' });
    const csv = exportCsv(buildModel(raw, TODAY));
    expect(csv).toContain(',+15550100101,');
    expect(csv).toContain("\n'+cmd|calc,");
    expect(csv).toContain("\n'-2+3,");
    expect(csv).toContain("\n'@SUM(A1),");
  });
});

describe('0.7.0: profile from the migrated YAML', () => {
  const withYaml = () => {
    const raw = fixture();
    raw.entities = raw.entities.map((e) =>
      e.id === E.ava
        ? {
            ...e,
            seniority: 'c_suite',
            frontmatter: {
              type: 'contact',
              first_name: 'Ava',
              title: 'Old title from the vault',
              email: 'old@northwind.example',
              current_organization: '[[Northwind Foods]]',
              former_organizations: ['[[Contoso Logistics]]', 'Globex'],
              tier: 'Mamager',
              cadence_days: 30,
              Pet_type: 'Dog',
              linkedin: '[profile](https://linkedin.example/in/ava)',
              whatsapp: null,
              topics_of_interest: [],
              campaigns: ['Spring Gala'],
            },
          }
        : e,
    );
    return buildModel(raw, TODAY);
  };

  it('lists the YAML fields in their order with live values for app-owned fields, skipping empty and bookkeeping fields', () => {
    expect(profileRows(withYaml(), E.ava)).toEqual([
      ['Job title', 'Director of Ops'],
      ['Email', 'ava@northwind.example'],
      ['Organization', 'Northwind Foods'],
      ['Former organizations', 'Contoso Logistics, Globex'],
      ['Seniority', 'C-Suite'],
      ['Pet type', 'Dog'],
      ['Linkedin', 'profile'],
      ['Campaigns', 'Spring Gala'],
      ['Phone', '+15550100101'],
    ]);
  });

  it('builds a profile for contacts without YAML from live fields', () => {
    const m = buildModel(fixture(), TODAY);
    expect(profileRows(m, E.ava)).toEqual([
      ['Job title', 'Director of Ops'],
      ['Organization', 'Northwind Foods'],
      ['Email', 'ava@northwind.example'],
      ['Phone', '+15550100101'],
    ]);
    expect(profileRows(m, E.cy)).toEqual([]);
  });

  it('puts the profile in the graph panel data, without contact details when asked', () => {
    const m = withYaml();
    const node = graphData(m).nodes.find((n) => n.id === E.ava)!;
    expect(node.info?.[0]).toEqual(['Job title', 'Director of Ops']);
    const bare = graphData(m, { contactInfo: false }).nodes.find((n) => n.id === E.ava)!;
    expect(bare.info?.some(([k]) => k === 'Email' || k === 'Phone' || k === 'Linkedin')).toBe(false);
  });

  it('formats YAML values', () => {
    expect(yamlText(['[[A|alias]]', '', 'B'])).toBe('A, B');
    expect(yamlText(true)).toBe('Yes');
    expect(yamlText({ dog: 'Rex', cat: null })).toBe('dog: Rex; cat: ');
  });

  it('offers the unmapped YAML fields for quick edit', () => {
    const e = withYaml().entities.get(E.ava)!;
    expect(editableYamlFields(e).map((f) => [f.key, f.value, f.list])).toEqual([
      ['former_organizations', 'Contoso Logistics, Globex', true],
      ['Pet_type', 'Dog', false],
      ['linkedin', 'profile', false],
      ['whatsapp', '', false],
      ['topics_of_interest', '', true],
      ['campaigns', 'Spring Gala', true],
    ]);
  });
});

describe('0.7.0: quick edit', () => {
  const m = buildModel(fixture(), TODAY);
  const base = (over: Partial<QuickEdit> = {}): QuickEdit => ({ name: 'Ava Torres', job_title: 'Director of Ops', organization: 'Northwind Foods', seniority: '', email: 'ava@northwind.example', phone: '(555) 010-0101', location: '', yaml: {}, newKey: '', newValue: '', ...over });

  it('writes nothing when nothing changed', () => {
    const r = planQuickEdit(m, E.ava, base());
    expect(r).toEqual({ ok: true, plan: { entityPatch: null, personPatch: null, newOrg: null, email: null, phone: null } });
  });

  it('renames, sets the level, links an existing organization and replaces the primary email', () => {
    const r = planQuickEdit(m, E.ava, base({ name: ' Ava  Torres-Ng ', seniority: 'vp', organization: 'lakeside university', email: 'AVA@new.example' }));
    expect(r.ok && r.plan).toEqual({
      entityPatch: { title: 'Ava Torres-Ng', title_key: 'ava torres-ng', seniority: 'vp' },
      personPatch: { display_name: 'Ava Torres-Ng', current_org: E.uni },
      newOrg: null,
      email: { pointId: id('cp1'), value: 'ava@new.example' },
      phone: null,
    });
  });

  it('creates an organization that is not there yet, adds a phone and a new YAML field', () => {
    const r = planQuickEdit(m, E.cy, { ...base({ name: 'Cy Lund', job_title: '', organization: 'Fabrikam', email: '', phone: '+1 555 010 0199', newKey: 'Pet type', newValue: 'Cat' }) });
    expect(r.ok && r.plan).toMatchObject({ newOrg: 'Fabrikam', phone: { pointId: null, value: '+1 555 010 0199' }, entityPatch: { frontmatter: { Pet_type: 'Cat' } } });
  });

  it('rejects bad input', () => {
    const r = planQuickEdit(m, E.ava, base({ name: ' ', email: 'nope', phone: 'call me', seniority: 'boss', newValue: 'x' }));
    expect(r.ok ? null : Object.keys(r.errors).sort()).toEqual(['email', 'name', 'newKey', 'phone', 'seniority']);
  });
});

describe('0.7.0: building out the graph', () => {
  const m = buildModel(fixture(), TODAY);

  it('offers relations by type, person side first', () => {
    expect(linkRelations('person', 'organization')[0]).toBe('works_at');
    expect(linkRelations('organization', 'person')[0]).toBe('works_at');
    expect(linkRelations('person', 'person')[0]).toBe('knows');
    expect(linkRelations('project', 'person')[0]).toBe('involved_in');
    expect(linkRelations(null, 'person')).toEqual([]);
    expect(linkEdge(E.nw, 'organization', 'new', 'person', 'works_at')).toMatchObject({ source: 'new', target: E.nw, relation: 'works_at' });
    expect(linkEdge(E.ava, 'person', 'new', 'organization', 'works_at')).toMatchObject({ source: E.ava, target: 'new' });
  });

  it('reuses an entity with the same name instead of duplicating it, and refuses a link that exists', () => {
    const fresh = planLinkedAdd(m, E.nw, 'Gus Hale', 'person', 'works_at');
    expect(fresh.ok && [fresh.existing, fresh.title, fresh.edge!('x')]).toEqual([null, 'Gus Hale', { source: 'x', target: E.nw, relation: 'works_at', origin: 'frontmatter', field: 'supra-app' }]);
    const reuse = planLinkedAdd(m, E.nw, ' ben okafor ', 'person', 'works_at');
    expect(reuse.ok && reuse.existing).toBe(E.ben);
    expect(planLinkedAdd(m, E.nw, 'Ava Torres', 'person', 'works_at')).toEqual({ ok: false, error: 'Ava Torres is already linked that way.' });
    expect(planLinkedAdd(m, E.nw, 'Ava Torres', 'person', 'boss_of')).toMatchObject({ ok: false });
    expect(planLinkedAdd(m, null, 'Northwind Foods', 'organization', '')).toEqual({ ok: false, error: 'Northwind Foods is already in Contacts.' });
    expect(planLinkedAdd(m, null, '  ', 'person', '')).toMatchObject({ ok: false });
  });
});

describe('0.7.0: bulk cadence', () => {
  it('turns everyone Off, skipping people already Off', () => {
    const raw = fixture();
    raw.people = raw.people.map((p) => (p.entity === E.dee ? { ...p, no_reach_out: true, cadence_days: 0 } : p));
    const m = buildModel(raw, TODAY);
    const off = bulkCadencePatches(m, [E.ava, E.ben, E.cy, E.dee, E.nw], 0);
    expect(off.map((x) => x.id)).toEqual([id('p-ava'), id('p-ben'), id('p-cy')]);
    expect(off[0]!.patch).toEqual({ no_reach_out: true, cadence_days: 0, next_touch: '' });
    const after = buildModel({ ...raw, people: raw.people.map((p) => ({ ...p, ...(off.find((x) => x.id === p.id)?.patch ?? {}) })) }, TODAY);
    expect(dueList(after)).toEqual([]);
  });

  it('moves a group onto a cadence, skipping those already on it', () => {
    const m = buildModel(fixture(), TODAY);
    const r = bulkCadencePatches(m, [E.ava, E.cy, E.ben], 30);
    expect(r).toEqual([
      { id: id('p-cy'), patch: { no_reach_out: false, cadence_days: 30 } },
      { id: id('p-ben'), patch: { no_reach_out: false, cadence_days: 30 } },
    ]);
  });
});

describe('0.7.0: calendar add or update', () => {
  const m = buildModel(fixture(), TODAY);

  it('suggests people with the same name, first and last name, or surname and initial', () => {
    expect(similarPeople(m, 'Torres, Ava', 'ava.t@x.example')).toEqual([{ id: E.ava, why: 'Same name' }]);
    expect(similarPeople(m, 'Ava Maria Torres', '')).toEqual([{ id: E.ava, why: 'Same first and last name' }]);
    expect(similarPeople(m, 'B. Okafor', '')).toEqual([{ id: E.ben, why: 'Same surname and initial' }]);
    expect(similarPeople(m, '', 'cy.lund@x.example')).toEqual([{ id: E.cy, why: 'Same name' }]);
    expect(similarPeople(m, '', 'x@y.example')).toEqual([]);
    expect(personNameKey('Núñez, José')).toBe('jose nunez');
    expect(nameFromEmail('first.last@x')).toBe('first last');
  });

  it('parses the add-email route and writes the address once', () => {
    expect(parsePersonRoute('/person/abc?add_email=New%40X.example')).toEqual({ id: 'abc', addEmail: 'new@x.example' });
    expect(parsePersonRoute('/person/abc?add_email=bad')).toEqual({ id: 'abc', addEmail: '' });
    expect(parsePersonRoute('/new?x')).toBeNull();
    expect(addEmailWrite(m, E.ava, 'ava@northwind.example')).toBeNull();
    expect(addEmailWrite(m, E.ava, 'ava@home.example')).toMatchObject({ entity: E.ava, channel: 'email', value: 'ava@home.example', is_primary: false, source: 'calendar' });
    expect(addEmailWrite(m, E.ben, 'ben@x.example')).toMatchObject({ is_primary: true });
  });
});
