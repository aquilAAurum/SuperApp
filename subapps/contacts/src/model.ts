// Pure data model for the Contacts subapp: turns the synced contacts_* records (schema
// server/pb_migrations/1764201600_contacts.js) into what the screens show. No DOM, no SDK, so it is
// unit-tested in node (model.test.ts). Reach-out math matches the server view contacts_reach_out and
// the importer's v_reach_out_schedule: due = next_touch, else latest touch + cadence, where the latest
// touch is the newer of last_touch and the interaction log (excluding "Created" entries).

import { needsReadableName, readableName } from './names.ts';

export const COLLECTIONS = {
  entities: 'contacts_entities',
  people: 'contacts_people',
  organizations: 'contacts_organizations',
  nodes: 'contacts_nodes',
  points: 'contacts_contact_points',
  dates: 'contacts_key_dates',
  interactions: 'contacts_interactions',
  edges: 'contacts_edges',
  mentions: 'contacts_mentions',
  imports: 'contacts_imports',
  identities: 'contacts_identities',
  contexts: 'contacts_contexts',
  memberships: 'contacts_memberships',
  enrichment: 'contacts_enrichment',
  orgNews: 'contacts_org_news',
} as const;
export type CollectionKey = keyof typeof COLLECTIONS;

interface Base {
  id: string;
  version?: number;
}
export interface Entity extends Base {
  kind: string;
  title: string;
  is_ghost?: boolean;
  status?: string;
  seniority?: string;
  relationship?: string;
  /** Legacy `tier:` as written in the vault (O-6 sorted it into seniority or relationship). */
  tier_raw?: string;
  /** Front matter the importer has no column for (pets, hobbies…): [{ key, ordinal, value }]. */
  attributes?: unknown;
  aliases?: unknown;
  tags?: unknown;
  body?: string;
  /** The note's YAML front matter as migrated (key order kept); quick edit updates it (0.7.0). */
  frontmatter?: unknown;
}
export interface Person extends Base {
  entity: string;
  display_name: string;
  first_name?: string;
  last_name?: string;
  job_title?: string;
  /** Department inside a large organization (migration 1764806400); edited in the app only. */
  department?: string;
  current_org?: string;
  alma_mater?: string;
  location?: string;
  preferred_channel?: string;
  cadence_days?: number | null;
  last_touch?: string;
  next_touch?: string;
  /** Sending account to preselect for this person (contacts_identities id). */
  preferred_identity?: string;
  /** "Off": never in the reach-out queue (migration 1765152000). */
  no_reach_out?: boolean;
  how_met?: string;
  met_on?: string;
  /** C21-2 (migration 1766650000): former organizations, as organization entity ids. */
  prior_orgs?: string[] | null;
  /** C21-4 (migration 1766650000): normalized interest tags. Never feeds sharedBackground(). */
  interests?: string[] | null;
}
export interface Organization extends Base {
  entity: string;
  name: string;
  industry?: string;
  website?: string;
  domain?: string;
  hq_location?: string;
  relationship_tier?: string;
  /** Departments of this organization with their people's entity ids (migration 1765152000). */
  departments?: Department[] | null;
  /** S4 (migration 1766600000): Mini PC enrichment and the company news switch. */
  description?: string;
  rss_url?: string;
  enriched_at?: string;
  enrich_requested_at?: string;
  news_enabled?: boolean;
}
/** A fact the Mini PC proposed for an organization (contacts_enrichment); the owner accepts or rejects it. */
export interface EnrichmentProposal extends Base {
  entity: string;
  field: string;
  value: string;
  mode?: string;
  source: string;
  confidence?: number;
  observed_at?: string;
  status: string;
  decided_at?: string;
  deleted?: boolean;
}
/** A company headline (contacts_org_news): server-derived, read-only on the phone. All text is untrusted. */
export interface OrgNewsItem extends Base {
  org_entity: string;
  title: string;
  url: string;
  source?: string;
  via?: string;
  published_at: string;
  /** Display host (`www.` stripped, ≤ 30 chars); '' when the URL is not a valid https: URL. */
  host?: string;
  deleted?: boolean;
}
export interface Department {
  name: string;
  people: string[];
}
export interface NodeRec extends Base {
  entity: string;
  node_type: string;
  org?: string;
  start_date?: string;
  end_date?: string;
  occurred_on?: string;
  description?: string;
}
export interface ContactPoint extends Base {
  entity: string;
  channel: string;
  value: string;
  value_norm: string;
  label?: string;
  is_primary?: boolean;
  is_valid?: boolean;
}
export interface KeyDate extends Base {
  entity: string;
  kind: string;
  label?: string;
  year?: number | null;
  month: number;
  day: number;
  recurring?: boolean;
}
export interface Interaction extends Base {
  entity: string;
  occurred_on: string;
  kind?: string;
  summary?: string;
  source?: string;
}
export interface Edge extends Base {
  source: string;
  target: string;
  relation: string;
  origin?: string;
  field?: string;
  section?: string;
  context_note?: string;
  context?: string;
}
export interface Mention extends Base {
  entity: string;
  parent?: string;
  text: string;
  section?: string;
}
/** An account Nick sends from (contacts_identities, ADR-007). */
export interface Identity extends Base {
  label: string;
  kind: 'email';
  address: string;
  /**
   * Which mail app the account lives in: Gmail, Outlook, or whichever is the default. Every email
   * opens through mailto (Android's chooser); neither app lets another app pick the sending account,
   * so the card says which app to pick and which From to set (D10 2026-11-29, ADR-007 rows 5-6).
   * `gmail_web` / `outlook_web` are 0.4.0 values, read the same way.
   */
  opener: 'gmail_app' | 'outlook_app' | 'mailto' | 'gmail_web' | 'outlook_web';
  sort?: number;
}
export type Network = 'work' | 'professional' | 'personal';
/** Work › USCD, Professional › Baypath… (contacts_contexts, PRD §2.2). */
export interface Context extends Base {
  name: string;
  network: Network;
  /** The notice on the card: which account and channel to use. Nothing is chosen for you. */
  guidance?: string;
  /** Sending account to name in the notice (contacts_identities id). */
  identity?: string;
  /** Organization entity ids whose people are suggested for this context. */
  orgs?: string[] | null;
  sort?: number;
}
export interface Membership extends Base {
  person: string;
  context: string;
  primary?: boolean;
}
export interface ImportRun extends Base {
  status: string;
  newest_note?: string;
}

export interface Raw {
  entities: Entity[];
  people: Person[];
  organizations: Organization[];
  nodes: NodeRec[];
  points: ContactPoint[];
  dates: KeyDate[];
  interactions: Interaction[];
  edges: Edge[];
  mentions: Mention[];
  imports: ImportRun[];
  identities: Identity[];
  contexts: Context[];
  memberships: Membership[];
  enrichment: EnrichmentProposal[];
  orgNews: OrgNewsItem[];
}

export const emptyRaw = (): Raw => ({ entities: [], people: [], organizations: [], nodes: [], points: [], dates: [], interactions: [], edges: [], mentions: [], imports: [], identities: [], contexts: [], memberships: [], enrichment: [], orgNews: [] });

export type Health = 'overdue' | 'due' | 'soon' | 'ok' | 'none';

export interface ReachOut {
  person: Person;
  entity: Entity;
  /** Current organization titles, joined (0.10.0: a person can have more than one; primary first). */
  org: string | null;
  /** Current organization entity ids, primary (`current_org`) first, then other `works_at` links (0.10.0). */
  orgIds: string[];
  lastTouch: string | null;
  due: string | null;
  /** Days until due (negative = overdue), null without a schedule. */
  days: number | null;
  health: Health;
}

export interface Model {
  entities: Map<string, Entity>;
  personByEntity: Map<string, Person>;
  orgByEntity: Map<string, Organization>;
  nodeByEntity: Map<string, NodeRec>;
  points: Map<string, ContactPoint[]>;
  dates: Map<string, KeyDate[]>;
  interactions: Map<string, Interaction[]>;
  out: Map<string, Edge[]>;
  in: Map<string, Edge[]>;
  mentions: Mention[];
  reach: Map<string, ReachOut>;
  cutover: boolean;
  today: string;
  identities: Identity[];
  contexts: Context[];
  /** Person entity id → memberships, primary first. */
  memberships: Map<string, Membership[]>;
  enrichment: EnrichmentProposal[];
  orgNews: OrgNewsItem[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s: unknown): s is string => {
  if (typeof s !== 'string' || !DATE.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s; // rejects 2026-02-30
};

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5);
}
/** Local calendar date (the phone's day, not UTC). */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

function group<T>(items: T[], key: (t: T) => string | undefined): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!k) continue;
    const list = m.get(k);
    if (list) list.push(it);
    else m.set(k, [it]);
  }
  return m;
}

export function healthOf(days: number | null): Health {
  if (days === null) return 'none';
  if (days < 0) return 'overdue';
  if (days === 0) return 'due';
  if (days <= 7) return 'soon';
  return 'ok';
}

export function buildModel(raw: Raw, today: string): Model {
  const entities = new Map(raw.entities.map((e) => [e.id, e]));
  const interactions = group(raw.interactions, (i) => i.entity);
  for (const list of interactions.values()) list.sort((a, b) => (a.occurred_on < b.occurred_on ? 1 : a.occurred_on > b.occurred_on ? -1 : 0));
  const m: Model = {
    entities,
    personByEntity: new Map(raw.people.map((p) => [p.entity, p])),
    orgByEntity: new Map(raw.organizations.map((o) => [o.entity, o])),
    nodeByEntity: new Map(raw.nodes.map((n) => [n.entity, n])),
    points: group(raw.points, (p) => p.entity),
    dates: group(raw.dates, (d) => d.entity),
    interactions,
    out: group(raw.edges, (e) => e.source),
    in: group(raw.edges, (e) => e.target),
    mentions: raw.mentions,
    reach: new Map(),
    cutover: raw.imports.some((i) => i.status === 'cutover'),
    today,
    contexts: [...(raw.contexts ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name)),
    memberships: (() => {
      const g = group(raw.memberships ?? [], (x) => x.person);
      for (const l of g.values()) l.sort((a, b) => Number(!!b.primary) - Number(!!a.primary));
      return g;
    })(),
    enrichment: raw.enrichment ?? [],
    orgNews: raw.orgNews ?? [],
    identities: [...(raw.identities ?? [])].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || a.label.localeCompare(b.label)),
  };
  for (const p of raw.people) {
    const entity = entities.get(p.entity);
    if (!entity) continue;
    m.reach.set(p.entity, reachOut(m, p, entity));
  }
  return m;
}

function reachOut(m: Model, person: Person, entity: Entity): ReachOut {
  const logged = (m.interactions.get(person.entity) ?? []).find((i) => i.kind !== 'Created' && isDate(i.occurred_on))?.occurred_on ?? null;
  const own = isDate(person.last_touch) ? person.last_touch : null;
  const lastTouch = own && logged ? (own > logged ? own : logged) : (own ?? logged);
  const cadence = typeof person.cadence_days === 'number' && person.cadence_days > 0 ? person.cadence_days : null;
  const due = person.no_reach_out ? null : isDate(person.next_touch) ? person.next_touch : lastTouch && cadence ? addDays(lastTouch, cadence) : null;
  const days = due ? daysBetween(m.today, due) : null;
  const orgIds = currentOrgIds(m, person.entity);
  const org = orgIds.length ? orgIds.map((o) => m.entities.get(o)!.title).join(', ') : null;
  return { person, entity, org, orgIds, lastTouch, due, days, health: healthOf(days) };
}

/**
 * CA-14c: `Scheduled · Tue` when a future `next_touch` (a planned reach-out) exists, or `Scheduled · Tue 2:30 PM`
 * when `meetingAt` (epoch ms of an upcoming meeting) is given. Read-only: `last_touch` is never rewritten, so a
 * cancelled meeting reverts to the cadence health by itself. Null when nothing is scheduled.
 */
export function scheduledLabel(person: Pick<Person, 'next_touch'>, today: string, meetingAt: number | null = null): string | null {
  const wd = (d: Date) => d.toLocaleDateString('en-US', { weekday: 'short' });
  if (meetingAt !== null && meetingAt > Date.parse(`${today}T00:00:00`)) {
    const d = new Date(meetingAt);
    const h = d.getHours();
    return `Scheduled · ${wd(d)} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }
  if (isDate(person.next_touch) && person.next_touch > today) return `Scheduled · ${wd(new Date(`${person.next_touch}T12:00:00`))}`;
  return null;
}

/** Today screen: overdue and due within `horizon` days, most overdue first. */
export function dueList(m: Model, horizon = 7): ReachOut[] {
  return [...m.reach.values()]
    .filter((r) => r.days !== null && r.days <= horizon && !r.entity.is_ghost)
    .sort((a, b) => a.days! - b.days! || a.person.display_name.localeCompare(b.person.display_name));
}

/** The next scheduled person after the due window (for the empty state). */
export function nextScheduled(m: Model, horizon = 7): ReachOut | null {
  return [...m.reach.values()].filter((r) => r.days !== null && r.days > horizon).sort((a, b) => a.days! - b.days!)[0] ?? null;
}

export interface UpcomingDate {
  entityId: string;
  title: string;
  label: string;
  on: string;
  days: number;
  years: number | null;
}

/** Birthdays, anniversaries and other dates in the next `days` days (recurring dates roll to their next occurrence). */
export function upcomingDates(m: Model, days = 30): UpcomingDate[] {
  const out: UpcomingDate[] = [];
  const year = Number(m.today.slice(0, 4));
  for (const [entityId, list] of m.dates) {
    const e = m.entities.get(entityId);
    if (!e) continue;
    for (const d of list) {
      if (d.kind === 'last_touch' || d.kind === 'next_touch' || d.kind === 'created') continue; // reach-out dates: shown under "due", not again here
      const md = `${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
      let on: string | null = null;
      if (d.recurring) {
        for (const y of [year, year + 1]) {
          const c = `${y}-${md}`;
          if (isDate(c) && c >= m.today) {
            on = c;
            break;
          }
        }
      } else if (d.year) on = `${d.year}-${md}`;
      if (!on || !isDate(on)) continue;
      const n = daysBetween(m.today, on);
      if (n < 0 || n > days) continue;
      const label = d.label || d.kind.replace(/_/g, ' ');
      out.push({ entityId, title: e.title, label, on, days: n, years: d.year && d.recurring ? Number(on.slice(0, 4)) - d.year : null });
    }
  }
  return out.sort((a, b) => a.days - b.days || a.title.localeCompare(b.title));
}

const fold = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
const asStrings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' ? [v] : []);

export interface Hit {
  entity: Entity;
  subtitle: string;
  score: number;
}

/** Subtitle line for a row: job · org for people, industry for orgs, type for nodes. */
export function subtitle(m: Model, e: Entity): string {
  const p = m.personByEntity.get(e.id);
  if (p) return [p.job_title, currentOrgIds(m, e.id).map((o) => m.entities.get(o)!.title).join(', ')].filter(Boolean).join(' · ');
  const o = m.orgByEntity.get(e.id);
  if (o) return [o.industry, o.hq_location].filter(Boolean).join(' · ') || 'Organization';
  const n = m.nodeByEntity.get(e.id);
  if (n) return [n.node_type, n.org ? m.entities.get(n.org)?.title : null].filter(Boolean).join(' · ');
  return e.is_ghost ? `${e.kind} · no note yet` : e.kind;
}

/**
 * Local search over names, aliases, job titles, organisations, emails and phone numbers. Every
 * whitespace-separated term must match somewhere; title prefix matches rank first. Ghost entities
 * (linked but never written) are included last so they can still be found.
 */
export function search(m: Model, query: string, opts: { kinds?: string[]; limit?: number } = {}): Hit[] {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const limit = opts.limit ?? 50;
  const hits: Hit[] = [];
  for (const e of m.entities.values()) {
    if (opts.kinds && !opts.kinds.includes(e.kind)) continue;
    const title = fold(e.title);
    const sub = subtitle(m, e);
    const p = m.personByEntity.get(e.id);
    const hay = [title, ...asStrings(e.aliases).map(fold), fold(sub), ...(m.points.get(e.id) ?? []).map((c) => fold(c.value_norm)), p?.location ? fold(p.location) : ''].join('\n');
    if (!terms.every((t) => hay.includes(t))) continue;
    let score = 0;
    if (terms.length && title.startsWith(terms[0]!)) score += 4;
    else if (terms.length && title.split(/\s+/).some((w) => w.startsWith(terms[0]!))) score += 2;
    if (!e.is_ghost) score += 1;
    if (e.kind === 'person') score += 0.5;
    hits.push({ entity: e, subtitle: sub, score });
  }
  hits.sort((a, b) => b.score - a.score || a.entity.title.localeCompare(b.entity.title));
  return terms.length ? hits.slice(0, limit) : hits.sort((a, b) => a.entity.title.localeCompare(b.entity.title)).slice(0, limit);
}

export const RELATION_LABEL: Record<string, string> = {
  works_at: 'Works at',
  worked_at: 'Worked at',
  involved_in: 'Involved in',
  alumnus_of: 'Alumnus of',
  knows: 'Knows',
  reports_to: 'Reports to',
  key_contact: 'Key contact',
  primary_contact: 'Primary contact',
  related_to: 'Related to',
  subsidiary_of: 'Part of',
  member_of: 'Member of',
  listed_under: 'Listed under',
  mentions: 'Mentions',
};
const INVERSE_LABEL: Record<string, string> = {
  works_at: 'People here',
  worked_at: 'Former people',
  involved_in: 'Involved',
  alumnus_of: 'Alumni',
  knows: 'Known by',
  reports_to: 'Reports',
  key_contact: 'Key contact for',
  primary_contact: 'Primary contact for',
  related_to: 'Related',
  subsidiary_of: 'Units',
  member_of: 'Members',
  listed_under: 'Listed here',
  mentions: 'Mentioned in',
};

export interface LinkGroup {
  label: string;
  items: { entity: Entity; detail: string }[];
}

/** Relationships for a card: outgoing edges by relation, then backlinks (incoming) by relation. */
export function linkGroups(m: Model, entityId: string): LinkGroup[] {
  const groups = new Map<string, Map<string, { entity: Entity; detail: string }>>();
  const add = (label: string, otherId: string, e: Edge) => {
    const other = m.entities.get(otherId);
    if (!other || otherId === entityId) return;
    let g = groups.get(label);
    if (!g) groups.set(label, (g = new Map()));
    if (g.has(otherId)) return;
    const via = e.context_note && e.context_note !== otherId ? m.entities.get(e.context_note)?.title : null;
    g.set(otherId, { entity: other, detail: [e.section, via ? `via ${via}` : null].filter(Boolean).join(' · ') });
  };
  for (const e of m.out.get(entityId) ?? []) add(RELATION_LABEL[e.relation] ?? e.relation.replace(/_/g, ' '), e.target, e);
  for (const e of m.in.get(entityId) ?? []) add(INVERSE_LABEL[e.relation] ?? `${e.relation.replace(/_/g, ' ')} (from)`, e.source, e);
  return [...groups.entries()].map(([label, items]) => ({ label, items: [...items.values()].sort((a, b) => a.entity.title.localeCompare(b.entity.title)) }));
}

/** People who share an organisation, role, project, event or group with this person (warm intros). */
export function sharedContext(m: Model, personId: string, limit = 20, skipVia: (viaId: string) => boolean = () => false): { entity: Entity; via: string[] }[] {
  const viaOf = (id: string): Set<string> => {
    const s = new Set<string>();
    for (const e of [...(m.out.get(id) ?? []), ...(m.in.get(id) ?? [])]) {
      const other = e.source === id ? e.target : e.source;
      const k = m.entities.get(other)?.kind;
      if (k && k !== 'person') s.add(other);
      if (e.context_note) s.add(e.context_note);
    }
    s.delete(id);
    for (const v of [...s]) if (skipVia(v)) s.delete(v);
    return s;
  };
  const mine = viaOf(personId);
  const found = new Map<string, Set<string>>();
  for (const via of mine) {
    for (const e of [...(m.out.get(via) ?? []), ...(m.in.get(via) ?? [])]) {
      const other = e.source === via ? e.target : e.source;
      if (other === personId || m.entities.get(other)?.kind !== 'person') continue;
      let s = found.get(other);
      if (!s) found.set(other, (s = new Set()));
      s.add(via);
    }
  }
  return [...found.entries()]
    .map(([id, via]) => ({ entity: m.entities.get(id)!, via: [...via].map((v) => m.entities.get(v)?.title ?? v).sort() }))
    .sort((a, b) => b.via.length - a.via.length || a.entity.title.localeCompare(b.entity.title))
    .slice(0, limit);
}

// ------------------------------------------------------------------ graph (same shape as Supra---Contacts src/graph.ts)
export interface GraphNode {
  id: string;
  t: string;
  k: string;
  g: 0 | 1;
  d: number;
  sen?: string;
  rel?: string;
  org?: string;
  job?: string;
  email?: string;
  phone?: string;
  due?: string;
  /** Profile rows for the side panel (0.7.0): the card's YAML fields with live values. */
  info?: [string, string][];
  /** Discovery Graph v2 (P25-C6): circle, trusted bridge (Inner / Acolyte), health state and hub silhouette. */
  circle?: Circle | null;
  trusted?: boolean;
  health?: HealthState;
  hub?: boolean;
}
export interface GraphLink {
  s: number;
  t: number;
  w: number;
  r: string;
}
export interface GraphData {
  generated: string;
  nodes: GraphNode[];
  links: GraphLink[];
  /** Catch-all hubs (LinkedIn, Baypath) left out of this graph; 0 when `hideCatchAll` is off. */
  hiddenHubCount: number;
}
/** Kinds drawn as a hub (rounded square): places and groups rather than people. Schools are organizations. */
export const HUB_KINDS: readonly string[] = ['organization', 'role', 'project', 'event', 'group'];

function primaryPoint(m: Model, entityId: string, channels: string[]): string | undefined {
  const list = (m.points.get(entityId) ?? []).filter((c) => channels.includes(c.channel) && c.is_valid !== false);
  list.sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary));
  return list[0]?.value_norm;
}
const mentionKey = (s: string) => fold(s).replace(/\s+/g, ' ').trim();

export function graphData(m: Model, opts: { contactInfo?: boolean; hideCatchAll?: boolean } = {}): GraphData {
  const contactInfo = opts.contactInfo ?? true;
  // Catch-all hubs (LinkedIn / Baypath) leave the graph only: people and explicit edges stay in the data and on cards.
  const hidden = new Set<string>();
  if (opts.hideCatchAll ?? true) for (const e of m.entities.values()) if (isExcludedHub(e.title)) hidden.add(e.id);
  const degree = new Map<string, Set<string>>();
  const pairs = new Map<string, { a: string; b: string; w: number; r: Set<string> }>();
  for (const list of m.out.values()) {
    for (const e of list) {
      if (e.source === e.target || !m.entities.has(e.source) || !m.entities.has(e.target)) continue;
      if (hidden.has(e.source) || hidden.has(e.target)) continue;
      const [a, b] = e.source < e.target ? [e.source, e.target] : [e.target, e.source];
      const k = `${a}|${b}`;
      const p = pairs.get(k);
      if (p) {
        p.w++;
        p.r.add(e.relation);
      } else pairs.set(k, { a, b, w: 1, r: new Set([e.relation]) });
      for (const [x, y] of [[e.source, e.target], [e.target, e.source]] as const) {
        let s = degree.get(x);
        if (!s) degree.set(x, (s = new Set()));
        s.add(y);
      }
    }
  }
  const ents = [...m.entities.values()].filter((e) => !hidden.has(e.id)).map((e) => ({ e, d: degree.get(e.id)?.size ?? 0 }));
  ents.sort((x, y) => y.d - x.d || x.e.title.localeCompare(y.e.title));
  const nodes: GraphNode[] = [];
  const index = new Map<string, number>();
  for (const { e, d } of ents) {
    const n: GraphNode = { id: e.id, t: e.title, k: e.kind, g: e.is_ghost ? 1 : 0, d };
    if (e.seniority) n.sen = e.seniority;
    if (e.relationship) n.rel = e.relationship;
    if (HUB_KINDS.includes(e.kind)) n.hub = true;
    const circle = e.kind === 'person' ? circleOf(e) : null;
    if (circle) {
      n.circle = circle;
      n.trusted = circle === 'inner' || circle === 'acolyte';
    }
    const r = m.reach.get(e.id);
    if (r && e.kind === 'person') n.health = healthModel(r, m.today).state;
    if (r) {
      if (r.org) n.org = r.org;
      if (r.person.job_title) n.job = r.person.job_title;
      if (r.due) n.due = r.due;
      if (contactInfo) {
        const email = primaryPoint(m, e.id, ['email']);
        const phone = primaryPoint(m, e.id, ['phone', 'google_voice', 'whatsapp']);
        if (email) n.email = email;
        if (phone) n.phone = phone;
      }
    }
    if (e.kind === 'person' && !e.is_ghost) {
      const info = profileRows(m, e.id).filter(([k]) => contactInfo || !CONTACT_LABELS.has(k));
      if (info.length) n.info = info;
    }
    index.set(e.id, nodes.length);
    nodes.push(n);
  }
  const links: GraphLink[] = [];
  const byPair = new Map<string, GraphLink>();
  const link = (s: number, t: number, w: number, rels: string[]) => {
    if (s === t) return;
    const [lo, hi] = s < t ? [s, t] : [t, s];
    const k = `${lo}|${hi}`;
    const cur = byPair.get(k);
    if (cur) {
      cur.w += w;
      cur.r = [...new Set([...cur.r.split(','), ...rels])].join(',');
      return;
    }
    const l = { s: lo, t: hi, w, r: rels.join(',') };
    byPair.set(k, l);
    links.push(l);
  };
  for (const p of pairs.values()) link(index.get(p.a)!, index.get(p.b)!, p.w, [...p.r].sort());

  // Unlinked names as lightweight nodes, as in the desktop export (hidden in the viewer until enabled).
  const byTitle = new Map([...m.entities.values()].filter((e) => !hidden.has(e.id)).map((e) => [mentionKey(e.title), e.id]));
  const mentionDeg = new Map<number, number>();
  for (const mn of [...m.mentions].sort((a, b) => a.entity.localeCompare(b.entity) || a.text.localeCompare(b.text))) {
    const host = index.get(mn.parent ?? mn.entity) ?? index.get(mn.entity);
    if (host === undefined) continue;
    const key = mentionKey(mn.text);
    let at = index.get(byTitle.get(key) ?? '');
    if (at === undefined) {
      const id = `m:${key.includes(' ') ? key : `${key}@${mn.entity}`}`;
      at = index.get(id);
      if (at === undefined) {
        at = nodes.length;
        index.set(id, at);
        nodes.push({ id, t: mn.text, k: 'mention', g: 0, d: 0 });
      }
    }
    link(at, host, 1, [mn.parent ? 'listed_under' : 'mentions']);
    const note = index.get(mn.entity);
    if (mn.parent && note !== undefined && note !== host) link(note, at, 1, ['mentions']);
  }
  for (const l of links) for (const i of [l.s, l.t]) if (nodes[i]!.k === 'mention') mentionDeg.set(i, (mentionDeg.get(i) ?? 0) + 1);
  for (const [i, d] of mentionDeg) nodes[i]!.d = d;
  return { generated: new Date().toISOString(), nodes, links, hiddenHubCount: hidden.size };
}

/** Node indexes within `hops` steps of `centerIdx` (1 or 2), the centre included: the focus set for the drawer. */
export function neighborhood(data: GraphData, centerIdx: number, hops: 1 | 2): Set<number> {
  const out = new Set<number>();
  if (centerIdx < 0 || centerIdx >= data.nodes.length) return out;
  const adj = new Map<number, number[]>();
  const push = (a: number, b: number) => {
    const list = adj.get(a);
    if (list) list.push(b);
    else adj.set(a, [b]);
  };
  for (const l of data.links) {
    push(l.s, l.t);
    push(l.t, l.s);
  }
  out.add(centerIdx);
  let frontier = [centerIdx];
  for (let d = 0; d < hops; d++) {
    const next: number[] = [];
    for (const a of frontier) {
      for (const b of adj.get(a) ?? []) {
        if (out.has(b)) continue;
        out.add(b);
        next.push(b);
      }
    }
    frontier = next;
  }
  return out;
}

// ------------------------------------------------------------------ edits (validated before they reach data.*)
export interface PersonEdit {
  job_title: string;
  department: string;
  location: string;
  preferred_channel: string;
  cadence_days: string;
  next_touch: string;
  how_met: string;
}

export function validatePersonEdit(input: PersonEdit): { ok: true; patch: Record<string, unknown> } | { ok: false; errors: Partial<Record<keyof PersonEdit, string>> } {
  const errors: Partial<Record<keyof PersonEdit, string>> = {};
  const patch: Record<string, unknown> = {};
  const text = (k: 'job_title' | 'department' | 'location' | 'preferred_channel' | 'how_met', max: number) => {
    const v = input[k].trim();
    if (v.length > max) errors[k] = `At most ${max} characters.`;
    patch[k] = v;
  };
  text('job_title', 200);
  text('department', 200);
  text('location', 200);
  text('preferred_channel', 50);
  text('how_met', 1000);
  const cad = input.cadence_days.trim();
  if (cad === '') patch.cadence_days = 0;
  else if (!/^\d{1,4}$/.test(cad)) errors.cadence_days = 'Whole days, for example 30.';
  else patch.cadence_days = Number(cad);
  const next = input.next_touch.trim();
  if (next !== '' && !isDate(next)) errors.next_touch = 'Use YYYY-MM-DD.';
  patch.next_touch = next;
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, patch };
}

export const TOUCH_KINDS = ['Call', 'Message', 'Email', 'Meeting', 'Note'] as const;

/** Records for "log a touch": an interaction plus the person's last_touch (and a next_touch that has passed is cleared so the cadence takes over). */
export function touchWrites(entityId: string, person: Person | undefined, today: string, kind: string, summary: string): { interaction: Record<string, unknown>; personPatch: Record<string, unknown> | null } {
  let personPatch: Record<string, unknown> | null = null;
  if (person) {
    personPatch = { last_touch: today };
    // A touch fulfils any pending next touch (one in 3 days used to keep the person due).
    if (person.next_touch) personPatch.next_touch = '';
  }
  return {
    interaction: { entity: entityId, occurred_on: today, kind, summary: summary.trim().slice(0, 5000), source: 'contacts-app' },
    personPatch,
  };
}

// ------------------------------------------------------------------ card sections (v0.2)
// One row per linked entity, whatever mix of relations connects them ("current · primary contact"
// instead of three rows for one person), grouped by what the other side is. Roles (Nick's own past
// jobs, used as hub notes in Obsidian) become a "Known from" note instead of a relationship list.

/** Neutral labels: they read the same from either side ("B37 — current", "Santiago — current"). */
const LINK_LABEL: Record<string, string> = {
  works_at: 'current',
  worked_at: 'former',
  primary_contact: 'primary contact',
  key_contact: 'key contact',
  member_of: 'member',
  alumnus_of: 'alumni',
  involved_in: 'involved',
  listed_under: 'listed',
  knows: 'knows',
  related_to: 'related',
  mentions: 'mentioned',
};
const LABEL_ORDER = ['current', 'former', 'primary contact', 'key contact', 'reports to', 'direct report', 'member', 'part of', 'unit', 'alumni', 'involved', 'knows', 'related', 'listed', 'mentioned'];

function linkLabel(e: Edge, fromSelf: boolean): string {
  if (e.relation === 'reports_to') return fromSelf ? 'reports to' : 'direct report';
  if (e.relation === 'subsidiary_of') return fromSelf ? 'part of' : 'unit';
  return LINK_LABEL[e.relation] ?? e.relation.replace(/_/g, ' ');
}

export interface LinkRow {
  entity: Entity;
  labels: string[];
  /** Heading the link was written under in the vault (e.g. "Vendors"), when there is one. */
  sections: string[];
}

/** Every entity linked to `id`, one row each, relations merged; "mentioned"/"listed" drop out next to stronger links. */
export function consolidatedLinks(m: Model, id: string): LinkRow[] {
  const rows = new Map<string, { labels: Set<string>; sections: Set<string> }>();
  const add = (other: string, label: string, section?: string) => {
    if (other === id || !m.entities.has(other)) return;
    let r = rows.get(other);
    if (!r) rows.set(other, (r = { labels: new Set(), sections: new Set() }));
    r.labels.add(label);
    if (section) r.sections.add(section.split(' > ').at(-1)!);
  };
  for (const e of m.out.get(id) ?? []) add(e.target, linkLabel(e, true), e.section);
  for (const e of m.in.get(id) ?? []) add(e.source, linkLabel(e, false), e.section);
  const p = m.personByEntity.get(id);
  if (p?.current_org) add(p.current_org, 'current');
  if (p?.alma_mater) add(p.alma_mater, 'alumni');
  // C21-2: prior_orgs are former organizations; C21-1: an organization note that names a person.
  for (const o of asStrings(p?.prior_orgs)) add(o, 'former');
  const idx = linkIndex(m);
  for (const o of idx.priorByOrg.get(id) ?? []) add(o, 'former');
  for (const o of idx.mentionsOf.get(id) ?? []) add(o, 'mentioned');
  for (const o of idx.mentionedBy.get(id) ?? []) add(o, 'mentioned');
  const out: LinkRow[] = [];
  for (const [other, r] of rows) {
    const strong = [...r.labels].filter((l) => l !== 'mentioned' && l !== 'listed');
    const labels = (strong.length ? (r.labels.has('listed') && !strong.some((l) => l === 'current' || l === 'former') ? [...strong, 'listed'] : strong) : [...r.labels]).sort((a, b) => LABEL_ORDER.indexOf(a) - LABEL_ORDER.indexOf(b));
    out.push({ entity: m.entities.get(other)!, labels, sections: [...r.sections] });
  }
  return out.sort((a, b) => a.entity.title.localeCompare(b.entity.title));
}

export interface SectionItem {
  entity: Entity;
  sub: string;
  /** Sub-heading inside the section (department on a company card). */
  group?: string;
}
export interface CardSection {
  key: string;
  label: string;
  items: SectionItem[];
}
export interface AlmaMater {
  school: Entity;
  fellows: Entity[];
}
export interface CardView {
  /** Nick's own roles this card is linked to: an FYI with dates, not a relationship. */
  knownFrom: { entity: Entity; when: string | null }[];
  almaMater: AlmaMater[];
  sections: CardSection[];
}

function nodeWhen(m: Model, id: string): string | null {
  const n = m.nodeByEntity.get(id);
  if (!n) return null;
  const y = (d?: string) => (d ? d.slice(0, 4) : '');
  if (n.start_date || n.end_date) return `${y(n.start_date) || '…'}–${y(n.end_date) || 'now'}`;
  return n.occurred_on ? y(n.occurred_on) : null;
}

const isSchoolLink = (r: LinkRow) => r.labels.length === 1 && r.labels[0] === 'alumni';
const joinSub = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' · ');

/** People who went to `school`: alumnus_of edges or the alma_mater field. */
export function alumniOf(m: Model, school: string): Entity[] {
  const ids = new Set<string>();
  for (const e of m.in.get(school) ?? []) if (e.relation === 'alumnus_of' && m.entities.get(e.source)?.kind === 'person') ids.add(e.source);
  for (const p of m.personByEntity.values()) if (p.alma_mater === school) ids.add(p.entity);
  return [...ids].map((i) => m.entities.get(i)!).filter(Boolean).sort((a, b) => a.title.localeCompare(b.title));
}

export function cardView(m: Model, id: string): CardView {
  const self = m.entities.get(id);
  const links = consolidatedLinks(m, id);
  const kindOf = (r: LinkRow) => r.entity.kind;
  const view: CardView = { knownFrom: [], almaMater: [], sections: [] };
  const push = (key: string, label: string, items: SectionItem[]) => {
    if (items.length) view.sections.push({ key, label, items });
  };
  const personSub = (r: LinkRow) => {
    const p = m.personByEntity.get(r.entity.id);
    return joinSub(p?.job_title, r.labels.join(' · '), !p?.job_title && r.sections.length ? r.sections.join(', ') : null);
  };
  const plainSub = (r: LinkRow) => joinSub(r.labels.join(' · '), nodeWhen(m, r.entity.id));

  for (const r of links) if (kindOf(r) === 'role') view.knownFrom.push({ entity: r.entity, when: nodeWhen(m, r.entity.id) });

  if (self?.kind === 'person') {
    const orgs = links.filter((r) => kindOf(r) === 'organization' && !isSchoolLink(r));
    const rank = (r: LinkRow) => (r.labels.includes('current') ? 0 : r.labels.some((l) => l.includes('contact') || l === 'member') ? 1 : r.labels.includes('former') ? 2 : 3);
    orgs.sort((a, b) => rank(a) - rank(b) || a.entity.title.localeCompare(b.entity.title));
    push('orgs', 'Organizations', orgs.map((r) => ({ entity: r.entity, sub: joinSub(r.labels.join(' · '), departmentOf(m, r.entity.id, id)) })));
    for (const r of links.filter((x) => kindOf(x) === 'organization' && x.labels.includes('alumni'))) {
      view.almaMater.push({ school: r.entity, fellows: alumniOf(m, r.entity.id).filter((e) => e.id !== id) });
    }
    push('projects', 'Projects', links.filter((r) => kindOf(r) === 'project').map((r) => ({ entity: r.entity, sub: plainSub(r) })));
    push('events', 'Events & groups', links.filter((r) => ['event', 'group'].includes(kindOf(r))).map((r) => ({ entity: r.entity, sub: plainSub(r) })));
    push('people', 'People', links.filter((r) => kindOf(r) === 'person').map((r) => ({ entity: r.entity, sub: personSub(r) })));
    push('notes', 'Notes', links.filter((r) => kindOf(r) === 'note').map((r) => ({ entity: r.entity, sub: r.labels.join(' · ') })));
    return view;
  }

  // Organizations, projects, events, groups, roles, notes: people first.
  const people = links.filter((r) => kindOf(r) === 'person');
  const status = (r: LinkRow) => (r.labels.includes('current') || r.labels.some((l) => l.includes('contact') || l === 'member' || l === 'direct report') ? 0 : r.labels.includes('former') ? 2 : r.labels.includes('alumni') ? 3 : 1);
  const hasDepartments = people.some((r) => departmentOf(m, id, r.entity.id));
  const groupOf = (r: LinkRow) => {
    const s = status(r);
    if (s === 2) return 'Former';
    if (s === 3) return 'Alumni';
    if (!hasDepartments) return undefined;
    return departmentOf(m, id, r.entity.id) || 'No department';
  };
  const personItems = people
    .map((r) => ({ r, s: status(r), g: groupOf(r) }))
    .sort((a, b) => a.s - b.s || (a.g ?? '').localeCompare(b.g ?? '') || a.r.entity.title.localeCompare(b.r.entity.title))
    .map(({ r, g }) => ({ entity: r.entity, sub: personSub(r), ...(g ? { group: g } : {}) }));
  push('people', 'People', personItems);
  // Projects at an organization: linked projects plus project nodes whose organization is this one.
  const projects = new Map(links.filter((r) => kindOf(r) === 'project').map((r) => [r.entity.id, { entity: r.entity, sub: plainSub(r) }]));
  for (const [eid, n] of m.nodeByEntity) if (n.org === id && n.node_type === 'project' && m.entities.has(eid) && !projects.has(eid)) projects.set(eid, { entity: m.entities.get(eid)!, sub: joinSub(nodeWhen(m, eid)) });
  push('projects', 'Projects', [...projects.values()].sort((a, b) => a.entity.title.localeCompare(b.entity.title)));
  push('orgs', 'Organizations', links.filter((r) => kindOf(r) === 'organization').map((r) => ({ entity: r.entity, sub: r.labels.join(' · ') })));
  push('events', 'Events & groups', links.filter((r) => ['event', 'group'].includes(kindOf(r))).map((r) => ({ entity: r.entity, sub: plainSub(r) })));
  push('notes', 'Notes', links.filter((r) => kindOf(r) === 'note').map((r) => ({ entity: r.entity, sub: r.labels.join(' · ') })));
  return view;
}

/**
 * Shared background for work: organizations (where someone worked or works), projects, events,
 * groups. Schools have their own Alma mater section; Nick's past roles are "Known from" notes.
 */
export function sharedWork(m: Model, personId: string, limit = 20): { entity: Entity; via: string[] }[] {
  const workedAt = (id: string) => (m.in.get(id) ?? []).some((x) => x.relation === 'works_at' || x.relation === 'worked_at') || [...m.personByEntity.values()].some((p) => p.current_org === id);
  const skip = (viaId: string) => {
    const e = m.entities.get(viaId);
    if (!e || e.kind === 'role') return true;
    return e.kind === 'organization' && alumniOf(m, viaId).length > 0 && !workedAt(viaId);
  };
  return sharedContext(m, personId, limit, skip);
}

// ------------------------------------------------------------------ cadence presets (0.2.1)
/** One-tap reach-out cadences on the card; anything else is "Custom" (days in the edit form). */
export const CADENCE_PRESETS: readonly [days: number, label: string][] = [
  [0, 'Off'],
  [14, '2 weeks'],
  [30, 'Monthly'],
  [90, 'Quarterly'],
  [180, '6 months'],
  [365, 'Yearly'],
];

export function cadenceLabel(days: number | null | undefined): string {
  if (!days) return 'Off';
  const preset = CADENCE_PRESETS.find(([d]) => d === days);
  return preset ? preset[1] : `Every ${days} days`;
}

// ------------------------------------------------------------------ departments (0.3.0: on the organization)
/**
 * A person's department at one organization: the organization's own department list (migration
 * 1765152000), else the older per-person field when that organization is their current one.
 */
export function departmentOf(m: Model, orgId: string, personEntityId: string): string | null {
  const org = m.orgByEntity.get(orgId);
  const listed = (org?.departments ?? []).find((d) => d.people.includes(personEntityId));
  if (listed) return listed.name;
  const p = m.personByEntity.get(personEntityId);
  return p?.department && p.current_org === orgId && !(org?.departments ?? []).length ? p.department : null;
}

/** Department list for an organization, with a person moved to `dept` (null removes them from every department). */
export function withDepartment(departments: Department[] | null | undefined, personEntityId: string, dept: string | null): Department[] {
  const out = (departments ?? []).map((d) => ({ name: d.name, people: d.people.filter((x) => x !== personEntityId) }));
  const name = dept?.trim().slice(0, 100);
  if (name) {
    let d = out.find((x) => x.name.toLowerCase() === name.toLowerCase());
    if (!d) out.push((d = { name, people: [] }));
    d.people.push(personEntityId);
  }
  return out.filter((d) => d.people.length || d.name === name).sort((a, b) => a.name.localeCompare(b.name));
}

// ------------------------------------------------------------------ shared background (0.3.0)
export interface SharedRow {
  entity: Entity;
  /** 1: same department, project, event or group. 2: same organization or school. */
  tier: 1 | 2;
  reasons: string[];
  /** A shared school or former organization with someone otherwise far from this contact. */
  surprising: string | null;
}

/**
 * Who shares background with this person, closest first: same department at an organization,
 * same project / event / group, then same organization or school. "Surprising" marks a shared
 * school or former organization with someone more than two steps away from this person in the
 * network once those shared places are set aside: the connection you wouldn't have guessed.
 */
export function sharedBackground(m: Model, personId: string, limit = 30): SharedRow[] {
  const neighbours = (id: string): string[] => [...(m.out.get(id) ?? []).map((e) => e.target), ...(m.in.get(id) ?? []).map((e) => e.source)];
  const kind = (id: string) => m.entities.get(id)?.kind;
  const myLinks = consolidatedLinks(m, personId);
  const schools = new Set(myLinks.filter((r) => r.labels.includes('alumni')).map((r) => r.entity.id));
  const formers = new Set(myLinks.filter((r) => r.labels.includes('former')).map((r) => r.entity.id));
  const rows = new Map<string, { tier: 1 | 2; reasons: Set<string>; weak: Set<string> }>();
  const note = (q: string, tier: 1 | 2, reason: string, weakVia?: string) => {
    if (q === personId || kind(q) !== 'person') return;
    let r = rows.get(q);
    if (!r) rows.set(q, (r = { tier, reasons: new Set(), weak: new Set() }));
    r.tier = Math.min(r.tier, tier) as 1 | 2;
    r.reasons.add(reason);
    if (weakVia) r.weak.add(weakVia);
  };
  for (const link of myLinks) {
    const v = link.entity;
    if (v.kind === 'role' || v.kind === 'person' || v.kind === 'note') continue;
    if (isExcludedHub(v.title)) continue; // LinkedIn / Baypath catch-all hubs (P25-C3)
    const others = consolidatedLinks(m, v.id).filter((r) => r.entity.kind === 'person' && r.entity.id !== personId);
    if (v.kind === 'organization') {
      const myDept = departmentOf(m, v.id, personId);
      const isSchool = schools.has(v.id) && !link.labels.some((l) => l === 'current' || l === 'former');
      for (const o of others) {
        const theirDept = departmentOf(m, v.id, o.entity.id);
        if (myDept && theirDept === myDept) note(o.entity.id, 1, `${myDept} at ${v.title}`);
        else if (isSchool) note(o.entity.id, 2, `went to ${v.title}`, v.id);
        else note(o.entity.id, 2, v.title, formers.has(v.id) || o.labels.includes('former') ? v.id : undefined);
      }
    } else {
      for (const o of others) note(o.entity.id, 1, v.title); // project, event, group
    }
  }
  // Two-step neighbourhood that doesn't pass through the shared schools and former organizations.
  const skip = new Set([...schools, ...formers]);
  const near = new Set<string>([personId]);
  let frontier = [personId];
  for (let depth = 0; depth < 2; depth++) {
    const next: string[] = [];
    for (const n of frontier) {
      for (const x of neighbours(n)) {
        if (skip.has(x) || kind(x) === 'role' || near.has(x)) continue;
        near.add(x);
        next.push(x);
      }
    }
    frontier = next;
  }
  const out: SharedRow[] = [];
  for (const [q, r] of rows) {
    const weakOnly = r.tier === 2 && r.weak.size > 0 && [...r.reasons].every((x) => [...r.weak].some((w) => x === m.entities.get(w)?.title || x === `went to ${m.entities.get(w)?.title}`));
    const surprising = weakOnly && !near.has(q) ? [...r.reasons].join(', ') : null;
    out.push({ entity: m.entities.get(q)!, tier: r.tier, reasons: [...r.reasons], surprising });
  }
  const rank = (x: SharedRow) => (x.tier === 1 ? 0 : x.surprising ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || b.reasons.length - a.reasons.length || a.entity.title.localeCompare(b.entity.title)).slice(0, limit);
}

// ------------------------------------------------------------------ vault extras (0.3.0)
export const SENIORITY_LABEL: Record<string, string> = {
  c_suite: 'C-Suite', csuite: 'C-Suite', executive: 'Executive', vp: 'VP', director: 'Director', manager: 'Manager', individual: 'Individual contributor', ic: 'Individual contributor',
};
/** "C-Suite", "Manager"…: seniority, else the vault's legacy tier as written. */
export function seniorityOf(e: Entity): string | null {
  const s = e.seniority?.trim();
  if (s) return SENIORITY_LABEL[s.toLowerCase().replace(/[\s-]+/g, '_')] ?? s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return e.tier_raw?.trim() || null;
}

/** Front-matter fields without a column of their own (pets, partner, hobbies…), values joined per key. */
export function vaultAttributes(e: Entity): [string, string][] {
  const list = Array.isArray(e.attributes) ? (e.attributes as { key?: unknown; ordinal?: unknown; value?: unknown }[]) : [];
  const by = new Map<string, string[]>();
  for (const a of list.slice().sort((x, y) => Number(x.ordinal ?? 0) - Number(y.ordinal ?? 0))) {
    const k = typeof a.key === 'string' ? a.key : null;
    const v = a.value === null || a.value === undefined ? '' : String(a.value).replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, '$1').trim();
    if (!k || !v) continue;
    by.set(k, [...(by.get(k) ?? []), v]);
  }
  return [...by.entries()].map(([k, vs]) => [k.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), vs.join(', ')]);
}

// ------------------------------------------------------------------ launching (0.4.0, ADR-007 over launcher.open)
export type Channel = 'call' | 'text' | 'whatsapp' | 'linkedin' | 'email';
export interface ReachTarget {
  channel: Channel;
  label: string;
  /** Number, address or profile URL the action uses. */
  value: string;
}

const digits = (s: string) => s.replace(/[^\d]/g, '');
const isE164 = (s: string) => /^\+\d{7,15}$/.test(s);

/** What this card can open, from its contact points: primary first, valid only. */
export function reachTargets(m: Model, entityId: string): ReachTarget[] {
  const pts = (m.points.get(entityId) ?? []).filter((c) => c.is_valid !== false).sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary));
  const first = (channels: string[]) => pts.find((c) => channels.includes(c.channel));
  const out: ReachTarget[] = [];
  const phone = first(['phone', 'google_voice']);
  const wa = first(['whatsapp']) ?? phone;
  const mail = first(['email']);
  const li = pts.find((c) => c.channel === 'linkedin' && /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(c.value_norm || c.value));
  if (phone && isE164(phone.value_norm)) {
    out.push({ channel: 'call', label: 'Call', value: phone.value_norm }, { channel: 'text', label: 'Text', value: phone.value_norm });
  }
  if (wa && isE164(wa.value_norm)) out.push({ channel: 'whatsapp', label: 'WhatsApp', value: wa.value_norm });
  if (li) out.push({ channel: 'linkedin', label: 'LinkedIn', value: li.value_norm || li.value });
  if (mail && /^[^\s@<>"]+@[^\s@<>"]+$/.test(mail.value_norm)) out.push({ channel: 'email', label: 'Email', value: mail.value_norm });
  return out;
}

/**
 * The URL handed to launcher.open (allowed schemes there: https, tel, sms, mailto). Values are
 * encoded; nothing from a note can add a parameter or change the scheme.
 */
export function launchUrl(t: ReachTarget, _identity?: Identity | null): string {
  const enc = encodeURIComponent;
  switch (t.channel) {
    case 'call':
      return `tel:${t.value}`;
    case 'text':
      return `sms:${t.value}`;
    case 'whatsapp':
      return `https://wa.me/${digits(t.value)}`;
    case 'linkedin':
      return t.value;
    case 'email':
      // Every account opens through mailto: Android's app chooser lets you pick Gmail or Outlook
      // (D10 2026-11-29: ms-outlook:// did not open the Outlook app; the chooser was judged adequate).
      return `mailto:${enc(t.value).replace(/%40/g, '@')}`;
  }
}

/** Which app an identity's compose opens in (0.4.0's web openers read as the apps). */
export function openerApp(o: Identity['opener'] | undefined): 'gmail' | 'outlook' | 'default' {
  return o === 'gmail_app' || o === 'gmail_web' ? 'gmail' : o === 'outlook_app' || o === 'outlook_web' ? 'outlook' : 'default';
}

/** The reminder shown before an email opens: the app cannot be told which account to send from. */
export function fromReminder(identity: Identity | null | undefined): string | null {
  if (!identity) return null;
  const app = openerApp(identity.opener);
  if (app === 'default') return `Opens your mail app. Set From to ${identity.address} before you send.`;
  return `Pick ${app === 'gmail' ? 'Gmail' : 'Outlook'}, then set From to ${identity.address} before you send.`;
}

/** The touch kind to preselect after a launch. */
export const TOUCH_FOR: Record<Channel, string> = { call: 'Call', text: 'Message', whatsapp: 'Message', linkedin: 'Message', email: 'Email' };

/** Account to preselect for a person: their remembered one, else the first. */
export function identityFor(m: Model, entityId: string): Identity | null {
  const pref = m.personByEntity.get(entityId)?.preferred_identity;
  return m.identities.find((i) => i.id === pref) ?? m.identities[0] ?? null;
}

// ------------------------------------------------------------------ new contact from Supra (0.4.3)
// Supra's calendar event sheet offers "Add to Contacts" for an attendee who is not a contact yet; it
// opens route `/new?name=…&email=…`, which prefills this form. Nothing is saved until Save.

export interface NewContactPrefill {
  name: string;
  email: string;
}

const EMAIL_OK = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** `/new?name=…&email=…` → the prefill, or null for any other route. Values are trimmed and capped. */
export function parseNewRoute(route: string): NewContactPrefill | null {
  const m = /^\/new(?:\?(.*))?$/.exec(route);
  if (!m) return null;
  const q = new URLSearchParams(m[1] ?? '');
  const email = (q.get('email') ?? '').trim().toLowerCase().slice(0, 254);
  // 0.11.0: a lowercase or underscored name (often guessed from an address) is shown readable; the form stays editable.
  return { name: readableName((q.get('name') ?? '').trim().slice(0, 200)), email: EMAIL_OK.test(email) ? email : '' };
}

/** The entity id of whoever already has this email address, so a second "Add" opens their card instead. */
export function entityWithEmail(m: Model, email: string): string | null {
  const e = email.trim().toLowerCase();
  if (!e) return null;
  for (const [entity, pts] of m.points) if (pts.some((p) => p.channel === 'email' && (p.value_norm || p.value).toLowerCase() === e)) return entity;
  return null;
}

/** Records for a new person: entity, person and (when given) a primary email contact point. */
export function newContactWrites(name: string, email: string): { ok: false; error: string } | { ok: true; entity: Record<string, unknown>; person: (entityId: string) => Record<string, unknown>; point: ((entityId: string) => Record<string, unknown>) | null } {
  const title = readableName(name.trim().replace(/\s+/g, ' ').slice(0, 200));
  if (!title) return { ok: false, error: 'Enter a name.' };
  const e = email.trim().toLowerCase();
  if (e && !EMAIL_OK.test(e)) return { ok: false, error: 'That email address does not look right.' };
  return {
    ok: true,
    entity: { kind: 'person', kind_source: 'default', title, title_key: title.toLowerCase() },
    person: (entityId) => ({ entity: entityId, display_name: title }),
    point: e ? (entityId) => ({ entity: entityId, channel: 'email', value: e, value_norm: e, is_primary: true, is_valid: true, source: 'contacts-app' }) : null,
  };
}


// ------------------------------------------------------------------ networks and contexts (0.5.0, PRD §2.2–2.3)
export const NETWORK_LABEL: Record<Network, string> = { work: 'Work', professional: 'Professional', personal: 'Personal' };

/** The PRD's seed contexts (§2.3); guidance is a starting point Nick edits. Addresses are never seeded. */
export const SEED_CONTEXTS: Omit<Context, 'id'>[] = [
  { name: 'USCD', network: 'work', guidance: 'Email from your USCD account · Teams for chat · calls and texts with Google Voice', sort: 0 },
  { name: 'FMCG', network: 'professional', guidance: 'Email from FMCG (Gmail) · LinkedIn · calls and texts with Google Voice', sort: 1 },
  { name: 'Job search', network: 'professional', guidance: 'Email from the Outlook job-search account · LinkedIn · calls with Google Voice', sort: 2 },
  { name: 'Baypath', network: 'professional', guidance: 'Email from Baypath (Gmail) · calls and texts with Google Voice', sort: 3 },
  { name: 'Milford', network: 'professional', guidance: 'Email from Milford (Outlook) · calls and texts with Google Voice', sort: 4 },
  { name: 'General', network: 'professional', guidance: 'LinkedIn or personal Gmail · calls and texts with Google Voice', sort: 5 },
  { name: 'Personal', network: 'personal', guidance: 'Text or call from your mobile · personal Gmail', sort: 6 },
];

export function contextLabel(c: Context): string {
  return `${NETWORK_LABEL[c.network]} › ${c.name}`;
}

export function primaryContext(m: Model, personEntity: string): Context | null {
  const ms = m.memberships.get(personEntity) ?? [];
  const id = (ms.find((x) => x.primary) ?? ms[0])?.context;
  return id ? (m.contexts.find((c) => c.id === id) ?? null) : null;
}

/**
 * Suggested context for someone with no membership (PRD §2.3, first match wins): the first context,
 * in Nick's order, one of whose organizations this person is linked to (works or worked there, key
 * contact, member, listed under it); else the context named "General" if there is one.
 */
export function suggestContext(m: Model, personEntity: string): Context | null {
  if ((m.memberships.get(personEntity) ?? []).length) return null;
  const links = consolidatedLinks(m, personEntity).filter((r) => r.labels.some((l) => l !== 'mentioned'));
  const linked = new Set(links.map((r) => r.entity.id));
  for (const c of m.contexts) if ((c.orgs ?? []).some((o) => linked.has(o))) return c;
  return m.contexts.find((c) => c.name.toLowerCase() === 'general') ?? null;
}

export type Lens = { network: Network | null; context: string | null };
export const ALL_LENS: Lens = { network: null, context: null };

/** Whether a record shows under the lens: people by membership, organizations by context, the rest only under All. */
export function inLens(m: Model, e: Entity, lens: Lens): boolean {
  if (!lens.network && !lens.context) return true;
  const ok = (c: Context | undefined) => !!c && (!lens.network || c.network === lens.network) && (!lens.context || c.id === lens.context);
  if (e.kind === 'person') return (m.memberships.get(e.id) ?? []).some((x) => ok(m.contexts.find((c) => c.id === x.context)));
  if (e.kind === 'organization') return m.contexts.some((c) => ok(c) && (c.orgs ?? []).includes(e.id));
  return false;
}

// ------------------------------------------------------------------ calendar context (0.12.0, Nick 2026-12-12)
/**
 * The quick context a person belongs to for calendar purposes: Work, Personal, Family, Events. Agenda is meant to
 * use the same four on its items and to list same-context people first when adding guests (core backlog CD-8).
 * Stored as entity tags `context/<key>` (Obsidian nested-tag form) on `contacts_entities.tags`, so no migration;
 * `context/none` records "explicitly none" so a cleared person does not fall back to the suggestion.
 * With no tag, the context is read from the person's existing network contexts (Work and Professional → Work,
 * Personal → Personal). That read-time mapping writes nothing until the owner taps.
 */
export type LifeContext = 'work' | 'personal' | 'family' | 'events';
export const LIFE_CONTEXTS: readonly LifeContext[] = ['work', 'personal', 'family', 'events'];
export const LIFE_CONTEXT_LABEL: Record<LifeContext, string> = { work: 'Work', personal: 'Personal', family: 'Family', events: 'Events' };
const LIFE_TAG = 'context/';
const LIFE_NONE = 'context/none';
const NETWORK_LIFE: Record<Network, LifeContext> = { work: 'work', professional: 'work', personal: 'personal' };

const lifeTags = (e: Pick<Entity, 'tags'>): string[] => asStrings(e.tags).map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter((t) => t.startsWith(LIFE_TAG));

/** The contexts the owner set (tags), in display order; null when none were ever set. */
export function explicitLifeContexts(e: Pick<Entity, 'tags'>): LifeContext[] | null {
  const tags = lifeTags(e);
  if (!tags.length) return null;
  return LIFE_CONTEXTS.filter((k) => tags.includes(`${LIFE_TAG}${k}`));
}

/** The read-time suggestion from the person's network contexts (contacts_memberships), in display order. */
export function derivedLifeContexts(m: Pick<Model, 'memberships' | 'contexts'>, personEntity: string): LifeContext[] {
  const got = new Set<LifeContext>();
  for (const x of m.memberships.get(personEntity) ?? []) {
    const c = m.contexts.find((y) => y.id === x.context);
    if (c && NETWORK_LIFE[c.network]) got.add(NETWORK_LIFE[c.network]);
  }
  return LIFE_CONTEXTS.filter((k) => got.has(k));
}

export interface LifeContextView {
  contexts: LifeContext[];
  /** `set`: the owner chose them; `suggested`: read from network contexts; `none`: nothing yet. */
  source: 'set' | 'suggested' | 'none';
}

export function lifeContextsOf(m: Pick<Model, 'memberships' | 'contexts' | 'entities'>, personEntity: string): LifeContextView {
  const e = m.entities.get(personEntity);
  const set = e ? explicitLifeContexts(e) : null;
  if (set) return { contexts: set, source: 'set' };
  const d = derivedLifeContexts(m, personEntity);
  return { contexts: d, source: d.length ? 'suggested' : 'none' };
}

/** One tap: the shown set with `k` toggled (a suggestion becomes the owner's choice). */
export const toggleLifeContext = (shown: readonly LifeContext[], k: LifeContext): LifeContext[] => LIFE_CONTEXTS.filter((x) => (x === k ? !shown.includes(k) : shown.includes(x)));

/** The entity's tags with the context tags replaced; every other tag is kept as written. */
export function withLifeContexts(tags: unknown, next: readonly LifeContext[]): string[] {
  const keep = asStrings(tags).filter((t) => !t.trim().replace(/^#/, '').toLowerCase().startsWith(LIFE_TAG));
  const want = LIFE_CONTEXTS.filter((k) => next.includes(k)).map((k) => `${LIFE_TAG}${k}`);
  return [...keep, ...(want.length ? want : [LIFE_NONE])];
}

/**
 * The order a guest picker should offer people for an item in `ctx` (the CD-8 rule, kept here so Agenda can copy
 * it byte for byte): same-context people first, then everyone else; each group keeps the incoming order. Nobody
 * is hidden.
 */
export function rankForContext<T>(people: readonly T[], contextsOf: (p: T) => readonly LifeContext[], ctx: LifeContext | null): T[] {
  if (!ctx) return [...people];
  const same = people.filter((p) => contextsOf(p).includes(ctx));
  return [...same, ...people.filter((p) => !contextsOf(p).includes(ctx))];
}

// ------------------------------------------------------------------ phone contacts (0.5.0, E1.3)
export interface PhoneContact {
  id: string;
  name: string;
  phones: string[];
  emails: string[];
}

/** E.164 from what a phone book holds; 10 digits read as US (+1). null when it can't be made valid. */
export function toE164(raw: string): string | null {
  const plus = raw.trim().startsWith('+');
  const d = raw.replace(/\D/g, '');
  if (plus && d.length >= 8 && d.length <= 15) return `+${d}`;
  if (d.length === 10) return `+1${d}`;
  if (d.length === 11 && d.startsWith('1')) return `+${d}`;
  return null;
}
const nameKey = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export interface PhoneMatch {
  contact: PhoneContact;
  /** Existing person this phone contact is (by phone, email, then exact name), or null for a new one. */
  person: Entity | null;
  matchedBy: 'phone' | 'email' | 'name' | null;
  /** What the phone has that Contacts doesn't. */
  newPhones: string[];
  newEmails: string[];
}

export function matchPhoneContact(m: Model, c: PhoneContact): PhoneMatch {
  const phones = [...new Set(c.phones.map(toE164).filter((x): x is string => !!x))];
  const emails = [...new Set(c.emails.map((e) => e.trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];
  let person: Entity | null = null;
  let matchedBy: PhoneMatch['matchedBy'] = null;
  const people = [...m.entities.values()].filter((e) => e.kind === 'person');
  const has = (e: Entity, ch: string[], v: string) => (m.points.get(e.id) ?? []).some((p) => ch.includes(p.channel) && p.value_norm === v);
  for (const e of people) if (phones.some((p) => has(e, ['phone', 'google_voice', 'whatsapp'], p))) { person = e; matchedBy = 'phone'; break; }
  if (!person) for (const e of people) if (emails.some((x) => has(e, ['email'], x))) { person = e; matchedBy = 'email'; break; }
  if (!person && c.name.trim()) {
    const k = nameKey(c.name);
    person = people.find((e) => nameKey(e.title) === k) ?? null;
    if (person) matchedBy = 'name';
  }
  const known = (ch: string[], v: string) => !!person && has(person, ch, v);
  return {
    contact: c,
    person,
    matchedBy,
    newPhones: phones.filter((p) => !known(['phone', 'google_voice', 'whatsapp'], p)),
    newEmails: emails.filter((e) => !known(['email'], e)),
  };
}

// ------------------------------------------------------------------ export (0.5.0, E1.4)
function csvCell(v: string): string {
  // No formula injection when opened in a spreadsheet; a phone number like +15550100101 stays as is.
  const s = /^[=@\t\r]/.test(v) || /^[+-](?![\d\s().-]+$)/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One row per person: the fields you'd want in a spreadsheet. */
export function exportCsv(m: Model): string {
  const head = ['Name', 'Job title', 'Organization', 'Department', 'Contexts', 'Seniority', 'Emails', 'Phones', 'LinkedIn', 'Cadence (days)', 'Last touch', 'Next due'];
  const rows = [...m.entities.values()]
    .filter((e) => e.kind === 'person')
    .sort((a, b) => a.title.localeCompare(b.title))
    .map((e) => {
      const p = m.personByEntity.get(e.id);
      const r = m.reach.get(e.id);
      const pts = m.points.get(e.id) ?? [];
      const pick = (ch: string[]) => pts.filter((x) => ch.includes(x.channel)).map((x) => x.value_norm || x.value).join('; ');
      const orgs = currentOrgIds(m, e.id);
      const org = orgs[0] ?? '';
      return [
        e.title,
        p?.job_title ?? '',
        orgs.map((o) => m.entities.get(o)!.title).join('; '),
        org ? (departmentOf(m, org, e.id) ?? '') : '',
        (m.memberships.get(e.id) ?? []).map((x) => m.contexts.find((c) => c.id === x.context)).filter((c): c is Context => !!c).map(contextLabel).join('; '),
        seniorityOf(e) ?? '',
        pick(['email']),
        pick(['phone', 'google_voice', 'whatsapp']),
        pick(['linkedin']),
        p?.no_reach_out ? 'off' : p?.cadence_days ? String(p.cadence_days) : '',
        r?.lastTouch ?? '',
        r?.due ?? '',
      ];
    });
  return [head, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/**
 * Text inside one Markdown line: line breaks become spaces, then backslash and every character that
 * starts emphasis, code, a link or raw HTML is escaped in one pass, so an input backslash cannot cancel
 * the escape added for the character after it.
 */
export const mdInline = (s: string) => s.replace(/\s*[\r\n\u2028\u2029]+\s*/g, ' ').trim().replace(/[\\`*_[\]<>|]/g, '\\$&');

/** A readable Markdown file, one section per person (a portable copy; not read back). */
export function exportMarkdown(m: Model): string {
  const out: string[] = [`# Contacts export (${m.today})`, ''];
  for (const e of [...m.entities.values()].filter((x) => x.kind === 'person').sort((a, b) => a.title.localeCompare(b.title))) {
    const p = m.personByEntity.get(e.id);
    const ctx = primaryContext(m, e.id);
    out.push(`## ${mdInline(e.title.replace(/#/g, ' '))}`, '');
    const line = (k: string, v: string | null | undefined) => v && out.push(`- **${mdInline(k)}:** ${mdInline(v)}`);
    line('Title', p?.job_title);
    line('Organization', currentOrgIds(m, e.id).map((o) => m.entities.get(o)!.title).join(', ') || null);
    line('Context', ctx ? contextLabel(ctx) : null);
    line('Seniority', seniorityOf(e));
    for (const c of m.points.get(e.id) ?? []) line(c.channel.replace(/_/g, ' '), c.value_norm || c.value);
    line('Last touch', m.reach.get(e.id)?.lastTouch);
    out.push('');
  }
  return out.join('\n');
}

// ------------------------------------------------------------------ profile = the migrated YAML (0.7.0)
const normKey = (k: string) => k.trim().toLowerCase().replace(/[\s-]+/g, '_');
/** YAML keys the app keeps in its own columns: shown with the live value under one label. */
const LIVE_KEYS: Record<string, string> = {
  title: 'Job title', job_title: 'Job title', role: 'Job title', position: 'Job title',
  current_organization: 'Organization', current_org: 'Organization', organization: 'Organization', company: 'Organization', org: 'Organization',
  tier: 'Seniority', seniority: 'Seniority', leadership_level: 'Seniority', level: 'Seniority',
  relationship: 'Relationship',
  location: 'Location', city: 'Location',
  preferred_channel: 'Preferred channel',
  how_met: 'How met',
  email: 'Email', phone: 'Phone',
};
/** Reach-out state (shown by the cadence control) and bookkeeping: not profile rows. */
const SKIP_KEYS = new Set(['type', 'supra_id', 'cadence_days', 'last_touch', 'next_touch', 'first_name', 'last_name', 'name', 'interaction_log']);
const CONTACT_LABELS = new Set(['Email', 'Phone', 'Whatsapp', 'Linkedin']);

/** One YAML value as text: wikilinks and Markdown links reduced to their text, lists joined. */
export function yamlText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(yamlText).filter(Boolean).join(', ');
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'object') return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${yamlText(x)}`).join('; ');
  return String(v)
    .replace(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim();
}
const labelOf = (k: string) => k.trim().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
export function frontmatterOf(e: Entity): Record<string, unknown> {
  let fm = e.frontmatter;
  if (typeof fm === 'string') {
    try {
      fm = JSON.parse(fm);
    } catch {
      fm = null;
    }
  }
  return fm && typeof fm === 'object' && !Array.isArray(fm) ? (fm as Record<string, unknown>) : {};
}

/** Live values for the keys the app owns. */
function liveProfile(m: Model, id: string): Map<string, string> {
  const e = m.entities.get(id)!;
  const p = m.personByEntity.get(id);
  const out = new Map<string, string>();
  const set = (k: string, v: string | null | undefined) => {
    if (v && v.trim()) out.set(k, v.trim());
  };
  set('Job title', p?.job_title);
  set('Organization', currentOrgIds(m, id).map((o) => m.entities.get(o)!.title).join(', ') || undefined);
  set('Seniority', seniorityOf(e));
  set('Relationship', e.relationship);
  set('Location', p?.location);
  set('Preferred channel', p?.preferred_channel);
  set('How met', p?.how_met);
  set('Email', primaryPoint(m, id, ['email']));
  set('Phone', primaryPoint(m, id, ['phone', 'google_voice']));
  return out;
}

/**
 * The card's profile: every field of the migrated YAML in its original order (empty ones left
 * out), with the app's live value for the fields it keeps in columns, then live fields the YAML
 * never had (contacts added in the app have no YAML at all).
 */
export function profileRows(m: Model, id: string): [string, string][] {
  const e = m.entities.get(id);
  if (!e) return [];
  const live = liveProfile(m, id);
  const rows: [string, string][] = [];
  const used = new Set<string>();
  for (const [k, v] of Object.entries(frontmatterOf(e))) {
    const nk = normKey(k);
    if (SKIP_KEYS.has(nk)) continue;
    const liveLabel = LIVE_KEYS[nk];
    if (liveLabel) {
      if (used.has(liveLabel)) continue;
      used.add(liveLabel);
      const val = live.get(liveLabel) ?? (liveLabel === 'Seniority' ? '' : yamlText(v));
      if (val) rows.push([liveLabel, val]);
      continue;
    }
    const val = yamlText(v);
    if (val) rows.push([labelOf(k), val]);
  }
  for (const [k, v] of live) if (!used.has(k)) rows.push([k, v]);
  return rows;
}

/** YAML fields the quick edit offers as free text: everything the app has no column for. */
export function editableYamlFields(e: Entity): { key: string; label: string; value: string; list: boolean }[] {
  const out: { key: string; label: string; value: string; list: boolean }[] = [];
  for (const [k, v] of Object.entries(frontmatterOf(e))) {
    const nk = normKey(k);
    if (SKIP_KEYS.has(nk) || LIVE_KEYS[nk] || nk === 'aliases' || nk === 'tags') continue;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) continue; // nested maps stay as migrated
    out.push({ key: k, label: labelOf(k), value: yamlText(v), list: Array.isArray(v) });
  }
  return out;
}

export const SENIORITY_OPTIONS: readonly [value: string, label: string][] = [
  ['', '—'],
  ['c_suite', 'C-Suite'],
  ['vp', 'VP'],
  ['director', 'Director'],
  ['manager', 'Manager'],
  ['individual', 'Individual contributor'],
];

export interface QuickEdit {
  name: string;
  job_title: string;
  organization: string;
  seniority: string;
  email: string;
  phone: string;
  location: string;
  /** Free-text YAML fields by their original key; `newKey`/`newValue` add one. */
  yaml: Record<string, string>;
  newKey: string;
  newValue: string;
}
export type QuickEditPlan = {
  entityPatch: Record<string, unknown> | null;
  personPatch: Record<string, unknown> | null;
  /** Create the organization when the name matches none (title). */
  newOrg: string | null;
  email: { pointId: string | null; value: string } | null;
  phone: { pointId: string | null; value: string } | null;
};

const PHONE_OK = /^\+?[\d\s().-]{7,25}$/;
/** Validate a quick edit and work out the writes. Only fields that changed are written. */
export function planQuickEdit(m: Model, id: string, q: QuickEdit): { ok: false; errors: Partial<Record<keyof QuickEdit, string>> } | { ok: true; plan: QuickEditPlan } {
  const e = m.entities.get(id)!;
  const p = m.personByEntity.get(id);
  const errors: Partial<Record<keyof QuickEdit, string>> = {};
  const name = q.name.trim().replace(/\s+/g, ' ');
  if (!name) errors.name = 'Enter a name.';
  else if (name.length > 200) errors.name = 'At most 200 characters.';
  for (const k of ['job_title', 'location', 'organization'] as const) if (q[k].trim().length > 200) errors[k] = 'At most 200 characters.';
  const email = q.email.trim().toLowerCase();
  if (email && !EMAIL_OK.test(email)) errors.email = 'That email address does not look right.';
  const phone = q.phone.trim();
  if (phone && !PHONE_OK.test(phone)) errors.phone = 'Digits, spaces and + ( ) - only.';
  if (!SENIORITY_OPTIONS.some(([v]) => v === q.seniority)) errors.seniority = 'Pick a level.';
  const newKey = q.newKey.trim();
  if (newKey && !/^[A-Za-z][\w -]{0,49}$/.test(newKey)) errors.newKey = 'Letters, digits, spaces and _ only.';
  if (newKey && !q.newValue.trim()) errors.newValue = 'Enter a value.';
  if (q.newValue.trim() && !newKey) errors.newKey = 'Name the field.';
  if (Object.keys(errors).length) return { ok: false, errors };

  const entityPatch: Record<string, unknown> = {};
  if (name !== e.title) Object.assign(entityPatch, { title: name, title_key: name.toLowerCase() });
  const curSen = e.seniority ? normKey(e.seniority) : '';
  if (q.seniority !== curSen && !(q.seniority === '' && !e.seniority)) entityPatch.seniority = q.seniority;
  const fm = frontmatterOf(e);
  let fmChanged = false;
  const nextFm: Record<string, unknown> = { ...fm };
  for (const f of editableYamlFields(e)) {
    const v = (q.yaml[f.key] ?? f.value).trim();
    if (v === f.value) continue;
    fmChanged = true;
    nextFm[f.key] = f.list ? v.split(',').map((x) => x.trim()).filter(Boolean) : v;
  }
  if (newKey) {
    fmChanged = true;
    nextFm[newKey.replace(/\s+/g, '_')] = q.newValue.trim().slice(0, 1000);
  }
  if (fmChanged) entityPatch.frontmatter = nextFm;

  const personPatch: Record<string, unknown> = {};
  let newOrg: string | null = null;
  if (p) {
    if (name !== p.display_name) personPatch.display_name = name;
    if (q.job_title.trim() !== (p.job_title ?? '')) personPatch.job_title = q.job_title.trim();
    if (q.location.trim() !== (p.location ?? '')) personPatch.location = q.location.trim();
    const orgName = q.organization.trim();
    const curOrg = p.current_org ? m.entities.get(p.current_org)?.title ?? '' : '';
    if (orgName !== curOrg) {
      if (!orgName) personPatch.current_org = '';
      else {
        const match = findByTitle(m, orgName, ['organization']);
        if (match) personPatch.current_org = match;
        else newOrg = orgName;
      }
    }
  }
  const point = (channels: string[], value: string, norm: (s: string) => string) => {
    const list = (m.points.get(id) ?? []).filter((c) => channels.includes(c.channel)).sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary));
    const cur = list[0];
    if (!value) return null; // clearing a detail is done on the card, not here
    if (cur && [cur.value, cur.value_norm].some((x) => x && norm(x) === norm(value))) return null;
    return { pointId: cur?.id ?? null, value };
  };
  return {
    ok: true,
    plan: {
      entityPatch: Object.keys(entityPatch).length ? entityPatch : null,
      personPatch: Object.keys(personPatch).length ? personPatch : null,
      newOrg,
      email: point(['email'], email, (s) => s.toLowerCase()),
      phone: point(['phone', 'google_voice'], phone, (s) => toE164(s) ?? s.replace(/[^\d+]/g, '')),
    },
  };
}

/** An entity whose title matches (case and spacing ignored), optionally of given kinds. */
export function findByTitle(m: Model, title: string, kinds?: string[]): string | null {
  const key = title.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!key) return null;
  for (const e of m.entities.values()) if (e.title.trim().replace(/\s+/g, ' ').toLowerCase() === key && (!kinds || kinds.includes(e.kind))) return e.id;
  return null;
}

// ------------------------------------------------------------------ building out the graph (0.7.0)
export type AddKind = 'person' | 'organization' | 'project' | 'event';
export const ADD_KINDS: readonly [AddKind, string][] = [
  ['person', 'Person'],
  ['organization', 'Company / organization'],
  ['project', 'Project'],
  ['event', 'Event'],
];
/** Relations offered between the selected node and a new one; the first is the default. */
export function linkRelations(fromKind: string | null, kind: AddKind): string[] {
  if (!fromKind) return [];
  const person = (k: string) => k === 'person';
  const org = (k: string) => k === 'organization' || k === 'group';
  const [a, b] = [fromKind, kind as string];
  if (person(a) && person(b)) return ['knows', 'reports_to', 'related_to'];
  if ((person(a) && org(b)) || (org(a) && person(b))) return ['works_at', 'worked_at', 'alumnus_of', 'member_of', 'related_to'];
  if (person(a) || person(b)) return ['involved_in', 'related_to'];
  if (org(a) && org(b)) return ['related_to', 'subsidiary_of'];
  return ['related_to', 'involved_in'];
}
/**
 * The edge for "+ Add linked": person-side first (a person works at an organization, is involved
 * in a project); between two people or two non-people, the selected node is the source.
 */
export function linkEdge(fromId: string, fromKind: string, newId: string, kind: AddKind, relation: string): Record<string, unknown> {
  const newIsSource = kind === 'person' && fromKind !== 'person';
  return { source: newIsSource ? newId : fromId, target: newIsSource ? fromId : newId, relation, origin: 'frontmatter', field: 'supra-app' };
}
/**
 * "+ Add linked…": reuse an entity with the same name and kind instead of making a duplicate;
 * otherwise create it (with its person or organization record).
 */
export function planLinkedAdd(m: Model, fromId: string | null, name: string, kind: AddKind, relation: string): { ok: false; error: string } | { ok: true; existing: string | null; title: string; edge: ((newId: string) => Record<string, unknown>) | null } {
  const title = readableName(name.trim().replace(/\s+/g, ' ').slice(0, 200));
  if (!title) return { ok: false, error: 'Enter a name.' };
  if (!ADD_KINDS.some(([k]) => k === kind)) return { ok: false, error: 'Pick a type.' };
  const from = fromId ? m.entities.get(fromId) : null;
  if (fromId && !from) return { ok: false, error: 'That node is no longer in Contacts.' };
  const kinds = kind === 'organization' ? ['organization', 'group'] : [kind];
  const existing = findByTitle(m, title, kinds);
  if (from) {
    if (!linkRelations(from.kind, kind).includes(relation)) return { ok: false, error: 'Pick how they are connected.' };
    if (existing === from.id) return { ok: false, error: 'That is the node itself.' };
    if (existing) {
      const e = linkEdge(from.id, from.kind, existing, kind, relation);
      if ((m.out.get(String(e.source)) ?? []).some((x) => x.target === e.target && x.relation === relation)) return { ok: false, error: `${m.entities.get(existing)!.title} is already linked that way.` };
    }
  } else if (existing) return { ok: false, error: `${m.entities.get(existing)!.title} is already in Contacts.` };
  return { ok: true, existing, title, edge: from ? (newId) => linkEdge(from.id, from.kind, newId, kind, relation) : null };
}

// ------------------------------------------------------------------ bulk cadence (0.7.0)
/** Patches that set cadence for many people at once; 0 = Off (never in the reach-out queue). */
export function bulkCadencePatches(m: Model, entityIds: Iterable<string>, days: number): { id: string; patch: Record<string, unknown> }[] {
  const out: { id: string; patch: Record<string, unknown> }[] = [];
  for (const eid of entityIds) {
    const p = m.personByEntity.get(eid);
    if (!p) continue;
    const patch: Record<string, unknown> = days > 0 ? { no_reach_out: false, cadence_days: days } : { no_reach_out: true, cadence_days: 0, next_touch: '' };
    if (days > 0 && p.no_reach_out !== true && (p.cadence_days ?? 0) === days) continue;
    if (days === 0 && p.no_reach_out === true && !p.cadence_days && !p.next_touch) continue;
    out.push({ id: p.id, patch });
  }
  return out;
}

// ------------------------------------------------------------------ calendar: add or update (0.7.0)
/** A name for matching: accents, punctuation and case dropped; "Last, First" read as "First Last". */
export function personNameKey(s: string): string {
  let t = s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const comma = /^([^,]+),\s*([^,]+)$/.exec(t);
  if (comma) t = `${comma[2]} ${comma[1]}`;
  return t.replace(/\([^)]*\)/g, ' ').replace(/[^a-z\s'-]/g, ' ').replace(/['-]/g, '').replace(/\s+/g, ' ').trim();
}
/** "ava.torres@x" → "ava torres": a name guess from an address's local part (two or three words only). */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? '';
  const parts = local.split(/[._-]+/).filter((x) => /^[a-z]{2,}$/i.test(x));
  return parts.length >= 2 && parts.length <= 3 ? parts.join(' ').toLowerCase() : '';
}

/** People who may be this calendar attendee, best first: same name, same first and last name, same surname and initial. */
export function similarPeople(m: Model, name: string, email: string, limit = 5): { id: string; why: string }[] {
  const key = personNameKey(name) || nameFromEmail(email);
  if (!key) return [];
  const words = key.split(' ');
  const first = words[0]!, last = words[words.length - 1]!;
  const scored: { id: string; why: string; score: number }[] = [];
  for (const [eid, p] of m.personByEntity) {
    const e = m.entities.get(eid);
    if (!e || e.is_ghost) continue;
    const k = personNameKey(p.display_name || e.title);
    if (!k) continue;
    const w = k.split(' ');
    const f = w[0]!, l = w[w.length - 1]!;
    let score = 0, why = '';
    if (k === key) [score, why] = [3, 'Same name'];
    else if (words.length > 1 && f === first && l === last) [score, why] = [3, 'Same first and last name'];
    else if (words.length > 1 && w.length > 1 && l === last && f[0] === first[0]) [score, why] = [2, 'Same surname and initial'];
    else if (words.length === 1 && w.length > 1 && f === first && email) {
      const domain = email.split('@')[1] ?? '';
      const org = p.current_org ? m.orgByEntity.get(p.current_org) : undefined;
      if (domain && org?.domain && domain.toLowerCase() === org.domain.toLowerCase()) [score, why] = [2, `Same first name at ${org.name}`];
    }
    if (score) scored.push({ id: eid, why, score });
  }
  return scored.sort((a, b) => b.score - a.score || m.entities.get(a.id)!.title.localeCompare(m.entities.get(b.id)!.title)).slice(0, limit).map(({ id, why }) => ({ id, why }));
}

/** `/person/<id>?add_email=…` (calendar: an attendee matched by name). */
export function parsePersonRoute(route: string): { id: string; addEmail: string } | null {
  // `/org/<id>` (CA-14) opens an organisation's card the same way: both ids are entity (or person) ids.
  const r = /^\/(?:person|org)\/([A-Za-z0-9_-]{1,40})(?:\?(.*))?$/.exec(route);
  if (!r) return null;
  const email = (new URLSearchParams(r[2] ?? '').get('add_email') ?? '').trim().toLowerCase().slice(0, 254);
  return { id: r[1]!, addEmail: EMAIL_OK.test(email) ? email : '' };
}

/** The contact point that adds a calendar address to an existing card (primary only if it has no email yet). */
export function addEmailWrite(m: Model, entityId: string, email: string): Record<string, unknown> | null {
  const e = email.trim().toLowerCase();
  if (!EMAIL_OK.test(e)) return null;
  const pts = m.points.get(entityId) ?? [];
  if (pts.some((p) => p.channel === 'email' && (p.value_norm || p.value).toLowerCase() === e)) return null;
  return { entity: entityId, channel: 'email', value: e, value_norm: e, is_primary: !pts.some((p) => p.channel === 'email'), is_valid: true, source: 'calendar' };
}

// ------------------------------------------------------------------ Model C relationship health (P2-5 S1, P25-C1/C2)
export type Circle = 'inner' | 'acolyte' | 'active' | 'warm' | 'network' | 'dormant';
export const CIRCLES: readonly Circle[] = ['inner', 'acolyte', 'active', 'warm', 'network', 'dormant'];
/** Default rhythm per circle in days; `dormant` is exempt from decay pressure. */
export const CIRCLE_CADENCE: Record<Circle, number | null> = { inner: 21, acolyte: 180, active: 45, warm: 120, network: 365, dormant: null };
/** Slow-decay ceiling: an Acolyte stays "Cooling" until 1.50 x its rhythm; everyone else until 1.15. */
export const COOLING_CEILING: Record<Circle, number> = { inner: 1.15, acolyte: 1.5, active: 1.15, warm: 1.15, network: 1.15, dormant: 1.15 };
export const CIRCLE_LABEL: Record<Circle, string> = { inner: 'Inner', acolyte: 'Acolyte', active: 'Active', warm: 'Warm', network: 'Network', dormant: 'Dormant' };

/** The entity's circle from its `relationship` value (case, spacing and a trailing "circle" ignored), else null. */
export function circleOf(e: Entity): Circle | null {
  const v = (e.relationship ?? '').trim().toLowerCase().replace(/[\s_-]+/g, ' ').replace(/ circle$/, '');
  return (CIRCLES as readonly string[]).includes(v) ? (v as Circle) : null;
}

export type HealthState = 'strong' | 'cooling' | 'at-risk' | 'unscheduled' | 'dormant';
export interface HealthModel {
  state: HealthState;
  circle: Circle | null;
  cadenceDays: number | null;
  daysSinceTouch: number | null;
  ratio: number | null;
  overdueDays: number;
  label: string;
  detail: string;
  isTrusted: boolean;
}
const HEALTH_LABEL: Record<HealthState, string> = { strong: 'Strong', cooling: 'Cooling', 'at-risk': 'At Risk', unscheduled: 'Unscheduled', dormant: 'Dormant' };

/** Model C: how far the time since the last touch is through the person's rhythm (their cadence, else the circle's default). */
export function healthModel(r: ReachOut, today: string): HealthModel {
  const circle = circleOf(r.entity);
  const own = typeof r.person.cadence_days === 'number' && r.person.cadence_days > 0 ? r.person.cadence_days : null;
  const cadenceDays = own ?? (circle ? CIRCLE_CADENCE[circle] : null);
  const isTrusted = circle === 'inner' || circle === 'acolyte';
  const days = r.lastTouch && isDate(r.lastTouch) ? Math.max(0, daysBetween(r.lastTouch, today)) : null;
  const base = { circle, cadenceDays, daysSinceTouch: days, isTrusted };
  if (circle === 'dormant') return { ...base, state: 'dormant', ratio: null, overdueDays: 0, label: HEALTH_LABEL.dormant, detail: 'dormant, no reminders' };
  if (r.person.no_reach_out || days === null || !cadenceDays) {
    const detail = r.person.no_reach_out ? 'reach-out is off' : days === null ? 'no touch logged yet' : 'no rhythm set';
    return { ...base, state: 'unscheduled', ratio: null, overdueDays: 0, label: HEALTH_LABEL.unscheduled, detail };
  }
  const ratio = days / cadenceDays;
  const overdueDays = Math.max(0, days - cadenceDays);
  const ceiling = circle ? COOLING_CEILING[circle] : 1.15;
  if (ratio <= 0.8) return { ...base, state: 'strong', ratio, overdueDays, label: HEALTH_LABEL.strong, detail: 'on track' };
  if (ratio <= ceiling) return { ...base, state: 'cooling', ratio, overdueDays, label: HEALTH_LABEL.cooling, detail: circle === 'acolyte' ? 'check-in due, no rush' : 'check in soon' };
  return { ...base, state: 'at-risk', ratio, overdueDays, label: HEALTH_LABEL['at-risk'], detail: `overdue by ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'}` };
}

/** "Every 180 days, from Acolyte" / "Every 30 days, set by you" for the card header. */
export function cadenceNote(h: HealthModel, r: ReachOut): string | null {
  if (!h.cadenceDays) return null;
  const own = typeof r.person.cadence_days === 'number' && r.person.cadence_days > 0;
  return `Every ${h.cadenceDays} days, ${own || !h.circle ? 'set by you' : `from ${CIRCLE_LABEL[h.circle]}`}`;
}

/** Time since last contact for a row: "Today", "12d ago", "4mo ago", "1y ago", "Never"; future dates read as today. */
export function formatRecency(lastTouch: string | null, today: string): { text: string; sr: string } {
  if (!lastTouch || !isDate(lastTouch)) return { text: 'Never', sr: 'Never contacted' };
  const d = daysBetween(lastTouch, today);
  if (d <= 0) return { text: 'Today', sr: 'Last contact today' };
  if (d < 60) return { text: `${d}d ago`, sr: `Last contact ${d} ${d === 1 ? 'day' : 'days'} ago` };
  if (d < 365) {
    const n = Math.min(11, Math.floor(d / 30));
    return { text: `${n}mo ago`, sr: `Last contact ${n} months ago` };
  }
  const y = Math.floor(d / 365);
  return { text: `${y}y ago`, sr: `Last contact ${y} ${y === 1 ? 'year' : 'years'} ago` };
}

/** The three seniority levels that get a badge on rows and cards. */
export function executiveBadge(e: Entity): 'C-Suite' | 'VP' | 'Director' | null {
  const s = seniorityOf(e);
  return s === 'C-Suite' || s === 'VP' || s === 'Director' ? s : null;
}

// ------------------------------------------------------------------ org enrichment and news (P25-C8)
/** Proposed (not yet decided) facts for an organization. */
export function proposedFactsFor(m: Model, orgEntityId: string): EnrichmentProposal[] {
  return m.enrichment.filter((x) => x.entity === orgEntityId && x.status === 'proposed' && !x.deleted);
}

/** Display host of an https: URL (`www.` stripped, ≤ 30 chars), or '' when the URL is not https. */
export function newsHost(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !u.username && !u.password ? u.hostname.replace(/^www\./, '').slice(0, 30) : '';
  } catch {
    return '';
  }
}

/** An organization's headlines, newest first. Only items with an https: URL get a host (and so a tap target). */
export function orgNewsFor(m: Model, orgEntityId: string): OrgNewsItem[] {
  return m.orgNews
    .filter((n) => n.org_entity === orgEntityId && !n.deleted && typeof n.title === 'string' && n.title.trim())
    .map((n) => ({ ...n, host: newsHost(String(n.url ?? '')) }))
    .sort((a, b) => (a.published_at < b.published_at ? 1 : a.published_at > b.published_at ? -1 : 0));
}

export interface NewsSinceTouch {
  items: OrgNewsItem[];
  /** Fallback headlines (up to 5) for "Show latest headlines" when nothing is newer than the last touch. */
  latest: OrgNewsItem[];
  mode: 'since_touch' | 'latest' | 'caught_up' | 'disabled' | 'no_org';
  lastTouch: string | null;
  orgEntityId: string | null;
  orgTitle: string | null;
}

/**
 * "News since last touch" (D03 §D.2): every headline of the person's current org published strictly
 * after their last touch (date granularity), or the latest 5 when no touch was ever logged.
 */
export function orgNewsSinceTouch(m: Model, personEntityId: string): NewsSinceTouch {
  const lastTouch = m.reach.get(personEntityId)?.lastTouch ?? null;
  const orgEntityId = currentOrgIds(m, personEntityId)[0] ?? null;
  if (!orgEntityId) return { items: [], latest: [], mode: 'no_org', lastTouch, orgEntityId: null, orgTitle: null };
  const orgTitle = m.entities.get(orgEntityId)?.title ?? m.orgByEntity.get(orgEntityId)?.name ?? null;
  if (!m.orgByEntity.get(orgEntityId)?.news_enabled) return { items: [], latest: [], mode: 'disabled', lastTouch, orgEntityId, orgTitle };
  const all = orgNewsFor(m, orgEntityId);
  const latest = all.slice(0, 5);
  if (!lastTouch) return { items: latest, latest, mode: latest.length ? 'latest' : 'caught_up', lastTouch, orgEntityId, orgTitle };
  const items = all.filter((n) => String(n.published_at).slice(0, 10) > lastTouch);
  return { items, latest, mode: items.length ? 'since_touch' : 'caught_up', lastTouch, orgEntityId, orgTitle };
}

// ------------------------------------------------------------------ catch-all hubs (P25-C3)
const EXCLUDED_HUBS = new Set(['linkedin', 'linkedin network', 'linkedin content', 'baypath', 'baypath content', 'baypath humane society']);
/** LinkedIn and Baypath catch-all hubs: everyone is "connected" through them, so they never count as shared background. */
export const isExcludedHub = (title: string): boolean => EXCLUDED_HUBS.has(title.trim().replace(/\s+/g, ' ').toLowerCase());

// ------------------------------------------------------------------ cleanup candidates (P25-C4; 0.11.0 strong evidence only)
// 0.11.0: the old detector bucketed records by a raw value and paired everyone in a bucket, so one shared or
// collapsed value (a role inbox, a LinkedIn "website", a lone first name, "Contact 12" → "contact") produced a
// pair for every two records holding it. A suggestion now needs strong evidence: an identifying email, phone or
// LinkedIn profile held by at most SHARED_VALUE_LIMIT records with names that do not contradict, or a very similar
// name plus a corroborating field. Blank, placeholder and shared values are ignored; pairs never chain; and one
// record is in at most MAX_PAIRS_PER_RECORD suggestions at a time.
export interface DuplicatePair {
  key: string;
  kind: 'person' | 'organization';
  a: Entity;
  b: Entity;
  /** Short category: "Same email", "Same phone", "Similar name, same company"… */
  reason: string;
  /** Why, in words, strongest first: "Same email: dana@nw.example", "Name 92% similar + same company (Northwind)". */
  evidence: string[];
  /** 0..1, used to keep the strongest suggestions for a record. */
  score: number;
}
export const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);
/** A value (email, phone, name key) held by more records than this is shared (a role inbox, a switchboard), not identifying. */
export const SHARED_VALUE_LIMIT = 3;
/** Two organizations at most may share a website before it stops counting (brand families share one). */
const SHARED_DOMAIN_LIMIT = 2;
/** One record is in at most this many suggestions; more surface once these are reviewed. */
export const MAX_PAIRS_PER_RECORD = 3;
/** Name similarity (Jaro-Winkler, 0..1) needed for a name-based suggestion, which also needs a corroborating field. */
export const NAME_SIMILARITY_MIN = 0.9;

/** Jaro-Winkler similarity, 0..1. */
export function jaroWinkler(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const am: boolean[] = new Array<boolean>(a.length).fill(false);
  const bm: boolean[] = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - range); j < Math.min(b.length, i + range + 1); j++) {
      if (bm[j] || a[i] !== b[j]) continue;
      am[i] = bm[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let t = 0;
  for (let i = 0, k = 0; i < a.length; i++) {
    if (!am[i]) continue;
    while (!bm[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - t / 2) / matches) / 3;
  let p = 0;
  while (p < 4 && p < a.length && p < b.length && a[p] === b[p]) p++;
  return jaro + p * 0.1 * (1 - jaro);
}

const HONORIFICS = new Set(['mr', 'mrs', 'ms', 'miss', 'mx', 'dr', 'prof', 'sir', 'rev']);
const GENERATIONAL = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);
const CREDENTIALS = new Set(['phd', 'md', 'mba', 'cpa', 'cfa', 'esq', 'dds', 'dvm', 'jd', 'pmp', 'cfp', 'rn', 'msc', 'bsc', 'pharmd']);
const isNameSuffix = (w: string) => GENERATIONAL.has(w) || CREDENTIALS.has(w);
const nameWords = (s: string) => s.replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export interface ParsedName {
  /** Folded words, honorifics and trailing suffixes removed; digits kept ("Contact 12" ≠ "Contact 13"). */
  tokens: string[];
  first: string;
  /** '' for a one-word name. */
  last: string;
  middle: string[];
  /** jr, sr, ii, iii, iv or ''. */
  gen: string;
  /** Text in parentheses ("Pia Quill (Acme)"): a disambiguator, so two different qualifiers mean two people. */
  qual: string;
  full: string;
}
/** A person's name for matching: accents and case folded, "Last, First" read as "First Last". */
export function parsePersonName(s: string): ParsedName {
  const quals: string[] = [];
  const t = fold(String(s ?? '')).replace(/\(([^)]*)\)/g, (_m, q: string) => (quals.push(nameWords(q).join(' ')), ' '));
  const parts = t.split(',').map(nameWords);
  const rest = parts.slice(1).filter((p) => p.length);
  const suffixParts = rest.filter((p) => p.every(isNameSuffix));
  const other = rest.filter((p) => !p.every(isNameSuffix));
  let tokens = other.length === 1 ? [...other[0]!, ...parts[0]!] : [...parts[0]!, ...other.flat()];
  tokens = [...tokens, ...suffixParts.flat()];
  while (tokens.length > 1 && HONORIFICS.has(tokens[0]!)) tokens.shift();
  let gen = '';
  while (tokens.length > 1 && isNameSuffix(tokens[tokens.length - 1]!)) {
    const w = tokens.pop()!;
    if (GENERATIONAL.has(w) && !gen) gen = w;
  }
  const first = tokens[0] ?? '';
  const last = tokens.length > 1 ? tokens[tokens.length - 1]! : '';
  return { tokens, first, last, middle: tokens.slice(1, -1), gen, qual: quals.filter(Boolean).join(' '), full: tokens.join(' ') };
}
/** "rob" / "robert": equal, or one a prefix (3+ letters) of the other. */
const firstNamesMatch = (a: string, b: string) => a === b || (a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b));
const initialMatch = (a: string, b: string) => firstNamesMatch(a, b) || ((a.length === 1 || b.length === 1) && a[0] === b[0]);
/** Names that say these are two different people (so a shared address is a household or a team, not a duplicate). */
function namesContradict(x: ParsedName, y: ParsedName): boolean {
  if (x.qual && y.qual && x.qual !== y.qual) return true;
  if (x.gen && y.gen && x.gen !== y.gen) return true;
  if (!x.tokens.length || !y.tokens.length) return false;
  if (x.last && y.last) return x.last !== y.last && !initialMatch(x.first, y.first);
  const one = x.last ? y : x, two = x.last ? x : y;
  return !two.tokens.some((w) => initialMatch(w, one.first));
}
/** How alike two names are, 0..1: first and last name compared separately (so "Rob" / "Robert Lyle" is not penalised for length), a little off when the middle names differ. */
export function nameSimilarity(x: ParsedName, y: ParsedName): number {
  if (!x.last || !y.last) return jaroWinkler(x.full, y.full);
  const base = 0.4 * jaroWinkler(x.first, y.first) + 0.6 * jaroWinkler(x.last, y.last);
  return x.middle.join(' ') === y.middle.join(' ') ? base : base * 0.97;
}
/** Names close enough to be one person, when something else corroborates it. */
function namesAgree(x: ParsedName, y: ParsedName): boolean {
  if (x.tokens.length < 2 || y.tokens.length < 2 || namesContradict(x, y)) return false;
  if (x.qual !== y.qual || x.gen !== y.gen || x.last !== y.last || !firstNamesMatch(x.first, y.first)) return false;
  if (x.middle.length && y.middle.length) return x.middle.length === y.middle.length && x.middle.every((w, i) => initialMatch(w, y.middle[i]!));
  // A middle initial on one side only is fine ("Dana M. Whitfield"); a whole extra word may be a second surname or another person.
  return [...x.middle, ...y.middle].every((w) => w.length === 1);
}

const WEBMAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'me.com', 'mac.com', 'live.com', 'msn.com', 'proton.me', 'protonmail.com', 'comcast.net', 'gmx.com', 'mail.com', 'yandex.com', 'zoho.com']);
/** Sites many organizations list as their "website" (a profile page, not their own domain). */
const HOSTING = new Set(['linkedin.com', 'facebook.com', 'fb.com', 'instagram.com', 'twitter.com', 'x.com', 'youtube.com', 'tiktok.com', 'google.com', 'sites.google.com', 'goo.gl', 'bit.ly', 'linktr.ee', 'github.com', 'medium.com', 'substack.com', 'wordpress.com', 'wix.com', 'wixsite.com', 'squarespace.com', 'weebly.com', 'blogspot.com', 'tumblr.com', 'crunchbase.com', 'wikipedia.org', 'en.wikipedia.org', 'yelp.com', 'glassdoor.com', 'indeed.com', 'angel.co', 'wellfound.com', 'eventbrite.com', 'meetup.com']);
const PLACEHOLDER_LOCAL = /^(?:none|noemail|no-?email|no-?reply|do-?not-?reply|donotreply|unknown|null|nil|na|n-a|tbd|test|email|mail|placeholder|example|sample|x+|0+)$/;
const ROLE_LOCAL = new Set(['info', 'contact', 'contactus', 'hello', 'hi', 'office', 'admin', 'sales', 'support', 'team', 'hr', 'careers', 'jobs', 'press', 'media', 'billing', 'accounts', 'help', 'enquiries', 'inquiries', 'general', 'reception', 'marketing', 'events', 'membership', 'members', 'webmaster', 'postmaster', 'service', 'customerservice']);
const PLACEHOLDER_DOMAIN = new Set(['none.com', 'noemail.com', 'email.com', 'test.com', 'unknown.com', 'na.com', 'example.invalid', 'invalid']);
const EMAIL_SHAPE = /^[^\s@<>()[\]]+@[^\s@<>()[\]]+\.[^\s@<>()[\]]{2,}$/;

/** An email that identifies one person, or '' for a blank, malformed, placeholder or role address. */
export function identifyingEmail(v: string): string {
  const e = String(v ?? '').trim().toLowerCase().replace(/^mailto:/, '');
  if (!EMAIL_SHAPE.test(e)) return '';
  const [local, domain] = [e.slice(0, e.lastIndexOf('@')), e.slice(e.lastIndexOf('@') + 1)];
  if (PLACEHOLDER_LOCAL.test(local) || ROLE_LOCAL.has(local.replace(/[._-]/g, '')) || PLACEHOLDER_DOMAIN.has(domain)) return '';
  return e;
}
/** Digits of a phone number in one form (10-digit NANP gets its 1), or '' for a short or placeholder number. */
export function identifyingPhone(v: string): string {
  const raw = String(v ?? '').split(/;ext=|\s(?:ext\.?|x)\s?\d/i)[0] ?? '';
  let d = raw.replace(/\D/g, '');
  if (d.length === 10 && !raw.trim().startsWith('+')) d = `1${d}`;
  if (d.length < 8 || d.length > 15) return '';
  if (/^(\d)\1+$/.test(d) || /(\d)\1{6}$/.test(d) || /0123456789|1234567890/.test(d)) return '';
  return `+${d}`;
}
const PHONE_CHANNELS = new Set(['phone', 'mobile', 'google_voice', 'whatsapp', 'sms', 'cell', 'work_phone', 'home_phone']);
function hostOf(v: string | undefined): string {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return '';
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : `https://${s}`).hostname.replace(/^www\./, '');
    return host.includes('.') ? host : '';
  } catch {
    return '';
  }
}

const ORG_SUFFIX = /\b(incorporated|inc|llc|llp|ltd|limited|corp|corporation|co|company|plc|gmbh)\b/g;
/** Words that on their own name no particular organization. */
const GENERIC_ORG = new Set(['the', 'and', 'of', 'group', 'partners', 'holdings', 'consulting', 'services', 'solutions', 'capital', 'ventures', 'labs', 'lab', 'foundation', 'university', 'college', 'school', 'bank', 'church', 'team', 'agency', 'studio', 'studios', 'associates', 'international', 'global', 'media', 'systems', 'technologies', 'technology', 'tech', 'network', 'club', 'society', 'association', 'council', 'institute', 'center', 'centre', 'hospital', 'clinic', 'office', 'department', 'enterprises', 'industries', 'trust', 'fund', 'llc', 'org', 'unknown', 'none', 'na', 'n', 'a', 'tbd', 'other', 'misc', 'self', 'freelance', 'self employed', 'employed']);
/** An organization's name for matching, with the text in parentheses kept apart as a branch qualifier. */
function parseOrgName(s: string): { key: string; qual: string } {
  const quals: string[] = [];
  const t = fold(String(s ?? '')).replace(/\(([^)]*)\)/g, (_m, q: string) => (quals.push(nameWords(q).join(' ')), ' '));
  const words = nameWords(t.replace(/&/g, ' and ').replace(ORG_SUFFIX, ' ')).filter((w, i) => !(i === 0 && w === 'the'));
  const key = words.join(' ');
  const usable = key.replace(/ /g, '').length >= 3 && !words.every((w) => GENERIC_ORG.has(w)) && !/^\d+$/.test(key.replace(/ /g, ''));
  return { key: usable ? key : '', qual: quals.filter(Boolean).join(' ') };
}

/** Pairs Nick said are not the same (`not_duplicate` rows in contacts_enrichment). */
export const NOT_DUPLICATE_FIELD = 'not_duplicate';
/** Names Nick chose to keep as they are (`name_fix_skipped`, value = the name skipped). */
export const NAME_SKIP_FIELD = 'name_fix_skipped';
export const CLEANUP_SOURCE = 'contacts-cleanup';
/** Every pair answered "Not the same", as pairKey()s. */
export function notSameKeys(m: Model): Set<string> {
  return new Set(m.enrichment.filter((x) => !x.deleted && x.field === NOT_DUPLICATE_FIELD && x.status === 'rejected' && x.value).map((x) => pairKey(x.entity, x.value)));
}
/** "Not the same": one rejected row, so the pair is never suggested again (synced, every device). */
export function planNotSame(m: Model, x: string, y: string, nowIso: string): PlanWrite[] {
  if (x === y || notSameKeys(m).has(pairKey(x, y))) return [];
  const [entity, value] = x < y ? [x, y] : [y, x];
  return [{ op: 'create', collection: COLLECTIONS.enrichment, data: { entity, field: NOT_DUPLICATE_FIELD, value, mode: 'set', source: CLEANUP_SOURCE, status: 'rejected', decided_at: nowIso, observed_at: nowIso } }];
}

type Cand = { kind: DuplicatePair['kind']; x: string; y: string; reason: string; evidence: string[]; score: number };
const bump = <K, V>(map: Map<K, Set<V>>, k: K, v: V) => {
  const s = map.get(k);
  if (s) s.add(v);
  else map.set(k, new Set([v]));
};
const pct = (n: number) => `${Math.round(n * 100)}%`;
const sameText = (a: string | undefined, b: string | undefined) => {
  const x = fold(String(a ?? '')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return x.length >= 2 && x === fold(String(b ?? '')).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
};

function personCandidates(m: Model, dismissed: Set<string>): Cand[] {
  const ids = [...m.personByEntity.keys()].filter((id) => {
    const e = m.entities.get(id);
    return !!e && e.kind === 'person' && !e.is_ghost;
  });
  const name = new Map(ids.map((id) => [id, parsePersonName(m.personByEntity.get(id)!.display_name || m.entities.get(id)!.title)]));
  const emails = new Map<string, Set<string>>(), phones = new Map<string, Set<string>>(), linkedin = new Map<string, Set<string>>();
  const workDomains = new Map<string, Set<string>>();
  for (const id of ids) {
    for (const c of m.points.get(id) ?? []) {
      const v = c.value_norm || c.value;
      if (c.channel === 'email') {
        const e = identifyingEmail(v);
        if (e) bump(emails, e, id);
        const d = e.split('@')[1];
        if (d && !WEBMAIL.has(d)) bump(workDomains, id, d);
      } else if (PHONE_CHANNELS.has(c.channel)) {
        const p = identifyingPhone(v);
        if (p) bump(phones, p, id);
      } else if (c.channel === 'linkedin') {
        const li = parseLinkedInShare(c.value || c.value_norm);
        if (li.ok && li.kind === 'person') bump(linkedin, li.slug.toLowerCase(), id);
      }
    }
  }
  const strong = new Map<string, { a: string; b: string; ev: string[]; reason: string }>();
  const addStrong = (holders: Map<string, Set<string>>, reason: string, line: (v: string) => string) => {
    for (const [v, set] of holders) {
      if (set.size < 2 || set.size > SHARED_VALUE_LIMIT) continue;
      const list = [...set].sort();
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const k = pairKey(list[i]!, list[j]!);
          const s = strong.get(k) ?? { a: list[i]!, b: list[j]!, ev: [], reason };
          if (!s.ev.includes(line(v))) s.ev.push(line(v));
          strong.set(k, s);
        }
      }
    }
  };
  addStrong(emails, 'Same email', (v) => `Same email: ${v}`);
  addStrong(phones, 'Same phone', (v) => `Same phone: ${v}`);
  addStrong(linkedin, 'Same LinkedIn profile', () => 'Same LinkedIn profile');
  const out: Cand[] = [];
  for (const [k, s] of strong) {
    if (dismissed.has(k)) continue;
    const nx = name.get(s.a)!, ny = name.get(s.b)!;
    if (namesContradict(nx, ny)) continue;
    const sim = nameSimilarity(nx, ny);
    const ev = [...s.ev];
    if (nx.full && ny.full) ev.push(sim === 1 ? 'Same name' : `Name ${pct(sim)} similar`);
    out.push({ kind: 'person', x: s.a, y: s.b, reason: s.reason, evidence: ev, score: Math.min(1, 0.9 + 0.04 * s.ev.length + 0.02 * sim) });
  }
  // Name-based: bucket by surname (a blocking index only), then require agreement, similarity and corroboration.
  const bySurname = new Map<string, string[]>();
  for (const id of ids) {
    const n = name.get(id)!;
    if (n.tokens.length >= 2) bySurname.set(n.last, [...(bySurname.get(n.last) ?? []), id]);
  }
  for (const list of bySurname.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const x = list[i]!, y = list[j]!;
        const k = pairKey(x, y);
        if (strong.has(k) || dismissed.has(k)) continue;
        const nx = name.get(x)!, ny = name.get(y)!;
        if (!namesAgree(nx, ny)) continue;
        const sim = nameSimilarity(nx, ny);
        if (sim < NAME_SIMILARITY_MIN) continue;
        const px = m.personByEntity.get(x)!, py = m.personByEntity.get(y)!;
        const why: [string, string][] = [];
        const orgs = currentOrgIds(m, x).filter((o) => currentOrgIds(m, y).includes(o));
        if (orgs.length) why.push(['company', m.entities.get(orgs[0]!)?.title ?? '']);
        const dom = [...(workDomains.get(x) ?? [])].find((d) => workDomains.get(y)?.has(d));
        if (dom) why.push(['work email domain', dom]);
        if (sameText(px.location, py.location)) why.push(['location', (px.location ?? '').trim()]);
        if (px.alma_mater && px.alma_mater === py.alma_mater) why.push(['school', m.entities.get(px.alma_mater)?.title ?? '']);
        if (sameText(px.job_title, py.job_title)) why.push(['job title', (px.job_title ?? '').trim()]);
        if (!why.length) continue;
        const head = sim === 1 ? 'Same name' : `Name ${pct(sim)} similar`;
        out.push({
          kind: 'person', x, y,
          reason: `${sim === 1 ? 'Same' : 'Similar'} name, same ${why[0]![0]}`,
          evidence: [`${head} + ${why.map(([w, v]) => `same ${w}${v ? ` (${v})` : ''}`).join(' + ')}`],
          score: 0.6 + 0.25 * sim + 0.05 * Math.min(2, why.length - 1),
        });
      }
    }
  }
  return out;
}

function orgCandidates(m: Model, dismissed: Set<string>): Cand[] {
  const orgs = [...m.entities.values()].filter((e) => e.kind === 'organization' && !e.is_ghost);
  const parsed = new Map(orgs.map((e) => [e.id, parseOrgName(e.title)]));
  const byKey = new Map<string, Set<string>>(), byDomain = new Map<string, Set<string>>();
  for (const e of orgs) {
    const p = parsed.get(e.id)!;
    if (p.key) bump(byKey, `${p.key}|${p.qual}`, e.id);
    const o = m.orgByEntity.get(e.id);
    const d = hostOf(o?.domain) || hostOf(o?.website);
    if (d && !HOSTING.has(d) && !WEBMAIL.has(d)) bump(byDomain, d, e.id);
  }
  const found = new Map<string, Cand>();
  const add = (set: Set<string>, limit: number, reason: string, line: (x: Entity, y: Entity) => string) => {
    if (set.size < 2 || set.size > limit) return;
    const list = [...set].sort();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const x = list[i]!, y = list[j]!, k = pairKey(x, y);
        if (dismissed.has(k)) continue;
        const px = parsed.get(x)!, py = parsed.get(y)!;
        if (px.qual && py.qual && px.qual !== py.qual) continue;
        const [ex, ey] = [m.entities.get(x)!, m.entities.get(y)!].sort((p, q) => p.title.localeCompare(q.title));
        const c = found.get(k) ?? { kind: 'organization' as const, x, y, reason, evidence: [], score: 0.9 };
        c.evidence.push(line(ex!, ey!));
        c.score = Math.min(1, 0.86 + 0.06 * c.evidence.length);
        found.set(k, c);
      }
    }
  };
  for (const set of byKey.values()) add(set, SHARED_VALUE_LIMIT, 'Same name', (x, y) => `Same name: ${x.title} = ${y.title}`);
  for (const [d, set] of byDomain) add(set, SHARED_DOMAIN_LIMIT, 'Same website', () => `Same website: ${d}`);
  return [...found.values()];
}

/**
 * Possible duplicates, as pairs (never chained into groups): people with the same identifying email, phone or
 * LinkedIn profile (names not contradicting), or a very similar name plus a corroborating field; organizations
 * with the same name once legal forms are ignored, or the same website. Pairs answered "Not the same" (and any in
 * `dismissed`) are left out; each record is in at most MAX_PAIRS_PER_RECORD pairs, strongest kept.
 */
export function findDuplicatePairs(m: Model, dismissed: Set<string> = new Set()): DuplicatePair[] {
  const skip = new Set([...dismissed, ...notSameKeys(m)]);
  const cands = [...personCandidates(m, skip), ...orgCandidates(m, skip)].sort((p, q) => q.score - p.score || pairKey(p.x, p.y).localeCompare(pairKey(q.x, q.y)));
  const per = new Map<string, number>();
  const out: DuplicatePair[] = [];
  for (const c of cands) {
    if ((per.get(c.x) ?? 0) >= MAX_PAIRS_PER_RECORD || (per.get(c.y) ?? 0) >= MAX_PAIRS_PER_RECORD) continue;
    per.set(c.x, (per.get(c.x) ?? 0) + 1);
    per.set(c.y, (per.get(c.y) ?? 0) + 1);
    const [a, b] = [m.entities.get(c.x)!, m.entities.get(c.y)!].sort((p, q) => p.title.localeCompare(q.title));
    out.push({ key: pairKey(c.x, c.y), kind: c.kind, a: a!, b: b!, reason: c.reason, evidence: c.evidence, score: Math.round(c.score * 100) / 100 });
  }
  return out.sort((p, q) => p.a.title.localeCompare(q.a.title) || p.b.title.localeCompare(q.b.title));
}

// ------------------------------------------------------------------ readable names (0.11.0)
export type UnreadableName = { entity: Entity; before: string; after: string };
const NAME_KINDS = new Set(['person', 'organization', 'project']);
/** Names Nick chose to keep: entity → the name skipped (a new name brings the suggestion back). */
function skippedNames(m: Model): Map<string, string> {
  return new Map(m.enrichment.filter((x) => !x.deleted && x.field === NAME_SKIP_FIELD && x.status === 'rejected').map((x) => [x.entity, x.value]));
}
/** People, organizations and projects whose name (title, display name or organization name) is all lowercase or underscored. Read-only: nothing is rewritten on load. */
export function findUnreadableNames(m: Model): UnreadableName[] {
  const skipped = skippedNames(m);
  const out: UnreadableName[] = [];
  for (const e of m.entities.values()) {
    if (!NAME_KINDS.has(e.kind)) continue;
    const bad = [e.title, m.personByEntity.get(e.id)?.display_name, m.orgByEntity.get(e.id)?.name].find((s): s is string => typeof s === 'string' && needsReadableName(s));
    if (!bad || skipped.get(e.id) === bad) continue;
    out.push({ entity: e, before: bad, after: needsReadableName(e.title) ? readableName(e.title) : e.title });
  }
  return out.sort((a, b) => a.before.localeCompare(b.before) || a.entity.id.localeCompare(b.entity.id));
}
/**
 * The writes that rename a record to `name`: its title (the old one kept as an alias when it differs by more than
 * case, so [[old_name]] links still resolve), and the person's display name or the organization's name. Each write
 * carries its Undo.
 */
export function planNameFix(m: Model, entityId: string, name: string): PlanWrite[] {
  const e = m.entities.get(entityId);
  const title = clean(String(name ?? '')).trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!e || !title) return [];
  const writes: PlanWrite[] = [];
  const old = e.title;
  if (title !== old) {
    const aliases = asStrings(e.aliases);
    const keep = old.trim().toLowerCase() !== title.toLowerCase() && !aliases.some((x) => x.toLowerCase() === old.trim().toLowerCase());
    const data: Record<string, unknown> = { title, title_key: title.toLowerCase() };
    const undo: Record<string, unknown> = { title: old, title_key: str((e as unknown as Record<string, unknown>).title_key) || old.toLowerCase() };
    if (keep) {
      data.aliases = [...aliases, old];
      undo.aliases = aliases;
    }
    writes.push({ op: 'update', collection: COLLECTIONS.entities, id: e.id, data, undo });
  }
  const follow = (v: string | undefined) => (v === undefined || v === '' ? v : v === old ? title : needsReadableName(v) ? readableName(v) : v);
  const p = m.personByEntity.get(entityId);
  if (p) {
    const data: Record<string, unknown> = {}, undo: Record<string, unknown> = {};
    const set = (k: 'display_name' | 'first_name' | 'last_name', v: string | undefined, next: string | undefined) => {
      if (next !== undefined && next !== v) [data[k], undo[k]] = [next, v ?? ''];
    };
    set('display_name', p.display_name, follow(p.display_name) || (p.display_name ? undefined : title));
    for (const k of ['first_name', 'last_name'] as const) set(k, p[k], p[k] && needsReadableName(p[k]!) ? readableName(p[k]!) : undefined);
    if (Object.keys(data).length) writes.push({ op: 'update', collection: COLLECTIONS.people, id: p.id, data, undo });
  }
  const o = m.orgByEntity.get(entityId);
  if (o) {
    const next = follow(o.name) || (o.name ? undefined : title);
    if (next !== undefined && next !== o.name) writes.push({ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: { name: next }, undo: { name: o.name ?? '' } });
  }
  return writes;
}
/** "Skip": keep this name as it is (one rejected row holding the name skipped). */
export function planSkipName(m: Model, entityId: string, nowIso: string): PlanWrite[] {
  const e = m.entities.get(entityId);
  const bad = findUnreadableNames(m).find((x) => x.entity.id === entityId)?.before;
  if (!e || !bad) return [];
  const row = m.enrichment.find((x) => !x.deleted && x.entity === entityId && x.field === NAME_SKIP_FIELD);
  const data = { value: bad, status: 'rejected', decided_at: nowIso, observed_at: nowIso };
  if (!row) return [{ op: 'create', collection: COLLECTIONS.enrichment, data: { entity: entityId, field: NAME_SKIP_FIELD, value: bad, mode: 'set', source: CLEANUP_SOURCE, status: 'rejected', decided_at: nowIso, observed_at: nowIso } }];
  return [{ op: 'update', collection: COLLECTIONS.enrichment, id: row.id, data, undo: { value: row.value, status: row.status, decided_at: row.decided_at ?? '', observed_at: row.observed_at ?? '' } }];
}

/** People with no email or phone, or no organization (ghosts included: they are stubs by definition). */
export function findMissingDetails(m: Model): { entity: Entity; reason: string }[] {
  const out: { entity: Entity; reason: string }[] = [];
  for (const e of m.entities.values()) {
    if (e.kind !== 'person') continue;
    const missing: string[] = [];
    if (!(m.points.get(e.id) ?? []).some((c) => ['email', 'phone', 'google_voice', 'whatsapp'].includes(c.channel))) missing.push('No email or phone');
    if (!currentOrgIds(m, e.id).length) missing.push('no org');
    if (missing.length) out.push({ entity: e, reason: missing.join(', ').replace(/^./, (c) => c.toUpperCase()) });
  }
  return out.sort((a, b) => a.entity.title.localeCompare(b.entity.title));
}

/** Organizations nobody works at or is linked to: no people, no edges. */
export function findOrphanedOrgs(m: Model): Entity[] {
  const used = new Set<string>();
  for (const p of m.personByEntity.values()) {
    if (p.current_org) used.add(p.current_org);
    if (p.alma_mater) used.add(p.alma_mater);
  }
  for (const n of m.nodeByEntity.values()) if (n.org) used.add(n.org);
  return [...m.entities.values()].filter((e) => e.kind === 'organization' && !used.has(e.id) && !(m.out.get(e.id)?.length) && !(m.in.get(e.id)?.length)).sort((a, b) => a.title.localeCompare(b.title));
}

// ------------------------------------------------------------------ lossless merge (P25-C4, T-95)
export type MergeFieldKey = 'name' | 'job_title' | 'org' | 'alma_mater' | 'location' | 'preferred_channel' | 'how_met' | 'met_on' | 'department' | 'last_touch' | 'next_touch' | 'cadence' | 'circle' | 'seniority' | 'status' | 'industry' | 'website' | 'domain' | 'hq_location' | 'relationship_tier';
/** `true` takes the absorbed record's value for that field ("Use B's value"). */
export type MergeOverrides = Record<MergeFieldKey, boolean>;

/** Collection names as the bridge knows them (`contacts_entities`…). */
export type CollectionName = (typeof COLLECTIONS)[CollectionKey];
export type MergeWrite =
  | { op: 'update'; collection: CollectionName; id: string; data: Record<string, unknown> }
  | { op: 'create'; collection: CollectionName; id: string; data: Record<string, unknown> }
  | { op: 'delete'; collection: CollectionName; id: string };

export interface MergeFieldDiff {
  key: MergeFieldKey;
  label: string;
  /** What each side shows (names for references, text for the rest). */
  a: string;
  b: string;
  result: string;
  /** 'same' (equal or B empty), 'added' (A empty, B fills it), 'kept' (A wins a conflict), 'b' (B's value chosen), 'newer' (last touch). */
  outcome: 'same' | 'added' | 'kept' | 'b' | 'newer';
  conflict: boolean;
}
export interface MergePlan {
  kind: 'person' | 'organization';
  survivor: Entity;
  absorbed: Entity;
  fields: MergeFieldDiff[];
  counts: { interactions: number; edges: number; points: number; dates: number; memberships: number; mentions: number; selfLoopsRemoved: number; peopleMoved: number };
  /** Identical records dropped instead of moved. */
  dropped: { points: number; edges: number; memberships: number };
  peopleMoving: string[];
  aliasesAdded: string[];
  tagsAdded: string[];
  /** The survivor's note after the merge, or null when the absorbed note is empty. */
  notesPreview: string | null;
  writes: MergeWrite[];
  /** Reverses `writes` (8 s Undo): re-creates the absorbed records with their ids, then restores earlier values. */
  undoWrites: MergeWrite[];
}

const strippable = (c: number) => c <= 8 || c === 0x0b || c === 0x0c || (c >= 0x0e && c <= 0x1f) || (c >= 0x7f && c <= 0x9f) || (c >= 0x200b && c <= 0x200f) || (c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069) || c === 0xfeff;
/** Control and bidi characters removed (T-95): merged text stays inert and readable. */
const clean = (s: string) => [...s].filter((ch) => !strippable(ch.charCodeAt(0))).join('');
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v)).trim();

function stripVersion(rec: Base): Record<string, unknown> {
  const { id: _id, version: _v, ...rest } = rec as unknown as Record<string, unknown>;
  return rest;
}

/** Which of two records to keep by default: the later last touch, then the one with more filled-in details. Returns [survivor, absorbed]. */
export function defaultSurvivor(m: Model, x: string, y: string): [string, string] {
  const filled = (id: string) => {
    const p = m.personByEntity.get(id), o = m.orgByEntity.get(id), e = m.entities.get(id);
    const vals = [...Object.values(p ?? {}), ...Object.values(o ?? {}), e?.body, e?.seniority, e?.relationship];
    return vals.filter((v) => v !== undefined && v !== null && v !== '').length + (m.points.get(id)?.length ?? 0) + (m.interactions.get(id)?.length ?? 0);
  };
  const lx = m.reach.get(x)?.lastTouch ?? '', ly = m.reach.get(y)?.lastTouch ?? '';
  if (lx !== ly) return lx > ly ? [x, y] : [y, x];
  return filled(y) > filled(x) ? [y, x] : [x, y];
}

export function planMerge(m: Model, survivorId: string, absorbedId: string, today: string, overrides: Partial<MergeOverrides> = {}): { ok: true; plan: MergePlan } | { ok: false; error: string } {
  const A = m.entities.get(survivorId);
  const B = m.entities.get(absorbedId);
  if (!A || !B) return { ok: false, error: 'One of these records is no longer in Contacts.' };
  if (survivorId === absorbedId) return { ok: false, error: 'Pick two different records.' };
  if (A.kind !== B.kind || (A.kind !== 'person' && A.kind !== 'organization')) return { ok: false, error: 'Only two people or two organizations can be merged.' };
  const kind = A.kind;
  const pA = m.personByEntity.get(survivorId), pB = m.personByEntity.get(absorbedId);
  const oA = m.orgByEntity.get(survivorId), oB = m.orgByEntity.get(absorbedId);
  const titleOf = (id: string) => (id ? (m.entities.get(id)?.title ?? '') : '');

  const writes: MergeWrite[] = [];
  const restores: MergeWrite[] = [];
  const recreates: MergeWrite[] = [];
  const update = (collection: CollectionName, rec: Base, data: Record<string, unknown>) => {
    if (!Object.keys(data).length) return;
    writes.push({ op: 'update', collection, id: rec.id, data });
    const before: Record<string, unknown> = {};
    for (const k of Object.keys(data)) before[k] = (rec as unknown as Record<string, unknown>)[k] ?? (Array.isArray(data[k]) ? [] : '');
    restores.push({ op: 'update', collection, id: rec.id, data: before });
  };
  const remove = (collection: CollectionName, rec: Base) => {
    writes.push({ op: 'delete', collection, id: rec.id });
    recreates.push({ op: 'create', collection, id: rec.id, data: stripVersion(rec) });
  };

  // ---- scalar fields
  const fields: MergeFieldDiff[] = [];
  const entityPatch: Record<string, unknown> = {};
  const recPatch: Record<string, unknown> = {}; // on the survivor's person / organization record
  const scalar = (key: MergeFieldKey, label: string, a: string, b: string, show: (v: string) => string, apply: (v: string) => void, newer = false) => {
    const conflict = !!a && !!b && a !== b;
    let take = a;
    let outcome: MergeFieldDiff['outcome'] = 'same';
    if (!b || a === b) take = a;
    else if (!a) [take, outcome] = [b, 'added'];
    else if (overrides[key]) [take, outcome] = [b, 'b'];
    else if (newer) [take, outcome] = [b > a ? b : a, 'newer'];
    else outcome = 'kept';
    if (take !== a) apply(take);
    if (a || b) fields.push({ key, label, a: show(a), b: show(b), result: show(take), outcome, conflict });
  };
  const same = (v: string) => v;
  if (kind === 'person') {
    scalar('name', 'Name', A.title, B.title, same, (v) => {
      Object.assign(entityPatch, { title: v, title_key: v.toLowerCase() });
      recPatch.display_name = v;
    });
    const pf = (key: MergeFieldKey, label: string, field: 'job_title' | 'current_org' | 'alma_mater' | 'department' | 'location' | 'preferred_channel' | 'how_met' | 'met_on' | 'next_touch', show: (v: string) => string = same) =>
      scalar(key, label, str(pA?.[field]), str(pB?.[field]), show, (v) => (recPatch[field] = v));
    pf('job_title', 'Job title', 'job_title');
    pf('org', 'Organization', 'current_org', titleOf);
    pf('alma_mater', 'School', 'alma_mater', titleOf);
    pf('department', 'Department', 'department');
    pf('location', 'Location', 'location');
    pf('preferred_channel', 'Preferred channel', 'preferred_channel');
    pf('how_met', 'How met', 'how_met');
    pf('met_on', 'Met on', 'met_on');
    const lastA = m.reach.get(survivorId)?.lastTouch ?? '', lastB = m.reach.get(absorbedId)?.lastTouch ?? '';
    scalar('last_touch', 'Last contact', lastA, lastB, (v) => (v ? formatRecency(v, today).text : ''), (v) => (recPatch.last_touch = v), true);
    pf('next_touch', 'Next touch', 'next_touch');
    scalar('cadence', 'Cadence', pA?.cadence_days ? String(pA.cadence_days) : '', pB?.cadence_days ? String(pB.cadence_days) : '', (v) => (v ? `${v} days` : ''), (v) => (recPatch.cadence_days = Number(v)));
    scalar('circle', 'Circle', str(A.relationship), str(B.relationship), same, (v) => (entityPatch.relationship = v));
    scalar('seniority', 'Seniority', str(A.seniority), str(B.seniority), (v) => (v ? (seniorityOf({ ...A, seniority: v }) ?? v) : ''), (v) => (entityPatch.seniority = v));
    scalar('status', 'Status', str(A.status), str(B.status), same, (v) => (entityPatch.status = v));
    if (pA?.no_reach_out && pB && !pB.no_reach_out && recPatch.cadence_days) recPatch.no_reach_out = false;
  } else {
    scalar('name', 'Name', A.title, B.title, same, (v) => {
      Object.assign(entityPatch, { title: v, title_key: v.toLowerCase() });
      recPatch.name = v;
    });
    const of = (key: MergeFieldKey, label: string, field: 'industry' | 'website' | 'domain' | 'hq_location' | 'relationship_tier') => scalar(key, label, str(oA?.[field]), str(oB?.[field]), same, (v) => (recPatch[field] = v));
    of('industry', 'Industry', 'industry');
    of('website', 'Website', 'website');
    of('domain', 'Domain', 'domain');
    of('hq_location', 'HQ', 'hq_location');
    of('relationship_tier', 'Relationship', 'relationship_tier');
    scalar('circle', 'Circle', str(A.relationship), str(B.relationship), same, (v) => (entityPatch.relationship = v));
  }

  // ---- lists: aliases, tags, attributes, front matter, note
  const uniqCI = (xs: string[]) => {
    const seen = new Set<string>();
    return xs.filter((x) => x && !seen.has(x.toLowerCase()) && !!seen.add(x.toLowerCase()));
  };
  const finalTitle = str(entityPatch.title ?? A.title).toLowerCase();
  const aliasesA = uniqCI(asStrings(A.aliases));
  const aliasesAll = uniqCI([...aliasesA, ...asStrings(B.aliases), B.title]).filter((x) => x.toLowerCase() !== finalTitle || aliasesA.includes(x));
  const aliasesAdded = aliasesAll.filter((x) => !aliasesA.some((y) => y.toLowerCase() === x.toLowerCase()));
  if (aliasesAdded.length) entityPatch.aliases = aliasesAll;
  const tagsA = uniqCI(asStrings(A.tags));
  const tagsAll = uniqCI([...tagsA, ...asStrings(B.tags)]);
  const tagsAdded = tagsAll.filter((x) => !tagsA.some((y) => y.toLowerCase() === x.toLowerCase()));
  if (tagsAdded.length) entityPatch.tags = tagsAll;
  const attrs = (e: Entity) => (Array.isArray(e.attributes) ? (e.attributes as { key?: unknown; ordinal?: unknown; value?: unknown }[]) : []);
  const attrA = attrs(A);
  const attrNew = attrs(B).filter((b) => !attrA.some((a) => a.key === b.key && str(a.value) === str(b.value)));
  if (attrNew.length) {
    const base = attrA.reduce((mx, a) => Math.max(mx, Number(a.ordinal ?? 0)), -1) + 1;
    entityPatch.attributes = [...attrA, ...attrNew.map((b, i) => ({ ...b, ordinal: base + i }))];
  }
  const fmA = frontmatterOf(A), fmB = frontmatterOf(B);
  const fmNew = Object.keys(fmB).filter((k) => !(k in fmA));
  if (fmNew.length) entityPatch.frontmatter = { ...fmA, ...Object.fromEntries(fmNew.map((k) => [k, fmB[k]])) };
  const bodyB = clean(B.body ?? '').trim();
  let notesPreview: string | null = null;
  if (bodyB) {
    const bodyA = clean(A.body ?? '').replace(/\s+$/, '');
    notesPreview = `${bodyA}\n\n--- Merged from ${clean(B.title)}, ${today} ---\n\n${bodyB}`;
    entityPatch.body = notesPreview;
  }
  update(COLLECTIONS.entities, A, entityPatch);
  if (kind === 'person' && pA) update(COLLECTIONS.people, pA, recPatch);
  else if (kind === 'organization' && oA) update(COLLECTIONS.organizations, oA, recPatch);

  // ---- re-pointing
  const counts = { interactions: 0, edges: 0, points: 0, dates: 0, memberships: 0, mentions: 0, selfLoopsRemoved: 0, peopleMoved: 0 };
  const dropped = { points: 0, edges: 0, memberships: 0 };
  for (const i of m.interactions.get(absorbedId) ?? []) {
    update(COLLECTIONS.interactions, i, { entity: survivorId });
    counts.interactions++;
  }
  for (const d of m.dates.get(absorbedId) ?? []) {
    update(COLLECTIONS.dates, d, { entity: survivorId });
    counts.dates++;
  }
  const ptKey = (c: ContactPoint) => `${c.channel}|${(c.value_norm || c.value).trim().toLowerCase()}`;
  const have = new Set((m.points.get(survivorId) ?? []).map(ptKey));
  const primaryChannels = new Set((m.points.get(survivorId) ?? []).filter((c) => c.is_primary).map((c) => c.channel));
  for (const c of m.points.get(absorbedId) ?? []) {
    const k = ptKey(c);
    if (have.has(k)) {
      remove(COLLECTIONS.points, c);
      dropped.points++;
      continue;
    }
    have.add(k);
    update(COLLECTIONS.points, c, { entity: survivorId, ...(c.is_primary && primaryChannels.has(c.channel) ? { is_primary: false } : {}) });
    counts.points++;
  }
  for (const mn of m.mentions) {
    const data: Record<string, unknown> = {};
    if (mn.entity === absorbedId) data.entity = survivorId;
    if (mn.parent === absorbedId) data.parent = survivorId;
    if (Object.keys(data).length) {
      update(COLLECTIONS.mentions, mn, data);
      counts.mentions++;
    }
  }
  if (kind === 'person') {
    const haveCtx = new Set((m.memberships.get(survivorId) ?? []).map((x) => x.context));
    const havePrimary = (m.memberships.get(survivorId) ?? []).some((x) => x.primary);
    for (const ms of m.memberships.get(absorbedId) ?? []) {
      if (haveCtx.has(ms.context)) {
        remove(COLLECTIONS.memberships, ms);
        dropped.memberships++;
      } else {
        haveCtx.add(ms.context);
        update(COLLECTIONS.memberships, ms, { person: survivorId, ...(ms.primary && havePrimary ? { primary: false } : {}) });
        counts.memberships++;
      }
    }
  }
  // Edges: every edge touching the absorbed record moves; self-loops and exact duplicates are dropped.
  const touching = new Map<string, Edge>();
  for (const e of [...(m.out.get(absorbedId) ?? []), ...(m.in.get(absorbedId) ?? [])]) touching.set(e.id, e);
  const sig = (s: string, t: string, r: string) => `${s}|${t}|${r}`;
  const edgeSeen = new Set<string>();
  for (const list of m.out.values()) for (const e of list) if (!touching.has(e.id)) edgeSeen.add(sig(e.source, e.target, e.relation));
  for (const e of [...touching.values()].sort((x, y) => x.id.localeCompare(y.id))) {
    const s = e.source === absorbedId ? survivorId : e.source;
    const t = e.target === absorbedId ? survivorId : e.target;
    if (s === t) {
      remove(COLLECTIONS.edges, e);
      counts.selfLoopsRemoved++;
    } else if (edgeSeen.has(sig(s, t, e.relation))) {
      remove(COLLECTIONS.edges, e);
      dropped.edges++;
    } else {
      edgeSeen.add(sig(s, t, e.relation));
      update(COLLECTIONS.edges, e, { source: s, target: t });
      counts.edges++;
    }
  }
  // References from other records.
  const peopleMoving: string[] = [];
  for (const p of m.personByEntity.values()) {
    if (p === pA || p === pB) continue;
    const data: Record<string, unknown> = {};
    if (p.current_org === absorbedId) {
      data.current_org = survivorId;
      counts.peopleMoved++;
      peopleMoving.push(titleOf(p.entity));
    }
    if (p.alma_mater === absorbedId) data.alma_mater = survivorId;
    update(COLLECTIONS.people, p, data);
  }
  peopleMoving.sort((x, y) => x.localeCompare(y));
  const swap = (ids: string[]) => [...new Set(ids.map((x) => (x === absorbedId ? survivorId : x)))];
  for (const o of m.orgByEntity.values()) {
    if (o === oA || o === oB || !(o.departments ?? []).some((d) => d.people.includes(absorbedId))) continue;
    update(COLLECTIONS.organizations, o, { departments: (o.departments ?? []).map((d) => ({ name: d.name, people: swap(d.people) })) });
  }
  if (kind === 'organization') {
    for (const n of m.nodeByEntity.values()) if (n.org === absorbedId) update(COLLECTIONS.nodes, n, { org: survivorId });
    for (const c of m.contexts) if ((c.orgs ?? []).includes(absorbedId)) update(COLLECTIONS.contexts, c, { orgs: swap(c.orgs ?? []) });
    const dB = oB?.departments ?? [];
    if (dB.length && oA) {
      const merged = (oA.departments ?? []).map((d) => ({ name: d.name, people: [...d.people] }));
      for (const d of dB) {
        const into = merged.find((x) => x.name.toLowerCase() === d.name.toLowerCase());
        if (into) into.people = [...new Set([...into.people, ...d.people])];
        else merged.push({ name: d.name, people: [...d.people] });
      }
      update(COLLECTIONS.organizations, oA, { departments: merged });
    }
  }

  // ---- soft-delete the absorbed record (ADR-005: restorable for 14 days)
  if (pB) remove(COLLECTIONS.people, pB);
  if (oB) remove(COLLECTIONS.organizations, oB);
  remove(COLLECTIONS.entities, B);

  // Undo: bring the absorbed records back first (entity before its person / org), then put every earlier value back.
  const entityFirst = (w: MergeWrite) => (w.collection === COLLECTIONS.entities ? 0 : 1);
  const undoWrites = [...recreates.slice().sort((x, y) => entityFirst(x) - entityFirst(y)), ...restores.reverse()];
  return { ok: true, plan: { kind, survivor: A, absorbed: B, fields, counts, dropped, peopleMoving, aliasesAdded, tagsAdded, notesPreview, writes, undoWrites } };
}

// ------------------------------------------------------------------ Obsidian-style editing (P2-5 S2, T-94)
/**
 * Note text is plain text only: C0/C1 control characters (except newline and tab) and Unicode
 * bidirectional overrides/marks are removed before it is saved or shown (T-94).
 */
export function sanitizeNoteText(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return String(raw ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F‎‏‪-‮⁦-⁩]/g, '');
}

const WIKILINK_NAME_MAX = 200;
const normName = (s: string) => s.trim().replace(/\s+/g, ' ');
/** `[[Target]]` and `[[Target|Alias]]` targets, unique (case and spacing ignored), in order of first use. */
export function extractWikilinks(body: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const match of sanitizeNoteText(body).matchAll(/\[\[([^[\]\n]*)\]\]/g)) {
    const name = normName((match[1] ?? '').split('|')[0] ?? '').slice(0, WIKILINK_NAME_MAX);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export interface WikilinkPlan {
  resolved: { name: string; targetId: string; kind: string }[];
  unresolved: string[];
  /** Edges to create to entities that already exist (stub edges are made after their stub exists). */
  addEdges: { source: string; target: string; relation: 'mentions'; origin: 'body' }[];
  /** 0.11.0: a readable title ("[[john_smith]]" → "John Smith"), the link text kept as an alias when it differs. */
  createStubs: { name: string; kind: 'person'; title: string; title_key: string; is_ghost: true; aliases?: string[] }[];
  /** Only `origin: 'body'` edges that the note no longer references. */
  removeEdgeIds: string[];
}
/** What saving this note body does to `contacts_edges` and to stub entities. */
export function planWikilinkSync(m: Model, entityId: string, body: string): WikilinkPlan {
  const names = extractWikilinks(body);
  const resolved: WikilinkPlan['resolved'] = [];
  const unresolved: string[] = [];
  for (const name of names) {
    const id = findByTitle(m, name) ?? (needsReadableName(name) ? findByTitle(m, readableName(name)) : null);
    const e = id ? m.entities.get(id) : undefined;
    if (id && e) resolved.push({ name, targetId: id, kind: e.kind });
    else unresolved.push(name);
  }
  const existing = m.out.get(entityId) ?? [];
  const wanted = new Set(resolved.map((r) => r.targetId));
  const addEdges: WikilinkPlan['addEdges'] = [];
  for (const r of resolved) {
    if (r.targetId === entityId) continue;
    if (existing.some((x) => x.target === r.targetId && x.relation === 'mentions')) continue;
    addEdges.push({ source: entityId, target: r.targetId, relation: 'mentions', origin: 'body' });
  }
  const createStubs = unresolved.map((name) => {
    const title = readableName(name);
    return { name, kind: 'person' as const, title, title_key: title.toLowerCase(), is_ghost: true as const, ...(title.toLowerCase() !== name.toLowerCase() ? { aliases: [name] } : {}) };
  });
  const removeEdgeIds = existing.filter((x) => x.origin === 'body' && !wanted.has(x.target)).map((x) => x.id);
  return { resolved, unresolved, addEdges, createStubs, removeEdgeIds };
}

// ------------------------------------------------------------------ Contacts v2.1 (SA-2026-007 §15, Sprint P2-5c)
interface LinkIndex {
  /** Organization entity → people (entity ids) whose prior_orgs name it. */
  priorByOrg: Map<string, string[]>;
  /** Organization entity → people its notes mention (mentions edges, or contacts_mentions resolved by name). */
  mentionsOf: Map<string, string[]>;
  /** Person entity → organizations that mention them. */
  mentionedBy: Map<string, string[]>;
}
const linkIndexes = new WeakMap<Model, LinkIndex>();

function linkIndex(m: Model): LinkIndex {
  const hit = linkIndexes.get(m);
  if (hit) return hit;
  const priorByOrg = new Map<string, string[]>();
  const mentionsOf = new Map<string, string[]>();
  const mentionedBy = new Map<string, string[]>();
  const push = (map: Map<string, string[]>, k: string, v: string) => {
    const l = map.get(k);
    if (!l) map.set(k, [v]);
    else if (!l.includes(v)) l.push(v);
  };
  const names = new Map<string, string[]>();
  for (const e of m.entities.values()) {
    if (e.kind !== 'person') continue;
    for (const n of [e.title, ...asStrings(e.aliases)]) {
      const k = personNameKey(n);
      if (k) push(names, k, e.id);
    }
  }
  for (const p of m.personByEntity.values()) for (const o of asStrings(p.prior_orgs)) if (m.entities.get(o)?.kind === 'organization') push(priorByOrg, o, p.entity);
  const note = (org: string, person: string) => {
    push(mentionsOf, org, person);
    push(mentionedBy, person, org);
  };
  for (const list of m.out.values()) {
    for (const e of list) if (e.relation === 'mentions' && m.entities.get(e.source)?.kind === 'organization' && m.entities.get(e.target)?.kind === 'person') note(e.source, e.target);
  }
  for (const x of m.mentions) {
    if (m.entities.get(x.entity)?.kind !== 'organization') continue;
    const who = names.get(personNameKey(x.text));
    if (who?.length === 1) note(x.entity, who[0]!); // an ambiguous name resolves to nobody
  }
  const idx = { priorByOrg, mentionsOf, mentionedBy };
  linkIndexes.set(m, idx);
  return idx;
}

/** C21-1: set `current_org` from an organization note that mentions the person, only when they have none. Never overwrites. */
export type OrgMentionPlan =
  | { ok: true; personId: string; patch: { current_org: string }; undo: { current_org: null } }
  | { ok: false; reason: 'not-organization' | 'not-person' | 'no-person-record' | 'already-current' | 'has-other-org' };

export function planOrgMentionAssociation(m: Model, orgId: string, personEntityId: string): OrgMentionPlan {
  if (m.entities.get(orgId)?.kind !== 'organization') return { ok: false, reason: 'not-organization' };
  if (m.entities.get(personEntityId)?.kind !== 'person') return { ok: false, reason: 'not-person' };
  const p = m.personByEntity.get(personEntityId);
  if (!p) return { ok: false, reason: 'no-person-record' };
  if (p.current_org === orgId) return { ok: false, reason: 'already-current' };
  if (p.current_org) return { ok: false, reason: 'has-other-org' };
  return { ok: true, personId: p.id, patch: { current_org: orgId }, undo: { current_org: null } };
}

// ------------------------------------------------------------------ interests (C21-4)
/** "  #Trail   Running " → "trail running": lower case, single spaces, no leading #, 40 characters at most. */
export function normalizeInterest(s: string): string {
  return String(s ?? '').normalize('NFKC').toLowerCase().replace(/^[#\s]+/, '').replace(/\s+/g, ' ').trim().slice(0, 40).trim();
}

function peopleWithInterests(m: Model): [Entity, string[]][] {
  const out: [Entity, string[]][] = [];
  for (const p of m.personByEntity.values()) {
    const e = m.entities.get(p.entity);
    if (!e || e.kind !== 'person') continue;
    const tags = [...new Set(asStrings(p.interests).map(normalizeInterest).filter(Boolean))];
    if (tags.length) out.push([e, tags]);
  }
  return out;
}

/** Each interest with the people who have it: most people first, then A–Z. */
export function interestsRoster(m: Model): { interest: string; people: Entity[] }[] {
  const by = new Map<string, Entity[]>();
  for (const [e, tags] of peopleWithInterests(m)) for (const t of tags) by.set(t, [...(by.get(t) ?? []), e]);
  return [...by.entries()]
    .map(([interest, people]) => ({ interest, people: people.sort((a, b) => a.title.localeCompare(b.title)) }))
    .sort((a, b) => b.people.length - a.people.length || a.interest.localeCompare(b.interest));
}

const directNeighbours = (m: Model, id: string): Set<string> => new Set(consolidatedLinks(m, id).map((r) => r.entity.id));

/** Pairs sharing an interest with no direct link yet (cross-organization pairs first), capped and deterministic. */
export function interestConnections(m: Model, interest: string, limit = 20): { a: Entity; b: Entity; reason: string }[] {
  const key = normalizeInterest(interest);
  const people = (interestsRoster(m).find((r) => r.interest === key)?.people ?? []).slice(0, 60);
  const links = new Map(people.map((e) => [e.id, directNeighbours(m, e.id)]));
  const orgOf = (e: Entity) => m.personByEntity.get(e.id)?.current_org ?? null;
  const rows: { a: Entity; b: Entity; reason: string; rank: number }[] = [];
  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const a = people[i]!;
      const b = people[j]!;
      if (links.get(a.id)!.has(b.id) || links.get(b.id)!.has(a.id)) continue; // directly linked already
      const oa = orgOf(a);
      const ob = orgOf(b);
      const apart = !!oa && !!ob && oa !== ob;
      const reason = apart ? `Both into ${key}; ${m.entities.get(oa)?.title ?? 'one org'} and ${m.entities.get(ob)?.title ?? 'another'}` : `Both into ${key}; no link yet`;
      rows.push({ a, b, reason, rank: apart ? 0 : circleOf(a) !== circleOf(b) ? 1 : 2 });
    }
  }
  return rows
    .sort((x, y) => x.rank - y.rank || x.a.title.localeCompare(y.a.title) || x.b.title.localeCompare(y.b.title))
    .slice(0, Math.max(0, limit))
    .map(({ a, b, reason }) => ({ a, b, reason }));
}

// ------------------------------------------------------------------ enrichment micro-achievements (C21-6)
export interface Achievement {
  key: 'context-builder' | 'connector' | 'career-mapper' | 'interest-scout' | 'bridge-finder';
  label: string;
  count: number;
  target: number;
  done: boolean;
  hint: string;
}

/** Calm milestones read straight off the live graph. */
export function enrichmentAchievements(m: Model): Achievement[] {
  const people = [...m.personByEntity.values()].filter((p) => m.entities.get(p.entity)?.kind === 'person');
  const contextBuilt = people.filter((p) => consolidatedLinks(m, p.entity).length >= 3).length;
  let personLinks = 0;
  for (const list of m.out.values()) for (const e of list) if (m.entities.get(e.source)?.kind === 'person' && m.entities.get(e.target)?.kind === 'person') personLinks++;
  const mapped = people.filter((p) => asStrings(p.prior_orgs).length > 0).length;
  const scouted = people.filter((p) => asStrings(p.interests).some((t) => normalizeInterest(t))).length;
  const bridges = interestsRoster(m).reduce((n, r) => n + (r.people.length > 1 ? interestConnections(m, r.interest, 3).length : 0), 0);
  const mk = (key: Achievement['key'], label: string, count: number, target: number, hint: string): Achievement => ({ key, label, count: Math.min(count, target), target, done: count >= target, hint });
  return [
    mk('context-builder', 'Context Builder', contextBuilt, 10, 'Give 10 people at least 3 links each'),
    mk('connector', 'Connector', personLinks, 10, 'Link 10 pairs of people'),
    mk('career-mapper', 'Career Mapper', mapped, 5, 'Add a prior organization to 5 people'),
    mk('interest-scout', 'Interest Scout', scouted, 5, 'Add interests to 5 people'),
    mk('bridge-finder', 'Bridge Finder', bridges, 3, 'Find 3 people to introduce through a shared interest'),
  ];
}

/** One calm next hop for a card, or null when nothing obvious is missing. */
export function nextTrailSuggestion(m: Model, entityId: string): string | null {
  const e = m.entities.get(entityId);
  if (!e) return null;
  if (e.kind === 'organization') {
    const roster = consolidatedLinks(m, entityId).filter((r) => r.entity.kind === 'person');
    return roster.length < 2 ? `Next on the trail: add a person at ${e.title}` : null;
  }
  const p = m.personByEntity.get(entityId);
  if (e.kind !== 'person' || !p) return null;
  if (!asStrings(p.interests).length) return 'Next on the trail: add 1 interest';
  const org = p.current_org ? m.entities.get(p.current_org) : undefined;
  if (!org) return 'Next on the trail: add a current organization';
  const linked = directNeighbours(m, entityId);
  if (consolidatedLinks(m, org.id).some((r) => r.entity.kind === 'person' && r.entity.id !== entityId && !linked.has(r.entity.id))) return `Next on the trail: link a colleague at ${org.title}`;
  if (!asStrings(p.prior_orgs).length) return 'Next on the trail: add a prior organization';
  return null;
}

// ------------------------------------------------------------------ LinkedIn share (C21-7, T-95b)
export type LinkedInShare =
  | { ok: true; url: string; kind: 'person' | 'organization'; slug: string; inferredName: string }
  | { ok: false; reason: string };

const LI_HOST = /^([a-z]+\.)?linkedin\.com$/;
const LI_PATH = /^\/(in|company)\/([A-Za-z0-9._%-]+)\/?$/;
const titleCase = (s: string) =>
  s
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + (w === w.toUpperCase() || w === w.toLowerCase() ? w.slice(1).toLowerCase() : w.slice(1)))
    .join(' ');

function nameFromSlug(slug: string): string {
  let s = slug;
  try {
    s = decodeURIComponent(slug);
  } catch {
    /* keep the raw slug */
  }
  const words = s.split(/[-._\s]+/).filter(Boolean);
  if (words.length > 1 && /^(?=.*\d)[0-9a-f]{6,10}$/i.test(words.at(-1)!)) words.pop(); // trailing profile id
  return titleCase(words.filter((w) => /^[\p{L}'’]+$/u.test(w)).join(' '));
}

function nameFromText(text: string, url: string): string {
  const rest = text.replace(url, ' ').replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim();
  const poss = /(?:^|\s)([\p{L}][\p{L}'’. -]{1,58}?)['’]s\s+(?:profile|page|company)/iu.exec(rest);
  const lead = /^([\p{L}][\p{L}'’. -]{1,58}?)\s+(?:is on LinkedIn|\|\s*LinkedIn|-\s*LinkedIn)/iu.exec(rest);
  const raw = (poss?.[1] ?? lead?.[1] ?? '').replace(/^(?:check out|see|view|take a look at)\s+/i, '').replace(/[.\s]+$/, '').trim();
  return raw && raw.split(' ').length <= 5 ? titleCase(raw) : '';
}

/** Strictly validate one LinkedIn profile or company link in shared text. Tracking parameters are dropped; the URL is rebuilt, never echoed. */
export function parseLinkedInShare(text: string): LinkedInShare {
  const input = typeof text === 'string' ? text.slice(0, 4000) : '';
  const tokens = input.match(/[a-z][a-z0-9+.-]*:\/*[^\s<>"]+/gi) ?? [];
  if (!tokens.length) return { ok: false, reason: 'No link found' };
  let reason = 'Not a LinkedIn profile or company link';
  for (const raw of tokens) {
    const token = raw.replace(/[)\].,;!?'"”’]+$/, '');
    let u: URL;
    try {
      u = new URL(token);
    } catch {
      continue;
    }
    if (u.protocol !== 'https:') {
      reason = 'Only https links are accepted';
      continue;
    }
    if (u.username || u.password) {
      reason = 'Links with credentials are not accepted';
      continue;
    }
    if (u.port || !LI_HOST.test(u.hostname)) continue;
    const path = LI_PATH.exec(u.pathname);
    if (!path) {
      reason = 'Not a LinkedIn profile or company link';
      continue;
    }
    const slug = path[2]!;
    const inferredName = nameFromText(input, raw) || nameFromSlug(slug) || slug;
    return { ok: true, url: `https://www.linkedin.com/${path[1]}/${slug}`, kind: path[1] === 'in' ? 'person' : 'organization', slug, inferredName };
  }
  return { ok: false, reason };
}

/** An existing contact for a parsed share: the same LinkedIn URL first, else exactly one same-name entity of the same kind. */
export function matchLinkedInShare(m: Model, parsed: LinkedInShare): { entityId: string; by: 'url' | 'name' } | null {
  if (!parsed.ok) return null;
  const want = parsed.slug.toLowerCase();
  for (const [entityId, pts] of m.points) {
    for (const c of pts) {
      if (c.channel !== 'linkedin') continue;
      const q = parseLinkedInShare(c.value_norm || c.value);
      if (q.ok && q.kind === parsed.kind && q.slug.toLowerCase() === want) return { entityId, by: 'url' };
    }
  }
  const kind = parsed.kind === 'person' ? 'person' : 'organization';
  const key = personNameKey(parsed.inferredName);
  if (!key) return null;
  const hits: string[] = [];
  for (const e of m.entities.values()) {
    if (e.kind !== kind || e.is_ghost) continue;
    if ([e.title, ...asStrings(e.aliases)].some((n) => personNameKey(n) === key)) hits.push(e.id);
  }
  return hits.length === 1 ? { entityId: hits[0]!, by: 'name' } : null;
}

// ------------------------------------------------------------------ Contacts 0.10.0 (SA-2026-007 §16)
// Today's "Stale and at risk" line, quick updates (one-tap enrichment), more than one current
// organization, and one-tap logging on the card. Pure: main.ts runs the writes these plans return.

/** A write the app runs; creates get their id from the bridge, so their undo is a delete of that id. */
export type PlanWrite =
  | { op: 'create'; collection: CollectionName; data: Record<string, unknown> }
  | { op: 'update'; collection: CollectionName; id: string; data: Record<string, unknown>; undo: Record<string, unknown> }
  | { op: 'delete'; collection: CollectionName; id: string; restore: Record<string, unknown> };
export type Plan = { ok: false; error: string } | { ok: true; writes: PlanWrite[]; done: string };

const ORG_KINDS: readonly string[] = ['organization', 'group'];
const isOrgEntity = (m: Model, id: string): boolean => ORG_KINDS.includes(m.entities.get(id)?.kind ?? '');
const titleOf = (m: Model, id: string): string => m.entities.get(id)?.title ?? id;
const byTitle = (m: Model) => (a: string, b: string) => titleOf(m, a).localeCompare(titleOf(m, b));
const recFields = (rec: object): Record<string, unknown> => Object.fromEntries(Object.entries(rec).filter(([k]) => k !== 'id' && k !== 'version'));

// ---- many current organizations
/**
 * A person's current organizations: `current_org` (the main one) first, then every other organization
 * they have a `works_at` link to, A–Z. The synced `contacts_edges` already hold any number of these, so
 * no schema change is needed; `current_org` stays the main one that older screens and the server read.
 */
export function currentOrgIds(m: Model, personEntityId: string): string[] {
  const p = m.personByEntity.get(personEntityId);
  const out: string[] = [];
  if (p?.current_org && m.entities.has(p.current_org)) out.push(p.current_org);
  const more = (m.out.get(personEntityId) ?? []).filter((x) => x.relation === 'works_at' && x.target !== personEntityId && isOrgEntity(m, x.target)).map((x) => x.target);
  for (const o of [...new Set(more)].sort(byTitle(m))) if (!out.includes(o)) out.push(o);
  return out;
}

/** Former organizations: `prior_orgs`, then `worked_at` links, without any that are current. */
export function priorOrgIds(m: Model, personEntityId: string): string[] {
  const p = m.personByEntity.get(personEntityId);
  const cur = new Set(currentOrgIds(m, personEntityId));
  const ids = [...asStrings(p?.prior_orgs), ...(m.out.get(personEntityId) ?? []).filter((x) => x.relation === 'worked_at').map((x) => x.target)];
  return [...new Set(ids)].filter((o) => isOrgEntity(m, o) && !cur.has(o));
}

const worksAtEdge = (personId: string, orgId: string) => ({ source: personId, target: orgId, relation: 'works_at', origin: 'frontmatter', field: 'supra-app' });

/** Add a current organization: the main one (`current_org`) when they have none yet, and always a `works_at` link. It leaves the prior list if it was there. */
export function planAddCurrentOrg(m: Model, personEntityId: string, orgId: string): Plan {
  const p = m.personByEntity.get(personEntityId);
  if (!p) return { ok: false, error: 'Save this name as a contact first.' };
  if (!isOrgEntity(m, orgId)) return { ok: false, error: 'Pick an organization that is already in Contacts.' };
  const org = titleOf(m, orgId);
  const cur = currentOrgIds(m, personEntityId);
  if (cur.includes(orgId)) return { ok: false, error: `${org} is already a current organization.` };
  const writes: PlanWrite[] = [];
  const patch: Record<string, unknown> = {};
  const undo: Record<string, unknown> = {};
  if (!cur.length) {
    patch.current_org = orgId;
    undo.current_org = p.current_org ?? '';
  }
  const prior = asStrings(p.prior_orgs);
  if (prior.includes(orgId)) {
    patch.prior_orgs = prior.filter((o) => o !== orgId);
    undo.prior_orgs = prior;
  }
  if (Object.keys(patch).length) writes.push({ op: 'update', collection: COLLECTIONS.people, id: p.id, data: patch, undo });
  if (!(m.out.get(personEntityId) ?? []).some((x) => x.relation === 'works_at' && x.target === orgId)) writes.push({ op: 'create', collection: COLLECTIONS.edges, data: worksAtEdge(personEntityId, orgId) });
  return { ok: true, writes, done: `Added ${org}.` };
}

/** Remove a current organization: its `works_at` links go; if it was the main one, the next current one becomes main. */
export function planRemoveCurrentOrg(m: Model, personEntityId: string, orgId: string): Plan {
  const p = m.personByEntity.get(personEntityId);
  const cur = currentOrgIds(m, personEntityId);
  if (!p || !cur.includes(orgId)) return { ok: false, error: 'That is not a current organization.' };
  const writes: PlanWrite[] = [];
  if (p.current_org === orgId) writes.push({ op: 'update', collection: COLLECTIONS.people, id: p.id, data: { current_org: cur.find((o) => o !== orgId) ?? '' }, undo: { current_org: orgId } });
  for (const e of (m.out.get(personEntityId) ?? []).filter((x) => x.relation === 'works_at' && x.target === orgId)) writes.push({ op: 'delete', collection: COLLECTIONS.edges, id: e.id, restore: recFields(e) });
  return { ok: true, writes, done: `Removed ${titleOf(m, orgId)}.` };
}

/** Add a former organization (`prior_orgs` plus a `worked_at` link, as the card's picker does). */
export function planAddPriorOrg(m: Model, personEntityId: string, orgId: string): Plan {
  const p = m.personByEntity.get(personEntityId);
  if (!p) return { ok: false, error: 'Save this name as a contact first.' };
  if (!isOrgEntity(m, orgId)) return { ok: false, error: 'Pick an organization that is already in Contacts.' };
  const prior = asStrings(p.prior_orgs);
  if (prior.includes(orgId)) return { ok: false, error: `${titleOf(m, orgId)} is already a prior organization.` };
  const writes: PlanWrite[] = [{ op: 'update', collection: COLLECTIONS.people, id: p.id, data: { prior_orgs: [...prior, orgId] }, undo: { prior_orgs: prior } }];
  if (!(m.out.get(personEntityId) ?? []).some((x) => x.relation === 'worked_at' && x.target === orgId)) {
    writes.push({ op: 'create', collection: COLLECTIONS.edges, data: { source: personEntityId, target: orgId, relation: 'worked_at', origin: 'body', field: 'supra-app' } });
  }
  return { ok: true, writes, done: `Added ${titleOf(m, orgId)} as a prior organization.` };
}

/** Link two people (`knows`). */
export function planConnect(m: Model, personEntityId: string, otherId: string): Plan {
  if (m.entities.get(personEntityId)?.kind !== 'person' || m.entities.get(otherId)?.kind !== 'person' || personEntityId === otherId) return { ok: false, error: 'Pick another person.' };
  if (directNeighbours(m, personEntityId).has(otherId) || directNeighbours(m, otherId).has(personEntityId)) return { ok: false, error: `Already linked to ${titleOf(m, otherId)}.` };
  return { ok: true, writes: [{ op: 'create', collection: COLLECTIONS.edges, data: { source: personEntityId, target: otherId, relation: 'knows', origin: 'frontmatter', field: 'supra-app' } }], done: `Linked to ${titleOf(m, otherId)}.` };
}

// ---- Today: stale and at risk
/** Someone with no rhythm counts as stale after this many days without a touch. */
export const STALE_AFTER_DAYS = 180;
/** How many people the line shows (3–5 asked for). */
export const QUIET_LINE_SIZE = 4;
export interface QuietRow {
  entity: Entity;
  reach: ReachOut;
  kind: 'at-risk' | 'stale';
  reason: string;
}

/** The PocketBase id alphabet: a record id is 15 of these (the bridge's `^[a-z0-9]{15}$`). */
export const RECORD_ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const RECORD_ID_LENGTH = 15;
/** `n` cryptographically secure random bytes. */
export const secureRandomBytes = (n: number): Uint8Array => crypto.getRandomValues(new Uint8Array(n));

/**
 * A new 15-character record id, uniformly distributed over `[a-z0-9]`.
 * Bitmask plus rejection: each byte keeps its low 6 bits (`b & 63`, uniform over 0–63 because 64 divides 256),
 * and the value is used only when it is below 36, as an index into the alphabet; 36–63 are dropped and more bytes
 * are drawn. No `%`, division or rounding touches a crypto byte, so every character is exactly equally likely
 * (`b % 36` made `a`–`d` 8/7 as likely as the rest: CodeQL js/biased-cryptographic-random, which flags `%`, `/` plus
 * rounding, `+` and `*` on crypto values but not `&`). `randomBytes` is injectable for tests.
 */
export function newRecordId(randomBytes: (n: number) => Uint8Array = secureRandomBytes): string {
  const abc = RECORD_ID_ALPHABET;
  let id = '';
  while (id.length < RECORD_ID_LENGTH) {
    for (const b of randomBytes(RECORD_ID_LENGTH - id.length)) {
      const v = b & 63;
      if (v < abc.length && id.length < RECORD_ID_LENGTH) id += abc[v];
    }
  }
  return id;
}

/** FNV-1a (32-bit): a small, stable hash, so the day's order is the same on every render and every device. */
export function seedHash(s: string): number {
  let h = 0x811c9dc5;
  for (const ch of s) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** `items` in the day's shuffled order: seeded by date and id, so it changes daily and never on a re-render. */
export function dailyOrder<T>(items: T[], today: string, key: (t: T) => string): T[] {
  return items
    .map((t) => ({ t, k: key(t), h: seedHash(`${today}|${key(t)}`) }))
    .sort((a, b) => a.h - b.h || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .map((x) => x.t);
}

/**
 * Who counts for the line (SA-2026-007 §16.1), from the Model C health already on every card:
 * - **At risk**: the time since the last touch is past the person's rhythm (their cadence, else their
 *   circle's) by more than the cooling margin (×1.15; ×1.50 for Acolytes): `healthModel` state `at-risk`.
 * - **Stale**: no rhythm at all (no cadence, no circle default), and the last touch was
 *   `STALE_AFTER_DAYS` (180) or more days ago.
 * Left out: ghosts, Dormant people, reach-out Off, anyone never touched, anyone with a planned
 * (future) next touch, and anyone already on the "due this week" list above.
 */
export function quietCandidates(m: Model): QuietRow[] {
  const due = new Set(dueList(m).map((r) => r.entity.id));
  const out: QuietRow[] = [];
  for (const r of m.reach.values()) {
    const e = r.entity;
    if (e.kind !== 'person' || e.is_ghost || r.person.no_reach_out || due.has(e.id)) continue;
    if (isDate(r.person.next_touch) && r.person.next_touch > m.today) continue;
    const hm = healthModel(r, m.today);
    if (hm.state === 'at-risk') out.push({ entity: e, reach: r, kind: 'at-risk', reason: `At risk · ${hm.detail}` });
    else if (hm.state === 'unscheduled' && !hm.cadenceDays && hm.daysSinceTouch !== null && hm.daysSinceTouch >= STALE_AFTER_DAYS) {
      out.push({ entity: e, reach: r, kind: 'stale', reason: `Stale · last contact ${formatRecency(r.lastTouch, m.today).text}` });
    }
  }
  return out;
}

/** The day's line: a seeded pick of `limit` candidates, without anyone dismissed today. Dismissing one lets the next in the day's order in. */
export function quietLine(m: Model, opts: { dismissed?: Set<string>; limit?: number; include?: (e: Entity) => boolean } = {}): QuietRow[] {
  const dismissed = opts.dismissed ?? new Set<string>();
  const include = opts.include ?? (() => true);
  const rows = quietCandidates(m).filter((r) => !dismissed.has(r.entity.id) && include(r.entity));
  return dailyOrder(rows, m.today, (r) => r.entity.id).slice(0, Math.max(0, opts.limit ?? QUIET_LINE_SIZE));
}

// ---- dismissals, kept as decided rows in contacts_enrichment (synced, so they survive a restart and reach every device)
export const TODAY_DISMISS_FIELD = 'today_dismissed';
export const SUGGESTION_DISMISS_FIELD = 'suggestion_dismissed';
export const TODAY_SOURCE = 'contacts-today';
const live = (x: EnrichmentProposal) => !x.deleted;

/** People hidden from today's line: a `today_dismissed` row whose value is today. Tomorrow they can come back. */
export function dismissedToday(m: Model): Set<string> {
  return new Set(m.enrichment.filter((x) => live(x) && x.field === TODAY_DISMISS_FIELD && x.status === 'rejected' && x.value === m.today).map((x) => x.entity));
}

/** Hide someone from the line for the rest of today. One row per person, reused day to day. */
export function planDismissToday(m: Model, entityId: string, nowIso: string): PlanWrite[] {
  const row = m.enrichment.find((x) => live(x) && x.entity === entityId && x.field === TODAY_DISMISS_FIELD);
  const data = { value: m.today, status: 'rejected', decided_at: nowIso, observed_at: nowIso };
  if (!row) return [{ op: 'create', collection: COLLECTIONS.enrichment, data: { entity: entityId, field: TODAY_DISMISS_FIELD, mode: 'set', source: TODAY_SOURCE, ...data } }];
  if (row.value === m.today && row.status === 'rejected') return [];
  return [{ op: 'update', collection: COLLECTIONS.enrichment, id: row.id, data, undo: { value: row.value, status: row.status, decided_at: row.decided_at ?? '', observed_at: row.observed_at ?? '' } }];
}

// ---- quick updates (one-tap enrichment)
export type SuggestionKind = 'current-org' | 'prior-org' | 'connect' | 'org-fact';
export interface Suggestion {
  /** Stable key: `<kind>:<target>`, or `org-fact:<proposal id>`. */
  key: string;
  kind: SuggestionKind;
  personId: string;
  /** Organization (or, for `connect`, person) entity id. */
  targetId: string;
  /** The one-tap action, in plain words: "Works at Acme Corp". */
  label: string;
  /** Where it came from: "Mentioned in a note". */
  why: string;
  /** A contacts_enrichment proposal this suggestion accepts or rejects. */
  proposalId?: string;
  field?: string;
  value?: string;
}

/** Person proposals (`contacts_enrichment`, e.g. from a LinkedIn or Google CSV) that name an organization. */
const CURRENT_FIELDS = new Set(['current_org', 'current_organization', 'organization', 'company', 'employer', 'org', 'works_at']);
const PRIOR_FIELDS = new Set(['prior_org', 'prior_orgs', 'former_org', 'former_organization', 'previous_company', 'past_company', 'worked_at']);
/** Organization facts a quick update can accept (the Mini PC proposes these, §14.6). */
export const ORG_FACT_LABEL: Record<string, string> = { description: 'description', hq_location: 'HQ', industry: 'industry', rss_url: 'news feed' };
/** A past-tense cue in the same sentence turns a mention into a former organization. */
const PAST_CUE = /\b(former|formerly|previously|used to|ex|left|retired|was at|worked at|alum|alumni|alumna|alumnus)\b/i;

interface OrgIndex {
  byKey: Map<string, string>;
  maxWords: number;
}
const orgIndexes = new WeakMap<Model, OrgIndex>();
const orgWords = (s: string): string[] => fold(s).replace(/&/g, ' and ').split(/[^a-z0-9]+/).filter(Boolean);
function orgIndex(m: Model): OrgIndex {
  const hit = orgIndexes.get(m);
  if (hit) return hit;
  const byKey = new Map<string, string>();
  const clash = new Set<string>();
  let maxWords = 1;
  for (const e of m.entities.values()) {
    if (!ORG_KINDS.includes(e.kind) || e.is_ghost || isExcludedHub(e.title)) continue;
    for (const name of [e.title, ...asStrings(e.aliases)]) {
      const w = orgWords(name);
      const key = w.join(' ');
      if (key.length < 3 || w.length > 6) continue;
      if (byKey.has(key) && byKey.get(key) !== e.id) clash.add(key);
      byKey.set(key, e.id);
      maxWords = Math.max(maxWords, w.length);
    }
  }
  for (const k of clash) byKey.delete(k); // two organizations share a name: say nothing rather than guess
  const idx = { byKey, maxWords };
  orgIndexes.set(m, idx);
  return idx;
}

/** Organizations named in free text (longest name wins), each with whether its sentence reads as the past. */
export function orgsMentionedIn(m: Model, text: string): { orgId: string; past: boolean }[] {
  const idx = orgIndex(m);
  const found = new Map<string, boolean>();
  for (const sentence of String(text ?? '').slice(0, 20000).split(/[.!?;\n]+/)) {
    const w = orgWords(sentence);
    if (!w.length) continue;
    const past = PAST_CUE.test(sentence);
    for (let i = 0; i < w.length; ) {
      let step = 1;
      for (let n = Math.min(idx.maxWords, w.length - i); n >= 1; n--) {
        const id = idx.byKey.get(w.slice(i, i + n).join(' '));
        if (id) {
          found.set(id, (found.get(id) ?? false) || past);
          step = n;
          break;
        }
      }
      i += step;
    }
  }
  return [...found.entries()].map(([orgId, past]) => ({ orgId, past }));
}

const personNameIndexes = new WeakMap<Model, Map<string, string[]>>();
/** Name key → people (not ghosts) with that name, built once per model. */
function personNames(m: Model): Map<string, string[]> {
  const hit = personNameIndexes.get(m);
  if (hit) return hit;
  const names = new Map<string, string[]>();
  for (const x of m.entities.values()) {
    if (x.kind !== 'person' || x.is_ghost) continue;
    const k = personNameKey(x.title);
    if (k) names.set(k, [...(names.get(k) ?? []), x.id]);
  }
  personNameIndexes.set(m, names);
  return names;
}

/** Suggestion keys this person has dismissed (`suggestion_dismissed` rows). */
function dismissedSuggestions(m: Model, personId: string): Set<string> {
  return new Set(m.enrichment.filter((x) => live(x) && x.entity === personId && x.field === SUGGESTION_DISMISS_FIELD && x.status === 'rejected').map((x) => x.value));
}

/**
 * One-tap updates for a person's organizations and connections, best first (SA-2026-007 §16.2):
 * 1. proposals in `contacts_enrichment` for this person that name an organization (current or former);
 * 2. organizations whose note names them (C21-1);
 * 3. organizations named on their card: their note, their logged touches, unlinked names and `[[links]]`
 *    (a past-tense word in the sentence, such as "formerly" or "left", makes it a former one);
 * 4. Mini PC facts proposed for their current organizations (§14.6);
 * 5. people to link: someone at the same current or former organization, or named in their note.
 * Already-known facts and dismissed suggestions are left out.
 */
export function buildSuggestions(m: Model, personId: string, limit = 3): Suggestion[] {
  const e = m.entities.get(personId);
  if (!e || e.kind !== 'person' || !m.personByEntity.get(personId)) return [];
  const cur = new Set(currentOrgIds(m, personId));
  const prior = new Set(priorOrgIds(m, personId));
  const dismissed = dismissedSuggestions(m, personId);
  const out = new Map<string, Suggestion>();
  const add = (s: Omit<Suggestion, 'personId'>) => {
    if (dismissed.has(s.key) || out.has(s.key)) return;
    out.set(s.key, { ...s, personId });
  };
  const resolveOrg = (v: string): string | null => (isOrgEntity(m, v) ? v : findByTitle(m, v, [...ORG_KINDS]));
  const orgSuggestion = (orgId: string, past: boolean, why: string, proposalId?: string) => {
    if (cur.has(orgId) || prior.has(orgId) || isExcludedHub(titleOf(m, orgId))) return;
    const kind: SuggestionKind = past ? 'prior-org' : 'current-org';
    add({ key: `${kind}:${orgId}`, kind, targetId: orgId, label: `${past ? 'Worked at' : 'Works at'} ${titleOf(m, orgId)}`, why, ...(proposalId ? { proposalId } : {}) });
  };

  // 1. Proposals for this person.
  for (const x of m.enrichment) {
    if (!live(x) || x.entity !== personId || x.status !== 'proposed') continue;
    const f = x.field.trim().toLowerCase();
    if (!CURRENT_FIELDS.has(f) && !PRIOR_FIELDS.has(f)) continue;
    const org = resolveOrg(String(x.value ?? ''));
    if (org) orgSuggestion(org, PRIOR_FIELDS.has(f), `Suggested by ${x.source || 'an import'}`, x.id);
  }
  // 2. Organization notes that name them.
  for (const org of linkIndex(m).mentionedBy.get(personId) ?? []) orgSuggestion(org, false, `${titleOf(m, org)}'s note names them`);
  // 3. Their card: note, touches, unlinked names, [[links]] to organizations.
  for (const x of orgsMentionedIn(m, e.body ?? '')) orgSuggestion(x.orgId, x.past, 'Mentioned in their note');
  for (const x of (m.out.get(personId) ?? []).filter((y) => y.relation === 'mentions' && isOrgEntity(m, y.target))) orgSuggestion(x.target, false, 'Linked in their note');
  for (const i of (m.interactions.get(personId) ?? []).slice(0, 50)) {
    for (const x of orgsMentionedIn(m, i.summary ?? '')) orgSuggestion(x.orgId, x.past, `Mentioned in a touch on ${i.occurred_on}`);
  }
  for (const mn of m.mentions.filter((y) => y.entity === personId)) for (const x of orgsMentionedIn(m, mn.text)) orgSuggestion(x.orgId, x.past, 'Named on their card');
  // 4. Mini PC facts for their current organizations.
  for (const org of cur) {
    for (const f of proposedFactsFor(m, org)) {
      if (!(f.field in ORG_FACT_LABEL) || !String(f.value ?? '').trim()) continue;
      const short = String(f.value).trim().replace(/\s+/g, ' ');
      add({ key: `org-fact:${f.id}`, kind: 'org-fact', targetId: org, label: `${titleOf(m, org)} ${ORG_FACT_LABEL[f.field]}: ${short.length > 60 ? `${short.slice(0, 59)}…` : short}`, why: `Found by the Mini PC (${f.source || 'public sources'})`, proposalId: f.id, field: f.field, value: String(f.value) });
    }
  }
  // 5. People to link.
  const linked = directNeighbours(m, personId);
  const connect = (other: string, why: string) => {
    const o = m.entities.get(other);
    if (!o || o.kind !== 'person' || o.is_ghost || other === personId || linked.has(other) || directNeighbours(m, other).has(personId)) return;
    add({ key: `connect:${other}`, kind: 'connect', targetId: other, label: `Knows ${o.title}`, why });
  };
  for (const org of [...cur, ...prior]) {
    if (isExcludedHub(titleOf(m, org))) continue;
    const curHere = cur.has(org);
    for (const r of consolidatedLinks(m, org)) {
      if (r.entity.kind !== 'person') continue;
      const theyCur = r.labels.includes('current');
      if (!theyCur && !r.labels.includes('former')) continue;
      connect(r.entity.id, curHere && theyCur ? `Also at ${titleOf(m, org)}` : `Both linked to ${titleOf(m, org)}`);
    }
  }
  for (const mn of m.mentions.filter((y) => y.entity === personId)) {
    const who = personNames(m).get(personNameKey(mn.text));
    if (who?.length === 1) connect(who[0]!, 'Named in their note');
  }
  const rank: Record<SuggestionKind, number> = { 'current-org': 0, 'prior-org': 1, 'org-fact': 2, connect: 3 };
  const fromProposal = (x: Suggestion) => (x.proposalId && x.kind !== 'org-fact' ? 0 : 1);
  return [...out.values()].sort((a, b) => fromProposal(a) - fromProposal(b) || rank[a.kind] - rank[b.kind]).slice(0, Math.max(0, limit));
}

/** People for Today's quick updates: `first` (the line's people, then who is due), then everyone in the day's order, up to `people` with something to suggest. */
export function quickUpdates(m: Model, opts: { first?: string[]; people?: number; perPerson?: number; scan?: number; include?: (e: Entity) => boolean } = {}): { entity: Entity; suggestions: Suggestion[] }[] {
  const want = opts.people ?? 3;
  const include = opts.include ?? (() => true);
  const rest = dailyOrder([...m.personByEntity.keys()].filter((x) => m.entities.has(x)), m.today, (x) => x);
  const order = [...new Set([...(opts.first ?? []), ...rest])].slice(0, opts.scan ?? 200);
  const out: { entity: Entity; suggestions: Suggestion[] }[] = [];
  for (const pid of order) {
    if (out.length >= want) break;
    const e = m.entities.get(pid);
    if (!e || e.kind !== 'person' || e.is_ghost || !include(e)) continue;
    const suggestions = buildSuggestions(m, pid, opts.perPerson ?? 3);
    if (suggestions.length) out.push({ entity: e, suggestions });
  }
  return out;
}

/** The writes that accept a suggestion (and mark its proposal decided). */
export function planAcceptSuggestion(m: Model, s: Suggestion, nowIso: string): Plan {
  let base: Plan;
  if (s.kind === 'current-org') base = planAddCurrentOrg(m, s.personId, s.targetId);
  else if (s.kind === 'prior-org') base = planAddPriorOrg(m, s.personId, s.targetId);
  else if (s.kind === 'connect') base = planConnect(m, s.personId, s.targetId);
  else {
    const o = m.orgByEntity.get(s.targetId);
    if (!o || !s.field || !(s.field in ORG_FACT_LABEL)) return { ok: false, error: 'That organization is no longer in Contacts.' };
    const was = (o as unknown as Record<string, unknown>)[s.field];
    base = { ok: true, writes: [{ op: 'update', collection: COLLECTIONS.organizations, id: o.id, data: { [s.field]: s.value ?? '' }, undo: { [s.field]: typeof was === 'string' ? was : '' } }], done: `Updated ${titleOf(m, s.targetId)}.` };
  }
  if (!base.ok) return base;
  const proposal = s.proposalId ? m.enrichment.find((x) => x.id === s.proposalId) : undefined;
  if (proposal) base.writes.push({ op: 'update', collection: COLLECTIONS.enrichment, id: proposal.id, data: { status: 'applied', decided_at: nowIso, applied_at: nowIso }, undo: { status: proposal.status, decided_at: proposal.decided_at ?? '', applied_at: '' } });
  return base;
}

/** The writes that dismiss a suggestion: its proposal is rejected, and a `suggestion_dismissed` row keeps it from coming back from another source. */
export function planDismissSuggestion(m: Model, s: Suggestion, nowIso: string): PlanWrite[] {
  const writes: PlanWrite[] = [];
  const proposal = s.proposalId ? m.enrichment.find((x) => x.id === s.proposalId) : undefined;
  if (proposal && proposal.status === 'proposed') writes.push({ op: 'update', collection: COLLECTIONS.enrichment, id: proposal.id, data: { status: 'rejected', decided_at: nowIso }, undo: { status: proposal.status, decided_at: proposal.decided_at ?? '' } });
  if (s.kind !== 'org-fact') writes.push({ op: 'create', collection: COLLECTIONS.enrichment, data: { entity: s.personId, field: SUGGESTION_DISMISS_FIELD, value: s.key, mode: 'set', source: TODAY_SOURCE, status: 'rejected', observed_at: nowIso, decided_at: nowIso } });
  return writes;
}

// ---- one-tap logging on the card
/** The card's Log buttons, in the order asked for; each is one of TOUCH_KINDS. */
export const QUICK_LOG_KINDS = ['Meeting', 'Call', 'Message', 'Email', 'Note'] as const;

/**
 * A one-tap touch: the same records as the Log a touch form (`touchWrites`), dated today, with no note.
 * The interaction keeps the day only (`occurred_on`); the server stamps the exact time (`created`).
 * `personUndo` puts back last_touch / next_touch for Undo.
 */
export function quickLogPlan(entityId: string, person: Person | undefined, today: string, kind: string): { ok: false; error: string } | { ok: true; interaction: Record<string, unknown>; personPatch: Record<string, unknown> | null; personUndo: Record<string, unknown> | null } {
  if (!(TOUCH_KINDS as readonly string[]).includes(kind)) return { ok: false, error: 'Pick how you were in touch.' };
  const w = touchWrites(entityId, person, today, kind, '');
  const personUndo = w.personPatch && person ? Object.fromEntries(Object.keys(w.personPatch).map((k) => [k, (person as unknown as Record<string, unknown>)[k] ?? ''])) : null;
  return { ok: true, interaction: w.interaction, personPatch: w.personPatch, personUndo };
}

/** The optional note added after a one-tap log: plain text, capped like the form's note. Null when empty. */
export function quickLogNote(text: string): { summary: string } | null {
  const summary = sanitizeNoteText(text).trim().slice(0, 5000);
  return summary ? { summary } : null;
}
