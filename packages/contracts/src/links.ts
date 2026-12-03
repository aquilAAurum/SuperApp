/**
 * Links between apps (API 1.6, SA-2026-005 §5.1–§5.3, THREAT_MODEL T-66..T-71).
 *
 *   superapp://<appId>[/<path>][?<query>]
 *
 * A subapp declares the routes it accepts in its manifest `deepLinks`: a path of literal or
 * `:param` segments, optionally followed by the query names it accepts (`/add?name&kcal&meal`).
 * The shell's one link parser (`apps/shell/src/links/`) matches a link against these patterns and
 * hands the target app a canonical route; the app learns who opened it through `openedBy`.
 */

export const LINK_SCHEME = 'superapp://';
/** Whole link, as `nav.open` accepts it (methods.ts). */
export const LINK_MAX_LENGTH = 512;
/** A `:param` segment value (raw, never decoded). */
export const LINK_PARAM_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
/** A decoded query value. */
export const LINK_VALUE_MAX_LENGTH = 200;
/** Query parameters per link, and query names per pattern. */
export const LINK_MAX_PARAMS = 10;
/** A query name declared in a pattern. */
export const LINK_QUERY_NAME = /^[a-z][a-z0-9_]{0,31}$/;

/**
 * §5.1: a path as before (`/`-separated literal or `:name` segments of `[A-Za-z0-9_-]`), optionally
 * followed by `?` and 1–10 query names joined by `&`. Names must also be unique (checked separately).
 */
export const DEEP_LINK_PATTERN = /^\/[A-Za-z0-9/:_-]*(\?[a-z][a-z0-9_]{0,31}(&[a-z][a-z0-9_]{0,31}){0,9})?$/;

export interface DeepLinkPattern {
  /** The pattern as declared, e.g. `/add?name&kcal&meal`. Logged instead of the link (T-69). */
  pattern: string;
  /** Path segments without empty ones: `/person/:id` → `['person', ':id']`; `/` → `[]`. */
  segments: string[];
  /** Declared query names, in declaration order. */
  query: string[];
}

/** Parses a manifest `deepLinks` entry, or null if it is not a valid pattern. */
export function parseDeepLinkPattern(pattern: unknown): DeepLinkPattern | null {
  if (typeof pattern !== 'string' || !DEEP_LINK_PATTERN.test(pattern)) return null;
  const q = pattern.indexOf('?');
  const path = q === -1 ? pattern : pattern.slice(0, q);
  const query = q === -1 ? [] : pattern.slice(q + 1).split('&');
  if (new Set(query).size !== query.length) return null;
  return { pattern, segments: path.split('/').filter(Boolean), query };
}

/**
 * Who opened an app (T-68): the calling app's id (`nav.open`), `shell` (Today, notifications, quick
 * add, the calendar sheet) or `android` (a link from another Android app). Absent on a plain launch.
 */
export type OpenedBy = string;

/** `app.getContext()` result (API 1.6 adds `openedBy`). */
export interface AppContext {
  appId: string;
  /** Canonical path plus the declared query, re-encoded by the shell (`URLSearchParams`). */
  route: string;
  hosted: boolean;
  openedBy?: OpenedBy;
}

/** Payload of the `app.navigate` event sent to an app that is already running (API 1.6 adds `openedBy`). */
export interface NavigateEvent {
  route: string;
  openedBy: OpenedBy;
}
