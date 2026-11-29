import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const lib = require('../../pb_hooks/lib/notify-core.js') as {
  buildMessage(m: Record<string, unknown>): { title: string; body: string; priority: number; channel: string; click: string; tags: string };
  allowNudge(state: Record<string, { id: string; at: number }>, key: string, id: string, now: number): boolean;
  isTopic(t: unknown): boolean;
  subscriptionUrl(base: string, topic: string): string | null;
  NUDGE_INTERVAL_MS: number;
};

describe('server push messages (ADR-015)', () => {
  it('prefixes the app name, maps channel to ntfy priority, and allows only superapp:// taps', () => {
    expect(lib.buildMessage({ app: 'weather', appName: 'Weather', title: 'Winter storm warning', body: 'Until 7 am.', channel: 'alerts', click: 'superapp://weather/alerts' })).toEqual({
      title: 'Weather: Winter storm warning',
      body: 'Until 7 am.',
      priority: 5,
      channel: 'alerts',
      click: 'superapp://weather/alerts',
      tags: 'supra,alerts',
    });
    expect(lib.buildMessage({ appName: 'Weather', title: 'Brief', channel: 'nope' })).toMatchObject({ channel: 'nudges', priority: 3 });
    expect(() => lib.buildMessage({ title: 'x', click: 'https://evil.example' })).toThrow('superapp://');
    expect(() => lib.buildMessage({ title: '  ' })).toThrow('title');
  });

  it('allows one new nudge per owner+app per 3 h; the same id may replace', () => {
    const state = {};
    expect(lib.allowNudge(state, 'u|weather', 'a', 0)).toBe(true);
    expect(lib.allowNudge(state, 'u|weather', 'b', 1000)).toBe(false);
    expect(lib.allowNudge(state, 'u|weather', 'a', 2000)).toBe(true);
    expect(lib.allowNudge(state, 'u|weather', 'b', lib.NUDGE_INTERVAL_MS)).toBe(true);
  });

  it('builds the phone subscription address only for real topics and a configured public URL', () => {
    expect(lib.isTopic('supra-abcdefghijklmnopqrstuvwx')).toBe(true);
    expect(lib.isTopic('supra-short')).toBe(false);
    expect(lib.subscriptionUrl('https://pc.tailnet.ts.net:8443/', 'supra-abcdefghijklmnopqrstuvwx')).toBe('https://pc.tailnet.ts.net:8443/supra-abcdefghijklmnopqrstuvwx');
    expect(lib.subscriptionUrl('', 'supra-abcdefghijklmnopqrstuvwx')).toBeNull();
  });
});
