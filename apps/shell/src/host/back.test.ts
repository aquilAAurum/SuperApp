import { describe, expect, it } from 'vitest';
import { BackRouting } from './back.ts';
import { coreHandlers } from '../bridge/handlers.ts';

describe('Android Back routing (API 1.2)', () => {
  it('sends app.back only to an active app that asked for it; otherwise the shell closes the app', () => {
    const back = new BackRouting();
    const sent: [string, string][] = [];
    const emit = (appId: string, topic: string) => (sent.push([appId, topic]), true);
    expect(back.route('contacts', 'active', emit)).toBe(false); // never asked → SA-U4 close
    back.set('contacts', true);
    expect(back.route('contacts', 'active', emit)).toBe(true);
    expect(back.route('contacts', 'suspended', emit)).toBe(false);
    back.set('contacts', false); // back at its first screen
    expect(back.route('contacts', 'active', emit)).toBe(false);
    back.set('contacts', true);
    back.clear('contacts'); // app stopped
    expect(back.route('contacts', 'active', emit)).toBe(false);
    expect(sent).toEqual([['contacts', 'app.back']]);
  });

  it('app.handleBack reaches the shell with the calling app id', async () => {
    const calls: [string, boolean][] = [];
    const h = coreHandlers({ logger: { log: () => undefined } as never, capabilities: () => ({}) as never, setTitle: () => undefined, close: () => undefined, markReady: () => undefined, context: () => ({ route: '/' }), setHandlesBack: (a, e) => calls.push([a, e]) });
    await h['app.handleBack']!({ appId: 'contacts' } as never, { enabled: true });
    await h['app.handleBack']!({ appId: 'contacts' } as never, { enabled: 'yes' });
    expect(calls).toEqual([['contacts', true], ['contacts', false]]);
  });
});
