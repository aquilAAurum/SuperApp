import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EXTERNAL_APPS, navigateTargets, parseLaunchTarget } from './external.ts';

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

// I-3 (API 1.7, T-44, T-81): only https: may be longer than 128 characters, up to 2048.
describe('launcher.open target length caps (I-3)', () => {
  it('accepts an https: URL of 2048 characters and refuses 2049', () => {
    expect(parseLaunchTarget('https://news.example.test/a/'.padEnd(2048, 'x'))).toMatchObject({ kind: 'url', scheme: 'https' });
    expect(parseLaunchTarget('https://news.example.test/a/'.padEnd(2049, 'x'))).toBeNull();
  });
  it('accepts an https: URL of 129 characters', () => {
    expect(parseLaunchTarget('https://news.example.test/a/'.padEnd(129, 'x'))).toMatchObject({ kind: 'url' });
  });
  it('keeps every other scheme at 128 characters', () => {
    for (const prefix of ['tel:', 'sms:', 'mailto:', 'geo:']) {
      expect(parseLaunchTarget(prefix.padEnd(128, '1')), prefix).toMatchObject({ kind: 'url' });
      expect(parseLaunchTarget(prefix.padEnd(129, '1')), prefix).toBeNull();
    }
  });
  it('still refuses disallowed schemes however long or short', () => {
    for (const prefix of ['javascript:', 'intent://', 'http://news.example.test/']) {
      expect(parseLaunchTarget(prefix.padEnd(100, 'x')), prefix).toBeNull();
      expect(parseLaunchTarget(prefix.padEnd(1000, 'x')), prefix).toBeNull();
    }
  });
});

// ADR-020 #10, T-90 (P24-L6): Navigate allowlist and adversarial locations.
describe('Navigate targets (P24-L6, T-90)', () => {
  it('accepts the dotted google.navigation scheme, capped at 128', () => {
    expect(parseLaunchTarget('google.navigation:q=12%20Main%20St')).toMatchObject({ kind: 'url', scheme: 'google.navigation' });
    expect(parseLaunchTarget('google.navigation:q='.padEnd(128, 'a'))).toMatchObject({ kind: 'url' });
    expect(parseLaunchTarget('google.navigation:q='.padEnd(129, 'a'))).toBeNull();
  });
  it('still refuses other dotted or unknown schemes', () => {
    for (const bad of ['google.maps:q=x', 'evil.navigation:q=x', 'intent:#Intent;end', 'javascript:alert(1)', 'file:///x', 'http://x.test', 'a.b.c:x']) expect(parseLaunchTarget(bad), bad).toBeNull();
  });
  it('builds primary and geo fallback for a normal place', () => {
    expect(navigateTargets('12 Main St, Milford MA')).toEqual({
      primary: 'google.navigation:q=12%20Main%20St%2C%20Milford%20MA',
      fallback: 'geo:0,0?q=12%20Main%20St%2C%20Milford%20MA',
    });
  });
  it('cuts a 500-character place at a whole word within 128 characters', () => {
    const place = Array.from({ length: 100 }, (_, i) => `Word${i}`).join(' ');
    const t = navigateTargets(place)!;
    expect(t.primary.length).toBeLessThanOrEqual(128);
    expect(t.fallback.length).toBeLessThanOrEqual(128);
    expect(parseLaunchTarget(t.primary)).not.toBeNull();
    expect(parseLaunchTarget(t.fallback)).not.toBeNull();
    const q = decodeURIComponent(t.primary.slice('google.navigation:q='.length));
    expect(place.startsWith(q)).toBe(true);
    expect(place[q.length]).toBe(' ');
  });
  it('cuts a single 500-character word by characters', () => {
    const t = navigateTargets('x'.repeat(500))!;
    expect(t.primary.length).toBe(128);
    expect(parseLaunchTarget(t.primary)).not.toBeNull();
  });
  it('cannot smuggle a scheme, parameter, fragment, quote or control character', () => {
    for (const evil of ['intent://scan/#Intent;scheme=zxing;end', 'javascript:alert(1)', 'x&q=evil#frag?z=1', 'a\r\nLocation: b', 'a\u0000b\u007fc', '<script>alert(1)</script>', 'say "hi"']) {
      const t = navigateTargets(evil)!;
      expect(t, evil).not.toBeNull();
      for (const u of [t.primary, t.fallback]) {
        expect(parseLaunchTarget(u), u).not.toBeNull();
        const query = u.slice(u.indexOf('q=') + 2);
        expect(query, u).toMatch(/^[A-Za-z0-9\-_.!~*'()%]+$/);
        expect(u.split('?').length - 1).toBeLessThanOrEqual(1);
      }
      expect(t.primary.startsWith('google.navigation:q=')).toBe(true);
    }
    expect(decodeURIComponent(navigateTargets('<script>x')!.primary.slice(20))).toBe('script x');
  });
  it('returns null for empty or whitespace-only locations', () => {
    for (const e of ['', '   ', '\r\n\t', '\u0000<>"']) expect(navigateTargets(e), JSON.stringify(e)).toBeNull();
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
    expect(urls[5]).toBe('mailto:ava@northwind.example');
  });
  it('an address with URL syntax cannot add parameters or change the target', () => {
    for (const acct of [gmail, outlook]) {
      const u = launchUrl({ channel: 'email', label: 'Email', value: 'x@y.example&subject=hi#"<script>' }, acct);
      expect(u).not.toMatch(/&subject=|<|"|#/);
      expect(parseLaunchTarget(u)?.kind).toBe('url');
    }
  });
  it('refuses app-specific mail schemes (T-44)', () => {
    expect(parseLaunchTarget('ms-outlook://compose?to=a%40b.example')).toBeNull();
    expect(parseLaunchTarget('googlegmail:///co?to=a')).toBeNull();
  });
});
