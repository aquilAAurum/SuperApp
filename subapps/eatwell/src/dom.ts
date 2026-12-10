// Tiny DOM helpers shared by main.ts and the v2 companion modules. createElement/textContent only (no innerHTML).
export type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> | null = null, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'text') el.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k in el && !k.startsWith('aria-') && !k.startsWith('data-')) (el as unknown as Record<string, unknown>)[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export const btn = (text: string, onclick: () => void, cls = '', extra: Record<string, unknown> = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, text);

/** Local 12-hour clock text, e.g. `8:15 AM`. Accepts an ISO instant. */
export function fmt12(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
}

/** `14:00` → `2:00 PM`. */
export function fmtHHMM(hhmm: string): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const hr = Number(m[1]);
  return `${hr % 12 === 0 ? 12 : hr % 12}:${m[2]} ${hr < 12 ? 'AM' : 'PM'}`;
}
