/**
 * Location and contacts rules for the device.* bridge handlers (SA-2026-004 S2; T-46, T-47). Pure
 * functions: the CapabilityBroker supplies raw readings, these decide what an app may see.
 */

export interface RawPosition {
  lat: number;
  lon: number;
  /** Metres. */
  accuracy: number;
  /** Epoch ms of the fix. */
  timestamp: number;
}

export interface LocationResult {
  lat: number;
  lon: number;
  accuracy: number;
  timestamp: string;
  precision: 'coarse' | 'fine';
}

/** About 1 km at mid latitudes; the same rounding Weather uses before any network call. */
export const COARSE_DECIMALS = 2;
export const COARSE_MIN_ACCURACY_M = 1000;

/**
 * Coarse unless the app asked for high accuracy (T-46): coordinates rounded to 0.01° and the
 * reported accuracy never better than 1 km, so a coarse reading cannot be refined from its metadata.
 */
export function shapeLocation(p: RawPosition, highAccuracy: boolean): LocationResult {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) throw new Error('Invalid position from the device.');
  const ts = new Date(Number.isFinite(p.timestamp) ? p.timestamp : Date.now()).toISOString();
  if (highAccuracy) return { lat: p.lat, lon: p.lon, accuracy: Math.max(0, Math.round(p.accuracy)), timestamp: ts, precision: 'fine' };
  const f = 10 ** COARSE_DECIMALS;
  return {
    lat: Math.round(p.lat * f) / f,
    lon: Math.round(p.lon * f) / f,
    accuracy: Math.max(COARSE_MIN_ACCURACY_M, Math.round(p.accuracy)),
    timestamp: ts,
    precision: 'coarse',
  };
}

export interface RawContact {
  id: string;
  name: string | null;
  phones: (string | null)[];
  emails: (string | null)[];
}

export interface ContactResult {
  id: string;
  name: string;
  phones: string[];
  emails: string[];
}

/** Without a search, an address book larger than this is refused (T-47: no wholesale copying). */
export const CONTACTS_UNFILTERED_MAX = 500;
/** At most this many contacts per call. */
export const CONTACTS_PAGE_MAX = 200;

export class ContactsQueryError extends Error {}

const digits = (s: string) => s.replace(/\D/g, '');

/**
 * Searches the address book the way a person would: name words, any part of an email, or the
 * digits of a phone number. Returns at most 200 contacts, sorted by name, and whether more matched.
 */
export function selectContacts(raw: readonly RawContact[], query: string | undefined): { contacts: ContactResult[]; total: number; truncated: boolean } {
  const q = (query ?? '').trim().toLowerCase();
  if (!q && raw.length > CONTACTS_UNFILTERED_MAX) {
    throw new ContactsQueryError(`This address book has ${raw.length} contacts; pass a query to search it (no query is allowed up to ${CONTACTS_UNFILTERED_MAX}).`);
  }
  const qd = digits(q);
  const clean = (xs: (string | null)[]) => [...new Set(xs.map((x) => (x ?? '').trim()).filter(Boolean))].slice(0, 10);
  const matched = raw
    .map((c) => ({ id: c.id, name: (c.name ?? '').trim(), phones: clean(c.phones), emails: clean(c.emails) }))
    .filter((c) => c.name || c.phones.length || c.emails.length)
    .filter((c) => {
      if (!q) return true;
      if (c.name.toLowerCase().includes(q)) return true;
      if (c.emails.some((e) => e.toLowerCase().includes(q))) return true;
      return qd.length >= 3 && c.phones.some((p) => digits(p).includes(qd));
    })
    .sort((a, b) => (a.name || '\uffff').localeCompare(b.name || '\uffff'));
  return { contacts: matched.slice(0, CONTACTS_PAGE_MAX), total: matched.length, truncated: matched.length > CONTACTS_PAGE_MAX };
}

/** The Android permission behind a capability is off (denied, or denied permanently). */
export class DevicePermissionError extends Error {
  constructor(readonly permission: 'location' | 'contacts') {
    super(`${permission}_permission_denied`);
  }
}
