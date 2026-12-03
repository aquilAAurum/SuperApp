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
      { appId: 'eatwell', name: 'EatWell', state: 'crashed', disabled: true, version: '0.6.1', source: 'built-in', builtinVersion: '0.6.1', rollbackTo: null, builtinRollbackTo: null, bytes: 400_000, sdk: '>=1.6 <2.0', sdkOk: false, lastError: 'No hello within 10 s.', neverAgain: [] },
      { appId: 'hello', name: 'Hello', state: 'installed', disabled: false, version: '1.2.0', source: 'published', builtinVersion: '1.0.0', rollbackTo: '1.1.0', builtinRollbackTo: null, bytes: 2048, sdk: '>=1.0 <2.0', sdkOk: true, lastError: null, neverAgain: ['1.1.5'] },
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
    expect(row).toMatchObject({ version: '1.1.0', rollbackTo: null, builtinRollbackTo: null, bytes: null });
  });

  it('offers the built-in copy only when a published version runs with nothing kept before it and the built-in copy differs (D03 A-1)', () => {
    const rows = (previous: string | null, builtin: string | null, running = '1.1.0', source: 'server' | 'builtin' = 'server') =>
      appManagerRows({
        running: [{ manifest: manifest({ id: 'hello', version: running }), source }],
        builtinVersion: () => builtin,
        summary: [{ appId: 'hello', server: '1.1.0', previous, bad: [], installedAt: null, sha256: null, bytes: 10 }],
        statuses: [],
        disabled: () => false,
        apiVersion: '1.6',
      })[0]!;
    expect(rows(null, '1.0.0')).toMatchObject({ rollbackTo: null, builtinRollbackTo: '1.0.0' });
    expect(rows('1.0.5', '1.0.0')).toMatchObject({ rollbackTo: '1.0.5', builtinRollbackTo: null }); // a kept published version wins
    expect(rows(null, null)).toMatchObject({ builtinRollbackTo: null }); // no built-in copy
    expect(rows(null, '1.1.0', '1.1.0', 'builtin')).toMatchObject({ source: 'built-in', builtinRollbackTo: null }); // the built-in copy is what runs
    expect(rows(null, '1.0.0', '1.0.0', 'builtin')).toMatchObject({ builtinRollbackTo: null }); // a pending update has not replaced it yet
  });

  it('formats sizes', () => {
    expect([formatBytes(null), formatBytes(900), formatBytes(412 * 1024), formatBytes(3 * 1024 * 1024)]).toEqual(['–', '900 B', '412 KB', '3.0 MB']);
  });
});
