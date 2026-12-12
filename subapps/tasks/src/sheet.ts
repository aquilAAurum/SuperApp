// Modal sheets (role=dialog): focus moves to the heading on open and back to the invoking control on close,
// Tab is trapped, Esc / Android Back close the top sheet. While a text field is focused the bottom bar hides
// and the sheet body keeps the keyboard room (D03 §0.4).
import { h, glyph } from './dom.ts';
import { ui } from './store.ts';

export interface SheetApi {
  body: HTMLElement;
  footer: HTMLElement;
  close: () => void;
  redraw: () => void;
}

interface Open {
  root: HTMLElement;
  invoker: HTMLElement | null;
  onClose: (() => void) | undefined;
}
const stack: Open[] = [];
let seq = 0;

const root = (): HTMLElement => document.getElementById('overlay-root')!;
export const sheetOpen = (): boolean => stack.length > 0;

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Opens a sheet. `render` fills `api.body` / `api.footer` and is re-run by `api.redraw()` (focus kept via `data-k`). */
/** `side: true` opens it as a side panel (the manual sidecar): full height on the right, the full width on a phone. */
export function openSheet(title: string, render: (api: SheetApi) => void, opts: { onClose?: () => void; side?: boolean } = {}): SheetApi {
  const id = `sheet-${++seq}`;
  const body = h('div', { class: 'sheet-body' });
  const footer = h('div', { class: 'sheet-footer' });
  const heading = h('h2', { id: `${id}-t`, tabindex: '-1' }, title);
  const open: Open = { root: null as unknown as HTMLElement, invoker: document.activeElement instanceof HTMLElement ? document.activeElement : null, onClose: opts.onClose };
  const api: SheetApi = {
    body,
    footer,
    close: () => closeSheet(open),
    redraw: () => {
      const keep = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.k : undefined;
      render(api);
      if (keep) body.querySelector<HTMLElement>(`[data-k="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
    },
  };
  const dialog = h(
    'section',
    { class: opts.side ? 'sheet side' : 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': `${id}-t` },
    h('header', { class: 'sheet-head' }, heading, h('button', { type: 'button', class: 'ghost', 'aria-label': `Close ${title}`, onclick: () => api.close() }, glyph('✕'), ' Close')),
    body,
    footer,
  );
  const wrap = h('div', { class: opts.side ? 'sheet-wrap side' : 'sheet-wrap' }, dialog);
  open.root = wrap;
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
  // The scrim only blocks the page behind the sheet; closing needs an explicit tap on Close or Back.
  root().append(wrap);
  stack.push(open);
  render(api);
  heading.focus({ preventScroll: true });
  ui.syncBack();
  return api;
}

function closeSheet(open: Open): void {
  const at = stack.indexOf(open);
  if (at < 0) return;
  stack.splice(at, 1);
  open.root.remove();
  document.body.classList.remove('hd-editing');
  if (open.invoker?.isConnected) open.invoker.focus({ preventScroll: true });
  open.onClose?.();
  ui.syncBack();
}

/** Closes the top sheet; true when one was open (Android Back / Esc). */
export function closeTopSheet(): boolean {
  const top = stack[stack.length - 1];
  if (!top) return false;
  closeSheet(top);
  return true;
}

export function closeAllSheets(): void {
  while (closeTopSheet());
}

/** Editing mode: the bottom bar hides while a text field has focus, and the sheet follows the visual viewport. */
export function initEditingMode(): void {
  const isText = (el: EventTarget | null): boolean => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
  document.addEventListener('focusin', (e) => {
    if (!isText(e.target)) return;
    const el = e.target as HTMLInputElement;
    if (el.type === 'checkbox' || el.type === 'radio') return;
    document.body.classList.add('hd-editing');
    window.setTimeout(() => el.scrollIntoView({ block: 'center' }), 150);
  });
  document.addEventListener('focusout', () => {
    window.setTimeout(() => {
      if (!isText(document.activeElement)) document.body.classList.remove('hd-editing');
    }, 60);
  });
  const vv = window.visualViewport;
  if (vv) {
    const sync = (): void => document.documentElement.style.setProperty('--hd-vv', `${Math.round(vv.height)}px`);
    vv.addEventListener('resize', sync);
    sync();
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.defaultPrevented) closeTopSheet();
  });
}
