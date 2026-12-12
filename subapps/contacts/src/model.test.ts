import { describe, expect, it } from 'vitest';
import { scheduledLabel, profileRows, yamlText, editableYamlFields, planQuickEdit, planLinkedAdd, linkRelations, linkEdge, bulkCadencePatches, similarPeople, parsePersonRoute, addEmailWrite, nameFromEmail, personNameKey, type QuickEdit, suggestContext, inLens, primaryContext, matchPhoneContact, toE164, exportCsv, exportMarkdown, mdInline, entityWithEmail, newContactWrites, parseNewRoute, addDays, alumniOf, buildModel, cadenceLabel, reachTargets, launchUrl, identityFor, fromReminder, openerApp, departmentOf, withDepartment, sharedBackground, seniorityOf, vaultAttributes, cardView, consolidatedLinks, sharedWork, dueList, emptyRaw, graphData, healthOf, linkGroups, nextScheduled, search, sharedContext, touchWrites, upcomingDates, validatePersonEdit, proposedFactsFor, orgNewsFor, orgNewsSinceTouch, planOrgMentionAssociation, normalizeInterest, interestsRoster, interestConnections, enrichmentAchievements, nextTrailSuggestion, parseLinkedInShare, matchLinkedInShare, subtitle as subtitleOf, quietCandidates, quietLine, dailyOrder, seedHash, STALE_AFTER_DAYS, QUIET_LINE_SIZE, dismissedToday, planDismissToday, TODAY_DISMISS_FIELD, SUGGESTION_DISMISS_FIELD, currentOrgIds, planAddCurrentOrg, planRemoveCurrentOrg, orgsMentionedIn, buildSuggestions, quickUpdates, planAcceptSuggestion, planDismissSuggestion, QUICK_LOG_KINDS, quickLogPlan, quickLogNote, newRecordId, RECORD_ID_ALPHABET, RECORD_ID_LENGTH, type Raw, explicitLifeContexts, derivedLifeContexts, lifeContextsOf, toggleLifeContext, withLifeContexts, rankForContext, type LifeContext } from './model.ts';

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


describe('0.12.0 calendar context (Nick 2026-12-12)', () => {
  function withNetworks(): Raw {
    const raw = fixture();
    raw.contexts = [{ id: 'cwork', name: 'Northwind', network: 'work', orgs: [], sort: 0 }, { id: 'cpro', name: 'General', network: 'professional', orgs: [], sort: 1 }, { id: 'cper', name: 'Personal', network: 'personal', orgs: [], sort: 2 }];
    raw.memberships = [{ id: 'm1', person: E.dee, context: 'cper', primary: true }, { id: 'm2', person: E.dee, context: 'cpro' }, { id: 'm3', person: E.ben, context: 'cwork', primary: true }];
    return raw;
  }
  const tag = (raw: Raw, id: string, tags: unknown) => {
    raw.entities = raw.entities.map((e) => (e.id === id ? { ...e, tags } : e));
    return raw;
  };

  it('reads the owner\'s tags (any case, with or without #) in display order, and nothing when never set', () => {
    expect(explicitLifeContexts({ tags: ['#Context/Family', 'context/work', 'friends'] })).toEqual(['work', 'family']);
    expect(explicitLifeContexts({ tags: 'context/events' })).toEqual(['events']);
    expect(explicitLifeContexts({ tags: ['context/none'] })).toEqual([]);
    expect(explicitLifeContexts({ tags: ['friends'] })).toBeNull();
    expect(explicitLifeContexts({})).toBeNull();
  });

  it('suggests from network contexts at read time (Work and Professional to Work, Personal to Personal) and writes nothing', () => {
    const m = buildModel(withNetworks(), TODAY);
    expect(derivedLifeContexts(m, E.dee)).toEqual(['work', 'personal']);
    expect(lifeContextsOf(m, E.dee)).toEqual({ contexts: ['work', 'personal'], source: 'suggested' });
    expect(lifeContextsOf(m, E.ben)).toEqual({ contexts: ['work'], source: 'suggested' });
    expect(lifeContextsOf(m, E.ava)).toEqual({ contexts: [], source: 'none' });
  });

  it('the owner\'s choice wins over the suggestion, including an explicit "none"', () => {
    const m = buildModel(tag(tag(withNetworks(), E.dee, ['context/family']), E.ben, ['context/none']), TODAY);
    expect(lifeContextsOf(m, E.dee)).toEqual({ contexts: ['family'], source: 'set' });
    expect(lifeContextsOf(m, E.ben)).toEqual({ contexts: [], source: 'set' });
  });

  it('one tap toggles; saving keeps every other tag and records "none" when all are cleared', () => {
    expect(toggleLifeContext(['work', 'personal'], 'family')).toEqual(['work', 'personal', 'family']);
    expect(toggleLifeContext(['events', 'work'], 'work')).toEqual(['events']);
    expect(withLifeContexts(['friends', '#context/work', 'Context/Personal'], ['events', 'family'])).toEqual(['friends', 'context/family', 'context/events']);
    expect(withLifeContexts(['friends', 'context/work'], [])).toEqual(['friends', 'context/none']);
    expect(withLifeContexts(undefined, ['work'])).toEqual(['context/work']);
  });

  it('ranks same-context people first for a guest picker and hides nobody', () => {
    const people: { n: string; c: LifeContext[] }[] = [{ n: 'a', c: ['personal'] }, { n: 'b', c: ['work'] }, { n: 'c', c: [] }, { n: 'd', c: ['work', 'family'] }];
    expect(rankForContext(people, (p) => p.c, 'work').map((p) => p.n)).toEqual(['b', 'd', 'a', 'c']);
    expect(rankForContext(people, (p) => p.c, null).map((p) => p.n)).toEqual(['a', 'b', 'c', 'd']);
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

// ------------------------------------------------------------------ P2-5 S1: Model C health, circles, hubs, merge (P25-C1..C4, T-95)
import { circleOf, healthModel, formatRecency, executiveBadge, isExcludedHub, findDuplicatePairs, findMissingDetails, findOrphanedOrgs, planMerge, cadenceNote, CIRCLE_CADENCE, type MergeWrite } from './model.ts';

const T = '2026-12-08';
function reachFor(relationship: string | undefined, lastTouch: string | undefined, extra: Record<string, unknown> = {}) {
  const raw = emptyRaw();
  raw.entities = [{ id: 'e1', kind: 'person', title: 'Pat Example', relationship }];
  raw.people = [{ id: 'p1', entity: 'e1', display_name: 'Pat Example', last_touch: lastTouch, ...extra }];
  const m = buildModel(raw, T);
  return m.reach.get('e1')!;
}

describe('P25-C1 circles and Model C health', () => {
  it('normalizes the circle and knows the defaults', () => {
    const c = (relationship?: string) => circleOf({ id: 'x', kind: 'person', title: 'x', relationship });
    expect(['Inner', ' acolyte ', 'ACTIVE', 'warm', 'Network circle', 'dormant', 'friend', undefined].map(c)).toEqual(['inner', 'acolyte', 'active', 'warm', 'network', 'dormant', null, null]);
    expect(CIRCLE_CADENCE).toEqual({ inner: 21, acolyte: 180, active: 45, warm: 120, network: 365, dormant: null });
  });

  it('scores inner by ratio of days since touch to 21 days', () => {
    const at = (days: number) => healthModel(reachFor('inner', addDays(T, -days)), T);
    expect(at(16)).toMatchObject({ state: 'strong', cadenceDays: 21, isTrusted: true });
    expect(at(17).state).toBe('cooling');
    expect(at(24).state).toBe('cooling');
    expect(at(25)).toMatchObject({ state: 'at-risk', overdueDays: 4, label: 'At Risk', detail: 'overdue by 4 days' });
  });

  it('gives acolytes a 180 day rhythm and a gentle 0.81-1.50 cooling band, with inner-level trust', () => {
    const at = (days: number) => healthModel(reachFor('acolyte', addDays(T, -days)), T);
    expect(at(144).state).toBe('strong');
    expect(at(145)).toMatchObject({ state: 'cooling', isTrusted: true, detail: 'check-in due, no rush' });
    expect(at(270).state).toBe('cooling');
    expect(at(271).state).toBe('at-risk');
    expect(healthModel(reachFor('warm', addDays(T, -271)), T).state).toBe('at-risk'); // warm is 120 d
  });

  it('uses 45 / 120 / 365 day defaults for active, warm and network; a set cadence wins', () => {
    expect(healthModel(reachFor('active', addDays(T, -50)), T)).toMatchObject({ state: 'cooling', cadenceDays: 45, isTrusted: false });
    expect(healthModel(reachFor('warm', addDays(T, -50)), T)).toMatchObject({ state: 'strong', cadenceDays: 120 });
    expect(healthModel(reachFor('network', addDays(T, -300)), T)).toMatchObject({ state: 'cooling', cadenceDays: 365 });
    const own = healthModel(reachFor('network', addDays(T, -20), { cadence_days: 14 }), T);
    expect(own).toMatchObject({ state: 'at-risk', cadenceDays: 14 });
    expect(cadenceNote(own, reachFor('network', addDays(T, -20), { cadence_days: 14 }))).toBe('Every 14 days, set by you');
    expect(cadenceNote(healthModel(reachFor('acolyte', T), T), reachFor('acolyte', T))).toBe('Every 180 days, from Acolyte');
  });

  it('is unscheduled with no touch, no rhythm or reach-out off, and dormant is exempt', () => {
    expect(healthModel(reachFor('inner', undefined), T).state).toBe('unscheduled');
    expect(healthModel(reachFor(undefined, addDays(T, -5)), T).state).toBe('unscheduled'); // no circle, no cadence
    expect(healthModel(reachFor('inner', addDays(T, -5), { no_reach_out: true }), T).state).toBe('unscheduled');
    expect(healthModel(reachFor(undefined, addDays(T, -5), { cadence_days: 30 }), T).state).toBe('strong');
    expect(healthModel(reachFor('dormant', undefined), T)).toMatchObject({ state: 'dormant', label: 'Dormant' });
    expect(healthModel(reachFor('dormant', addDays(T, -900)), T).state).toBe('dormant');
  });
});

describe('P25-C2 row indicators', () => {
  it('formats time since last contact', () => {
    expect(formatRecency(T, T)).toEqual({ text: 'Today', sr: 'Last contact today' });
    expect(formatRecency('2027-01-01', T).text).toBe('Today'); // future clamps
    expect(formatRecency(addDays(T, -12), T)).toEqual({ text: '12d ago', sr: 'Last contact 12 days ago' });
    expect(formatRecency(addDays(T, -59), T).text).toBe('59d ago');
    expect(formatRecency(addDays(T, -120), T).text).toBe('4mo ago');
    expect(formatRecency(addDays(T, -364), T).text).toBe('11mo ago');
    expect(formatRecency(addDays(T, -365), T).text).toBe('1y ago');
    expect(formatRecency(addDays(T, -800), T).text).toBe('2y ago');
    expect(formatRecency(null, T)).toEqual({ text: 'Never', sr: 'Never contacted' });
  });

  it('badges only C-Suite, VP and Director', () => {
    const b = (seniority?: string, tier_raw?: string) => executiveBadge({ id: 'x', kind: 'person', title: 'x', seniority, tier_raw });
    expect([b('c_suite'), b('CSuite'), b('vp'), b('director'), b('manager'), b('individual'), b(undefined, 'Tier 2'), b()]).toEqual(['C-Suite', 'C-Suite', 'VP', 'Director', null, null, null, null]);
  });
});

describe('P25-C3 catch-all hubs', () => {
  it('recognizes the LinkedIn and Baypath variants only', () => {
    for (const t of ['LinkedIn', ' linkedin network ', 'LinkedIn Content', 'Baypath', 'BAYPATH  Content', 'Baypath Humane Society']) expect(isExcludedHub(t)).toBe(true);
    for (const t of ['Baypath Elementary', 'LinkedIn Learning Co', 'Northwind', '']) expect(isExcludedHub(t)).toBe(false);
  });

  it('keeps LinkedIn and Baypath hubs out of shared background but keeps real shared places', () => {
    const raw = emptyRaw();
    raw.entities = [
      { id: 'me', kind: 'person', title: 'Me Person' }, { id: 'li', kind: 'person', title: 'Li Friend' }, { id: 'bp', kind: 'person', title: 'Bay Friend' }, { id: 'nw', kind: 'person', title: 'Nora Work' },
      { id: 'hubLi', kind: 'organization', title: 'LinkedIn Network' }, { id: 'hubBp', kind: 'organization', title: 'Baypath Humane Society' }, { id: 'northwind', kind: 'organization', title: 'Northwind' },
      { id: 'proj', kind: 'project', title: 'Project Lark' }, { id: 'hubProj', kind: 'project', title: 'Baypath Content' },
    ];
    raw.people = ['me', 'li', 'bp', 'nw'].map((e) => ({ id: `p-${e}`, entity: e, display_name: e }));
    raw.edges = [
      ...['me', 'li'].map((s, i) => ({ id: `a${i}`, source: s, target: 'hubLi', relation: 'member_of' })),
      ...['me', 'bp'].map((s, i) => ({ id: `b${i}`, source: s, target: 'hubBp', relation: 'member_of' })),
      ...['me', 'bp'].map((s, i) => ({ id: `c${i}`, source: s, target: 'hubProj', relation: 'involved_in' })),
      ...['me', 'nw'].map((s, i) => ({ id: `d${i}`, source: s, target: 'northwind', relation: 'works_at' })),
      ...['me', 'nw'].map((s, i) => ({ id: `e${i}`, source: s, target: 'proj', relation: 'involved_in' })),
    ];
    const m = buildModel(raw, T);
    const rows = sharedBackground(m, 'me');
    expect(rows.map((r) => r.entity.id)).toEqual(['nw']); // li and bp only share excluded hubs
    expect(rows[0]!.reasons.sort()).toEqual(['Northwind', 'Project Lark']);
    // The explicit edges are untouched in the model.
    expect(m.out.get('me')!.length).toBe(5);
  });
});

describe('P25-C4 cleanup and lossless merge', () => {
  function mergeFixture() {
    const raw = emptyRaw();
    raw.entities = [
      { id: 'a', kind: 'person', title: 'Dana Whitfield', relationship: 'acolyte', aliases: ['D. Whitfield'], tags: ['finance'], body: 'Met in 2019.' },
      { id: 'b', kind: 'person', title: 'Dana M. Whitfield', relationship: 'warm', seniority: 'c_suite', aliases: ['dana w'], tags: ['Finance', 'board'], body: 'Prefers calls.‮' },
      { id: 'c', kind: 'person', title: 'Carl Other' },
      { id: 'nw', kind: 'organization', title: 'Northwind Capital' },
      { id: 'ctx', kind: 'project', title: 'Project Lark' },
    ];
    raw.people = [
      { id: 'pa', entity: 'a', display_name: 'Dana Whitfield', job_title: 'CFO', last_touch: '2026-11-28', cadence_days: 180 },
      { id: 'pb', entity: 'b', display_name: 'Dana M. Whitfield', job_title: 'Chief Financial Officer', current_org: 'nw', last_touch: '2026-10-29', location: 'Boston' },
      { id: 'pc', entity: 'c', display_name: 'Carl Other', current_org: 'nw' },
    ];
    raw.organizations = [{ id: 'on', entity: 'nw', name: 'Northwind Capital' }];
    raw.points = [
      { id: 'k1', entity: 'a', channel: 'email', value: 'dana@nw.com', value_norm: 'dana@nw.com', is_primary: true },
      { id: 'k2', entity: 'b', channel: 'email', value: 'Dana@NW.com', value_norm: 'dana@nw.com', is_primary: true },
      { id: 'k3', entity: 'b', channel: 'email', value: 'dana@work.com', value_norm: 'dana@work.com', is_primary: true },
    ];
    raw.interactions = [{ id: 'i1', entity: 'b', occurred_on: '2026-10-29', kind: 'Call' }, { id: 'i2', entity: 'b', occurred_on: '2026-09-01', kind: 'Email' }];
    raw.dates = [{ id: 'd1', entity: 'b', kind: 'birthday', month: 3, day: 4, recurring: true }];
    raw.contexts = [{ id: 'c1', name: 'FMCG', network: 'professional' }, { id: 'c2', name: 'General', network: 'professional' }];
    raw.memberships = [{ id: 'm1', person: 'a', context: 'c1', primary: true }, { id: 'm2', person: 'b', context: 'c1', primary: true }, { id: 'm3', person: 'b', context: 'c2' }];
    raw.mentions = [{ id: 'mn1', entity: 'c', parent: 'b', text: 'Dana' }];
    raw.edges = [
      { id: 'g1', source: 'a', target: 'nw', relation: 'works_at' },
      { id: 'g2', source: 'b', target: 'nw', relation: 'works_at' }, // duplicate once re-pointed
      { id: 'g3', source: 'a', target: 'b', relation: 'knows' }, // self-loop once merged
      { id: 'g4', source: 'c', target: 'b', relation: 'knows' },
      { id: 'g5', source: 'b', target: 'ctx', relation: 'involved_in' },
    ];
    return buildModel(raw, T);
  }
  const applyWrites = (rows: Record<string, Map<string, Record<string, unknown>>>, writes: MergeWrite[]) => {
    for (const w of writes) {
      const col = (rows[w.collection.replace('contacts_', '').replace('contact_points', 'points')] ??= new Map());
      if (w.op === 'delete') col.delete(w.id);
      else if (w.op === 'create') col.set(w.id, { id: w.id, ...w.data });
      else col.set(w.id, { ...col.get(w.id), ...w.data });
    }
  };

  it('plans a person merge: scalars, re-points, dedupes, notes, soft delete', () => {
    const m = mergeFixture();
    const r = planMerge(m, 'a', 'b', T);
    if (!r.ok) throw new Error(r.error);
    const p = r.plan;
    expect(p.counts).toMatchObject({ interactions: 2, dates: 1, points: 1, memberships: 1, mentions: 1, edges: 2, selfLoopsRemoved: 1, peopleMoved: 0 });
    expect(p.dropped).toEqual({ points: 1, edges: 1, memberships: 1 });
    const f = (k: string) => p.fields.find((x) => x.key === k)!;
    expect(f('job_title')).toMatchObject({ outcome: 'kept', result: 'CFO', conflict: true });
    expect(f('org')).toMatchObject({ outcome: 'added', result: 'Northwind Capital' });
    expect(f('location')).toMatchObject({ outcome: 'added', result: 'Boston' });
    expect(f('last_touch')).toMatchObject({ outcome: 'newer', result: '10d ago' });
    expect(f('circle')).toMatchObject({ outcome: 'kept', result: 'acolyte' });
    expect(f('seniority')).toMatchObject({ outcome: 'added', result: 'C-Suite' });
    const entityUpdate = p.writes.find((w) => w.op === 'update' && w.collection === 'contacts_entities' && w.id === 'a') as Extract<MergeWrite, { op: 'update' }>;
    expect(entityUpdate.data.aliases).toEqual(['D. Whitfield', 'dana w', 'Dana M. Whitfield']);
    expect(entityUpdate.data.tags).toEqual(['finance', 'board']);
    expect(entityUpdate.data.body).toBe('Met in 2019.\n\n--- Merged from Dana M. Whitfield, 2026-12-08 ---\n\nPrefers calls.');
    expect(p.notesPreview).toBe(entityUpdate.data.body);
    // Only the non-identical email moves and loses primary (A already has one); identical one is deleted.
    expect(p.writes).toContainEqual({ op: 'update', collection: 'contacts_contact_points', id: 'k3', data: { entity: 'a', is_primary: false } });
    expect(p.writes).toContainEqual({ op: 'delete', collection: 'contacts_contact_points', id: 'k2' });
    expect(p.writes).toContainEqual({ op: 'delete', collection: 'contacts_memberships', id: 'm2' });
    expect(p.writes).toContainEqual({ op: 'update', collection: 'contacts_memberships', id: 'm3', data: { person: 'a' } });
    expect(p.writes).toContainEqual({ op: 'delete', collection: 'contacts_edges', id: 'g3' });
    expect(p.writes).toContainEqual({ op: 'delete', collection: 'contacts_edges', id: 'g2' });
    expect(p.writes).toContainEqual({ op: 'update', collection: 'contacts_edges', id: 'g4', data: { source: 'c', target: 'a' } });
    expect(p.writes).toContainEqual({ op: 'update', collection: 'contacts_mentions', id: 'mn1', data: { parent: 'a' } });
    expect(p.writes).toContainEqual({ op: 'delete', collection: 'contacts_entities', id: 'b' });
    expect(p.writes).toContainEqual({ op: 'delete', collection: 'contacts_people', id: 'pb' });
    // Nothing still points at the absorbed record.
    for (const w of p.writes) if (w.op === 'update') expect(Object.values(w.data)).not.toContain('b');
  });

  it("honours 'Use B's value' and strips control and bidi characters from merged notes", () => {
    const m = mergeFixture();
    const r = planMerge(m, 'a', 'b', T, { job_title: true, circle: true });
    if (!r.ok) throw new Error(r.error);
    expect(r.plan.fields.find((x) => x.key === 'job_title')).toMatchObject({ outcome: 'b', result: 'Chief Financial Officer' });
    expect(r.plan.fields.find((x) => x.key === 'circle')).toMatchObject({ outcome: 'b', result: 'warm' });
    expect(r.plan.notesPreview).not.toMatch(/‮/);
  });

  it('undoWrites restores every record exactly', () => {
    const m = mergeFixture();
    const r = planMerge(m, 'a', 'b', T);
    if (!r.ok) throw new Error(r.error);
    const rows: Record<string, Map<string, Record<string, unknown>>> = {};
    const raw = { entities: m.entities, edges: [...m.out.values()].flat(), points: [...m.points.values()].flat(), memberships: [...m.memberships.values()].flat(), interactions: [...m.interactions.values()].flat() };
    rows.entities = new Map([...raw.entities].map(([k, v]) => [k, { ...v }]));
    rows.edges = new Map(raw.edges.map((x) => [x.id, { ...x }]));
    rows.points = new Map(raw.points.map((x) => [x.id, { ...x }]));
    rows.memberships = new Map(raw.memberships.map((x) => [x.id, { ...x }]));
    rows.interactions = new Map(raw.interactions.map((x) => [x.id, { ...x }]));
    rows.people = new Map([...m.personByEntity.values()].map((x) => [x.id, { ...x }]));
    const before = JSON.stringify(Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, [...v.entries()].sort()])));
    applyWrites(rows, r.plan.writes);
    expect(rows.entities!.has('b')).toBe(false);
    expect(rows.edges!.has('g3')).toBe(false);
    expect(rows.interactions!.get('i1')!.entity).toBe('a');
    applyWrites(rows, r.plan.undoWrites);
    const tracked = new Set(Object.keys(JSON.parse(before) as object));
    const after = JSON.stringify(Object.fromEntries(Object.entries(rows).filter(([k]) => tracked.has(k)).map(([k, v]) => [k, [...v.entries()].sort()])));
    const norm = (s: string) => JSON.parse(s) as Record<string, [string, Record<string, unknown>][]>;
    const strip = (o: Record<string, [string, Record<string, unknown>][]>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.map(([id, rec]) => [id, Object.fromEntries(Object.entries(rec).filter(([, x]) => x !== '' && !(Array.isArray(x) && !x.length)))])]));
    expect(strip(norm(after))).toEqual(strip(norm(before)));
  });

  it('merges organizations and moves their people', () => {
    const raw = emptyRaw();
    raw.entities = [
      { id: 'o1', kind: 'organization', title: 'Northwind Capital' }, { id: 'o2', kind: 'organization', title: 'Northwind Capital Inc' },
      { id: 'x', kind: 'person', title: 'Xi Lan' }, { id: 'y', kind: 'person', title: 'Yan Ma' },
    ];
    raw.organizations = [{ id: 'r1', entity: 'o1', name: 'Northwind Capital', website: 'https://nw.example' }, { id: 'r2', entity: 'o2', name: 'Northwind Capital Inc', industry: 'Finance', departments: [{ name: 'Ops', people: ['x'] }] }];
    raw.people = [{ id: 'px', entity: 'x', display_name: 'Xi Lan', current_org: 'o2' }, { id: 'py', entity: 'y', display_name: 'Yan Ma', alma_mater: 'o2' }];
    raw.edges = [{ id: 'e1', source: 'x', target: 'o2', relation: 'works_at' }, { id: 'e2', source: 'o2', target: 'o1', relation: 'related_to' }];
    const m = buildModel(raw, T);
    const r = planMerge(m, 'o1', 'o2', T);
    if (!r.ok) throw new Error(r.error);
    expect(r.plan.counts).toMatchObject({ peopleMoved: 1, edges: 1, selfLoopsRemoved: 1 });
    expect(r.plan.peopleMoving).toEqual(['Xi Lan']);
    expect(r.plan.fields.find((x) => x.key === 'industry')).toMatchObject({ outcome: 'added', result: 'Finance' });
    expect(r.plan.writes).toContainEqual({ op: 'update', collection: 'contacts_people', id: 'px', data: { current_org: 'o1' } });
    expect(r.plan.writes).toContainEqual({ op: 'update', collection: 'contacts_people', id: 'py', data: { alma_mater: 'o1' } });
    expect(r.plan.writes).toContainEqual({ op: 'update', collection: 'contacts_organizations', id: 'r1', data: { industry: 'Finance' } });
    expect(r.plan.writes).toContainEqual({ op: 'update', collection: 'contacts_organizations', id: 'r1', data: { departments: [{ name: 'Ops', people: ['x'] }] } });
    expect(r.plan.writes).toContainEqual({ op: 'delete', collection: 'contacts_organizations', id: 'r2' });
  });

  it('rejects invalid merges', () => {
    const m = mergeFixture();
    expect(planMerge(m, 'a', 'a', T).ok).toBe(false);
    expect(planMerge(m, 'a', 'nw', T).ok).toBe(false);
    expect(planMerge(m, 'a', 'zzz', T).ok).toBe(false);
    expect(planMerge(m, 'ctx', 'ctx', T).ok).toBe(false);
  });

  it('finds duplicate pairs, honours dismissals, and lists missing details and orphaned orgs', () => {
    const m = mergeFixture();
    const pairs = findDuplicatePairs(m);
    const dana = pairs.find((x) => x.kind === 'person' && [x.a.id, x.b.id].sort().join() === 'a,b')!;
    expect(dana.reason).toBe('Same email');
    expect(findDuplicatePairs(m, new Set([dana.key])).some((x) => x.key === dana.key)).toBe(false);
    const orgs = buildModel(Object.assign(emptyRaw(), {
      entities: [{ id: 'o1', kind: 'organization', title: 'Acme, Inc.' }, { id: 'o2', kind: 'organization', title: 'ACME' }, { id: 'o3', kind: 'organization', title: 'Solo Co' }, { id: 'o4', kind: 'organization', title: 'Other' }, { id: 'p', kind: 'person', title: 'Pia Quo' }],
      organizations: [{ id: 'r3', entity: 'o3', name: 'Solo Co', domain: 'solo.example' }, { id: 'r4', entity: 'o4', name: 'Other', domain: 'www.solo.example' }],
      people: [{ id: 'pp', entity: 'p', display_name: 'Pia Quo', current_org: 'o3' }],
    }), T);
    expect(findDuplicatePairs(orgs).map((x) => [x.kind, x.reason])).toEqual([['organization', 'Same name'], ['organization', 'Same website']]);
    expect(findOrphanedOrgs(orgs).map((e) => e.id)).toEqual(['o2', 'o1', 'o4']);
    expect(findMissingDetails(orgs)).toEqual([{ entity: orgs.entities.get('p'), reason: 'No email or phone' }]);
    // 0.10.0: Dana (a) works at Northwind through a works_at link, which now counts as a current organization.
    expect(findMissingDetails(m).map((x) => [x.entity.id, x.reason])).toEqual([['c', 'No email or phone']]);
  });
});

import { extractWikilinks, planWikilinkSync, sanitizeNoteText } from './model.ts';

describe('P25-C5 wikilinks and note safety', () => {
  const T2 = '2026-12-08';
  it('extracts unique targets in order, handling aliases and invalid names', () => {
    expect(extractWikilinks('See [[Ben Okafor]], [[Project MARS|the project]], [[ben  okafor]], [[]], [[ ]], [[|x]] and [[a]b]].')).toEqual(['Ben Okafor', 'Project MARS']);
    expect(extractWikilinks('multi [[line\nname]] none')).toEqual([]);
    expect(extractWikilinks('[[Zo‮e]]')).toEqual(['Zoe']);
  });
  it('sanitizes control and bidi characters, keeping newline and tab', () => {
    expect(sanitizeNoteText('a\u0000b\u0007\tc\nd‮e⁦f‏g\u009Fh\r\ni')).toBe('ab\tc\nde' + 'fgh\ni');
    expect(sanitizeNoteText('<script>alert(1)</script>')).toBe('<script>alert(1)</script>');
  });
  it('plans edges: adds new mentions, creates stubs, removes only stale body edges', () => {
    const raw = fixture();
    const m = buildModel(raw, T2);
    const plan = planWikilinkSync(m, E.ava, 'Lunch with [[Ben Okafor]] and [[Priya New]] at [[Northwind Foods]].');
    expect(plan.resolved.map((r) => [r.name, r.targetId, r.kind])).toEqual([['Ben Okafor', E.ben, 'person'], ['Northwind Foods', E.nw, 'organization']]);
    expect(plan.unresolved).toEqual(['Priya New']);
    expect(plan.createStubs).toEqual([{ name: 'Priya New', kind: 'person', title: 'Priya New', title_key: 'priya new', is_ghost: true }]);
    expect(plan.addEdges).toEqual([
      { source: E.ava, target: E.ben, relation: 'mentions', origin: 'body' },
      { source: E.ava, target: E.nw, relation: 'mentions', origin: 'body' },
    ]);
    // g6 (body, Ava → MARS) is no longer referenced; frontmatter/outline edges (g1, g3, g5) are never removed.
    expect(plan.removeEdgeIds).toEqual([id('g6')]);
  });
  it('does not duplicate an existing mention or link to itself', () => {
    const m = buildModel(fixture(), T2);
    const plan = planWikilinkSync(m, E.ava, '[[Project MARS]] [[Ava Torres]]');
    expect(plan.addEdges).toEqual([]);
    expect(plan.removeEdgeIds).toEqual([]);
    expect(planWikilinkSync(m, E.ava, '').removeEdgeIds).toEqual([id('g6')]);
  });
});

describe('scheduledLabel (CA-14c)', () => {
  it('reads a future next_touch as Scheduled · Day and never touches last_touch', () => {
    expect(scheduledLabel({ next_touch: '2026-12-09' }, '2026-12-08')).toBe('Scheduled · Wed');
    expect(scheduledLabel({ next_touch: '2026-12-08' }, '2026-12-08')).toBeNull();
    expect(scheduledLabel({}, '2026-12-08')).toBeNull();
  });
  it('prefers an upcoming meeting and words it with the 12-hour time', () => {
    expect(scheduledLabel({ next_touch: '' }, '2026-12-08', new Date(2026, 11, 10, 14, 30).getTime())).toBe('Scheduled · Thu 2:30 PM');
    expect(scheduledLabel({}, '2026-12-08', new Date(2026, 11, 7, 9, 0).getTime())).toBeNull();
  });
});

// ------------------------------------------------------------------ P2-5 S3: Discovery Graph v2 (P25-C6)
import { neighborhood } from './model.ts';

function graphFixture(): Raw {
  const raw = emptyRaw();
  const ids = { inner: id('gin'), aco: id('gaco'), reg: id('greg'), far: id('gfar'), nw: id('gnw'), li: id('gli'), bp: id('gbp'), proj: id('gproj') };
  raw.entities = [
    { id: ids.inner, kind: 'person', title: 'Ines Inner', relationship: 'Inner' },
    { id: ids.aco, kind: 'person', title: 'Aco Lyte', relationship: 'Acolyte' },
    { id: ids.reg, kind: 'person', title: 'Rey Regular', relationship: 'warm' },
    { id: ids.far, kind: 'person', title: 'Fay Faraway' },
    { id: ids.nw, kind: 'organization', title: 'Northwind Foods' },
    { id: ids.li, kind: 'organization', title: 'LinkedIn Network' },
    { id: ids.bp, kind: 'organization', title: 'Baypath Humane Society' },
    { id: ids.proj, kind: 'project', title: 'Project Lark' },
  ];
  raw.people = ['inner', 'aco', 'reg', 'far'].map((k) => ({ id: id(`p-${k}`), entity: ids[k as 'inner'], display_name: k, last_touch: '2026-11-20' }));
  const e = (n: number, source: string, target: string, relation: string) => ({ id: id(`ge${n}`), source, target, relation, origin: 'frontmatter' });
  raw.edges = [
    e(1, ids.inner, ids.nw, 'works_at'),
    e(2, ids.aco, ids.nw, 'works_at'),
    e(3, ids.reg, ids.proj, 'involved_in'),
    e(4, ids.inner, ids.reg, 'knows'),
    e(5, ids.far, ids.reg, 'knows'),
    e(6, ids.inner, ids.li, 'member_of'),
    e(7, ids.reg, ids.li, 'member_of'),
    e(8, ids.aco, ids.bp, 'member_of'),
  ];
  return raw;
}

describe('P25-C6 Discovery Graph v2 data', () => {
  const m = buildModel(graphFixture(), T);
  const titles = (g: ReturnType<typeof graphData>) => g.nodes.map((n) => n.t);

  it('hides the LinkedIn and Baypath catch-all hubs by default and counts them', () => {
    const g = graphData(m);
    expect(titles(g)).not.toContain('LinkedIn Network');
    expect(titles(g)).not.toContain('Baypath Humane Society');
    expect(g.hiddenHubCount).toBe(2);
    // people and real hubs stay; no link points at a dropped node
    for (const t of ['Ines Inner', 'Aco Lyte', 'Rey Regular', 'Fay Faraway', 'Northwind Foods', 'Project Lark']) expect(titles(g)).toContain(t);
    expect(g.links.every((l) => l.s < g.nodes.length && l.t < g.nodes.length)).toBe(true);
    expect(g.links.length).toBe(5); // 8 edges minus the 3 incident to the hidden hubs
    // the explicit edges are untouched in the model
    expect(m.out.get(id('gin'))!.length).toBe(3);
  });

  it('keeps the hubs and reports 0 hidden when the toggle is off', () => {
    const g = graphData(m, { hideCatchAll: false });
    expect(titles(g)).toEqual(expect.arrayContaining(['LinkedIn Network', 'Baypath Humane Society']));
    expect(g.hiddenHubCount).toBe(0);
    expect(g.links.length).toBe(8);
  });

  it('spotlights Inner and Acolyte as trusted bridges and flags hubs', () => {
    const g = graphData(m);
    const n = (t: string) => g.nodes.find((x) => x.t === t)!;
    expect(n('Ines Inner')).toMatchObject({ circle: 'inner', trusted: true });
    expect(n('Aco Lyte')).toMatchObject({ circle: 'acolyte', trusted: true });
    expect(n('Rey Regular')).toMatchObject({ circle: 'warm' });
    expect(n('Rey Regular').trusted).toBe(false);
    expect(n('Fay Faraway').circle).toBeUndefined();
    expect(g.nodes.filter((x) => x.trusted).map((x) => x.t).sort()).toEqual(['Aco Lyte', 'Ines Inner']);
    expect(n('Northwind Foods').hub).toBe(true);
    expect(n('Project Lark').hub).toBe(true);
    expect(n('Ines Inner').hub).toBeUndefined();
    expect(n('Ines Inner').health).toBe('cooling'); // 18 of 21 days
    expect(n('Northwind Foods').health).toBeUndefined();
  });

  it('neighborhood returns the 1-hop and 2-hop focus sets, centre included', () => {
    const g = graphData(m);
    const at = (t: string) => g.nodes.findIndex((x) => x.t === t);
    const names = (s: Set<number>) => [...s].map((i) => g.nodes[i]!.t).sort();
    expect(names(neighborhood(g, at('Ines Inner'), 1))).toEqual(['Ines Inner', 'Northwind Foods', 'Rey Regular']);
    expect(names(neighborhood(g, at('Ines Inner'), 2))).toEqual(['Aco Lyte', 'Fay Faraway', 'Ines Inner', 'Northwind Foods', 'Project Lark', 'Rey Regular']);
    expect(names(neighborhood(g, at('Fay Faraway'), 1))).toEqual(['Fay Faraway', 'Rey Regular']);
    expect(neighborhood(g, -1, 1).size).toBe(0);
    expect(neighborhood(g, 999, 2).size).toBe(0);
  });
});

// ------------------------------------------------------------------ S4 org enrichment & news (P25-C8)
describe('org enrichment and news (P25-C8)', () => {
  const nw = id('northwind');
  const news = (n: string, published_at: string, extra: Record<string, unknown> = {}) => ({ id: id(`news${n}`), org_entity: nw, title: `Headline ${n}`, url: `https://www.reuters.example/${n}`, via: 'google_news', published_at, ...extra });
  function build(opts: { enabled?: boolean; lastTouch?: string | null; withOrg?: boolean; rows?: Raw['orgNews'] } = {}) {
    const raw = emptyRaw();
    raw.entities = [
      { id: id('ava'), kind: 'person', title: 'Ava Torres' },
      { id: nw, kind: 'organization', title: 'Northwind Foods' },
    ];
    raw.people = [{ id: id('pava'), entity: id('ava'), display_name: 'Ava Torres', ...(opts.withOrg === false ? {} : { current_org: nw }), ...(opts.lastTouch === null ? {} : { last_touch: opts.lastTouch ?? '2026-11-20' }) }];
    raw.organizations = [{ id: id('onw'), entity: nw, name: 'Northwind Foods', news_enabled: opts.enabled ?? true }];
    raw.orgNews = opts.rows ?? [news('1', '2026-11-10T08:00:00Z'), news('2', '2026-11-20T08:00:00Z'), news('3', '2026-11-25T08:00:00Z'), news('4', '2026-12-01T08:00:00Z')];
    raw.enrichment = [
      { id: id('e1'), entity: nw, field: 'description', value: 'Regional foods.', source: 'website', status: 'proposed' },
      { id: id('e2'), entity: nw, field: 'hq_location', value: 'Ohio', source: 'wikipedia', status: 'accepted' },
      { id: id('e3'), entity: nw, field: 'rss_url', value: 'https://nw.example/feed', source: 'website', status: 'proposed', deleted: true },
      { id: id('e4'), entity: id('other'), field: 'description', value: 'x', source: 'website', status: 'proposed' },
    ];
    return buildModel(raw, '2026-12-08');
  }

  it('proposedFactsFor returns only live proposed rows for that org', () => {
    expect(proposedFactsFor(build(), nw).map((x) => x.field)).toEqual(['description']);
    expect(proposedFactsFor(buildModel(emptyRaw(), '2026-12-08'), nw)).toEqual([]);
  });

  it('orgNewsFor is newest first, strips www. for the host and gives non-https URLs no host', () => {
    const m = build({ rows: [news('1', '2026-11-10'), news('2', '2026-11-25'), news('3', '2026-11-30', { url: 'http://plain.example/x' }), news('4', '2026-11-29', { url: 'javascript:alert(1)' }), { ...news('5', '2026-11-01'), org_entity: id('other') }] });
    const items = orgNewsFor(m, nw);
    expect(items.map((x) => x.title)).toEqual(['Headline 3', 'Headline 4', 'Headline 2', 'Headline 1']);
    expect(items.map((x) => x.host)).toEqual(['', '', 'reuters.example', 'reuters.example']);
  });

  it('orgNewsSinceTouch returns every headline strictly after last_touch', () => {
    const r = orgNewsSinceTouch(build({ lastTouch: '2026-11-20' }), id('ava'));
    expect(r.mode).toBe('since_touch');
    expect(r.items.map((x) => x.title)).toEqual(['Headline 4', 'Headline 3']); // the one published on the touch day is not new
    expect(r.orgTitle).toBe('Northwind Foods');
    expect(r.lastTouch).toBe('2026-11-20');
  });

  it('returns all of them when more than 5 are newer, and the latest 5 when no touch was ever logged', () => {
    const many = Array.from({ length: 8 }, (_, i) => news(String(i), `2026-11-${String(10 + i).padStart(2, '0')}`));
    expect(orgNewsSinceTouch(build({ lastTouch: '2026-11-01', rows: many }), id('ava')).items).toHaveLength(8);
    const unset = orgNewsSinceTouch(build({ lastTouch: null, rows: many }), id('ava'));
    expect(unset.mode).toBe('latest');
    expect(unset.items.map((x) => x.title)).toEqual(['Headline 7', 'Headline 6', 'Headline 5', 'Headline 4', 'Headline 3']);
  });

  it('is caught up, with fallback headlines, when nothing is newer', () => {
    const r = orgNewsSinceTouch(build({ lastTouch: '2026-12-05' }), id('ava'));
    expect(r.mode).toBe('caught_up');
    expect(r.items).toEqual([]);
    expect(r.latest.map((x) => x.title)).toEqual(['Headline 4', 'Headline 3', 'Headline 2', 'Headline 1']);
  });

  it('reports disabled (news off) and no_org', () => {
    expect(orgNewsSinceTouch(build({ enabled: false }), id('ava'))).toMatchObject({ mode: 'disabled', orgTitle: 'Northwind Foods', orgEntityId: nw, items: [] });
    expect(orgNewsSinceTouch(build({ withOrg: false }), id('ava'))).toMatchObject({ mode: 'no_org', orgEntityId: null });
  });
});

describe('Contacts v2.1 (P2-5c)', () => {
  const edit = (f: (raw: Raw) => void) => {
    const raw = fixture();
    f(raw);
    return buildModel(raw, TODAY);
  };
  const person = (raw: Raw, entity: string) => raw.people.find((p) => p.entity === entity)!;

  describe('C21-1 mentioned-by-org promotion', () => {
    it('shows an org that mentions a person (edge) under their Organizations and on the org roster', () => {
      const m = edit((raw) => raw.edges.push({ id: id('g-ment'), source: E.nw, target: E.dee, relation: 'mentions', origin: 'body' }));
      expect(cardView(m, E.dee).sections.find((s) => s.key === 'orgs')?.items.map((i) => i.entity.id)).toEqual([E.nw]);
      expect(cardView(m, E.nw).sections.find((s) => s.key === 'people')?.items.map((i) => i.entity.id)).toContain(E.dee);
    });
    it('resolves contacts_mentions by name; an ambiguous name resolves to nobody', () => {
      const m = edit((raw) => raw.mentions.push({ id: id('m-dee'), entity: E.nw, text: 'dee marsh' }));
      expect(consolidatedLinks(m, E.dee).map((r) => r.entity.id)).toEqual([E.nw]);
      const amb = edit((raw) => {
        raw.entities.push({ id: id('dee2'), kind: 'person', title: 'Dee Marsh' });
        raw.mentions.push({ id: id('m-dee'), entity: E.nw, text: 'Dee Marsh' });
      });
      expect(consolidatedLinks(amb, E.dee)).toEqual([]);
    });
    it('plans current_org only when the person has none, never overwriting', () => {
      const m = buildModel(fixture(), TODAY);
      expect(planOrgMentionAssociation(m, E.nw, E.dee)).toMatchObject({ ok: true, patch: { current_org: E.nw }, undo: { current_org: null } });
      expect(planOrgMentionAssociation(m, E.nw, E.ava)).toEqual({ ok: false, reason: 'already-current' });
      const other = edit((raw) => (person(raw, E.dee).current_org = E.uni));
      expect(planOrgMentionAssociation(other, E.nw, E.dee)).toEqual({ ok: false, reason: 'has-other-org' });
      expect(planOrgMentionAssociation(m, E.mars, E.dee)).toEqual({ ok: false, reason: 'not-organization' });
      expect(planOrgMentionAssociation(m, E.nw, E.mars)).toEqual({ ok: false, reason: 'not-person' });
    });
  });

  describe('C21-2 prior organizations', () => {
    it('surfaces former colleagues through prior_orgs in sharedBackground', () => {
      const m = edit((raw) => {
        person(raw, E.dee).prior_orgs = [E.nw];
      });
      const row = sharedBackground(m, E.dee).find((r) => r.entity.id === E.ava);
      expect(row).toMatchObject({ tier: 2, reasons: ['Northwind Foods'] });
      expect(sharedBackground(m, E.ava).find((r) => r.entity.id === E.dee)).toBeTruthy();
      expect(consolidatedLinks(m, E.dee)[0]!.labels).toEqual(['former']);
    });
    it('still excludes the LinkedIn and Baypath hubs', () => {
      const m = edit((raw) => {
        raw.entities.push({ id: id('li'), kind: 'organization', title: 'LinkedIn' });
        person(raw, E.dee).prior_orgs = [id('li')];
        person(raw, E.ben).prior_orgs = [id('li')];
      });
      expect(sharedBackground(m, E.dee)).toEqual([]);
    });
  });

  describe('C21-4 interests', () => {
    const withInterests = (raw: Raw) => {
      person(raw, E.ben).interests = ['Trail  Running', '#Chess'];
      person(raw, E.dee).interests = ['trail running'];
      person(raw, E.cy).interests = ['chess', 'trail running'];
    };
    it('normalizes tags', () => {
      expect(normalizeInterest('  #Trail   Running ')).toBe('trail running');
      expect(normalizeInterest('x'.repeat(80))).toHaveLength(40);
    });
    it('rosters by count desc then A–Z', () => {
      const r = interestsRoster(edit(withInterests));
      expect(r.map((x) => [x.interest, x.people.map((p) => p.title)])).toEqual([
        ['trail running', ['Ben Okafor', 'Cy Lund', 'Dee Marsh']],
        ['chess', ['Ben Okafor', 'Cy Lund']],
      ]);
    });
    it('pairs only people with no direct link, deterministically', () => {
      const m = edit((raw) => {
        withInterests(raw);
        raw.edges.push({ id: id('g-bc'), source: E.ben, target: E.cy, relation: 'knows' });
      });
      const pairs = interestConnections(m, 'Trail Running').map((x) => [x.a.title, x.b.title]);
      expect(pairs).toEqual([['Ben Okafor', 'Dee Marsh'], ['Cy Lund', 'Dee Marsh']]);
      expect(interestConnections(m, 'chess')).toEqual([]);
      expect(interestConnections(m, 'trail running', 1)).toHaveLength(1);
    });
    it('NEVER feeds sharedBackground: two people sharing only an interest produce zero rows', () => {
      const m = edit((raw) => {
        person(raw, E.ben).interests = ['trail running'];
        person(raw, E.dee).interests = ['trail running'];
      });
      expect(interestConnections(m, 'trail running')).toHaveLength(1);
      expect(sharedBackground(m, E.dee)).toEqual([]);
      expect(sharedBackground(m, E.ben).map((r) => r.entity.id)).not.toContain(E.dee);
    });
  });

  describe('C21-6 enrichment achievements', () => {
    it('computes milestone progress from the graph', () => {
      const m = edit((raw) => {
        person(raw, E.ben).interests = ['chess'];
        person(raw, E.dee).prior_orgs = [E.nw];
      });
      const a = Object.fromEntries(enrichmentAchievements(m).map((x) => [x.key, x]));
      expect(Object.keys(a)).toEqual(['context-builder', 'connector', 'career-mapper', 'interest-scout', 'bridge-finder']);
      expect(a['interest-scout']).toMatchObject({ count: 1, target: 5, done: false });
      expect(a['career-mapper']).toMatchObject({ count: 1, done: false });
      expect(a['bridge-finder']!.count).toBe(0);
    });
    it('suggests one calm next hop', () => {
      const m = buildModel(fixture(), TODAY);
      expect(nextTrailSuggestion(m, E.ava)).toBe('Next on the trail: add 1 interest');
      expect(nextTrailSuggestion(m, E.dee)).toBe('Next on the trail: add 1 interest');
      expect(nextTrailSuggestion(m, 'nope')).toBeNull();
      const withTag = edit((raw) => {
        person(raw, E.dee).interests = ['chess'];
      });
      expect(nextTrailSuggestion(withTag, E.dee)).toBe('Next on the trail: add a current organization');
    });
  });

  describe('C21-7 / T-95b LinkedIn share parser', () => {
    it('accepts a profile link, strips tracking params and infers a clean name from the share text', () => {
      const r = parseLinkedInShare('Check out Jane Doe’s profile https://www.linkedin.com/in/jane-doe-4a1b2c3?utm_source=share&utm_medium=android#frag');
      expect(r).toEqual({ ok: true, url: 'https://www.linkedin.com/in/jane-doe-4a1b2c3', kind: 'person', slug: 'jane-doe-4a1b2c3', inferredName: 'Jane Doe' });
    });
    it('falls back to the slug for the name, drops a trailing id, accepts country subdomains and companies', () => {
      expect(parseLinkedInShare('https://uk.linkedin.com/in/ana-maria-lopez-9b8a7c6d/')).toMatchObject({ ok: true, url: 'https://www.linkedin.com/in/ana-maria-lopez-9b8a7c6d', inferredName: 'Ana Maria Lopez' });
      expect(parseLinkedInShare('https://linkedin.com/company/northwind-foods?trk=x')).toMatchObject({ ok: true, kind: 'organization', slug: 'northwind-foods', inferredName: 'Northwind Foods' });
    });
    it('rejects hostile or malformed input', () => {
      const bad = [
        '',
        'no link here',
        'javascript:alert(1)',
        'http://www.linkedin.com/in/jane',
        'https://evil.example/in/jane',
        'https://linkedin.com.evil.example/in/jane',
        'https://evil-linkedin.com/in/jane',
        'https://user:pw@www.linkedin.com/in/jane',
        'https://www.linkedin.com@evil.example/in/jane',
        'https://www.linkedin.com:8443/in/jane',
        'https://www.linkedin.com/feed/update/123',
        'https://www.linkedin.com/in/',
        'https://www.linkedin.com/in/jane/overlay/photo',
      ];
      for (const t of bad) expect(parseLinkedInShare(t), t).toMatchObject({ ok: false });
    });
    it('matches an existing contact by LinkedIn URL, then by unique normalized name', () => {
      const m = edit((raw) => raw.points.push({ id: id('cp-li'), entity: E.ben, channel: 'linkedin', value: 'https://www.linkedin.com/in/ben-okafor-123?trk=1', value_norm: 'https://www.linkedin.com/in/ben-okafor-123', is_valid: true }));
      expect(matchLinkedInShare(m, parseLinkedInShare('https://www.linkedin.com/in/ben-okafor-123?utm=a'))).toEqual({ entityId: E.ben, by: 'url' });
      expect(matchLinkedInShare(m, parseLinkedInShare('https://www.linkedin.com/in/ava-torres-77'))).toEqual({ entityId: E.ava, by: 'name' });
      expect(matchLinkedInShare(m, parseLinkedInShare('https://www.linkedin.com/company/northwind-foods'))).toEqual({ entityId: E.nw, by: 'name' });
      expect(matchLinkedInShare(m, parseLinkedInShare('https://www.linkedin.com/in/zed-nobody'))).toBeNull();
      expect(matchLinkedInShare(m, { ok: false, reason: 'x' })).toBeNull();
    });
  });
});

// ------------------------------------------------------------------ Contacts 0.10.0 (SA-2026-007 §16)
describe('Contacts 0.10.0', () => {
  const D = '2026-12-11';
  const ago = (n: number) => addDays(D, -n);
  function v10(): Raw {
    const raw = emptyRaw();
    const person = (key: string, title: string, rel?: string) => ({ id: key, kind: 'person', title, ...(rel ? { relationship: rel } : {}) });
    raw.entities = [
      person('ivy', 'Ivy Inner', 'inner'), // 40 days on a 21-day circle rhythm: at risk
      person('ace', 'Ace Acolyte', 'acolyte'), // 200 days on 180: cooling (gentle band), not at risk
      person('ann', 'Ann Acolyte', 'acolyte'), // 300 days on 180: at risk
      person('sam', 'Sam Stale'), // no rhythm, 200 days: stale
      person('new', 'Nia New'), // no rhythm, 30 days: not stale yet
      person('nev', 'Ned Never'), // never touched: left out
      person('off', 'Oli Off'), // reach-out off: left out
      person('dor', 'Dot Dormant', 'dormant'), // dormant: left out
      person('due', 'Dan Due'), // own cadence, overdue: on the due list instead
      person('pln', 'Pam Planned', 'inner'), // at risk but a next touch is planned: left out
      { id: 'gho', kind: 'person', title: 'Gil Ghost', is_ghost: true },
      { id: 'acme', kind: 'organization', title: 'Acme Corp' },
      { id: 'nw', kind: 'organization', title: 'Northwind Foods' },
      { id: 'blue', kind: 'organization', title: 'Blue Harbor Labs' },
      { id: 'li', kind: 'organization', title: 'LinkedIn' },
      { id: 'tea', kind: 'organization', title: 'Teal Group', aliases: ['Teal'] },
    ];
    raw.people = [
      { id: 'p-ivy', entity: 'ivy', display_name: 'Ivy Inner', last_touch: ago(40), current_org: 'acme' },
      { id: 'p-ace', entity: 'ace', display_name: 'Ace Acolyte', last_touch: ago(200) },
      { id: 'p-ann', entity: 'ann', display_name: 'Ann Acolyte', last_touch: ago(300) },
      { id: 'p-sam', entity: 'sam', display_name: 'Sam Stale', last_touch: ago(200) },
      { id: 'p-new', entity: 'new', display_name: 'Nia New', last_touch: ago(30) },
      { id: 'p-nev', entity: 'nev', display_name: 'Ned Never' },
      { id: 'p-off', entity: 'off', display_name: 'Oli Off', last_touch: ago(400), no_reach_out: true },
      { id: 'p-dor', entity: 'dor', display_name: 'Dot Dormant', last_touch: ago(900) },
      { id: 'p-due', entity: 'due', display_name: 'Dan Due', cadence_days: 30, last_touch: ago(60) },
      { id: 'p-pln', entity: 'pln', display_name: 'Pam Planned', last_touch: ago(90), next_touch: addDays(D, 10) },
    ];
    raw.organizations = [
      { id: 'o-acme', entity: 'acme', name: 'Acme Corp' },
      { id: 'o-nw', entity: 'nw', name: 'Northwind Foods' },
    ];
    raw.edges = [
      { id: 'e1', source: 'ivy', target: 'acme', relation: 'works_at', origin: 'frontmatter' },
      { id: 'e2', source: 'ivy', target: 'nw', relation: 'works_at', origin: 'frontmatter' }, // a second current org
      { id: 'e3', source: 'ann', target: 'acme', relation: 'works_at', origin: 'frontmatter' }, // Ann at Acme too, not linked to Ivy
    ];
    return raw;
  }

  describe('stale and at-risk line', () => {
    const m = buildModel(v10(), D);

    it('defines at risk by Model C and stale as no rhythm plus 180 days, leaving out due, planned, never, off, dormant and ghosts', () => {
      const rows = quietCandidates(m);
      const kinds = Object.fromEntries(rows.map((r) => [r.entity.id, r.kind]));
      expect(kinds).toEqual({ ivy: 'at-risk', ann: 'at-risk', sam: 'stale' });
      expect(STALE_AFTER_DAYS).toBe(180);
      expect(rows.find((r) => r.entity.id === 'ivy')!.reason).toBe('At risk · overdue by 19 days');
      expect(rows.find((r) => r.entity.id === 'sam')!.reason).toBe('Stale · last contact 6mo ago');
      expect(dueList(m).map((r) => r.entity.id)).toContain('due');
    });

    it('seeds the order by date: the same all day, different on another day', () => {
      expect(seedHash('2026-12-11|ivy')).toBe(seedHash('2026-12-11|ivy'));
      expect(seedHash('a')).not.toBe(seedHash('b'));
      const ids = Array.from({ length: 30 }, (_, i) => `p${i}`);
      const a = dailyOrder(ids, D, (x) => x);
      expect(dailyOrder([...ids].reverse(), D, (x) => x)).toEqual(a); // input order does not matter
      expect(dailyOrder(ids, addDays(D, 1), (x) => x)).not.toEqual(a);
      expect([...a].sort()).toEqual([...ids].sort());
    });

    it('picks a small, stable selection; a dismissal lets the next one in; a lens filter applies', () => {
      const raw = v10();
      for (let i = 0; i < 8; i++) {
        raw.entities.push({ id: `s${i}`, kind: 'person', title: `Stale ${i}` });
        raw.people.push({ id: `p-s${i}`, entity: `s${i}`, display_name: `Stale ${i}`, last_touch: ago(365 + i) });
      }
      const big = buildModel(raw, D);
      const line = quietLine(big);
      expect(line).toHaveLength(QUIET_LINE_SIZE);
      expect(QUIET_LINE_SIZE).toBeGreaterThanOrEqual(3);
      expect(QUIET_LINE_SIZE).toBeLessThanOrEqual(5);
      expect(quietLine(buildModel(raw, D)).map((r) => r.entity.id)).toEqual(line.map((r) => r.entity.id)); // re-render: same picks
      const gone = line[0]!.entity.id;
      const after = quietLine(big, { dismissed: new Set([gone]) }).map((r) => r.entity.id);
      expect(after).not.toContain(gone);
      expect(after.slice(0, QUIET_LINE_SIZE - 1)).toEqual(line.slice(1).map((r) => r.entity.id));
      expect(quietLine(big, { include: (e) => e.id === 'sam' }).map((r) => r.entity.id)).toEqual(['sam']);
      expect(quietLine(big, { limit: 0 })).toEqual([]);
    });

    it('keeps a dismissal for today only, in one reusable contacts_enrichment row', () => {
      const now = `${D}T09:00:00.000Z`;
      const first = planDismissToday(m, 'sam', now);
      expect(first).toEqual([{ op: 'create', collection: 'contacts_enrichment', data: { entity: 'sam', field: TODAY_DISMISS_FIELD, mode: 'set', source: 'contacts-today', value: D, status: 'rejected', decided_at: now, observed_at: now } }]);
      const raw = v10();
      raw.enrichment = [{ id: 'x1', entity: 'sam', field: TODAY_DISMISS_FIELD, value: D, mode: 'set', source: 'contacts-today', status: 'rejected' }];
      const today = buildModel(raw, D);
      expect(dismissedToday(today)).toEqual(new Set(['sam']));
      expect(quietLine(today, { dismissed: dismissedToday(today) }).map((r) => r.entity.id)).not.toContain('sam');
      expect(planDismissToday(today, 'sam', now)).toEqual([]); // already hidden today
      const tomorrow = buildModel(raw, addDays(D, 1));
      expect(dismissedToday(tomorrow).size).toBe(0); // back tomorrow
      expect(planDismissToday(tomorrow, 'sam', now)).toEqual([{ op: 'update', collection: 'contacts_enrichment', id: 'x1', data: { value: addDays(D, 1), status: 'rejected', decided_at: now, observed_at: now }, undo: { value: D, status: 'rejected', decided_at: '', observed_at: '' } }]);
      expect(proposedFactsFor(today, 'sam')).toEqual([]); // never shows as a proposal
    });
  });

  describe('more than one current organization', () => {
    const m = buildModel(v10(), D);

    it('reads current_org first, then works_at links, on the row, search, profile, export and graph', () => {
      expect(currentOrgIds(m, 'ivy')).toEqual(['acme', 'nw']);
      expect(m.reach.get('ivy')).toMatchObject({ org: 'Acme Corp, Northwind Foods', orgIds: ['acme', 'nw'] });
      expect(subtitleOf(m, m.entities.get('ivy')!)).toBe('Acme Corp, Northwind Foods');
      expect(search(m, 'northwind', { kinds: ['person'] }).map((h) => h.entity.id)).toEqual(['ivy']);
      expect(search(m, 'acme', { kinds: ['person'] }).map((h) => h.entity.id).sort()).toEqual(['ann', 'ivy']);
      expect(profileRows(m, 'ivy')).toContainEqual(['Organization', 'Acme Corp, Northwind Foods']);
      expect(exportCsv(m)).toContain('Ivy Inner,,Acme Corp; Northwind Foods');
      expect(graphData(m).nodes.find((n) => n.id === 'ivy')!.org).toBe('Acme Corp, Northwind Foods');
      expect(cardView(m, 'ivy').sections.find((s) => s.key === 'orgs')!.items.map((i) => [i.entity.title, i.sub])).toEqual([['Acme Corp', 'current'], ['Northwind Foods', 'current']]);
      expect(currentOrgIds(m, 'ann')).toEqual(['acme']); // a works_at link alone counts
    });

    it('adds a second organization as a link, and the first one as the main one; leaving prior orgs', () => {
      const raw = v10();
      raw.people.find((p) => p.id === 'p-sam')!.prior_orgs = ['blue'];
      const m2 = buildModel(raw, D);
      expect(planAddCurrentOrg(m2, 'ivy', 'blue')).toEqual({ ok: true, done: 'Added Blue Harbor Labs.', writes: [{ op: 'create', collection: 'contacts_edges', data: { source: 'ivy', target: 'blue', relation: 'works_at', origin: 'frontmatter', field: 'supra-app' } }] });
      expect(planAddCurrentOrg(m2, 'sam', 'blue')).toEqual({ ok: true, done: 'Added Blue Harbor Labs.', writes: [
        { op: 'update', collection: 'contacts_people', id: 'p-sam', data: { current_org: 'blue', prior_orgs: [] }, undo: { current_org: '', prior_orgs: ['blue'] } },
        { op: 'create', collection: 'contacts_edges', data: { source: 'sam', target: 'blue', relation: 'works_at', origin: 'frontmatter', field: 'supra-app' } },
      ] });
      expect(planAddCurrentOrg(m2, 'ivy', 'nw')).toEqual({ ok: false, error: 'Northwind Foods is already a current organization.' });
      expect(planAddCurrentOrg(m2, 'ivy', 'sam')).toMatchObject({ ok: false });
      expect(planAddCurrentOrg(m2, 'gho', 'acme')).toMatchObject({ ok: false });
      // Ann already works at Acme through a link only: the new one is just another link, not the main one.
      expect(planAddCurrentOrg(m2, 'ann', 'nw')).toMatchObject({ ok: true, writes: [{ op: 'create', data: { source: 'ann', target: 'nw', relation: 'works_at' } }] });
    });

    it('removes one: its links go, and when it was the main one the next one becomes main', () => {
      expect(planRemoveCurrentOrg(m, 'ivy', 'nw')).toEqual({ ok: true, done: 'Removed Northwind Foods.', writes: [{ op: 'delete', collection: 'contacts_edges', id: 'e2', restore: { source: 'ivy', target: 'nw', relation: 'works_at', origin: 'frontmatter' } }] });
      expect(planRemoveCurrentOrg(m, 'ivy', 'acme')).toEqual({ ok: true, done: 'Removed Acme Corp.', writes: [
        { op: 'update', collection: 'contacts_people', id: 'p-ivy', data: { current_org: 'nw' }, undo: { current_org: 'acme' } },
        { op: 'delete', collection: 'contacts_edges', id: 'e1', restore: { source: 'ivy', target: 'acme', relation: 'works_at', origin: 'frontmatter' } },
      ] });
      expect(planRemoveCurrentOrg(m, 'sam', 'acme')).toMatchObject({ ok: false });
    });
  });

  describe('quick updates (one-tap enrichment)', () => {
    function enrichRaw(): Raw {
      const raw = v10();
      raw.entities.find((e) => e.id === 'blue')!.kind = 'organization';
      const sam = raw.entities.find((e) => e.id === 'sam')!;
      sam.body = 'Runs ops at Blue Harbor Labs now. Formerly at Northwind Foods; also posts on LinkedIn.';
      raw.interactions = [{ id: 'i1', entity: 'sam', occurred_on: ago(200), kind: 'Call', summary: 'Talked about Teal and the expo' }];
      raw.enrichment = [
        { id: 'pr1', entity: 'ann', field: 'company', value: 'Northwind Foods', mode: 'set', source: 'linkedin-csv', status: 'proposed' },
        { id: 'pr2', entity: 'ann', field: 'company', value: 'Nowhere Inc', mode: 'set', source: 'linkedin-csv', status: 'proposed' }, // no such org: skipped
        { id: 'pr3', entity: 'acme', field: 'industry', value: 'Robotics', mode: 'set', source: 'website', status: 'proposed' },
        { id: 'pr4', entity: 'acme', field: 'website', value: 'https://acme.example', mode: 'set', source: 'website', status: 'proposed' }, // not a quick-update fact
      ];
      return raw;
    }

    it('finds organizations named in their note and touches; past-tense sentences make them former; hubs are ignored', () => {
      const m = buildModel(enrichRaw(), D);
      expect(orgsMentionedIn(m, 'Runs ops at Blue Harbor Labs now. Formerly at Northwind Foods; LinkedIn').sort((a, b) => a.orgId.localeCompare(b.orgId))).toEqual([{ orgId: 'blue', past: false }, { orgId: 'nw', past: true }]);
      expect(orgsMentionedIn(m, 'Coffee with the Teal team')).toEqual([{ orgId: 'tea', past: false }]); // alias
      expect(orgsMentionedIn(m, 'nothing here')).toEqual([]);
      const s = buildSuggestions(m, 'sam', 10);
      expect(s.map((x) => [x.key, x.label, x.why])).toEqual([
        ['current-org:blue', 'Works at Blue Harbor Labs', 'Mentioned in their note'],
        ['current-org:tea', 'Works at Teal Group', `Mentioned in a touch on ${ago(200)}`],
        ['prior-org:nw', 'Worked at Northwind Foods', 'Mentioned in their note'],
      ]);
    });

    it('puts person proposals first, offers Mini PC facts for current orgs and colleagues to link, and skips what is known', () => {
      const m = buildModel(enrichRaw(), D);
      const ann = buildSuggestions(m, 'ann', 10);
      expect(ann.map((x) => x.key)).toEqual(['current-org:nw', 'org-fact:pr3', 'connect:ivy']);
      expect(ann[0]).toMatchObject({ proposalId: 'pr1', why: 'Suggested by linkedin-csv' });
      expect(ann[1]).toMatchObject({ label: 'Acme Corp industry: Robotics', field: 'industry', value: 'Robotics' });
      expect(ann[2]).toMatchObject({ label: 'Knows Ivy Inner', why: 'Also at Acme Corp' });
      expect(buildSuggestions(m, 'ann', 2)).toHaveLength(2);
      expect(buildSuggestions(m, 'ivy', 10).map((x) => x.key)).toEqual(['org-fact:pr3', 'connect:ann']); // Acme and Northwind are already current
      expect(buildSuggestions(m, 'gho')).toEqual([]);
    });

    it('accepts in one tap (and marks the proposal applied); dismissing rejects it and keeps it from coming back', () => {
      const m = buildModel(enrichRaw(), D);
      const now = `${D}T09:00:00.000Z`;
      const [org, fact, link] = buildSuggestions(m, 'ann', 10);
      expect(planAcceptSuggestion(m, org!, now)).toEqual({ ok: true, done: 'Added Northwind Foods.', writes: [
        { op: 'create', collection: 'contacts_edges', data: { source: 'ann', target: 'nw', relation: 'works_at', origin: 'frontmatter', field: 'supra-app' } },
        { op: 'update', collection: 'contacts_enrichment', id: 'pr1', data: { status: 'applied', decided_at: now, applied_at: now }, undo: { status: 'proposed', decided_at: '', applied_at: '' } },
      ] });
      expect(planAcceptSuggestion(m, fact!, now)).toMatchObject({ ok: true, writes: [{ op: 'update', collection: 'contacts_organizations', id: 'o-acme', data: { industry: 'Robotics' }, undo: { industry: '' } }, { id: 'pr3', data: { status: 'applied' } }] });
      expect(planAcceptSuggestion(m, link!, now)).toEqual({ ok: true, done: 'Linked to Ivy Inner.', writes: [{ op: 'create', collection: 'contacts_edges', data: { source: 'ann', target: 'ivy', relation: 'knows', origin: 'frontmatter', field: 'supra-app' } }] });
      const prior = buildSuggestions(m, 'sam', 10).find((x) => x.kind === 'prior-org')!;
      expect(planAcceptSuggestion(m, prior, now)).toEqual({ ok: true, done: 'Added Northwind Foods as a prior organization.', writes: [
        { op: 'update', collection: 'contacts_people', id: 'p-sam', data: { prior_orgs: ['nw'] }, undo: { prior_orgs: [] } },
        { op: 'create', collection: 'contacts_edges', data: { source: 'sam', target: 'nw', relation: 'worked_at', origin: 'body', field: 'supra-app' } },
      ] });

      expect(planDismissSuggestion(m, org!, now)).toEqual([
        { op: 'update', collection: 'contacts_enrichment', id: 'pr1', data: { status: 'rejected', decided_at: now }, undo: { status: 'proposed', decided_at: '' } },
        { op: 'create', collection: 'contacts_enrichment', data: { entity: 'ann', field: SUGGESTION_DISMISS_FIELD, value: 'current-org:nw', mode: 'set', source: 'contacts-today', status: 'rejected', observed_at: now, decided_at: now } },
      ]);
      expect(planDismissSuggestion(m, fact!, now)).toEqual([{ op: 'update', collection: 'contacts_enrichment', id: 'pr3', data: { status: 'rejected', decided_at: now }, undo: { status: 'proposed', decided_at: '' } }]);
      const raw = enrichRaw();
      raw.enrichment.push({ id: 'dz', entity: 'sam', field: SUGGESTION_DISMISS_FIELD, value: 'current-org:blue', mode: 'set', source: 'contacts-today', status: 'rejected' });
      expect(buildSuggestions(buildModel(raw, D), 'sam', 10).map((x) => x.key)).not.toContain('current-org:blue');
    });

    it('lists people for Today: the first ones given, then the day’s order, only those with something to suggest', () => {
      const m = buildModel(enrichRaw(), D);
      const q = quickUpdates(m, { first: ['sam'], people: 2, perPerson: 2 });
      expect(q.map((x) => x.entity.id)[0]).toBe('sam');
      expect(q).toHaveLength(2);
      expect(q.every((x) => x.suggestions.length > 0 && x.suggestions.length <= 2)).toBe(true);
      expect(quickUpdates(m, { people: 5, include: (e) => e.id === 'nev' })).toEqual([]);
    });
  });

  describe('one-tap logging', () => {
    it('logs the asked-for kinds with today and no note, with an undo for last_touch and next_touch', () => {
      expect([...QUICK_LOG_KINDS]).toEqual(['Meeting', 'Call', 'Message', 'Email', 'Note']);
      const person = { id: 'p-x', entity: 'x', display_name: 'X', last_touch: '2026-10-01', next_touch: '2026-12-01' };
      const r = quickLogPlan('x', person, D, 'Meeting');
      expect(r).toEqual({ ok: true, interaction: { entity: 'x', occurred_on: D, kind: 'Meeting', summary: '', source: 'contacts-app' }, personPatch: { last_touch: D, next_touch: '' }, personUndo: { last_touch: '2026-10-01', next_touch: '2026-12-01' } });
      expect(quickLogPlan('x', { id: 'p-y', entity: 'y', display_name: 'Y' }, D, 'Call')).toMatchObject({ ok: true, personPatch: { last_touch: D }, personUndo: { last_touch: '' } });
      expect(quickLogPlan('ghost', undefined, D, 'Note')).toMatchObject({ ok: true, personPatch: null, personUndo: null });
      expect(quickLogPlan('x', person, D, 'Fax')).toEqual({ ok: false, error: 'Pick how you were in touch.' });
      expect(quickLogNote('  Talked about Q1 ‮ ')).toEqual({ summary: 'Talked about Q1' });
      expect(quickLogNote('   ')).toBeNull();
    });
  });
});

describe('newRecordId (unbiased PocketBase ids)', () => {
  /** A deterministic byte source that counts 0, 1, …, 255, 0, 1, … (every byte value equally often). */
  const counter = () => {
    let next = 0;
    return (n: number) => Uint8Array.from({ length: n }, () => next++ & 0xff);
  };
  /** Character frequencies over `ids`, for every character of the alphabet. */
  const freq = (ids: string[]) => {
    const f = new Map<string, number>([...RECORD_ID_ALPHABET].map((c) => [c, 0]));
    for (const ch of ids.join('')) f.set(ch, f.get(ch)! + 1);
    return [...f.values()];
  };
  /** The pre-0.10.1 generator (`b % 36`), kept only to prove the statistical check catches its bias. */
  const moduloId = (bytes: (n: number) => Uint8Array) => [...bytes(15)].map((b) => RECORD_ID_ALPHABET[b % 36]).join('');
  const spread = (counts: number[]) => Math.max(...counts) / Math.min(...counts);

  it('is 15 characters of [a-z0-9], with the real crypto source', () => {
    for (let i = 0; i < 200; i++) expect(newRecordId()).toMatch(/^[a-z0-9]{15}$/);
    expect(RECORD_ID_LENGTH).toBe(15);
    expect(RECORD_ID_ALPHABET).toHaveLength(36);
  });

  it('masks each byte to 6 bits, rejects masked values 36–63 and draws more until it has 15 characters', () => {
    let calls = 0;
    // First draw: every masked value is 36–63 (all rejected); second draw: masked values 0–14.
    const id = newRecordId((n) => (calls++ === 0 ? Uint8Array.from({ length: n }, (_, i) => 36 + i) : Uint8Array.from({ length: n }, (_, i) => i)));
    expect(id).toBe(RECORD_ID_ALPHABET.slice(0, 15));
    expect(calls).toBe(2);
    // Every masked value from 36 to 63, in all four high-bit variants (36 + 64k … 63 + 64k), is rejected.
    for (let v = 36; v <= 63; v++) {
      for (let k = 0; k < 4; k++) {
        let draws = 0;
        const out = newRecordId((n) => (draws++ === 0 ? new Uint8Array(n).fill(v + 64 * k) : new Uint8Array(n).fill(0)));
        expect(out).toBe('a'.repeat(15));
        expect(draws).toBe(2);
      }
    }
    // Only the low 6 bits count: 35, 99, 163 and 227 all mask to 35 ('9'); 64, 128 and 192 mask to 0 ('a').
    expect(newRecordId((n) => new Uint8Array(n).fill(35))).toBe('9'.repeat(15));
    expect(newRecordId((n) => new Uint8Array(n).fill(227))).toBe('9'.repeat(15));
    expect(newRecordId(() => Uint8Array.of(35, 99, 163, 227, 36, 63, 100, 127, 255, 64, 128, 192, 0, 1, 2, 3, 4, 5, 6, 7, 8))).toBe('9999aaaabcdefgh');
  });

  it('gives every character the same frequency from a uniform byte source (the old modulo did not)', () => {
    const ids = Array.from({ length: 2048 }, ((src) => () => newRecordId(src))(counter()));
    expect(new Set(ids).size).toBeGreaterThan(1);
    expect(spread(freq(ids))).toBeLessThan(1.01);
    // Control: the same check fails on `b % 36`, where a–d come from 8 byte values and the rest from 7.
    const src = counter();
    const old = Array.from({ length: 2048 }, () => moduloId(src));
    expect(spread(freq(old))).toBeGreaterThan(1.1);
  });
});
