import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXTERNAL_APPS, parseLaunchTarget } from './external.ts';

describe('launcher.open targets (SA-2026-004 §4.3, T-44)', () => {
  it('accepts allowlisted apps by id or package name', () => {
    expect(parseLaunchTarget('netflix')).toMatchObject({ kind: 'package', package: 'com.netflix.mediaclient' });
    expect(parseLaunchTarget('com.netflix.mediaclient')).toMatchObject({ kind: 'package', app: { name: 'Netflix' } });
  });

  it('accepts https, tel, sms, mailto and geo URLs', () => {
    for (const u of ['https://www.netflix.com/title/80057281', 'tel:+15085550100', 'sms:+15085550100', 'mailto:ava@example.test', 'geo:42.14,-71.52?q=Milford']) {
      expect(parseLaunchTarget(u), u).toMatchObject({ kind: 'url' });
    }
  });

  it('refuses anything that could reach an arbitrary intent or page', () => {
    for (const bad of [
      'com.evil.app',
      'intent://scan/#Intent;scheme=zxing;package=com.google.zxing.client.android;end',
      'javascript:alert(1)',
      'file:///sdcard/secret.txt',
      'content://contacts/people',
      'http://plain.example.test',
      'https://user:pass@example.test/',
      'market://details?id=com.evil',
      'netflix x',
      'https://exa mple.test',
      '',
    ]) {
      expect(parseLaunchTarget(bad), bad).toBeNull();
    }
  });

  it('every allowlisted package is declared in AndroidManifest <queries> (package visibility)', () => {
    const manifest = readFileSync(new URL('../../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
    for (const a of EXTERNAL_APPS) expect(manifest, a.package).toContain(`<package android:name="${a.package}" />`);
  });
});
