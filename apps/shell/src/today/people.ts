/**
 * Today's contact sheet (ADR-012 #3, #4; Refresh R2). Pure helpers: which hand-off links a contact
 * offers, the contact's preferred one first. Supra reads no messages; it opens the right app with the
 * address filled in (ADR-007 routing, simplified to what `launcher.open`'s safe schemes allow).
 */
export interface CorePhone {
  e164: string;
  type: 'phone' | 'gvoice' | 'whatsapp' | string;
  label?: string | null;
  primary?: boolean;
}

export interface CorePerson {
  id: string;
  displayName: string;
  phones?: CorePhone[] | null;
  emails?: { address: string; label?: string | null; primary?: boolean }[] | null;
  /** Free text from Contacts ("text", "WhatsApp", "email"...). */
  preferredChannel?: string | null;
}

export type HandOffChannel = 'sms' | 'call' | 'whatsapp' | 'signal' | 'email';

export interface HandOff {
  channel: HandOffChannel;
  /** Button text, e.g. "Text", "WhatsApp". */
  label: string;
  /** The address shown under the button. */
  detail: string;
  url: string;
  preferred: boolean;
}

/** Same kinds as the Contacts app (and the server route's allowlist). */
export const TOUCH_KINDS = ['Call', 'Message', 'Email', 'Meeting', 'Note'] as const;
export type TouchKind = (typeof TOUCH_KINDS)[number];

const LABEL: Record<HandOffChannel, string> = { sms: 'Text', call: 'Call', whatsapp: 'WhatsApp', signal: 'Signal', email: 'Email' };

/** The owner's free-text preference → a channel, or null when it says nothing we can act on. */
export function preferredChannelOf(text: string | null | undefined): HandOffChannel | null {
  const t = (text ?? '').toLowerCase();
  if (!t.trim()) return null;
  if (t.includes('whatsapp') || /\bwa\b/.test(t)) return 'whatsapp';
  if (t.includes('signal')) return 'signal';
  if (t.includes('mail')) return 'email';
  if (/\b(text|sms|imessage|message|messages|voice|gv)\b/.test(t)) return 'sms';
  if (/\b(call|phone|ring)\b/.test(t)) return 'call';
  return null;
}

const validPhone = (s: string) => /^\+?\d{6,15}$/.test(s);
const validEmail = (s: string) => /^[^\s@<>"?&]+@[^\s@<>"?&]+\.[^\s@<>"?&]+$/.test(s);
const primaryFirst = <T extends { primary?: boolean }>(xs: T[]) => [...xs].sort((a, b) => Number(!!b.primary) - Number(!!a.primary));

/**
 * Every hand-off this contact allows, the preferred channel first, then Text, Call, WhatsApp, Signal,
 * Email. A Google Voice preference texts the Voice number (Android opens the default SMS app; Voice
 * handles it when it is set as that app).
 */
export function handOffs(p: CorePerson): HandOff[] {
  const pref = preferredChannelOf(p.preferredChannel);
  const phones = primaryFirst((p.phones ?? []).filter((x) => validPhone(x.e164)));
  const wantsVoice = /voice|\bgv\b/i.test(p.preferredChannel ?? '');
  const textNumber = (wantsVoice && phones.find((x) => x.type === 'gvoice')) || phones.find((x) => x.type !== 'whatsapp') || phones[0];
  const waNumber = phones.find((x) => x.type === 'whatsapp') ?? (pref === 'whatsapp' ? phones[0] : undefined);
  const email = primaryFirst((p.emails ?? []).filter((e) => validEmail(e.address)))[0];

  const out: HandOff[] = [];
  const add = (channel: HandOffChannel, detail: string, url: string) => out.push({ channel, label: LABEL[channel], detail, url, preferred: channel === pref });
  if (textNumber) add('sms', textNumber.e164, `sms:${textNumber.e164}`);
  if (textNumber) add('call', textNumber.e164, `tel:${textNumber.e164}`);
  if (waNumber) add('whatsapp', waNumber.e164, `https://wa.me/${waNumber.e164.replace(/\D/g, '')}`);
  if (pref === 'signal' && phones[0]) add('signal', phones[0].e164, `https://signal.me/#p/+${phones[0].e164.replace(/\D/g, '')}`);
  if (email) add('email', email.address, `mailto:${email.address}`);
  return out.sort((a, b) => Number(b.preferred) - Number(a.preferred));
}

/** The touch kind a hand-off implies, so "Log touch" after messaging is pre-selected. */
export const kindFor = (c: HandOffChannel): TouchKind => (c === 'call' ? 'Call' : c === 'email' ? 'Email' : 'Message');

/**
 * People to reach chip text (D03 §C.2.2). Tries `First Last`, `First L.`, `F. Last`, `F. L.` in that
 * order and returns the first the caller says fits (`fits` measures the rendered chip, never
 * character counts); if none does, truncates `First L.` with an ellipsis. First and last are the
 * first and last whitespace-separated words, so hyphenated and apostrophed names are never split.
 */
export function chipName(full: string, fits: (candidate: string) => boolean): string {
  const words = full.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const first = words[0]!;
  const last = words.length > 1 ? words[words.length - 1]! : '';
  const initial = (w: string) => `${[...w][0]!.toUpperCase()}.`;
  const candidates = last ? [`${first} ${last}`, `${first} ${initial(last)}`, `${initial(first)} ${last}`, `${initial(first)} ${initial(last)}`] : [first];
  for (const c of candidates) if (fits(c)) return c;
  const base = [...(last ? `${first} ${initial(last)}` : first)];
  for (let n = base.length - 1; n >= 1; n--) {
    const c = `${base.slice(0, n).join('').trimEnd()}…`;
    if (fits(c)) return c;
  }
  return `${base[0]}…`;
}

/** `superapp://contacts/person/<id>` or the item's `person` field → the contact id, or null. */
export function personIdOf(item: { person?: string | null; deep_link?: string | null }): string | null {
  if (item.person && /^[a-z0-9]{15}$/.test(item.person)) return item.person;
  const m = /^superapp:\/\/contacts\/person\/([a-z0-9]{15})$/.exec(item.deep_link ?? '');
  return m ? m[1]! : null;
}
