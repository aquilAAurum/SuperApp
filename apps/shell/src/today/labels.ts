/**
 * Editable family labels (SA-2026-009 P2-3, D03 §C.5). The six internal category keys never change
 * (they are what `core_agenda.category` and the calendar settings store); only the words shown to the
 * owner do. Names are a phone-local preference: never logged (counts only), never sent anywhere.
 */
import { writable, type Writable } from '../ui/store.ts';
import type { AgendaCategory } from './agenda.ts';

export type EditableCategory = Exclude<AgendaCategory, 'fyi'>;
export type Labels = Partial<Record<EditableCategory, string>>;

export const EDITABLE: readonly EditableCategory[] = ['you', 'partner', 'kid1', 'kid2', 'family'];
export const DEFAULT_LABELS: Record<AgendaCategory, string> = { you: 'You', partner: 'Partner', kid1: 'Kid 1', kid2: 'Kid 2', family: 'Family', fyi: 'FYI' };
export const MAX_LABEL = 20;
export const PREF_LABELS = 'labels.v1';

/** The labels in use, shared by every surface (components subscribe with `$labelNames`). */
export const labelNames: Writable<Labels> = writable({});

/** Display name for a category; `fyi` is fixed, empty/unknown falls back to the default. */
export function catLabel(category: string, names: Labels = labelNames.get()): string {
  if (category === 'fyi') return DEFAULT_LABELS.fyi;
  const key = category as EditableCategory;
  return names[key] || DEFAULT_LABELS[key] || category;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

export type NameResult = { ok: true; value: string } | { ok: false; reason: 'control' | 'duplicate'; usedBy?: AgendaCategory };

/**
 * Cleans one typed name: trim, collapse inner whitespace, cap at 20 characters. Empty means "use
 * the default" (`value: ''`). Rejects control characters and a case-insensitive clash with the
 * effective name of any other category (including FYI and the defaults of unedited ones).
 */
export function cleanName(category: EditableCategory, raw: string, names: Labels): NameResult {
  if (CONTROL.test(raw.replace(/\s/g, ' '))) return { ok: false, reason: 'control' };
  const value = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL).trim();
  if (!value || value === DEFAULT_LABELS[category]) {
    // Back to the default: still must not clash with someone else's custom name.
    const dup = clash(category, DEFAULT_LABELS[category], names);
    return dup ? { ok: false, reason: 'duplicate', usedBy: dup } : { ok: true, value: '' };
  }
  const dup = clash(category, value, names);
  return dup ? { ok: false, reason: 'duplicate', usedBy: dup } : { ok: true, value };
}

function clash(category: EditableCategory, value: string, names: Labels): AgendaCategory | null {
  const v = value.toLocaleLowerCase();
  for (const other of EDITABLE) {
    if (other === category) continue;
    if (catLabel(other, names).toLocaleLowerCase() === v) return other;
  }
  return DEFAULT_LABELS.fyi.toLocaleLowerCase() === v ? 'fyi' : null;
}

/** Stored JSON → safe labels (drops unknown keys, non-strings, bad or duplicate names). */
export function validLabels(raw: unknown): Labels {
  const out: Labels = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const k of EDITABLE) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v !== 'string') continue;
    const r = cleanName(k, v, out);
    if (r.ok && r.value) out[k] = r.value;
  }
  return out;
}

/** Message under a field when a name is already taken. `usedBy` is shown by its default name. */
export const duplicateMessage = (usedBy: AgendaCategory | undefined) => `Already used by ${DEFAULT_LABELS[usedBy ?? 'you']}.`;

/** Custom (edited) names in category order, for the Settings hub summary. */
export const customNames = (names: Labels): string[] => EDITABLE.map((k) => names[k]).filter((v): v is string => !!v);

export interface LabelsDeps {
  getPref: (k: string) => Promise<string | null>;
  setPref: (k: string, v: string) => Promise<void>;
}

export class LabelsService {
  readonly names = labelNames;
  private inited: Promise<void> | null = null;

  constructor(private readonly deps: LabelsDeps) {}

  init(): Promise<void> {
    this.inited ??= (async () => {
      try {
        this.names.set(validLabels(JSON.parse((await this.deps.getPref(PREF_LABELS)) ?? 'null')));
      } catch {
        this.names.set({});
      }
    })();
    return this.inited;
  }

  private async save(n: Labels): Promise<void> {
    this.names.set(n);
    await this.deps.setPref(PREF_LABELS, JSON.stringify(n));
  }

  /** Saves one name; on rejection nothing changes and the reason is returned. */
  async setName(category: EditableCategory, raw: string): Promise<NameResult> {
    const current = this.names.get();
    const r = cleanName(category, raw, current);
    if (!r.ok) return r;
    const next = { ...current };
    if (r.value) next[category] = r.value;
    else delete next[category];
    if ((next[category] ?? '') !== (current[category] ?? '')) await this.save(next);
    return r;
  }

  async reset(): Promise<void> {
    await this.save({});
  }
}
