import { describe, expect, it } from 'vitest';
import { FIRST_PROBE_MS, RETRY_PROBE_MS, isTailnetUrl, offlineDetail, precheck, probeReachability, type NetworkState, type Reachability } from './reachability.ts';
import { ServerClient } from '../server/ServerClient.ts';
import { quietLogger } from '../test-helpers.ts';

const TAILNET = 'https://minipc.tail1234.ts.net';
const LAN = 'http://192.168.1.20:8090';

/** A health probe that answers after `ms` (or never), honouring the probe's timeout like ServerClient does. */
function fakeHealth(answerAfterMs: number | null, answer: Reachability = { state: 'online', ms: 40 }) {
  const calls: number[] = [];
  const health = (timeoutMs: number) => {
    calls.push(timeoutMs);
    return new Promise<Reachability>((resolve) => {
      if (answerAfterMs !== null && answerAfterMs < timeoutMs) setTimeout(() => resolve(answer), answerAfterMs);
      else setTimeout(() => resolve({ state: 'offline', reason: 'timeout' }), timeoutMs);
    });
  };
  return { calls, health };
}

const net = (s: NetworkState | null) => async () => s;

describe('reachability fast-fail (P2-1, SA-2026-010 §9.1 rows 7.3/8.1)', () => {
  it('knows which servers need Tailscale', () => {
    expect(isTailnetUrl(TAILNET)).toBe(true);
    expect(isTailnetUrl('http://100.101.102.103:8090')).toBe(true);
    expect(isTailnetUrl('http://[fd7a:115c:a1e0::1]:8090')).toBe(true);
    expect(isTailnetUrl(LAN)).toBe(false);
    expect(isTailnetUrl('http://100.200.1.1')).toBe(false); // outside 100.64.0.0/10
    expect(isTailnetUrl(null)).toBe(false);
    expect(isTailnetUrl('not a url')).toBe(false);
  });

  it('answers without a probe when no network, or no VPN for a tailnet server, is up', () => {
    expect(precheck(TAILNET, { connected: false, vpn: false })).toEqual({ state: 'offline', reason: 'no-network' });
    expect(precheck(TAILNET, { connected: true, vpn: false })).toEqual({ state: 'offline', reason: 'no-vpn' });
    expect(precheck(TAILNET, { connected: true, vpn: true })).toBeNull();
    expect(precheck(TAILNET, { connected: true, vpn: null })).toBeNull(); // browser: cannot tell, so probe
    expect(precheck(LAN, { connected: true, vpn: false })).toBeNull(); // LAN needs no VPN
    expect(precheck(TAILNET, null)).toBeNull();
    expect(precheck(null, { connected: true, vpn: true })).toEqual({ state: 'offline' });
  });

  it('skips the probe entirely when the phone has no network or Tailscale is off', async () => {
    const h = fakeHealth(10);
    expect(await probeReachability({ url: TAILNET, network: net({ connected: false, vpn: false }), health: h.health })).toEqual({ first: { state: 'offline', reason: 'no-network' }, retry: null });
    expect(await probeReachability({ url: TAILNET, network: net({ connected: true, vpn: false }), health: h.health })).toEqual({ first: { state: 'offline', reason: 'no-vpn' }, retry: null });
    expect(h.calls).toEqual([]);
  });

  it('DoD: with the mini PC unreachable, the offline state is known in under 1 s', async () => {
    expect(FIRST_PROBE_MS).toBeLessThan(1000);
    const h = fakeHealth(null); // the server never answers
    const started = performance.now();
    const { first, retry } = await probeReachability({ url: TAILNET, network: net({ connected: true, vpn: true }), health: h.health });
    const elapsed = performance.now() - started;
    expect(first).toEqual({ state: 'offline', reason: 'timeout' });
    expect(elapsed).toBeLessThan(1000);
    expect(h.calls).toEqual([FIRST_PROBE_MS, RETRY_PROBE_MS]); // the patient probe is already running
    void retry; // not awaited: it takes RETRY_PROBE_MS and changes nothing here
  });

  it('a slow but working link comes back online through the patient probe', async () => {
    const h = fakeHealth(FIRST_PROBE_MS + 100, { state: 'online', ms: 800 });
    const { first, retry } = await probeReachability({ url: LAN, network: net({ connected: true, vpn: false }), health: h.health });
    expect(first).toEqual({ state: 'offline', reason: 'timeout' });
    expect(await retry).toEqual({ state: 'online', ms: 800 });
  });

  it('a fast answer or a refused connection is final (no second probe)', async () => {
    const ok = fakeHealth(5);
    expect(await probeReachability({ url: TAILNET, network: net({ connected: true, vpn: true }), health: ok.health })).toEqual({ first: { state: 'online', ms: 40 }, retry: null });
    const refused = { calls: 0, health: async () => (refused.calls++, { state: 'offline', reason: 'unreachable' }) as Reachability };
    expect(await probeReachability({ url: LAN, network: net(null), health: refused.health })).toEqual({ first: { state: 'offline', reason: 'unreachable' }, retry: null });
    expect(refused.calls).toBe(1);
  });

  it('probes anyway when the network check fails', async () => {
    const h = fakeHealth(5);
    const r = await probeReachability({ url: TAILNET, network: () => Promise.reject(new Error('plugin missing')), health: h.health });
    expect(r.first.state).toBe('online');
  });

  it('names the reason in Diagnostics', () => {
    expect(offlineDetail('no-network')).toBe('No network connection');
    expect(offlineDetail('no-vpn')).toBe('Tailscale (VPN) is off');
    expect(offlineDetail('timeout')).toBe('Server unreachable');
    expect(offlineDetail(undefined)).toBe('Server unreachable');
  });

  it('ServerClient.health reports a cut-off probe as a timeout and a failed one as unreachable', async () => {
    const hang: typeof fetch = (_u, init) =>
      new Promise((_r, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    const c = new ServerClient({ getSecret: async () => null, setSecret: async () => undefined, removeSecret: async () => undefined }, quietLogger().logger, hang);
    c.configure(TAILNET);
    const started = performance.now();
    expect(await c.health(50)).toEqual({ state: 'offline', reason: 'timeout' });
    expect(performance.now() - started).toBeLessThan(500);
    const refuse: typeof fetch = () => Promise.reject(new TypeError('Failed to fetch'));
    const d = new ServerClient({ getSecret: async () => null, setSecret: async () => undefined, removeSecret: async () => undefined }, quietLogger().logger, refuse);
    d.configure(TAILNET);
    expect(await d.health(50)).toEqual({ state: 'offline', reason: 'unreachable' });
  });
});
