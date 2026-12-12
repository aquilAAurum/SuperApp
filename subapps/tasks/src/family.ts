// Family assignment (Home Director 0.3.0, HD-12): the same method and design as Agenda's "Whose event".
//
// Agenda (shell `today/agenda.ts`, CA-9/CA-10) assigns an item to one or more of five family categories
// (You, Partner, Kid 1, Kid 2, Family) plus Contacts people (`core_people`). The primary category is a real
// field; extra categories and people ride in a hidden notes tag `⟦x cat:partner,kid1 ppl:<id>,<id>⟧`, so the
// synced schema is unchanged. Home Director uses the identical tag in `tasks_items.notes` and maps the primary
// category onto the existing `assignee` select (you ↔ nick, family ↔ either). Pure: no DOM, no SDK.
//
// The display names Nick sets in Settings (Kid 1 → a name) live in the shell's phone-local preference
// `labels.v1`, which no bridge method exposes to subapps yet. Until the shell passes them (proposed:
// `app.getContext().familyLabels`), the defaults below are shown; `setFamilyLabels` takes them when present.
import { sanitizeText, type Assignee, type HomeTask } from './model.ts';

export type FamilyCat = 'you' | 'partner' | 'kid1' | 'kid2' | 'family';
export const FAMILY: readonly FamilyCat[] = ['you', 'partner', 'kid1', 'kid2', 'family'];
export const DEFAULT_FAMILY_LABELS: Record<FamilyCat, string> = { you: 'You', partner: 'Partner', kid1: 'Kid 1', kid2: 'Kid 2', family: 'Family' };

let labels: Partial<Record<FamilyCat, string>> = {};

/** Accepts shell-provided names (same rules as the shell: 1..20 plain characters); anything else keeps the default. */
export function setFamilyLabels(raw: unknown): void {
  const out: Partial<Record<FamilyCat, string>> = {};
  if (raw && typeof raw === 'object') {
    for (const k of FAMILY) {
      const v = sanitizeText((raw as Record<string, unknown>)[k], { max: 20 });
      if (v) out[k] = v;
    }
  }
  labels = out;
}

export const familyLabel = (c: FamilyCat): string => labels[c] || DEFAULT_FAMILY_LABELS[c];

const TO_ASSIGNEE: Record<FamilyCat, Assignee> = { you: 'nick', partner: 'partner', kid1: 'kid1', kid2: 'kid2', family: 'either' };
const FROM_ASSIGNEE: Partial<Record<Assignee, FamilyCat>> = { nick: 'you', partner: 'partner', kid1: 'kid1', kid2: 'kid2', either: 'family' };

export const catOfAssignee = (a: Assignee | undefined): FamilyCat | null => (a ? FROM_ASSIGNEE[a] ?? null : null);
export const assigneeOfCat = (c: FamilyCat): Assignee => TO_ASSIGNEE[c];

// ---- the Agenda extras tag (byte-for-byte the format of apps/shell/src/today/agenda.ts) -------------------

const EXTRAS_RE = /⟦x(?: cat:([a-z0-9,]*))?(?: ppl:([a-z0-9,]*))?⟧/;
const AGENDA_CATS = new Set<string>(['you', 'partner', 'kid1', 'kid2', 'family', 'fyi']);
const PERSON_ID = /^[a-z0-9]{15}$/;
export const MAX_EXTRA_PEOPLE = 12;

export function extrasOf(notes: string | null | undefined): { categories: FamilyCat[]; people: string[] } {
  const m = EXTRAS_RE.exec(notes ?? '');
  const split = (s: string | undefined): string[] => (s ? s.split(',').filter(Boolean) : []);
  return {
    categories: split(m?.[1]).filter((c): c is FamilyCat => AGENDA_CATS.has(c) && c !== 'fyi'),
    people: split(m?.[2]).filter((p) => PERSON_ID.test(p)).slice(0, MAX_EXTRA_PEOPLE),
  };
}

export function withExtras(notes: string | null | undefined, categories: readonly FamilyCat[], people: readonly string[]): string {
  const base = (notes ?? '').replace(EXTRAS_RE, '').trim();
  const cat = categories.filter((c) => AGENDA_CATS.has(c));
  const ppl = people.filter((p) => PERSON_ID.test(p)).slice(0, MAX_EXTRA_PEOPLE);
  if (!cat.length && !ppl.length) return base;
  const tag = `⟦x${cat.length ? ` cat:${cat.join(',')}` : ''}${ppl.length ? ` ppl:${ppl.join(',')}` : ''}⟧`;
  return base ? `${base}\n${tag}` : tag;
}

/** The owner's own words: notes without the hidden assignment tag. */
export const plainNotes = (notes: string | null | undefined): string => (notes ?? '').replace(EXTRAS_RE, '').trim();

// ---- whole-task helpers ---------------------------------------------------------------------------------

export interface Who {
  /** Primary first, no repeats. */
  cats: FamilyCat[];
  /** Contacts (`core_people`) ids. */
  people: string[];
}

export function whoOf(t: Pick<HomeTask, 'assignee' | 'notes'>): Who {
  const primary = catOfAssignee(t.assignee);
  const ex = extrasOf(t.notes);
  return { cats: [...new Set([...(primary ? [primary] : []), ...ex.categories])], people: [...new Set(ex.people)] };
}

/** The task with a new assignment: first category → `assignee`, the rest and the people → the notes tag. */
export function withWho(t: HomeTask, who: Who): HomeTask {
  const cats = [...new Set(who.cats.filter((c) => FAMILY.includes(c)))];
  const next: HomeTask = { ...t };
  const [first, ...rest] = cats;
  if (first) next.assignee = assigneeOfCat(first);
  else if (t.assignee !== 'outsource') delete next.assignee;
  const notes = withExtras(t.notes, rest, who.people);
  if (notes) next.notes = notes.slice(0, 2000);
  else delete next.notes;
  return next;
}

/** Toggling one category, Agenda-style (CA-9): adding appends; removing the primary promotes the next one. */
export function toggleCat(who: Who, c: FamilyCat): Who {
  return who.cats.includes(c) ? { ...who, cats: who.cats.filter((x) => x !== c) } : { ...who, cats: [...who.cats, c] };
}

export function togglePerson(who: Who, id: string): Who {
  if (!PERSON_ID.test(id)) return who;
  if (who.people.includes(id)) return { ...who, people: who.people.filter((x) => x !== id) };
  return who.people.length >= MAX_EXTRA_PEOPLE ? who : { ...who, people: [...who.people, id] };
}

/** Does the task belong to this category (as primary or extra)? */
export const isFor = (t: Pick<HomeTask, 'assignee' | 'notes'>, c: FamilyCat): boolean => whoOf(t).cats.includes(c);
