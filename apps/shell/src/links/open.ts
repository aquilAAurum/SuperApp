/**
 * Opening links (SA-2026-005 §5.3 rules 2, 6–8; THREAT_MODEL T-66, T-68..T-71). Links only
 * navigate: this module never writes, sends or launches anything but the target screen.
 */
import type { MethodName } from '@superapp/contracts';
import type { Logger } from '../core/logger.ts';
import { ShellError, type Handler } from '../bridge/types.ts';
import { parseLink, type LinkTarget } from './links.ts';

/** `nav.open` caller app id, `shell` (Supra's own screens) or `android` (another Android app). */
export type Caller = string;

export type LinkErrorCode = 'NOT_FOUND' | 'INVALID_PARAMS' | 'UNAVAILABLE' | 'RATE_LIMITED';
export type OpenResult = { ok: true; target: LinkTarget } | { ok: false; code: LinkErrorCode; reason: string };

export interface LinkOpenerDeps {
  logger: Logger;
  now?: () => number;
  /** `deepLinks` of an installed app, or null. */
  deepLinksOf: (appId: string) => readonly string[] | null;
  /** Why an installed app cannot be opened now ('safe mode', 'disabled'), or null if it can. */
  unavailable: (appId: string) => string | null;
  openApp: (appId: string, route: string, openedBy: Caller) => void;
  openShell: (target: Extract<LinkTarget, { kind: 'shell' }>) => void;
}

/** T-70: the same caller → target pair within this window is refused (A → B → A loops, floods). */
export const LOOP_GUARD_MS = 2000;

export class LinkOpener {
  private lastOpen = new Map<string, number>();
  private now: () => number;

  constructor(private readonly deps: LinkOpenerDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  /** Parse, check and open. Logs `nav.opened` or `nav.refused` with caller, target, pattern, code; never values (T-69). */
  open(link: unknown, caller: Caller): OpenResult {
    const parsed = parseLink(link, this.deps.deepLinksOf);
    if (!parsed.ok) return this.refuse(caller, parsed.refusal.appId, parsed.refusal.pattern, parsed.refusal.code, parsed.refusal.reason);
    const t = parsed.target;
    if (t.kind === 'shell') {
      // Shell routes are for the owner's own screens and Android links only, never for subapps (T-71).
      if (caller !== 'android' && caller !== 'shell') return this.refuse(caller, 'shell', t.pattern, 'NOT_FOUND', 'Apps cannot open Supra screens.');
      this.deps.logger.info('nav.opened', { caller, target: 'shell', pattern: t.pattern });
      this.deps.openShell(t);
      return { ok: true, target: t };
    }
    const why = this.deps.unavailable(t.appId);
    if (why) return this.refuse(caller, t.appId, t.pattern, 'UNAVAILABLE', `That app is off (${why}).`);
    // The owner's own taps are never throttled; apps and Android links are (T-70).
    const key = `${caller}\u0000${t.appId}`;
    if (caller !== 'shell') {
      const last = this.lastOpen.get(key);
      if (last !== undefined && this.now() - last < LOOP_GUARD_MS) return this.refuse(caller, t.appId, t.pattern, 'RATE_LIMITED', 'That app was opened by the same caller a moment ago.');
      this.lastOpen.set(key, this.now());
    }
    this.deps.logger.info('nav.opened', { caller, target: t.appId, pattern: t.pattern });
    this.deps.openApp(t.appId, t.route, caller);
    return { ok: true, target: t };
  }

  private refuse(caller: Caller, target: string | null, pattern: string | null, code: LinkErrorCode, reason: string): OpenResult {
    this.deps.logger.warn('nav.refused', { caller, target, pattern, code });
    return { ok: false, code, reason };
  }
}

/** `nav.open` (API 1.6). The router has already checked the `nav.open` scope (SCOPE_DENIED). */
export function linkHandlers(links: LinkOpener): Partial<Record<MethodName, Handler>> {
  return {
    'nav.open': ({ appId }, p) => {
      const r = links.open(p.link, appId);
      if (!r.ok) throw new ShellError(r.code, r.reason);
      return {};
    },
  };
}

/**
 * What each app is opened on (`app.getContext()`), and delivery to an app that is already running
 * (`app.navigate { route, openedBy }`) instead of restarting it (M5-03).
 */
export class AppContexts {
  private contexts = new Map<string, { route: string; openedBy?: Caller }>();

  constructor(private readonly deps: { hasSession: (appId: string) => boolean; emit: (appId: string, topic: string, payload: unknown) => boolean }) {}

  get(appId: string): { route: string; openedBy?: Caller } {
    return this.contexts.get(appId) ?? { route: '/' };
  }

  /**
   * Point an app at a route before it opens (a cold start reads it from `app.getContext`). A plain
   * launch (no `openedBy`) resets it to the home screen. When a link opens an app that is running,
   * it is told with `app.navigate`; returns whether it was.
   */
  routeTo(appId: string, route = '/', openedBy?: Caller): boolean {
    this.contexts.set(appId, openedBy ? { route, openedBy } : { route });
    if (!openedBy || !this.deps.hasSession(appId)) return false;
    return this.deps.emit(appId, 'app.navigate', { route, openedBy });
  }
}
