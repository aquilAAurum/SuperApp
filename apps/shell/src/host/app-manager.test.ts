import { describe, expect, it } from 'vitest';
import { appManagerRows, formatBytes } from './app-manager.ts';
import { manifest } from '../test-helpers.ts';

describe('App manager rows (SA-2026-005 M5-20)', () => {
  it('joins what runs, the builtin copy, the updater state and the lifecycle status', () => {
    const rows = appManagerRows({
      running: [
        { manifest: manifest({ id: 'hello', name: 'Hello', version: '1.2.0', sdk: '>=1.0 <2.0' }), source: 'server' },
        { manifest: manifest({ id: 'eatwell', name: 'EatWell', version: '0.6.1', sdk: '>=1.6 <2.0' }), source: 'builtin' },
      ],
      builtinVersion: (id) => ({ hello: '1.0.0', eatwell: '0.6.1' })[id] ?? null,
      summary: [{ appId: 'hello', server: '1.2.0', previous: '1.1.0', bad: ['1.1.5'], installedAt: '2026-12-01T00:00:00.000Z', sha256: 'a'.repeat(64), bytes: 2048 }],
      statuses: [
        { appId: 'hello', state: 'installed', lastError: null, handshakeMs: null },
        { appId: 'eatwell', state: 'crashed', lastError: 'No hello within 10 s.', handshakeMs: null },
      ],
      disabled: (id) => id === 'eatwell',
      builtinBytes: (id) => (id === 'eatwell' ? 400_000 : null),
      apiVersion: '1.5',
    });
    expect(rows).toEqual([
      { appId: 'eatwell', name: 'EatWell', state: 'crashed', disabled: true, version: '0.6.1', source: 'built-in', builtinVersion: '0.6.1', rollbackTo: null, bytes: 400_000, sdk: '>=1.6 <2.0', sdkOk: false, lastError: 'No hello within 10 s.', neverAgain: [] },
      { appId: 'hello', name: 'Hello', state: 'installed', disabled: false, version: '1.2.0', source: 'published', builtinVersion: '1.0.0', rollbackTo: '1.1.0', bytes: 2048, sdk: '>=1.0 <2.0', sdkOk: true, lastError: null, neverAgain: ['1.1.5'] },
    ]);
  });

  it('offers no rollback while a pending update has not replaced the running copy yet', () => {
    const [row] = appManagerRows({
      running: [{ manifest: manifest({ id: 'hello', version: '1.1.0' }), source: 'server' }],
      builtinVersion: () => '1.0.0',
      summary: [{ appId: 'hello', server: '1.2.0', previous: '1.1.0', bad: [], installedAt: null, sha256: null, bytes: 10 }],
      statuses: [],
      disabled: () => false,
      apiVersion: '1.5',
    });
    expect(row).toMatchObject({ version: '1.1.0', rollbackTo: null, bytes: null });
  });

  it('formats sizes', () => {
    expect([formatBytes(null), formatBytes(900), formatBytes(412 * 1024), formatBytes(3 * 1024 * 1024)]).toEqual(['–', '900 B', '412 KB', '3.0 MB']);
  });
});
