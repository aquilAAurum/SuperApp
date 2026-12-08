import { describe, expect, it } from 'vitest';
import { chipName, handOffs, kindFor, personIdOf, preferredChannelOf } from './people.ts';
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

// P23-U2 (D03 §C.2.2): the chip name steps down only as far as the measured width requires.
describe('chipName', () => {
  const widthOf = (max: number) => (s: string) => [...s].length <= max;
  it('shows the full name when it fits', () => {
    expect(chipName('Ava Torres', widthOf(20))).toBe('Ava Torres');
  });
  it('steps through First L., F. Last and F. L. for a long last name', () => {
    const name = 'Alexandra Montgomery-Smith';
    expect(chipName(name, widthOf(26))).toBe('Alexandra Montgomery-Smith');
    expect(chipName(name, widthOf(14))).toBe('Alexandra M.');
    expect(chipName(name, widthOf(11))).toBe('A. M.'); // step 3 "A. Montgomery-Smith" is longer than step 2 here, so skipped
  });
  it('prefers F. Last over F. L. when only the first name is long', () => {
    expect(chipName('Alexandra Li', (s) => [...s].length <= 7 && s !== 'Alexandra M.')).toBe('A. Li');
    expect(chipName('Alexandra Li', widthOf(9))).toBe('A. Li');
  });
  it('keeps a short first name with a long last name as First L. before F. Last', () => {
    expect(chipName('Al Montgomery-Smith', widthOf(5))).toBe('Al M.');
  });
  it('handles a single name and truncates it with an ellipsis only as the last step', () => {
    expect(chipName('Madonna', widthOf(7))).toBe('Madonna');
    expect(chipName('Madonna', widthOf(6))).toBe('Madon…');
    expect(chipName('Alexandra Montgomery-Smith', widthOf(4))).toBe('Ale…');
  });
  it('never splits hyphenated or apostrophed names and ignores middle names', () => {
    expect(chipName("Mary-Jane O'Neil-Ruiz", widthOf(13))).toBe('Mary-Jane O.');
    expect(chipName('Ava Maria Torres', widthOf(10))).toBe('Ava Torres');
    expect(chipName('  Ava   Torres ', widthOf(10))).toBe('Ava Torres');
  });
  it('returns an empty string for an empty name', () => {
    expect(chipName('   ', () => true)).toBe('');
  });
});
