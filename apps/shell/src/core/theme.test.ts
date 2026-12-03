import { describe, expect, it } from 'vitest';
import { isDarkTheme } from './theme.ts';

describe('isDarkTheme (P2-1 status bar)', () => {
  it('follows the shell setting first, the phone only for "System"', () => {
    expect(isDarkTheme('dark', false)).toBe(true);
    expect(isDarkTheme('light', true)).toBe(false);
    expect(isDarkTheme('system', true)).toBe(true);
    expect(isDarkTheme('system', false)).toBe(false);
  });
});
