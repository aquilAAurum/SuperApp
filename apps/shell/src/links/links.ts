/**
 * The shell's one link parser (SA-2026-005 §5.3, THREAT_MODEL T-67). Every way into an app by link
 * goes through it: `nav.open`, Android `superapp://` intents, notifications, Today's agenda items and
 * glances, quick add and the calendar sheet. It turns a link into a target or a typed refusal, and
 * never interprets values: they reach the app as strings in a canonical, re-encoded route.
 */
import {
  APP_ID_PATTERN,
  LINK_MAX_LENGTH,
  LINK_MAX_PARAMS,
  LINK_PARAM_SEGMENT,
  LINK_SCHEME,
  LINK_VALUE_MAX_LENGTH,
  RESERVED_APP_IDS,
  parseDeepLinkPattern,
  type DeepLinkPattern,
} from '@superapp/contracts';

export type LinkTarget =
  | { kind: 'app'; appId: string; route: string; pattern: string; params: Record<string, string> }
  /** Navigation-only shell routes (T-71): Today, and the contact sheet for one person. */
  | { kind: 'shell'; route: 'today'; pattern: string }
  | { kind: 'shell'; route: 'person'; pattern: string; personId: string }
  /** `superapp://today/leave/<key>[?go=navigate]` (ADR-020 #7, D03 §A.3): opens the Event sheet; `navigate` asks for the Maps hand-off. */
  | { kind: 'shell'; route: 'leave'; pattern: string; key: string; navigate: boolean };

export type LinkRefusalCode = 'NOT_FOUND' | 'INVALID_PARAMS';

export interface LinkRefusal {
  code: LinkRefusalCode;
  /** Safe to log and show: never contains a value from the link. */
  reason: string;
  /** The target app id, when the link named a well-formed one. */
  appId: string | null;
  /** The matched pattern, when the path matched one. */
  pattern: string | null;
}

export type ParsedLink = { ok: true; target: LinkTarget } | { ok: false; refusal: LinkRefusal };

/** The shell's own routes: a fixed list, navigation only (M5-08). The root (`superapp://shell/`) is Today. */
const SHELL_PATTERNS = ['/person/:id'].map((p) => parseDeepLinkPattern(p)!);
/** `superapp://today/...`: the departure alert's own routes (shell-handled, like `shell`, so never open to subapps). */
const TODAY_PATTERNS = ['/leave/:key?go'].map((p) => parseDeepLinkPattern(p)!);
/** C0 and C1 control characters (checked by code point, so the source holds no control-character regex). */
const hasControl = (v: string) => [...v].some((c) => {
  const n = c.codePointAt(0)!;
  return n < 0x20 || (n >= 0x7f && n <= 0x9f);
});

const refuse = (code: LinkRefusalCode, reason: string, appId: string | null = null, pattern: string | null = null): ParsedLink => ({
  ok: false,
  refusal: { code, reason, appId, pattern },
});

/**
 * Parses `superapp://<appId>[/<path>][?<query>]`.
 * @param deepLinksOf the `deepLinks` of an installed app, or null when no such app is installed.
 */
export function parseLink(link: unknown, deepLinksOf: (appId: string) => readonly string[] | null): ParsedLink {
  if (typeof link !== 'string' || !link.startsWith(LINK_SCHEME)) return refuse('INVALID_PARAMS', 'Not a superapp:// link.');
  if (link.length > LINK_MAX_LENGTH) return refuse('INVALID_PARAMS', `Links are limited to ${LINK_MAX_LENGTH} characters.`);
  if (link.includes('#')) return refuse('INVALID_PARAMS', 'Links cannot have a fragment.');

  const rest = link.slice(LINK_SCHEME.length);
  const end = rest.search(/[/?]/);
  const appId = end === -1 ? rest : rest.slice(0, end);
  const afterApp = end === -1 ? '' : rest.slice(end);
  const q = afterApp.indexOf('?');
  const rawPath = q === -1 ? afterApp : afterApp.slice(0, q);
  const rawQuery = q === -1 ? '' : afterApp.slice(q + 1);

  let patterns: DeepLinkPattern[];
  const isToday = appId === 'today';
  const isShell = appId === 'shell' || isToday;
  if (isShell) patterns = isToday ? TODAY_PATTERNS : SHELL_PATTERNS;
  else {
    if (!APP_ID_PATTERN.test(appId) || RESERVED_APP_IDS.has(appId)) return refuse('NOT_FOUND', 'No app has that id.');
    const declared = deepLinksOf(appId);
    if (declared === null) return refuse('NOT_FOUND', 'That app is not installed.', appId);
    patterns = declared.map((d) => parseDeepLinkPattern(d)).filter((p): p is DeepLinkPattern => p !== null);
  }

  // Path: a trailing slash is ignored; every segment is checked raw (never decoded), so `..`,
  // `%2e%2e` and `%2F` can never form a path.
  const segments = rawPath === '' || rawPath === '/' ? [] : rawPath.replace(/^\//, '').replace(/\/$/, '').split('/');
  for (const s of segments) if (!LINK_PARAM_SEGMENT.test(s)) return refuse('INVALID_PARAMS', 'A path segment is not allowed.', appId);

  // The root needs no declaration (Q-7 (a)); a root pattern may still declare query names.
  const root: DeepLinkPattern = { pattern: '/', segments: [], query: [] };
  const matched =
    patterns.find((p) => p.segments.length === segments.length && p.segments.every((ps, i) => ps.startsWith(':') || ps === segments[i])) ??
    (segments.length === 0 ? root : null);
  if (!matched) return refuse('NOT_FOUND', 'The app does not accept that path.', appId);

  // Query: declared names only, each once, values decoded once (`+` is a space, as URLSearchParams).
  const params: Record<string, string> = {};
  const parts = rawQuery.split('&').filter((p) => p !== '');
  if (parts.length > LINK_MAX_PARAMS) return refuse('INVALID_PARAMS', `At most ${LINK_MAX_PARAMS} parameters.`, appId, matched.pattern);
  for (const part of parts) {
    const eq = part.indexOf('=');
    const name = eq === -1 ? part : part.slice(0, eq);
    if (!matched.query.includes(name)) return refuse('INVALID_PARAMS', 'A parameter is not declared by the app.', appId, matched.pattern);
    if (Object.hasOwn(params, name)) return refuse('INVALID_PARAMS', 'A parameter appears twice.', appId, matched.pattern);
    let value: string;
    try {
      value = decodeURIComponent((eq === -1 ? '' : part.slice(eq + 1)).replace(/\+/g, ' '));
    } catch {
      return refuse('INVALID_PARAMS', 'A parameter is not encoded correctly.', appId, matched.pattern);
    }
    if (value.length > LINK_VALUE_MAX_LENGTH) return refuse('INVALID_PARAMS', `Values are limited to ${LINK_VALUE_MAX_LENGTH} characters.`, appId, matched.pattern);
    if (hasControl(value)) return refuse('INVALID_PARAMS', 'A value contains a control character.', appId, matched.pattern);
    params[name] = value;
  }

  if (isShell) {
    if (segments.length === 0) return { ok: true, target: { kind: 'shell', route: 'today', pattern: '/' } };
    if (isToday) {
      if (params.go !== undefined && params.go !== 'navigate') return refuse('INVALID_PARAMS', 'A parameter value is not allowed.', appId, matched.pattern);
      return { ok: true, target: { kind: 'shell', route: 'leave', pattern: matched.pattern, key: segments[1]!, navigate: params.go === 'navigate' } };
    }
    return { ok: true, target: { kind: 'shell', route: 'person', pattern: matched.pattern, personId: segments[1]! } };
  }
  return { ok: true, target: { kind: 'app', appId, route: canonicalRoute(segments, matched, params), pattern: matched.pattern, params } };
}

/** `/` + segments, then the present parameters in declaration order, re-encoded (`URLSearchParams`). */
function canonicalRoute(segments: string[], pattern: DeepLinkPattern, params: Record<string, string>): string {
  const path = `/${segments.join('/')}`;
  const qs = new URLSearchParams(pattern.query.filter((n) => Object.hasOwn(params, n)).map((n) => [n, params[n]!])).toString();
  return qs ? `${path}?${qs}` : path;
}

/** `superapp://<appId>/...` for building links from the shell's own screens. */
export function appLink(appId: string, path = '/', query: Record<string, string | null | undefined> = {}): string {
  const qs = new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== '')).toString();
  return `${LINK_SCHEME}${appId}${path.startsWith('/') ? path : `/${path}`}${qs ? `?${qs}` : ''}`;
}
