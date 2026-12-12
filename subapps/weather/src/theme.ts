// Theme from the shell, ready for Veridian (Nick 2026-12-12; core backlog CD-14).
// Today the bridge sends `theme: 'light' | 'dark'` and sends 'dark' while Veridian is showing (SA-2026-015 V-5), so a
// subapp cannot tell Veridian from Obsidian. Once the shell also sends the palette (`palette: 'veridian'`, or
// `theme: 'veridian'`), this paints Veridian with no further subapp change. Dark rules stay keyed on
// data-theme='dark'; Veridian adds data-palette='veridian', whose token block comes after the dark one.

export type Palette = 'light' | 'dark' | 'veridian';
const PALETTES: readonly string[] = ['light', 'dark', 'veridian'];

/** The palette to paint: `palette` when the shell sends one, else `theme`, else light. */
export function paletteOf(ctx: unknown): Palette {
  const c = (ctx && typeof ctx === 'object' ? ctx : {}) as { theme?: unknown; palette?: unknown };
  if (typeof c.palette === 'string' && PALETTES.includes(c.palette)) return c.palette as Palette;
  if (typeof c.theme === 'string' && PALETTES.includes(c.theme)) return c.theme as Palette;
  return 'light';
}

/** Sets data-theme (light/dark, as every existing rule expects) and data-palette for Veridian. */
export function applyTheme(root: { dataset: DOMStringMap }, ctx: unknown): Palette {
  const p = paletteOf(ctx);
  root.dataset.theme = p === 'light' ? 'light' : 'dark';
  if (p === 'veridian') root.dataset.palette = 'veridian';
  else delete root.dataset.palette;
  return p;
}
