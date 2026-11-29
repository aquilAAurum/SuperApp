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
/**
 * `ms-outlook` opens a compose in the Outlook app (Contacts, ADR-007 row 6, D10 2026-11-29: the web
 * compose asked to sign in). Only `ms-outlook://compose?…` is accepted (T-44).
 */
export const LAUNCH_SCHEMES = ['https', 'tel', 'sms', 'mailto', 'geo', 'ms-outlook'] as const;
export type LaunchScheme = (typeof LAUNCH_SCHEMES)[number];

export type LaunchTarget = { kind: 'package'; package: string; app: ExternalApp } | { kind: 'url'; scheme: LaunchScheme; url: string };

/**
 * `launcher.open({ target })`: an allowlisted app id or package name, or a URL with an allowed
 * scheme. Everything else (`intent:`, `javascript:`, `file:`, `content:`, `http:`, unknown
 * packages) is refused, so an app cannot reach arbitrary intents (T-44).
 */
export function parseLaunchTarget(target: string): LaunchTarget | null {
  const t = target.trim();
  const app = EXTERNAL_APPS.find((a) => a.id === t || a.package === t);
  if (app) return { kind: 'package', package: app.package, app };
  const m = /^([a-z][a-z-]*):/i.exec(t);
  if (!m) return null;
  const scheme = m[1]!.toLowerCase();
  if (!(LAUNCH_SCHEMES as readonly string[]).includes(scheme)) return null;
  if (scheme === 'ms-outlook' && !/^ms-outlook:\/\/compose\?/i.test(t)) return null;
  if (scheme === 'https') {
    try {
      const u = new URL(t);
      if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
    } catch {
      return null;
    }
  }
  if (/[\s<>"]/.test(t) || t.length > 2048) return null;
  return { kind: 'url', scheme: scheme as LaunchScheme, url: t };
}
