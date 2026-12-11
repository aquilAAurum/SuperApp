import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { MemoryKv } from '../sync/kv.ts';
import { compareVersions } from '@superapp/contracts';
import { rollbackRefusal, SubappUpdater, verifyBundle, type SubappRecord } from './updates.ts';

const logs: { level: string; msg: string; fields: Record<string, unknown> }[] = [];
const logger = {
  debug: () => undefined,
  info: (msg: string, fields: Record<string, unknown> = {}) => void logs.push({ level: 'info', msg, fields }),
  warn: (msg: string, fields: Record<string, unknown> = {}) => void logs.push({ level: 'warn', msg, fields }),
  error: (msg: string, fields: Record<string, unknown> = {}) => void logs.push({ level: 'error', msg, fields }),
} as never;

const manifest = (id: string, version: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  version,
  sdk: '>=1.0 <2.0',
  entry: 'index.html',
  formFactors: ['phone'],
  scopes: { required: ['data.own'], optional: [] },
  collections: [],
  events: { emits: [], listens: [] },
  deepLinks: [],
  intents: [],
  car: null,
  background: { tasks: [] },
  ...extra,
});
const enc = (s: string) => new TextEncoder().encode(s);
function bundle(id: string, version: string, html = `<p>${id} ${version}</p>`, m: Record<string, unknown> = manifest(id, version)): { zip: Uint8Array; sha256: string } {
  const zip = zipSync({ 'app.json': enc(JSON.stringify(m)), 'index.html': enc(html) });
  return { zip, sha256: createHash('sha256').update(zip).digest('hex') };
}

class FakeServer {
  zips = new Map<string, Uint8Array>();
  records: SubappRecord[] = [];
  downloads = 0;
  publish(id: string, version: string, b = bundle(id, version), shaOverride?: string): void {
    const rid = `${id}${version.replace(/\W/g, '')}`.padEnd(15, '0').slice(0, 15);
    this.zips.set(rid, b.zip);
    this.records.push({ id: rid, appId: id, version, sha256: shaOverride ?? b.sha256, bundle: `${id}.zip` });
  }
  async listSubapps() {
    return this.records;
  }
  async downloadSubapp(r: SubappRecord) {
    this.downloads++;
    return this.zips.get(r.id)!;
  }
}

function setup(builtin: Record<string, string> = {}) {
  let t = 1_000_000;
  const kv = new MemoryKv();
  const server = new FakeServer();
  const make = () => new SubappUpdater({ kv, source: server, logger, builtinVersion: (id) => builtin[id] ?? null, now: () => t });
  return { kv, server, make, tick: (ms: number) => (t += ms) };
}

describe('versions', () => {
  it('orders semantic versions, releases above pre-releases, malformed below everything', () => {
    const sorted = ['1.10.0', '1.2.0', '1.2.0-beta.2', '1.2.0-beta.10', '0.9.9', 'junk', '1.2.1'].sort(compareVersions);
    expect(sorted).toEqual(['junk', '0.9.9', '1.2.0-beta.2', '1.2.0-beta.10', '1.2.0', '1.2.1', '1.10.0']);
  });
});

describe('SubappUpdater', () => {
  it('installs a newer server version, stores it, and survives a restart (offline afterwards)', async () => {
    const { server, make } = setup({ contacts: '0.1.0' });
    server.publish('contacts', '0.1.1');
    server.publish('contacts', '0.1.0');
    const u = make();
    expect(await u.check()).toEqual([{ appId: 'contacts', version: '0.1.1', outcome: 'installed' }]);
    const again = make(); // new shell process, same database
    const inst = await again.installed();
    expect(inst.map((b) => `${b.manifest.id}@${b.manifest.version}`)).toEqual(['contacts@0.1.1']);
    expect(await inst[0]!.loadHtml()).toBe('<p>contacts 0.1.1</p>');
    expect(await again.check()).toEqual([]); // nothing newer
    expect(server.downloads).toBe(1);
  });

  it('ignores versions not newer than the builtin copy', async () => {
    const { server, make } = setup({ contacts: '0.2.0' });
    server.publish('contacts', '0.1.1');
    expect(await make().check()).toEqual([]);
    expect(server.downloads).toBe(0);
  });

  it('rejects a zip whose hash does not match, a manifest for another app, and a missing entry', async () => {
    const { server, make } = setup();
    server.publish('tampered', '1.0.0', bundle('tampered', '1.0.0'), 'f'.repeat(64));
    server.publish('liar', '1.0.0', bundle('other', '1.0.0'));
    const noEntry = zipSync({ 'app.json': enc(JSON.stringify(manifest('noentry', '1.0.0'))) });
    server.publish('noentry', '1.0.0', { zip: noEntry, sha256: createHash('sha256').update(noEntry).digest('hex') });
    server.publish('badman', '1.0.0', bundle('badman', '1.0.0', 'x', manifest('badman', '1.0.0', { car: {} })));
    const res = await make().check();
    expect(res.map((r) => [r.appId, r.outcome, r.reason])).toEqual([
      ['tampered', 'rejected', 'SHA-256 does not match the server record'],
      ['liar', 'rejected', 'bundle is other@1.0.0, record says liar@1.0.0'],
      ['noentry', 'rejected', 'entry index.html missing'],
      ['badman', 'rejected', expect.stringContaining('invalid manifest')],
    ]);
    expect(await make().installed()).toEqual([]);
  });

  it('names an SDK too new for this shell instead of calling the manifest invalid', async () => {
    const { server, make } = setup();
    server.publish('future', '1.0.0', bundle('future', '1.0.0', 'x', manifest('future', '1.0.0', { sdk: '>=9.0 <10.0', deepLinks: ['/x?some_new_thing'] })));
    const res = await make().check();
    expect(res.map((r) => [r.appId, r.outcome, r.reason])).toEqual([['future', 'rejected', expect.stringMatching(/^needs a newer Supra \(the app wants SDK >=9\.0 <10\.0, this Supra has \d+\.\d+\); install the latest Supra APK$/)]]);
  });

  it('distinguishes an SDK range that is too old or malformed from one that is too new', async () => {
    const { server, make } = setup();
    server.publish('old', '1.0.0', bundle('old', '1.0.0', 'x', manifest('old', '1.0.0', { sdk: '>=0.1 <1.0' })));
    server.publish('junk', '1.0.0', bundle('junk', '1.0.0', 'x', manifest('junk', '1.0.0', { sdk: 'bad' })));
    const res = await make().check();
    expect(res.map((r) => [r.appId, r.outcome, r.reason])).toEqual([
      ['old', 'rejected', expect.stringMatching(/^app targets an older Supra \(the app wants SDK >=0\.1 <1\.0, this Supra has \d+\.\d+\)$/)],
      ['junk', 'rejected', expect.stringContaining('invalid manifest: sdk must be a semver range')],
    ]);
  });

  it('rolls back after two crashes within 60 s of the first run, never re-offers that version, keeps a later fix', async () => {
    const { server, make, tick } = setup({ contacts: '0.1.0' });
    server.publish('contacts', '0.1.1');
    const u = make();
    await u.check();
    server.publish('contacts', '0.1.2');
    await u.check();
    expect((await u.summary())[0]).toMatchObject({ server: '0.1.2', previous: '0.1.1' });
    expect(await u.onCrashed('contacts')).toEqual({ rolledBack: false });
    tick(20_000);
    expect(await u.onCrashed('contacts')).toEqual({ rolledBack: true, from: '0.1.2', to: '0.1.1' });
    expect((await u.current('contacts'))?.manifest.version).toBe('0.1.1');
    expect(logs.some((l) => l.msg === 'bundles.rolled_back' && l.fields.from === '0.1.2')).toBe(true);
    expect(await u.check()).toEqual([]); // 0.1.2 is marked bad
    server.publish('contacts', '0.1.3');
    expect((await u.check()).map((r) => r.version)).toEqual(['0.1.3']);
  });

  it('a crash after the 60 s window does not roll back; rolling back the only server version falls back to builtin', async () => {
    const { server, make, tick } = setup({ contacts: '0.1.0' });
    server.publish('contacts', '0.2.0');
    const u = make();
    await u.check();
    await u.onStarted('contacts');
    tick(61_000);
    expect(await u.onCrashed('contacts')).toEqual({ rolledBack: false });
    expect(await u.onCrashed('contacts')).toEqual({ rolledBack: false });
    expect(await u.rollback('contacts', 'manual')).toEqual({ rolledBack: true, from: '0.2.0', to: null });
    expect(await u.current('contacts')).toBeNull();
    expect(await u.installed()).toEqual([]);
  });

  it('verifyBundle refuses oversized input before hashing', async () => {
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    await expect(verifyBundle({ id: 'x', appId: 'x', version: '1.0.0', sha256: '0'.repeat(64), bundle: 'x.zip' }, big)).rejects.toThrow(/max/);
  });
});

describe('manual rollback (SA-2026-005 M5-21, M5-22, T-74 amended)', () => {
  async function installed(builtin = '1.0.0') {
    const ctx = setup({ hello: builtin });
    ctx.server.publish('hello', '1.1.0');
    const u = ctx.make();
    await u.check();
    ctx.server.publish('hello', '1.2.0');
    await u.check();
    return { ...ctx, u };
  }

  it('rolls 1.2.0 back to the kept 1.1.0 in one call, logs it as manual, and never offers 1.2.0 again', async () => {
    logs.length = 0;
    const { u, server, make } = await installed();
    expect(await u.rollbackTarget('hello')).toBe('1.1.0');
    expect((await u.summary())[0]).toMatchObject({ appId: 'hello', server: '1.2.0', previous: '1.1.0', bad: [], bytes: enc('<p>hello 1.2.0</p>').byteLength });
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: true, from: '1.2.0', to: '1.1.0' });
    expect((await u.current('hello'))?.manifest.version).toBe('1.1.0');
    expect(await (await make().installed())[0]!.loadHtml()).toBe('<p>hello 1.1.0</p>'); // survives a restart
    expect(logs).toContainEqual({ level: 'error', msg: 'bundles.rolled_back', fields: { appId: 'hello', from: '1.2.0', to: '1.1.0', reason: 'manual' } });
    expect((await u.summary())[0]).toMatchObject({ server: '1.1.0', previous: null, bad: ['1.2.0'] });
    expect(await u.rollbackTarget('hello')).toBeNull(); // one step back only
    expect(await u.check()).toEqual([]); // Q-2 (a): 1.2.0 is not offered again
    server.publish('hello', '1.3.0');
    expect((await u.check()).map((r) => r.version)).toEqual(['1.3.0']); // a newer version still installs
  });

  it('has no target with only the builtin copy or a single published version', async () => {
    const { server, make } = setup({ hello: '1.0.0' });
    const u = make();
    expect(await u.rollbackTarget('hello')).toBeNull();
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: false, reason: 'no_target' });
    server.publish('hello', '1.1.0');
    await u.check();
    expect(await u.rollbackTarget('hello')).toBeNull();
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: false, reason: 'no_target' });
    expect((await u.current('hello'))?.manifest.version).toBe('1.1.0');
  });

  it('refuses while the server is unreachable (Q-3 (a)) and changes nothing', async () => {
    const { u, server } = await installed();
    server.listSubapps = async () => {
      throw new Error('offline');
    };
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: false, reason: 'needs_server' });
    expect(rollbackRefusal('needs_server', '1.1.0')).toMatch(/^Needs your server/);
    expect((await u.current('hello'))?.manifest.version).toBe('1.2.0');
    expect(await u.rollbackTarget('hello')).toBe('1.1.0');
  });

  it('refuses a target the server no longer lists, or lists with another SHA-256', async () => {
    logs.length = 0;
    const { u, server } = await installed();
    const kept = server.records.find((r) => r.version === '1.1.0')!;
    server.records = server.records.filter((r) => r !== kept);
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: false, reason: 'not_listed' });
    server.records.push({ ...kept, sha256: 'e'.repeat(64) });
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: false, reason: 'changed' });
    expect((await u.current('hello'))?.manifest.version).toBe('1.2.0');
    expect(logs.filter((l) => l.msg === 'bundles.rollback_refused').map((l) => l.fields.reason)).toEqual(['not_listed', 'changed']);
    expect(logs.some((l) => l.msg === 'bundles.rolled_back')).toBe(false);
  });

  it('fetches a fresh server list on every attempt (no cached list)', async () => {
    const { u, server } = await installed();
    let lists = 0;
    const real = server.listSubapps.bind(server);
    server.listSubapps = async () => {
      lists++;
      return real();
    };
    const kept = server.records.find((r) => r.version === '1.1.0')!;
    server.records = server.records.filter((r) => r !== kept);
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: false, reason: 'not_listed' });
    server.records.push(kept); // listed again a moment later
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: true, from: '1.2.0', to: '1.1.0' });
    expect(lists).toBe(2);
  });

  it('refuses a target on the never-offered-again list, and one whose stored manifest no longer validates', async () => {
    const { kv, make } = await installed();
    const state = (await kv.get<Record<string, { bad: string[] }>>('meta', 'subapps:state'))!;
    state.hello!.bad.push('1.1.0');
    await kv.commit([{ table: 'meta', key: 'subapps:state', value: state }]);
    expect(await make().manualRollback('hello')).toEqual({ rolledBack: false, reason: 'never_again' });
    state.hello!.bad = [];
    await kv.commit([{ table: 'meta', key: 'subapps:state', value: state }]);
    const stored = (await kv.get<{ manifest: Record<string, unknown> }>('meta', 'subapps:bundle:hello@1.1.0'))!;
    await kv.commit([{ table: 'meta', key: 'subapps:bundle:hello@1.1.0', value: { ...stored, manifest: { ...stored.manifest, version: '9.9.9' } } }]);
    expect(await make().manualRollback('hello')).toEqual({ rolledBack: false, reason: 'damaged' });
    await kv.commit([{ table: 'meta', key: 'subapps:bundle:hello@1.1.0', value: { ...stored, manifest: { ...stored.manifest, car: {} } } }]);
    expect(await make().manualRollback('hello')).toEqual({ rolledBack: false, reason: 'damaged' });
    expect((await make().current('hello'))?.manifest.version).toBe('1.2.0');
    expect(rollbackRefusal('damaged', '1.1.0')).toBe("Can't roll back: the kept copy of 1.1.0 is damaged.");
    expect(rollbackRefusal('never_again', '1.1.0')).toBe("Can't roll back: 1.1.0 is on the never-offered list.");
  });

  it('refuses a version already marked never-offered-again by a crash rollback', async () => {
    const { u, tick } = await installed();
    await u.onCrashed('hello');
    tick(1000);
    await u.onCrashed('hello'); // 1.2.0 → 1.1.0 automatically, no previous kept
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: false, reason: 'no_target' });
  });
});

describe('manual rollback to the built-in copy (D03 A-1, Nick 2026-12-03; T-74 amended)', () => {
  async function firstPublished() {
    const ctx = setup({ hello: '1.0.0' });
    ctx.server.publish('hello', '1.1.0');
    const u = ctx.make();
    await u.check();
    return { ...ctx, u };
  }

  it('rolls the only published version back to the built-in copy offline, with no server list, logged as manual', async () => {
    logs.length = 0;
    const { u, server, make } = await firstPublished();
    let lists = 0;
    server.listSubapps = async () => {
      lists++;
      throw new Error('offline');
    };
    expect(await u.rollbackTarget('hello')).toBeNull(); // no published previous kept
    expect(await u.builtinRollbackTarget('hello')).toBe('1.0.0');
    expect(await u.manualRollbackToBuiltin('hello')).toEqual({ rolledBack: true, from: '1.1.0', to: '1.0.0', builtin: true });
    expect(lists).toBe(0); // covered by the APK signature: no server check
    expect(await u.current('hello')).toBeNull(); // the built-in copy runs
    expect(await make().installed()).toEqual([]); // survives a restart
    expect(logs).toContainEqual({ level: 'error', msg: 'bundles.rolled_back', fields: { appId: 'hello', from: '1.1.0', to: 'builtin', reason: 'manual' } });
    expect((await u.summary())[0]).toMatchObject({ server: null, previous: null, bad: ['1.1.0'] });
    expect(await u.builtinRollbackTarget('hello')).toBeNull(); // nothing further back
  });

  it('never offers the rolled-back version again; a newer one still installs', async () => {
    const { u, server } = await firstPublished();
    await u.manualRollbackToBuiltin('hello');
    expect(await u.check()).toEqual([]); // Q-2 (a)
    server.publish('hello', '1.2.0');
    expect((await u.check()).map((r) => r.version)).toEqual(['1.2.0']);
  });

  it('is not offered while a published previous version is kept, with no built-in copy, or when the built-in copy is what runs', async () => {
    const kept = setup({ hello: '1.0.0' });
    kept.server.publish('hello', '1.1.0');
    const u1 = kept.make();
    await u1.check();
    kept.server.publish('hello', '1.2.0');
    await u1.check();
    expect(await u1.builtinRollbackTarget('hello')).toBeNull(); // the published 1.1.0 is the target instead
    expect(await u1.manualRollbackToBuiltin('hello')).toEqual({ rolledBack: false, reason: 'no_target' });
    expect((await u1.current('hello'))?.manifest.version).toBe('1.2.0');

    const none = setup({});
    none.server.publish('hello', '1.1.0');
    const u2 = none.make();
    await u2.check();
    expect(await u2.builtinRollbackTarget('hello')).toBeNull();
    expect(await u2.manualRollbackToBuiltin('hello')).toEqual({ rolledBack: false, reason: 'no_target' });

    const onlyBuiltin = setup({ hello: '1.0.0' });
    expect(await onlyBuiltin.make().builtinRollbackTarget('hello')).toBeNull();
    expect(await onlyBuiltin.make().manualRollbackToBuiltin('hello')).toEqual({ rolledBack: false, reason: 'no_target' });
  });

  it('is offered after a crash rollback leaves a published version with nothing kept before it', async () => {
    const ctx = setup({ hello: '1.0.0' });
    ctx.server.publish('hello', '1.1.0');
    const u = ctx.make();
    await u.check();
    ctx.server.publish('hello', '1.2.0');
    await u.check();
    await u.onCrashed('hello');
    ctx.tick(1000);
    await u.onCrashed('hello'); // 1.2.0 → 1.1.0, nothing kept before it
    expect(await u.manualRollback('hello')).toEqual({ rolledBack: false, reason: 'no_target' });
    expect(await u.builtinRollbackTarget('hello')).toBe('1.0.0');
    expect(await u.manualRollbackToBuiltin('hello')).toEqual({ rolledBack: true, from: '1.1.0', to: '1.0.0', builtin: true });
    expect((await u.summary())[0]!.bad).toEqual(['1.2.0', '1.1.0']);
  });
});
