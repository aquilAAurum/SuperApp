// Shared controls: radiogroup (roving tabindex), combobox + listbox (no <datalist>, D03 §0.4), chips, fields,
// skeletons. Every string reaches the page as a text node.
import { glyph, h, type Child } from './dom.ts';

export interface Opt<T extends string = string> {
  value: T;
  label: string;
  desc?: string;
  icon?: string;
}

let uid = 0;
export const nextId = (p: string): string => `${p}-${++uid}`;

/** A radiogroup: arrows / Home / End move and select, selected = check glyph + filled state (never colour alone). */
export function radios<T extends string>(legend: string, options: readonly Opt<T>[], value: T | null, onChange: (v: T) => void, opts: { cards?: boolean; key?: string } = {}): HTMLFieldSetElement {
  let cur = value;
  const group = h('div', { class: opts.cards ? 'radios cards' : 'radios', role: 'radiogroup', 'aria-label': legend });
  const btns: HTMLButtonElement[] = [];
  const paint = (): void => {
    btns.forEach((b, i) => {
      const on = options[i]!.value === cur;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on || (cur === null && i === 0) ? 0 : -1;
    });
  };
  const pick = (i: number, focus: boolean): void => {
    cur = options[i]!.value;
    paint();
    if (focus) btns[i]!.focus();
    onChange(cur);
  };
  options.forEach((o, i) => {
    const b = h(
      'button',
      {
        type: 'button',
        role: 'radio',
        class: 'opt',
        'aria-checked': 'false',
        ...(opts.key ? { 'data-k': `${opts.key}:${o.value}` } : {}),
        onclick: () => pick(i, false),
        onkeydown: (e: Event) => {
          const k = (e as KeyboardEvent).key;
          const n = options.length;
          const step = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
          if (step !== 0) {
            e.preventDefault();
            pick((i + step + n) % n, true);
          } else if (k === 'Home') {
            e.preventDefault();
            pick(0, true);
          } else if (k === 'End') {
            e.preventDefault();
            pick(n - 1, true);
          }
        },
      },
      h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
      o.icon ? glyph(o.icon) : null,
      h('span', { class: 'opt-text' }, h('span', { class: 'opt-label' }, o.label), o.desc ? h('span', { class: 'muted' }, o.desc) : null),
    );
    btns.push(b);
    group.append(b);
  });
  paint();
  return h('fieldset', { class: 'grp' }, h('legend', {}, legend), group);
}

/** Toggle chip with `aria-pressed` (filters). */
export function pressChip(label: string, on: boolean, onToggle: () => void, key?: string): HTMLButtonElement {
  return h('button', { type: 'button', class: 'opt chip-btn', 'aria-pressed': on ? 'true' : 'false', ...(key ? { 'data-k': key } : {}), onclick: onToggle }, h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'), label);
}

/** A read-only status chip: icon + word. */
export function chip(label: string, icon?: string, cls = ''): HTMLSpanElement {
  return h('span', { class: `chip ${cls}`.trim() }, icon ? glyph(icon) : null, label);
}

export function labelled(label: string, control: HTMLElement, hint?: string): HTMLLabelElement {
  return h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, label), hint ? h('span', { class: 'muted' }, hint) : null, control);
}

export function textInput(value: string, onInput: (v: string) => void, attrs: Record<string, string> = {}): HTMLInputElement {
  const el = h('input', { type: 'text', ...attrs });
  el.value = value;
  el.addEventListener('input', () => onInput(el.value));
  return el;
}

export function textArea(value: string, onInput: (v: string) => void, attrs: Record<string, string> = {}): HTMLTextAreaElement {
  const el = h('textarea', { rows: '3', ...attrs });
  el.value = value;
  el.addEventListener('input', () => onInput(el.value));
  return el;
}

export function selectOf<T extends string>(options: readonly Opt<T>[], value: T, onChange: (v: T) => void): HTMLSelectElement {
  const el = h('select', {}, ...options.map((o) => h('option', { value: o.value }, o.label)));
  el.value = value;
  el.addEventListener('change', () => onChange(el.value as T));
  return el;
}

/** Inline validation message (`role=alert`), icon + words. */
export const errorLine = (msg: string): HTMLParagraphElement => h('p', { class: 'err', role: 'alert' }, glyph('⚠'), ` ${msg}`);

export const empty = (text: string, ...actions: Child[]): HTMLElement => h('div', { class: 'empty' }, h('p', {}, text), h('div', { class: 'row' }, ...actions));

/** Loading skeleton of final height (static: no shimmer). */
export function skeleton(n = 3): HTMLElement[] {
  return Array.from({ length: n }, () => h('div', { class: 'skel', 'aria-hidden': 'true' }));
}

export interface ComboItem {
  id: string;
  label: string;
  hint?: string;
}

export interface Combo {
  el: HTMLElement;
  /** The text currently in the input (what a typed-name fallback reads at Save). */
  text: () => string;
  /** The picked item id, or null when the text was typed or edited after picking. */
  picked: () => string | null;
}

/**
 * `<input role=combobox>` + opaque `<ul role=listbox>`. Typing only filters the list: nothing is saved or picked
 * until Enter or a tap on an option. Down opens, arrows move `aria-activedescendant`, Esc closes the popup first.
 */
export function combobox(label: string, items: () => ComboItem[], initial: { id: string | null; text: string }, onPick: (item: ComboItem) => void, opts: { placeholder?: string; key?: string } = {}): Combo {
  const id = nextId('cb');
  let pickedId = initial.id;
  let active = -1;
  let shown: ComboItem[] = [];
  const input = h('input', { type: 'text', role: 'combobox', id, autocomplete: 'off', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': `${id}-l`, ...(opts.placeholder ? { placeholder: opts.placeholder } : {}), ...(opts.key ? { 'data-k': opts.key } : {}) });
  input.value = initial.text;
  const list = h('ul', { class: 'listbox', role: 'listbox', id: `${id}-l`, 'aria-label': label, hidden: true });
  const wrap = h('div', { class: 'combo' }, h('label', { for: id, class: 'fld-l' }, label), input, list);

  const setOpen = (on: boolean): void => {
    list.hidden = !on;
    input.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (!on) {
      active = -1;
      input.removeAttribute('aria-activedescendant');
    }
  };
  const choose = (i: number): void => {
    const it = shown[i];
    if (!it) return;
    pickedId = it.id;
    input.value = it.label;
    setOpen(false);
    onPick(it);
  };
  const paint = (): void => {
    const q = input.value.trim().toLowerCase();
    shown = items().filter((it) => q === '' || pickedId !== null && it.label.toLowerCase() === q || it.label.toLowerCase().includes(q));
    list.replaceChildren(
      ...shown.map((it, i) =>
        h(
          'li',
          {
            role: 'option',
            id: `${id}-o${i}`,
            class: 'option',
            'aria-selected': i === active ? 'true' : 'false',
            // mousedown keeps focus in the input so the popup is not closed before the tap lands
            onmousedown: (e: Event) => e.preventDefault(),
            onclick: () => choose(i),
          },
          h('span', {}, it.label),
          it.hint ? h('span', { class: 'muted' }, it.hint) : null,
        ),
      ),
    );
    if (shown.length === 0) list.append(h('li', { class: 'option none', role: 'presentation' }, 'No matches. Keep typing to use this name.'));
    if (active >= 0 && shown[active]) input.setAttribute('aria-activedescendant', `${id}-o${active}`);
    else input.removeAttribute('aria-activedescendant');
  };
  input.addEventListener('input', () => {
    pickedId = null;
    active = -1;
    paint();
    setOpen(true);
  });
  input.addEventListener('focus', () => {
    paint();
    setOpen(true);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (list.hidden) {
        paint();
        setOpen(true);
      }
      active = Math.min(shown.length - 1, active + 1);
      paint();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      active = Math.max(0, active - 1);
      paint();
    } else if (e.key === 'Enter') {
      if (!list.hidden && active >= 0) {
        e.preventDefault();
        choose(active);
      }
    } else if (e.key === 'Escape' && !list.hidden) {
      e.preventDefault();
      setOpen(false);
    }
  });
  wrap.addEventListener('focusout', (e) => {
    const next = (e as FocusEvent).relatedTarget as Node | null;
    if (!next || !wrap.contains(next)) setOpen(false);
  });
  return { el: wrap, text: () => input.value.trim(), picked: () => pickedId };
}

/** A two-step destructive button: first tap arms it (`Tap again to ...` for 4 s), second tap runs it. */
export function twoStep(label: string, armedLabel: string, run: () => void, announce: (m: string) => void): HTMLButtonElement {
  let armed = false;
  let timer = 0;
  const b = h('button', { type: 'button', class: 'ghost' }, label);
  b.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      b.textContent = armedLabel;
      announce(armedLabel);
      timer = window.setTimeout(() => {
        armed = false;
        b.textContent = label;
      }, 4000);
    } else {
      window.clearTimeout(timer);
      armed = false;
      b.textContent = label;
      run();
    }
  });
  return b;
}

/**
 * Long-press (about half a second, finger held still) runs `fn`. Android's own long-press (`contextmenu`) does
 * the same. Presses that start on a control are left alone, and the click that ends a long-press is swallowed.
 * This is a shortcut only: every caller also renders a visible button that does the same thing.
 */
export function longPress(el: HTMLElement, fn: () => void, ms = 500): void {
  let timer = 0;
  let x = 0;
  let y = 0;
  let fired = false;
  const onControl = (e: Event): boolean => e.target instanceof Element && !!e.target.closest('button, input, select, textarea, a, [role="checkbox"]');
  const cancel = (): void => {
    window.clearTimeout(timer);
    timer = 0;
  };
  const fire = (): void => {
    cancel();
    if (fired) return;
    fired = true;
    fn();
  };
  el.addEventListener('pointerdown', (e) => {
    fired = false;
    if (!e.isPrimary || e.button > 0 || onControl(e)) return;
    x = e.clientX;
    y = e.clientY;
    cancel();
    timer = window.setTimeout(fire, ms);
  });
  el.addEventListener('pointermove', (e) => {
    if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 10) cancel();
  });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave'] as const) el.addEventListener(t, cancel);
  el.addEventListener('contextmenu', (e) => {
    if (onControl(e)) return;
    e.preventDefault();
    fire();
  });
  el.addEventListener('click', (e) => {
    if (!fired) return;
    fired = false;
    e.preventDefault();
    e.stopPropagation();
  }, { capture: true });
}
