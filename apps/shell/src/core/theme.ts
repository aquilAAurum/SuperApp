/**
 * Which palette is on screen (P2-1, spec §8.3; P2-4 S3 Veridian, SA-2026-015). The shell's theme can
 * differ from the phone's (Settings → Dark while Android is light), so the status-bar icons follow
 * this, not the system: light icons over the dark bars of both dark themes, dark icons over Light.
 *
 * - `system`: the phone decides; dark resolves to Veridian (V-1), light to Light.
 * - `veridian`: forest-and-cream dark (system bars #1A1E17).
 * - `dark`: Obsidian & Electric Cobalt (system bars #000000).
 */
export type ThemeChoice = 'system' | 'veridian' | 'dark' | 'light';

export function isThemeChoice(v: unknown): v is ThemeChoice {
  return v === 'system' || v === 'veridian' || v === 'dark' || v === 'light';
}

/** True when either dark palette is showing. Subapps receive `theme: 'dark'` for both (V-5). */
export function isDarkTheme(choice: ThemeChoice, systemPrefersDark: boolean): boolean {
  return choice === 'veridian' || choice === 'dark' || (choice === 'system' && systemPrefersDark);
}

/** The palette that actually paints. */
export type ResolvedPalette = 'veridian' | 'dark' | 'light';

export function resolvePalette(choice: ThemeChoice, systemPrefersDark: boolean): ResolvedPalette {
  if (choice === 'system') return systemPrefersDark ? 'veridian' : 'light';
  return choice;
}

/** Colour behind the Android status and navigation bars per palette (V-4); mirrors --color-system-bars. */
export const SYSTEM_BAR_COLOR: Record<ResolvedPalette, string> = {
  veridian: '#1A1E17',
  dark: '#000000',
  light: '#F5F7FA',
};
