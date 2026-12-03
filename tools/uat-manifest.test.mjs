import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sdkSatisfies, validateManifest } from '../packages/contracts/src/manifest.ts';
import { METHODS } from '../packages/contracts/src/methods.ts';
import { SDK_VERSION } from '../packages/sdk/src/client.ts';

// SA-2026-013 U-8: the Test checklist subapp must run on the P2-1 APK (bridge API 1.5), where Nick
// runs the P2-1 checks. Checked against the current validator and against the API 1.5 rules
// frozen here from packages/contracts at 556c9b7 (the last 1.5 contract), since the repository's
// validator now follows 1.6.
const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(`${root}${p}`, 'utf8');
const manifest = JSON.parse(read('subapps/uat/app.json'));

/** API 1.5 `deepLinks` rule (556c9b7 manifest.ts): paths only, no query names. */
const DEEP_LINK_15 = /^\/[A-Za-z0-9/:_-]*$/;
/** Methods the subapp may call: all implemented by API 1.5 shells (since M2–M4). */
const USED = ['app.ready', 'app.setTitle', 'app.handleBack', 'sys.capabilities', 'sys.log', 'data.list', 'data.create', 'data.update', 'data.subscribe', 'device.info', 'nav.share', 'files.upload'];
/** API 1.6-only surface (SA-2026-005 S1). */
const ONLY_16 = [/\bnav\.open\(/, /\bonNavigate\(/, /\bopenedBy\b/, /'nav\.open'/];

describe('uat manifest on bridge API 1.5', () => {
  it('passes the current validator and matches package.json', () => {
    const v = validateManifest(manifest);
    expect(v.ok ? 'ok' : v.errors.join('; ')).toBe('ok');
    expect(JSON.parse(read('subapps/uat/package.json')).version).toBe(manifest.version);
    // The report names the app version (model.ts APP_VERSION); it must follow the manifest.
    expect(read('subapps/uat/src/model.ts')).toContain(`export const APP_VERSION = '${manifest.version}';`);
  });

  it('meets the API 1.5 rules: no query names in deepLinks, sdk range takes 1.5 shells and the bundled SDK', () => {
    expect(manifest.deepLinks.every((d) => DEEP_LINK_15.test(d))).toBe(true);
    expect(manifest.sdk).toBe('>=1.5 <2.0');
    expect(sdkSatisfies('1.5.0', manifest.sdk)).toBe(true); // App manager's check against a 1.5 shell
    expect(sdkSatisfies(SDK_VERSION, manifest.sdk)).toBe(true); // a 1.5 shell's handshake checks the bundled SDK
    expect(sdkSatisfies('2.0.0', manifest.sdk)).toBe(false);
    expect([...manifest.scopes.required, ...manifest.scopes.optional].sort()).toEqual(['data.own', 'device.info', 'files.write', 'nav.open']);
    expect(manifest.collections).toEqual(['uat_runs', 'uat_results']);
  });

  it('calls only methods a 1.5 shell implements, and none of the 1.6 additions', () => {
    for (const m of USED) {
      expect(METHODS[m], m).toBeDefined();
      expect(['M2', 'M3', 'M4']).toContain(METHODS[m].since);
    }
    const dir = `${root}subapps/uat/src`;
    const src = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => readFileSync(`${dir}/${f}`, 'utf8')).join('\n');
    for (const re of ONLY_16) expect(src).not.toMatch(re);
    const called = [...src.matchAll(/sa\.call(?:<[^>]*>)?\('([a-z.]+)'/g)].map((m) => m[1]);
    for (const m of called) expect(USED).toContain(m);
  });
});
