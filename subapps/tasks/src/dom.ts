// Tiny DOM builder. Text only ever reaches the page through text nodes and textContent; there is no HTML
// string path at all (AGENTS.md rule 8, D03 §0.4, T-110).

export type Child = Node | string | number | null | undefined | false;
export type Attrs = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;

function apply(el: Element, attrs: Attrs): void {
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.setAttribute('class', String(v));
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

function append(el: Element, kids: Child[]): void {
  for (const c of kids) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, attrs);
  append(el, kids);
  return el;
}

export const clear = (el: Element): void => el.replaceChildren();

export const button = (label: Child, onclick: () => void, attrs: Attrs = {}): HTMLButtonElement => h('button', { type: 'button', onclick: () => onclick(), ...attrs }, label);

/** A decorative glyph: hidden from assistive tech because a word always sits beside it. */
export const glyph = (g: string): HTMLSpanElement => h('span', { class: 'g', 'aria-hidden': 'true' }, g);

/** Visually hidden text for assistive tech. */
export const sr = (t: string): HTMLSpanElement => h('span', { class: 'sr' }, t);
