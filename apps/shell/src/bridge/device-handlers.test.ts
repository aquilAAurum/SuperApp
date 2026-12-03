import { describe, expect, it } from 'vitest';
import type { HealthBucket, HealthReadMetric, HealthWriteRecord } from '@superapp/contracts';
import { deviceHandlers, type DevicePort } from './device-handlers.ts';
import { ShellError } from './types.ts';
import { DevicePermissionError } from '../device/sensors.ts';
import { manifest, quietLogger } from '../test-helpers.ts';

function fakePort(granted: string[] = [], available = true) {
  const calls: { aggregate: unknown[]; insert: HealthWriteRecord[][]; requested: string[][]; launched: string[] } = { aggregate: [], insert: [], requested: [], launched: [] };
  const installed = new Set(['com.netflix.mediaclient']);
  const port: DevicePort = {
    haptics: async () => undefined,
    info: async () => ({ name: "Nick's Pixel", model: 'Pixel 10 Pro XL', osVersion: '16', webViewVersion: '158', platform: 'android', formFactor: 'phone' }),
    battery: async () => ({ level: 0.82, charging: true }),
    network: async () => ({ connected: true, type: 'wifi' }),
    canLaunch: async (t) => t.kind === 'url' || installed.has(t.package),
    launch: async (t) => {
      calls.launched.push(t.kind === 'package' ? t.package : t.url);
      return true;
    },
    location: async () => ({ lat: 42.139871, lon: -71.516234, accuracy: 8, timestamp: Date.UTC(2026, 10, 29) }),
    contacts: async () => [
      { id: '1', name: 'Ava Torres', phones: ['+1 508 555 0100'], emails: ['ava@northwind.example'] },
      { id: '2', name: 'Ben Okafor', phones: [], emails: [] },
    ],
    health: {
      status: async () => (available ? { available, granted } : { available, reason: 'not_installed', granted: [] }),
      requestPermissions: async (perms) => {
        calls.requested.push(perms);
        granted.push(...perms);
        return granted;
      },
      aggregate: async (metrics: HealthReadMetric[], start, end, bucket) => {
        calls.aggregate.push({ metrics, start, end, bucket });
        const b: HealthBucket = { start, end, values: { steps: 8421, weight: 81.2, activeCalories: Number.NaN } };
        return [b];
      },
      insert: async (records) => {
        calls.insert.push(records);
        return records.length;
      },
      delete: async (_t, ids) => ids.length,
    },
  };
  return { port, calls };
}

const ctx = { appId: 'eatwell', manifest: manifest({ id: 'eatwell', scopes: { required: ['data.own'], optional: ['device.health.read', 'device.health.write'] } }) };
const T0 = '2026-11-28T00:00:00-05:00';
const T1 = '2026-11-29T00:00:00-05:00';

describe('device.health handlers', () => {
  it('maps Health Connect permissions to contract names', async () => {
    const { port } = fakePort(['READ_STEPS', 'WRITE_NUTRITION', 'READ_SOMETHING_ELSE']);
    const h = deviceHandlers(port, quietLogger().logger);
    expect(await h['device.health.status']!(ctx, {})).toEqual({ available: true, granted: { read: ['steps'], write: ['nutrition'] } });
  });

  it('status needs the scope declared', async () => {
    const h = deviceHandlers(fakePort().port, quietLogger().logger);
    await expect(Promise.resolve(h['device.health.status']!({ appId: 'hello', manifest: manifest() }, {}))).rejects.toMatchObject({ code: 'SCOPE_DENIED' });
  });

  it('requests exactly the permissions asked for', async () => {
    const { port, calls } = fakePort();
    const h = deviceHandlers(port, quietLogger().logger);
    const st = await h['device.health.request']!(ctx, { read: ['steps', 'weight'], write: ['nutrition'] });
    expect(calls.requested).toEqual([['READ_STEPS', 'READ_WEIGHT', 'WRITE_NUTRITION']]);
    expect(st).toMatchObject({ granted: { read: ['steps', 'weight'], write: ['nutrition'] } });
  });

  it('reads only granted metrics, reports the rest as missing, drops non-numbers', async () => {
    const { port, calls } = fakePort(['READ_STEPS']);
    const h = deviceHandlers(port, quietLogger().logger);
    const res = await h['device.health.read']!(ctx, { metrics: ['steps', 'weight'], start: T0, end: T1 });
    expect(calls.aggregate).toEqual([{ metrics: ['steps'], start: T0, end: T1, bucket: 'day' }]);
    expect(res).toEqual({ buckets: [{ start: T0, end: T1, values: { steps: 8421 } }], missing: ['weight'] });
  });

  it('never logs health values', async () => {
    const { logger, lines } = quietLogger();
    const h = deviceHandlers(fakePort(['READ_STEPS', 'READ_WEIGHT']).port, logger);
    await h['device.health.read']!(ctx, { metrics: ['steps', 'weight'], start: T0, end: T1 });
    expect(JSON.stringify(lines)).not.toMatch(/8421|81\.2/);
    expect(lines.some((l) => l.msg === 'health.read' && l.appId === 'eatwell')).toBe(true);
  });

  it('rejects inverted or oversized ranges', async () => {
    const h = deviceHandlers(fakePort(['READ_STEPS']).port, quietLogger().logger);
    await expect(Promise.resolve(h['device.health.read']!(ctx, { metrics: ['steps'], start: T1, end: T0 }))).rejects.toBeInstanceOf(ShellError);
    await expect(Promise.resolve(h['device.health.read']!(ctx, { metrics: ['steps'], start: '2024-01-01T00:00:00Z', end: T1 }))).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
  });

  it('answers UNAVAILABLE when Health Connect is missing', async () => {
    const h = deviceHandlers(fakePort([], false).port, quietLogger().logger);
    await expect(Promise.resolve(h['device.health.read']!(ctx, { metrics: ['steps'], start: T0, end: T1 }))).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('writes only granted types and reports the others', async () => {
    const { port, calls } = fakePort(['WRITE_NUTRITION']);
    const h = deviceHandlers(port, quietLogger().logger);
    const meal: HealthWriteRecord = { type: 'nutrition', clientId: 'e1', start: T0, end: T0, energyKcal: 420 };
    const res = await h['device.health.write']!(ctx, { records: [meal, { type: 'weight', clientId: 'w1', time: T0, kg: 80 }] });
    expect(res).toEqual({ written: 1, missing: ['weight'] });
    expect(calls.insert).toEqual([[meal]]);
    expect(await h['device.health.delete']!(ctx, { type: 'weight', clientIds: ['w1'] })).toEqual({ deleted: 0 });
    expect(await h['device.health.delete']!(ctx, { type: 'nutrition', clientIds: ['e1'] })).toEqual({ deleted: 1 });
  });
});

describe('device info, battery, network and launcher.open (SA-2026-004 S1)', () => {
  const app = { appId: 'media', manifest: manifest({ id: 'media', scopes: { required: ['apps.launch', 'device.info'], optional: [] } }) };

  it('reports device info without the device name, plus battery and network', async () => {
    const { port } = fakePort();
    const h = deviceHandlers(port, quietLogger().logger);
    const info = await h['device.info']!(app, {});
    expect(info).toEqual({ platform: 'android', model: 'Pixel 10 Pro XL', osVersion: '16', webViewVersion: '158', formFactor: 'phone' });
    expect(JSON.stringify(info)).not.toContain('Nick');
    expect(await h['device.battery']!(app, {})).toEqual({ level: 0.82, charging: true });
    expect(await h['device.network']!(app, {})).toEqual({ connected: true, type: 'wifi' });
  });

  // THREAT_MODEL T-76 (P2-2 threat review TR-5): the row names this guard; it did not exist.
  it('device.network never returns the VPN flag or any other interface detail', async () => {
    const { port } = fakePort();
    const leaky = { ...port, network: async () => ({ connected: true, type: 'wifi', vpn: true, up: true, iface: 'tun0' }) as unknown as { connected: boolean; type: string } };
    const h = deviceHandlers(leaky, quietLogger().logger);
    expect(await h['device.network']!(app, {})).toEqual({ connected: true, type: 'wifi' });
  });

  it('launches Netflix by id and logs the app id, never the URL', async () => {
    const { port, calls } = fakePort();
    const { logger, lines } = quietLogger();
    const h = deviceHandlers(port, logger);
    expect(await h['launcher.open']!(app, { target: 'netflix' })).toEqual({ launched: true });
    expect(calls.launched).toEqual(['com.netflix.mediaclient']);
    await h['launcher.open']!(app, { target: 'https://www.netflix.com/title/80057281?secret=1' });
    const logged = JSON.stringify(lines);
    expect(logged).toContain('"target":"netflix"');
    expect(logged).not.toContain('80057281');
  });

  it('refuses unsafe targets, missing apps and other devices', async () => {
    const { port, calls } = fakePort();
    const h = deviceHandlers(port, quietLogger().logger);
    await expect(h['launcher.open']!(app, { target: 'intent://x#Intent;end' })).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    await expect(h['launcher.open']!(app, { target: 'spotify' })).rejects.toMatchObject({ code: 'UNAVAILABLE', message: 'Spotify is not installed on this device.' });
    await expect(h['launcher.open']!(app, { target: 'netflix', device: 'tv000000000001' })).rejects.toBeInstanceOf(ShellError);
    expect(calls.launched).toEqual([]);
  });
});

describe('device.location and device.contacts.list (SA-2026-004 S2)', () => {
  const app = { appId: 'weather', manifest: manifest({ id: 'weather', scopes: { required: [], optional: ['device.location', 'device.contacts.read'] } }) };

  it('returns a coarse fix unless high accuracy is asked for, and never logs coordinates', async () => {
    const { port } = fakePort();
    const { logger, lines } = quietLogger();
    const h = deviceHandlers(port, logger);
    expect(await h['device.location']!(app, {})).toMatchObject({ lat: 42.14, lon: -71.52, accuracy: 1000, precision: 'coarse' });
    expect(await h['device.location']!(app, { highAccuracy: true })).toMatchObject({ lat: 42.139871, precision: 'fine' });
    expect(JSON.stringify(lines)).not.toMatch(/42\.1|71\.5/);
  });

  it('explains how to turn the Android permission back on when it is off', async () => {
    const { port } = fakePort();
    port.location = async () => {
      throw new DevicePermissionError('location');
    };
    port.contacts = async () => {
      throw new DevicePermissionError('contacts');
    };
    const h = deviceHandlers(port, quietLogger().logger);
    await expect(h['device.location']!(app, {})).rejects.toMatchObject({ code: 'UNAVAILABLE', message: expect.stringContaining('Android Settings') });
    await expect(h['device.contacts.list']!(app, {})).rejects.toMatchObject({ code: 'UNAVAILABLE', message: expect.stringContaining('Contacts') });
  });

  it('searches contacts and logs counts only', async () => {
    const { port } = fakePort();
    const { logger, lines } = quietLogger();
    const h = deviceHandlers(port, logger);
    expect(await h['device.contacts.list']!(app, { query: 'ava' })).toEqual({ contacts: [{ id: '1', name: 'Ava Torres', phones: ['+1 508 555 0100'], emails: ['ava@northwind.example'] }], total: 1, truncated: false });
    const logged = JSON.stringify(lines);
    expect(logged).toContain('"returned":1');
    expect(logged).not.toContain('Ava');
    expect(logged).not.toContain('555');
  });

  it('a device without an address book says so', async () => {
    const { port } = fakePort();
    port.contacts = async () => null;
    await expect(deviceHandlers(port, quietLogger().logger)['device.contacts.list']!(app, {})).rejects.toMatchObject({ code: 'UNAVAILABLE' });
  });
});
