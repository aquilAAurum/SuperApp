/**
 * Files and sharing rules (SA-2026-004 S4, D4, T-49). Pure, so the limits and type matching are
 * unit-tested; the picker, the server and Android supply the bytes.
 */
import { FILE_MAX_BYTES, type Manifest } from '@superapp/contracts';

/** D4: 25 MB per file. The limit lives in the contract so the schema, SDK and shell agree (P2-1). */
export const MAX_FILE_BYTES = FILE_MAX_BYTES;
export const MAX_PICK_FILES = 10;

const ACCEPT_RE = /^([a-z]+\/(\*|[a-z0-9.+-]+)|\.[a-z0-9]{1,10})$/i;

/** `accept` entries: mime types (`image/*`, `application/pdf`) or extensions (`.csv`). Invalid ones are refused. */
export function validAccept(accept: readonly string[] | undefined): string[] | null {
  if (!accept || accept.length === 0) return [];
  return accept.every((a) => ACCEPT_RE.test(a)) ? accept.map((a) => a.toLowerCase()) : null;
}

/** Does `mime` fit any of `types` (`*\/*`, `image/*`, `text/plain`)? */
export function mimeMatches(mime: string, types: readonly string[]): boolean {
  const m = mime.toLowerCase();
  return types.some((t) => {
    const x = t.toLowerCase();
    if (x === '*/*' || x === m) return true;
    return x.endsWith('/*') && m.startsWith(x.slice(0, -1));
  });
}

/** Byte length of base64 data without decoding it. */
export function base64Size(b64: string): number {
  const clean = b64.replace(/\s/g, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
}

export interface SharedItem {
  text?: string;
  subject?: string;
  files: { name: string; mime: string; size: number; dataBase64: string }[];
}

/** The mime types a share carries: each file's type, or `text/plain` for a text-only share. */
export function sharedTypes(s: SharedItem): string[] {
  return s.files.length ? [...new Set(s.files.map((f) => f.mime || 'application/octet-stream'))] : ['text/plain'];
}

/**
 * Apps that can receive this share: they declare `intents: [{ action: "share.receive", types }]`
 * covering every type in it (spec §Subapp model, share in).
 */
export function shareTargets(manifests: readonly Manifest[], s: SharedItem): Manifest[] {
  const types = sharedTypes(s);
  return manifests
    .filter((m) => m.intents.some((i) => i.action === 'share.receive' && types.every((t) => mimeMatches(t, i.types))))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A file name without control characters or path separators, at most 200 characters. */
export function safeName(name: string): string {
  const out = [...name].filter((c) => c.charCodeAt(0) >= 32 && c !== '/' && c !== '\\').join('').slice(0, 200);
  return out || 'shared';
}

/** Shared content from Android, cleaned and capped before any app sees it (T-49). */
export function cleanShare(raw: unknown): SharedItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { text?: unknown; subject?: unknown; files?: unknown };
  const text = typeof r.text === 'string' ? r.text.slice(0, 10_000) : undefined;
  const subject = typeof r.subject === 'string' ? r.subject.slice(0, 200) : undefined;
  const files = (Array.isArray(r.files) ? r.files : [])
    .filter((f): f is { name?: unknown; mime?: unknown; dataBase64: string } => !!f && typeof (f as { dataBase64?: unknown }).dataBase64 === 'string')
    .slice(0, MAX_PICK_FILES)
    .map((f) => ({
      name: safeName(typeof f.name === 'string' ? f.name : 'shared'),
      mime: typeof f.mime === 'string' && /^[a-z]+\/[a-z0-9.+-]+$/i.test(f.mime) ? f.mime.toLowerCase() : 'application/octet-stream',
      size: base64Size(f.dataBase64),
      dataBase64: f.dataBase64,
    }))
    .filter((f) => f.size <= MAX_FILE_BYTES);
  if (!text && files.length === 0) return null;
  return { ...(text ? { text } : {}), ...(subject ? { subject } : {}), files };
}
