import { describe, expect, it } from 'vitest';
import { GrantsMirror, planGrantSync, type GrantsServer, type RemoteGrant } from './grants-mirror.ts';
import { checkScope, MemoryGrantStore } from './permissions.ts';
import { manifest, quietLogger } from '../test-helpers.ts';

class FakeGrants implements GrantsServer {
  rows: (RemoteGrant & { device: string; decidedAt: string })[] = [];
  private n = 0;
  async list(deviceId: string) {
    return this.rows.filter((r) => r.device === deviceId);
  }
  async create(device: string, g: { appId: string; scope: string; decision: string }, decidedAt: string) {
    this.rows.push({ id: `g${++this.n}`, device, appId: g.appId, scope: g.scope, decision: g.decision, decidedAt });
  }
  async update(id: string, g: { decision: string }, decidedAt: string) {
    const r = this.rows.find((x) => x.id === id)!;
    r.decision = g.decision;
    r.decidedAt = decidedAt;
  }
  async remove(id: string) {
    this.rows = this.rows.filter((r) => r.id !== id);
  }
}

describe('grants mirror (spec §Permissions step 5, T-45)', () => {
  it('plans creates, updates and removals; never mirrors Allow once; drops duplicates', () => {
    const plan = planGrantSync(
      [
        { appId: 'weather', scope: 'device.location', decision: 'allow' },
        { appId: 'contacts', scope: 'apps.launch', decision: 'deny' },
        { appId: 'eatwell', scope: 'notify.post', decision: 'allow_once' },
      ],
      [
        { id: 'r1', appId: 'contacts', scope: 'apps.launch', decision: 'allow' },
        { id: 'r2', appId: 'contacts', scope: 'apps.launch', decision: 'allow' },
        { id: 'r3', appId: 'old', scope: 'device.location', decision: 'allow' },
      ],
    );
    expect(plan.create.map((g) => g.appId)).toEqual(['weather']);
    expect(plan.update).toEqual([{ id: 'r1', grant: { appId: 'contacts', scope: 'apps.launch', decision: 'deny' } }]);
    expect(plan.remove.sort()).toEqual(['r2', 'r3']);
  });

  it('keeps the server in step as decisions change, and logs counts only', async () => {
    const server = new FakeGrants();
    const store = new MemoryGrantStore();
    const { logger, lines } = quietLogger();
    const mirror = new GrantsMirror(server, logger, () => new Date('2026-11-28T12:00:00Z'));
    store.set('weather', 'device.location', 'allow');
    await mirror.sync('dev1', () => store.entries());
    expect(server.rows).toMatchObject([{ device: 'dev1', appId: 'weather', scope: 'device.location', decision: 'allow', decidedAt: '2026-11-28T12:00:00.000Z' }]);
    store.delete('weather', 'device.location');
    await mirror.sync('dev1', () => store.entries());
    expect(server.rows).toEqual([]);
    expect(JSON.stringify(lines)).not.toContain('device.location');
  });

  it('server rows never grant: a forged allow on the server does not change enforcement', async () => {
    const server = new FakeGrants();
    server.rows.push({ id: 'forged', device: 'dev1', appId: 'weather', scope: 'device.location', decision: 'allow', decidedAt: '2026-11-28T00:00:00Z' });
    const store = new MemoryGrantStore();
    const m = manifest({ id: 'weather', scopes: { required: ['data.own'], optional: ['device.location'] } });
    await new GrantsMirror(server, quietLogger().logger).sync('dev1', () => store.entries());
    expect(checkScope(m, 'device.location', store)).toEqual({ ok: false, reason: 'consent_required' });
    expect(server.rows).toEqual([]); // the mirror removes what the phone did not decide
  });

  it('never throws when the server fails', async () => {
    const server = new FakeGrants();
    server.list = async () => {
      throw new Error('offline');
    };
    const { logger, lines } = quietLogger();
    expect(await new GrantsMirror(server, logger).sync('dev1', () => [])).toBeNull();
    expect(lines.some((l) => l.msg === 'grants.mirror_failed')).toBe(true);
  });
});
