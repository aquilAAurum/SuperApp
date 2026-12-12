// "Who" picker (HD-12): the same design as Agenda's event sheet. A "Whose" chip group (aria-pressed, multi-select,
// first pick is the primary) over the five family categories, then "People you added" chips from Contacts with
// "+ Add person" searching `core_people`. Saves at once through `onChange`.
import { h } from './dom.ts';
import { FAMILY, familyLabel, toggleCat, togglePerson, whoOf, type FamilyCat, type Who } from './family.ts';
import type { HomeTask } from './model.ts';
import { S, people, personById } from './store.ts';
import { chip } from './widgets.ts';

export interface WhoUi {
  adding: boolean;
  q: string;
}

/** Short words for chips on a row: "Kid 1 + Partner", plus Contacts names. */
export function whoWords(t: Pick<HomeTask, 'assignee' | 'notes'>): string[] {
  const w = whoOf(t);
  return [...w.cats.map(familyLabel), ...w.people.map((id) => personById(id)?.name).filter((n): n is string => !!n)];
}

export function whoChips(t: Pick<HomeTask, 'assignee' | 'notes'>): HTMLElement[] {
  const words = whoWords(t);
  return words.length ? [chip(words.join(' + '), '☺')] : [];
}

export function whoPicker(t: HomeTask, ui: WhoUi, onChange: (who: Who) => void, redraw: () => void): HTMLElement {
  const who = whoOf(t);
  const nameOf = (id: string): string => personById(id)?.name ?? 'Contact';
  const found = ui.adding
    ? people()
        .filter((p) => !who.people.includes(p.id) && (ui.q.trim() === '' || p.name.toLowerCase().includes(ui.q.trim().toLowerCase())))
        .slice(0, 8)
    : [];
  const search = h('input', { type: 'search', id: 'who-q', 'data-k': 'who-q', autocomplete: 'off', placeholder: 'Search Contacts', maxlength: '60' });
  search.value = ui.q;
  search.addEventListener('input', () => {
    ui.q = search.value;
    redraw();
  });
  return h(
    'div',
    { class: 'stack' },
    h(
      'fieldset',
      { class: 'grp' },
      h('legend', {}, 'Whose item'),
      h(
        'div',
        { class: 'chips' },
        ...FAMILY.map((c: FamilyCat) =>
          h('button', { type: 'button', class: `chip-btn cat cat-${c}`, 'aria-pressed': who.cats.includes(c) ? 'true' : 'false', 'data-k': `who:${c}`, onclick: () => onChange(toggleCat(who, c)) }, familyLabel(c)),
        ),
      ),
    ),
    ...(S.peopleOk || who.people.length > 0
      ? [
          h('h3', {}, 'People you added'),
          h(
            'div',
            { class: 'chips' },
            ...who.people.map((id) => h('button', { type: 'button', class: 'chip-btn', 'aria-label': `Remove ${nameOf(id)}`, onclick: () => onChange(togglePerson(who, id)) }, nameOf(id), h('span', { 'aria-hidden': 'true' }, ' ×'))),
            ui.adding || !S.peopleOk
              ? null
              : h('button', { type: 'button', class: 'chip-btn', 'data-k': 'who-add', onclick: () => { ui.adding = true; ui.q = ''; redraw(); document.getElementById('who-q')?.focus(); } }, '+ Add person'),
          ),
          ...(ui.adding
            ? [
                h('label', { class: 'fld', for: 'who-q' }, h('span', { class: 'fld-l' }, 'Find a person'), search),
                h(
                  'div',
                  { class: 'chips', role: 'group', 'aria-label': 'Contacts matching your search' },
                  ...found.map((p) => h('button', { type: 'button', class: 'chip-btn', onclick: () => { ui.adding = false; onChange(togglePerson(who, p.id)); } }, p.name)),
                  found.length === 0 ? h('p', { class: 'muted small' }, 'No matching contacts.') : null,
                ),
                h('button', { type: 'button', class: 'ghost', onclick: () => { ui.adding = false; redraw(); } }, 'Done adding'),
              ]
            : []),
        ]
      : []),
  );
}
