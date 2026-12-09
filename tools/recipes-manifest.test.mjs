import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sdkSatisfies, validateManifest } from '../packages/contracts/src/manifest.ts';
import { METHODS } from '../packages/contracts/src/methods.ts';

// Recipe Book R1 (SA-2026-016 S3): the manifest is valid, targets API 1.8, and the source calls only
// bridge methods the contract defines, with no network or markup sinks (CSP connect-src 'none').
const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(`${root}${p}`, 'utf8');
const manifest = JSON.parse(read('subapps/recipes/app.json'));
const ALLOWED = ['launcher.open', 'recipes.importUrl', 'nav.open'];

describe('recipes manifest', () => {
  it('passes the validator and matches package.json', () => {
    const v = validateManifest(manifest);
    expect(v.ok ? 'ok' : v.errors.join('; ')).toBe('ok');
    expect(JSON.parse(read('subapps/recipes/package.json')).version).toBe(manifest.version);
  });

  it('takes SDK >=1.8 <2.0 (the API that adds recipes.importUrl and the durable bus)', () => {
    expect(manifest.sdk).toBe('>=1.8 <2.0');
    expect(sdkSatisfies('1.8.0', manifest.sdk)).toBe(true);
    expect(sdkSatisfies('1.7.0', manifest.sdk)).toBe(false);
    expect(sdkSatisfies('2.0.0', manifest.sdk)).toBe(false);
  });

  it('declares scopes, collections, topics and the share intent', () => {
    expect(manifest.scopes.required).toEqual(expect.arrayContaining(['data.own', 'nav.open']));
    expect(manifest.scopes.optional).toEqual(expect.arrayContaining(['recipes.import', 'apps.launch', 'core.dietary_profile.read', 'core.dietary_profile.write']));
    expect(manifest.collections.every((c) => c.startsWith('recipes_'))).toBe(true);
    expect(manifest.events.emits).toEqual(['recipes.menu.send', 'recipes.groceries.send']);
    expect(manifest.intents).toEqual([{ action: 'share.receive', types: ['text/plain'] }]);
  });

  it('calls only defined methods and has no network or markup sinks', () => {
    const dir = `${root}subapps/recipes/src`;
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
    expect(src).not.toMatch(/\bfetch\(|XMLHttpRequest|innerHTML|outerHTML|insertAdjacentHTML|\balert\(|\bconfirm\(/);
  });
});
