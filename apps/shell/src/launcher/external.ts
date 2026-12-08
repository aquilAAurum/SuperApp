import { LAUNCH_TARGET_MAX_LEN, LAUNCH_URL_MAX_LEN } from '@superapp/contracts';

/**
 * External phone apps (SA-2026-004 §4.3, T-44). Android 11+ package visibility: every package here is
 * also listed in AndroidManifest.xml `<queries>`, or the shell cannot see or launch it. Adding an app
 * means editing both lists and rebuilding the APK (a unit test keeps them in step).
 */
export interface ExternalApp {
  id: string;
  name: string;
  package: string;
}

export const EXTERNAL_APPS: readonly ExternalApp[] = [
  { id: 'netflix', name: 'Netflix', package: 'com.netflix.mediaclient' },
  { id: 'youtube', name: 'YouTube', package: 'com.google.android.youtube' },
  { id: 'spotify', name: 'Spotify', package: 'com.spotify.music' },
  { id: 'maps', name: 'Maps', package: 'com.google.android.apps.maps' },
  { id: 'gmail', name: 'Gmail', package: 'com.google.android.gm' },
  { id: 'messages', name: 'Messages', package: 'com.google.android.apps.messaging' },
  { id: 'signal', name: 'Signal', package: 'org.thoughtcrime.securesms' },
  { id: 'whatsapp', name: 'WhatsApp', package: 'com.whatsapp' },
  { id: 'phone', name: 'Phone', package: 'com.google.android.dialer' },
];

/** URL schemes `launcher.open` accepts (opened by Android's default handler). */
export const LAUNCH_SCHEMES = ['https', 'tel', 'sms', 'mailto', 'geo', 'google.navigation'] as const;
export type LaunchScheme = (typeof LAUNCH_SCHEMES)[number];

export type LaunchTarget = { kind: 'package'; package: string; app: ExternalApp } | { kind: 'url'; scheme: LaunchScheme; url: string };

const NAV_PREFIX = 'google.navigation:q=';
/** The encoded location may use at most this many characters, so the whole target stays within 128 (ADR-020 #10). */
const NAV_QUERY_MAX = LAUNCH_TARGET_MAX_LEN - NAV_PREFIX.length;

/**
 * Navigate hand-off (ADR-020 #10, T-90): `google.navigation:q=<encoded>` with a `geo:0,0?q=<encoded>`
 * fallback. The location is stripped of control characters and `<`, `>`, `"`, whitespace is collapsed,
 * the text is cut at the last whole word that keeps the encoded query within the cap, then URL-encoded
 * so it cannot add a parameter, fragment or scheme. Both targets pass `parseLaunchTarget`; null when
 * the location is empty (Navigate is disabled).
 */
export function navigateTargets(location: string): { primary: string; fallback: string } | null {
  // eslint-disable-next-line no-control-regex
  const clean = String(location ?? '').replace(/[\u0000-\u001F\u007F<>"]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  let encoded: string;
  try {
    encoded = encodeURIComponent(clean);
  } catch {
    return null; // lone surrogate
  }
  if (encoded.length > NAV_QUERY_MAX) {
    let out = '';
    let lastWord = '';
    for (const word of clean.split(' ')) {
      const next = out ? `${out} ${word}` : word;
      if (encodeURIComponent(next).length > NAV_QUERY_MAX) break;
      out = next;
      lastWord = word;
    }
    if (!lastWord) {
      // One unbroken word longer than the cap: cut it by characters instead.
      for (const ch of clean) {
        if (encodeURIComponent(out + ch).length > NAV_QUERY_MAX) break;
        out += ch;
      }
    }
    encoded = encodeURIComponent(out.trim());
  }
  if (!encoded) return null;
  const primary = `${NAV_PREFIX}${encoded}`;
  const fallback = `geo:0,0?q=${encoded}`;
  if (!parseLaunchTarget(primary) || !parseLaunchTarget(fallback)) return null;
  return { primary, fallback };
}

/**
 * `launcher.open({ target })`: an allowlisted app id or package name, or a URL with an allowed
 * scheme. Everything else (`intent:`, `javascript:`, `file:`, `content:`, `http:`, unknown
 * packages) is refused, so an app cannot reach arbitrary intents (T-44).
 */
export function parseLaunchTarget(target: string): LaunchTarget | null {
  const t = target.trim();
  if (t.length > LAUNCH_URL_MAX_LEN) return null;
  const app = EXTERNAL_APPS.find((a) => a.id === t || a.package === t);
  if (app) return { kind: 'package', package: app.package, app };
  const m = /^([a-z][a-z0-9.+-]*):/i.exec(t);
  if (!m) return null;
  const scheme = m[1]!.toLowerCase();
  if (!(LAUNCH_SCHEMES as readonly string[]).includes(scheme)) return null;
  if (scheme === 'https') {
    try {
      const u = new URL(t);
      if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
    } catch {
      return null;
    }
  }
  // API 1.7 (I-3): only https: may exceed 128 characters (up to 2048); every other target stays at 128.
  if (/[\s<>"]/.test(t) || (scheme !== 'https' && t.length > LAUNCH_TARGET_MAX_LEN)) return null;
  return { kind: 'url', scheme: scheme as LaunchScheme, url: t };
}
