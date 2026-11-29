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

// Contacts 0.4.0 builds its call / text / WhatsApp / LinkedIn / email links for launcher.open: every
// one must pass the shell's own target rules (T-44), including a hostile value from a vault note.
import { launchUrl } from '../../../../subapps/contacts/src/model.ts';
describe('Contacts launch links pass launcher.open rules', () => {
  const gmail = { id: 'i1', label: 'Baypath', kind: 'email', address: 'nick@baypath.example', opener: 'gmail_app' } as const;
  const outlook = { id: 'i2', label: 'Milford', kind: 'email', address: 'nick@milford.example', opener: 'outlook_app' } as const;
  it('accepts each channel and opener', () => {
    const urls = [
      launchUrl({ channel: 'call', label: 'Call', value: '+15550100101' }),
      launchUrl({ channel: 'text', label: 'Text', value: '+15550100101' }),
      launchUrl({ channel: 'whatsapp', label: 'WhatsApp', value: '+15550100101' }),
      launchUrl({ channel: 'linkedin', label: 'LinkedIn', value: 'https://www.linkedin.com/in/ava-torres' }),
      launchUrl({ channel: 'email', label: 'Email', value: 'ava@northwind.example' }, gmail),
      launchUrl({ channel: 'email', label: 'Email', value: 'ava@northwind.example' }, outlook),
      launchUrl({ channel: 'email', label: 'Email', value: 'ava@northwind.example' }, null),
    ];
    expect(urls.map((u) => parseLaunchTarget(u)?.kind)).toEqual(Array(7).fill('url'));
    expect(urls[4]).toBe('mailto:ava@northwind.example');
    expect(urls[5]).toBe('ms-outlook://compose?to=ava%40northwind.example');
  });
  it('an address with URL syntax cannot add parameters or change the target', () => {
    for (const acct of [gmail, outlook]) {
      const u = launchUrl({ channel: 'email', label: 'Email', value: 'x@y.example&subject=hi#"<script>' }, acct);
      expect(u).not.toMatch(/&subject=|<|"|#/);
      expect(parseLaunchTarget(u)?.kind).toBe('url');
    }
  });
  it('accepts ms-outlook only for a compose (T-44)', () => {
    expect(parseLaunchTarget('ms-outlook://compose?to=a%40b.example')).toMatchObject({ kind: 'url', scheme: 'ms-outlook' });
    expect(parseLaunchTarget('ms-outlook://emails')).toBeNull();
    expect(parseLaunchTarget('ms-outlook:compose')).toBeNull();
    expect(parseLaunchTarget('ms-excel://x')).toBeNull();
  });
});
