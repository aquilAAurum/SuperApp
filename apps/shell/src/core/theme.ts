/**
 * Which palette is on screen (P2-1, spec §8.3). The shell's theme can differ from the phone's
 * (Settings → Dark while Android is light), so the status-bar icons follow this, not the system:
 * light icons over the black bars of the dark theme, dark icons over the light theme.
 */
export type ThemeChoice = 'system' | 'light' | 'dark';

export function isDarkTheme(choice: ThemeChoice, systemPrefersDark: boolean): boolean {
  return choice === 'dark' || (choice === 'system' && systemPrefersDark);
}
