import { describe, expect, it } from 'vitest';
import { applyTheme, paletteOf } from './theme.ts';

describe('theme from the shell (Veridian readiness, CD-14)', () => {
  it('keeps today\'s light and dark exactly as before', () => {
    expect(paletteOf({ theme: 'light' })).toBe('light');
    expect(paletteOf({ theme: 'dark' })).toBe('dark');
    expect(paletteOf(undefined)).toBe('light');
    expect(paletteOf({ theme: 'sepia' })).toBe('light');
  });

  it('honours Veridian however the shell sends it', () => {
    expect(paletteOf({ theme: 'dark', palette: 'veridian' })).toBe('veridian');
    expect(paletteOf({ theme: 'veridian' })).toBe('veridian');
    expect(paletteOf({ theme: 'dark', palette: 'nope' })).toBe('dark');
  });

  it('paints data-theme for every dark rule and data-palette only for Veridian', () => {
    const root = { dataset: {} as DOMStringMap };
    expect(applyTheme(root, { theme: 'dark', palette: 'veridian' })).toBe('veridian');
    expect(root.dataset).toEqual({ theme: 'dark', palette: 'veridian' });
    applyTheme(root, { theme: 'dark' });
    expect(root.dataset).toEqual({ theme: 'dark' });
    applyTheme(root, { theme: 'light' });
    expect(root.dataset).toEqual({ theme: 'light' });
  });
});
