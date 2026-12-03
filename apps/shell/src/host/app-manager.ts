/**
 * App manager rows (SA-2026-005 M5-20). Pure: joins what runs (bundles), the APK copies, the
 * updater's state and the lifecycle status into one row per installed app, so the screen, the log
 * export (health.json) and the tests read the same values.
 */
import { compareVersions, sdkSatisfies, type Manifest } from '@superapp/contracts';
import type { AppState, AppStatus } from './lifecycle.ts';
import type { UpdaterSummary } from './updates.ts';

export interface AppManagerRow {
  appId: string;
  name: string;
  state: AppState;
  /** Owner turned it off in the App manager (safe mode aside). */
  disabled: boolean;
  version: string;
  source: 'built-in' | 'published' | 'dev';
  builtinVersion: string | null;
  /** Kept previous published version (one-tap rollback), or null. */
  rollbackTo: string | null;
  /**
   * Built-in version to roll back to by hand (D03 A-1): only when a published version runs, no
   * published previous version is kept and the built-in copy differs from it. Works offline.
   */
  builtinRollbackTo: string | null;
  /** Byte length of the running entry HTML, when known. */
  bytes: number | null;
  sdk: string;
  /** Whether this shell's bridge API meets the app's `sdk` range. */
  sdkOk: boolean;
  lastError: string | null;
  /** Versions never offered again (ADR-009 #5, Q-2 (a)). */
  neverAgain: string[];
}

export interface AppManagerInput {
  /** What runs now, per app. */
  running: readonly { manifest: Manifest; source: 'builtin' | 'server' | 'dev' }[];
  builtinVersion: (appId: string) => string | null;
  summary: readonly UpdaterSummary[];
  statuses: readonly AppStatus[];
  disabled: (appId: string) => boolean;
  /** Byte sizes of builtin entry files, when measured. */
  builtinBytes?: (appId: string) => number | null;
  /** The shell's bridge API version, e.g. `1.5`. */
  apiVersion: string;
}

export function appManagerRows(input: AppManagerInput): AppManagerRow[] {
  const byApp = new Map(input.summary.map((s) => [s.appId, s]));
  const status = new Map(input.statuses.map((s) => [s.appId, s]));
  const api = /^\d+\.\d+$/.test(input.apiVersion) ? `${input.apiVersion}.0` : input.apiVersion;
  return input.running
    .map(({ manifest: m, source }) => {
      const u = byApp.get(m.id);
      const st = status.get(m.id);
      const published = source === 'server';
      const builtin = input.builtinVersion(m.id);
      const active = published && u?.server === m.version;
      return {
        appId: m.id,
        name: m.name,
        state: st?.state ?? 'installed',
        disabled: input.disabled(m.id),
        version: m.version,
        source: published ? 'published' : source === 'dev' ? 'dev' : 'built-in',
        builtinVersion: builtin,
        rollbackTo: active ? u.previous : null,
        builtinRollbackTo: active && !u.previous && builtin && compareVersions(builtin, m.version) < 0 ? builtin : null,
        bytes: published ? (u?.server === m.version ? u.bytes : null) : (input.builtinBytes?.(m.id) ?? null),
        sdk: m.sdk,
        sdkOk: sdkSatisfies(api, m.sdk),
        lastError: st?.lastError ?? null,
        neverAgain: [...(u?.bad ?? [])],
      } satisfies AppManagerRow;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** "412 KB" style, for the screen. */
export function formatBytes(n: number | null): string {
  if (n === null) return '–';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
