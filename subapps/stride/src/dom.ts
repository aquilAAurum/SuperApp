// Tiny DOM builder. Text only ever reaches the page through text nodes and textContent; there is no HTML
// string path at all (AGENTS.md rule 8, D03 §C.8).

export type Child = Node | string | number | null | undefined | false;
export type Attrs = Record<string, string | number | boolean | null | undefined | ((e: Event) => void)>;

const SVG_NS = 'http://www.w3.org/2000/svg';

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

/** Appends children to an existing element, skipping null / false. */
export const fill = (el: Element, ...kids: Child[]): void => append(el, kids);

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  apply(el, attrs);
  append(el, kids);
  return el;
}

export function svg(tag: string, attrs: Attrs = {}, ...kids: Child[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  apply(el, attrs);
  append(el, kids);
  return el as SVGElement;
}

export const clear = (el: Element): void => el.replaceChildren();

/** A labelled text/number input that reports edits without re-rendering (so typing keeps focus). */
export function field(label: string, value: string, onInput: (v: string) => void, attrs: Attrs = {}): HTMLLabelElement {
  return h('label', {}, label, h('input', { type: 'text', inputmode: 'decimal', value, oninput: (e: Event) => onInput((e.target as HTMLInputElement).value), ...attrs }));
}

export const button = (label: string, onclick: () => void, attrs: Attrs = {}): HTMLButtonElement => h('button', { type: 'button', onclick: () => onclick(), ...attrs }, label);
