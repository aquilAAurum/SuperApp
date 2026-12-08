import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sdkSatisfies, validateManifest } from '../packages/contracts/src/manifest.ts';
import { METHODS } from '../packages/contracts/src/methods.ts';
import { SDK_VERSION } from '../packages/sdk/src/client.ts';

// The Aerie (SA-2026-014 R1 S4) reads aerie_* records only; it runs on API 1.5+ shells and uses
// launcher.open (long links need 1.7, older shells fall back to nav.share).
const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(`${root}${p}`, 'utf8');
const manifest = JSON.parse(read('subapps/aerie/app.json'));
const ALLOWED = ['launcher.open'];

describe('aerie manifest', () => {
  it('passes the validator and matches package.json', () => {
    const v = validateManifest(manifest);
    expect(v.ok ? 'ok' : v.errors.join('; ')).toBe('ok');
    expect(JSON.parse(read('subapps/aerie/package.json')).version).toBe(manifest.version);
  });

  it('takes SDK >=1.5 <2.0', () => {
    expect(manifest.sdk).toBe('>=1.5 <2.0');
    expect(sdkSatisfies('1.5.0', manifest.sdk)).toBe(true);
    expect(sdkSatisfies(SDK_VERSION, manifest.sdk)).toBe(true);
    expect(sdkSatisfies('2.0.0', manifest.sdk)).toBe(false);
  });

  it('declares its collections and deep links', () => {
    expect(manifest.collections).toEqual(['aerie_items', 'aerie_feeds', 'aerie_settings']);
    expect(manifest.deepLinks).toEqual(['/item/:id', '/section/:name']);
    expect(manifest.scopes.required).toEqual(['data.own']);
  });

  it('calls only methods it needs, each defined by the contract, and no network or markup sinks', () => {
    const dir = `${root}subapps/aerie/src`;
    const src = readdirSync(dir)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .map((f) => readFileSync(`${dir}/${f}`, 'utf8'))
      .join('\n');
    const called = [...src.matchAll(/sa\.call(?:<[^>]*>)?\('([a-z.]+)'/g)].map((m) => m[1]);
    expect(called).toContain('launcher.open');
    for (const m of called) {
      expect(METHODS[m], m).toBeDefined();
      expect(ALLOWED).toContain(m);
    }
    expect(src).not.toMatch(/\bfetch\(|XMLHttpRequest|innerHTML|\balert\(/);
  });
});
