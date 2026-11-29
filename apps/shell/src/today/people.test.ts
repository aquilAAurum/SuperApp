import { describe, expect, it } from 'vitest';
import { handOffs, kindFor, personIdOf, preferredChannelOf } from './people.ts';
import { parseLaunchTarget } from '../launcher/external.ts';

const ava = {
  id: 'abcdefghij12345',
  displayName: 'Ava Torres',
  phones: [
    { e164: '+15550102030', type: 'phone', primary: true },
    { e164: '+15550109999', type: 'gvoice' },
    { e164: '+447700900123', type: 'whatsapp' },
  ],
  emails: [{ address: 'ava@work.example' }, { address: 'ava@home.example', primary: true }],
};

describe('contact hand-offs (ADR-012 #4)', () => {
  it('reads the free-text preference', () => {
    expect(preferredChannelOf('WhatsApp')).toBe('whatsapp');
    expect(preferredChannelOf('text me')).toBe('sms');
    expect(preferredChannelOf('Google Voice')).toBe('sms');
    expect(preferredChannelOf('E-mail (work)')).toBe('email');
    expect(preferredChannelOf('phone call')).toBe('call');
    expect(preferredChannelOf('Signal')).toBe('signal');
    expect(preferredChannelOf('carrier pigeon')).toBeNull();
    expect(preferredChannelOf('')).toBeNull();
  });

  it('lists every channel the contact has, the preferred one first', () => {
    const h = handOffs({ ...ava, preferredChannel: 'WhatsApp' });
    expect(h.map((x) => x.channel)).toEqual(['whatsapp', 'sms', 'call', 'email']);
    expect(h[0]).toMatchObject({ label: 'WhatsApp', url: 'https://wa.me/447700900123', preferred: true });
    expect(h.find((x) => x.channel === 'sms')!.url).toBe('sms:+15550102030');
    expect(h.find((x) => x.channel === 'email')!.url).toBe('mailto:ava@home.example');
  });

  it('texts the Google Voice number when that is the preference', () => {
    expect(handOffs({ ...ava, preferredChannel: 'Google Voice' })[0]).toMatchObject({ channel: 'sms', url: 'sms:+15550109999', preferred: true });
  });

  it('offers Signal only when preferred, and nothing without valid addresses', () => {
    expect(handOffs({ ...ava, preferredChannel: 'Signal' })[0]!.url).toBe('https://signal.me/#p/+15550102030');
    expect(handOffs(ava).some((x) => x.channel === 'signal')).toBe(false);
    expect(handOffs({ id: 'x', displayName: 'X', phones: [{ e164: 'call me', type: 'phone' }], emails: [{ address: 'not an email' }] })).toEqual([]);
  });

  it('every link passes the launcher allowlist (T-44)', () => {
    for (const h of handOffs({ ...ava, preferredChannel: 'Signal' })) expect(parseLaunchTarget(h.url)).not.toBeNull();
  });

  it('maps hand-offs to touch kinds and finds the contact id', () => {
    expect([kindFor('call'), kindFor('email'), kindFor('whatsapp')]).toEqual(['Call', 'Email', 'Message']);
    expect(personIdOf({ person: 'abcdefghij12345' })).toBe('abcdefghij12345');
    expect(personIdOf({ person: '', deep_link: 'superapp://contacts/person/abcdefghij12345' })).toBe('abcdefghij12345');
    expect(personIdOf({ deep_link: 'superapp://eatwell/log' })).toBeNull();
  });
});
