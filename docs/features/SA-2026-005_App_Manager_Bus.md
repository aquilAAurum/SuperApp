# Feature Name: M5 App manager, bus and diagnostics (links and owner view)

- **Feature ID:** SA-2026-005
- **Doc ID:** D02 (PRD)   · **Producer:** Qz   · **Consumers:** Anansi (D03), Mara (D04 rows, done: T-66..T-75), Priya (§D delta), Jules, Russ (D09), Kumi Wai
- **Version:** 0.3   · **Status:** Approved (Nick, 2026-12-03; A-1 added 2026-12-03)   · **Date:** 2026-12-03
- **Owner(s):** Qz (content), Nick (approval)
- **T-Shirt Size:** L (two slices, one APK)
- **Scope confirmation:** Nick confirmed this scope on 2026-12-02 by approving [Sprint P2-2 Plan](../sprints/phase-2/Sprint_P2-2_Plan.md) (§2 scope, §6 decisions D-1..D-4 approved as recommended) and [Sprint P2-1 Plan](../sprints/phase-2/Sprint_P2-1_Plan.md) (this PRD is its item S4). Nick approved the PRD itself on 2026-12-03, with Q-1..Q-7 decided as recommended and ADR-009 accepted (§12).
- **How this was written:** drafted by the planning agent acting as Qz and checked by the same agent against the repository at the head of branch `ccr-1e142e3a-vqu6f0`. No other persona has reviewed it. Mara's threat rows (T-66..T-75) were drafted and reviewed earlier (Sprint P2-2 Plan, Appendix D); Priya has not yet confirmed the §D delta.
- **Depends on:** SA-2026-002 (bridge, router, lifecycle), SA-2026-003 (synced collections, ops route), SA-2026-004 (notifications, share, broker), SA-2026-008 (EatWell quick add sheet), SA-2026-007 (Contacts card route), ADR-009 (subapp updates by pull, Accepted: Nick, 2026-12-03), ADR-011 #2/#4, ADR-015 #4/#7, THREAT_MODEL §C.11.

## 1. Executive summary

### 1.1 Problem

Spec milestone M5 (`docs/spec.md` §Milestones 5) bundles five things: bundle install/update/rollback, a message bus (local and through `core_messages`), deep links, a notification inbox, and diagnostics with log export. Part of it is already built (§2). What is missing is everything that lets one app hand the owner to another, and everything that lets the owner see and undo what the apps are doing:

- Apps cannot open each other. `nav.open` is declared `since: 'M5'` in `packages/contracts/src/methods.ts` and the shell answers `NOT_IMPLEMENTED`; the SDK has no `nav.open` wrapper.
- `superapp://` links from outside Supra do nothing. The intent filter is reserved but not declared (`AndroidManifest.xml`, comment "superapp:// deep links (M5)"). The server already sends such links as ntfy click URLs (`superapp://weather`, `superapp://shell/`), so tapping those pushes in the ntfy app cannot reach Supra.
- Links cannot carry context. The manifest pattern (`DEEP_LINK` in `packages/contracts/src/manifest.ts`) rejects `?`, `routeOfLink` (`apps/shell/src/today/agenda.ts`) drops the query string, and no subapp declares `deepLinks`. Contacts reaches `/person/<id>` and `/new?name&email` only because the shell sets the route directly.
- Quick add cannot log food. "550 cal chicken & rice" becomes an agenda item; the Refresh evaluation left this for P2-2 (SA-2026-010 §9, row 6.4).
- The owner cannot roll back an update by hand. `SubappUpdater.rollback()` and `summary()` exist (`apps/shell/src/host/updates.ts`) but no screen calls them. `Lifecycle.setDisabled()` exists but is neither exposed nor persisted. Settings shows only name, version and source.
- Notifications vanish once dismissed. `core_notifications` exists on the server (M1 migration) but nothing writes it.
- Logs stay on the phone. Shell logs (500-entry ring), rejected calls and the bridge inspector are in memory only; the `diagnostics` collection exists but nothing uploads to it.

### 1.2 Solution (scope approved in Sprint P2-2 §2 and §6)

- **S1 Links.** Cross-app `nav.open`; inbound Android `superapp://` links; one shell link parser that matches declared `deepLinks` patterns, which may now declare query names; `openedBy` delivered to the target; the T-75 fix (agenda and glance links may only open their own app); quick add "550 cal …" opens EatWell's quick add sheet **prefilled for confirmation** (D-4).
- **S2 Owner view.** App manager page in Settings (versions, source, size, required SDK, last error, one-tap **manual** rollback, disable/enable); notification inbox fed by `notify.post`; log export to `diagnostics` and the share sheet.
- **Not now (D-1, D-2):** the `bus.*` methods and the cross-device relay through `core_messages`. M5 closes in parts (D-3): "links + owner view" with this PRD, "bus" later.

### 1.3 KPIs

| ID | KPI | Target | Source |
| :-- | :-- | :-- | :-- |
| K1 | Refused links (`nav.open` and inbound) logged with caller, target, matched pattern and code | 100 % | Profile KPI 3; unit `links.test.ts`, `router.test.ts` |
| K2 | Writes caused by opening a link without a tap | 0 | E2E `links.spec.ts` "an inbound link never writes" (T-66) |
| K3 | Quick add "550 cal chicken & rice" to logged in EatWell, time-to-exit | < 15 s | Refresh North Star (SA-2026-010); D10 walkthrough on the Pixel |
| K4 | Tap on an inbound link to the target screen usable, cold start | < 2 s | Profile magic moment; D10 on the Pixel (Diagnostics → Last start and handshake) |
| K5 | Manual rollback: taps from the App manager to the previous version running | 1 tap (plus opening the app) | E2E `updates.spec.ts` |
| K6 | Exported log bundles containing a token, password, full URL, email address, phone number or health value | 0 | Unit `export.test.ts` (T-73) |

### 1.4 Hypothesis

Most cross-app value in Supra today is "take me to the right screen with the right thing filled in". Links with declared parameters deliver that without a message transport, and the bus can wait for its first real consumer (Sprint P2-2 review finding R-3).

## 2. Already built (not in scope)

Verified in the repository by the planning agent on 2026-12-03; listed so nobody re-plans them.

| Spec M5 item | Where it is | Evidence |
| :-- | :-- | :-- |
| Pull updates: list, download, SHA-256 and manifest check, encrypted local store, previous version kept, check on launch/resume/6 h and Settings → Check for updates | `apps/shell/src/host/updates.ts` (`SubappUpdater.check`), `shell.ts` `checkForUpdates` | ADR-009 #4; `updates.test.ts`; E2E `updates.spec.ts` |
| Automatic rollback after two crashes within 60 s of an update; version never offered again | `SubappUpdater.onCrashed`, `rollback`; `shell.ts` `onUpdatedAppCrashed` (toast) | ADR-009 #5; spec M5 exit "a broken update auto-rolls back" is **met** |
| Publishing path `published/` → mini PC → `subapps` collection | `tools/`, server hook, `1764374400_subapps_protected.js` | ADR-009 #1–#3 |
| Safe mode (all subapps disabled), Settings toggle | `shell.ts` `setSafeMode`, `host/lifecycle.ts` `setSafeMode`, `Settings.svelte` | Spec §Diagnostics |
| Device registration and heartbeat | `ServerClient` (`apps/shell/src/server/`) | Spec §Cross-device readiness |
| Diagnostics screen: health, app states and handshake times, last error, error log of rejected calls, bridge inspector with app filter, Last start numbers | `ui/Diagnostics.svelte`, `bridge` inspector, `core/logger.ts` ring sink in `shell.ts` | SA-2026-002, SA-2026-010 R1 |
| Server collections `core_notifications`, `core_messages`, `core_external_apps`, `diagnostics` | `server/pb_migrations/1763740800_core_collections.js` | M1 |
| Notification deep links limited to the posting app | `notify/handlers.ts` (T-48) | Unit `handlers.test.ts` |
| Cold-start route and `app.navigate` plumbing; Contacts opens `/person/<id>` and `/new?name&email` | `shell.ts` `setRoute`/`navigateRunning`, `bridge/handlers.ts` `app.getContext`; `subapps/contacts/src/main.ts`, `model.ts` `parseNewRoute` | Refresh R1 and R3 |

## 3. Scope

### 3.1 In scope (Sprint P2-2)

| Slice | Item | Ships as |
| :-- | :-- | :-- |
| S1 | Contract changes (API 1.5 → **1.6**, additive): query names in `deepLinks`, `openedBy` on `app.getContext()` and `app.navigate`, SDK `nav.open` | APK + SDK |
| S1 | Shell link parser and router (`nav.open`, inbound links, notifications, agenda, glances, inbox, quick add all use it) | APK |
| S1 | Inbound `superapp://` intent filter; Step 0 allow-list | APK |
| S1 | T-75: agenda and glance deep links must point at their own app | APK |
| S1 | Contacts declares its routes; EatWell declares `/add?name&kcal&meal` and opens its quick add sheet prefilled | Subapp updates (ADR-009), after the APK |
| S1 | Quick add recognises calories and offers "Open in EatWell" | APK |
| S2 | App manager page with manual rollback and persistent disable/enable | APK |
| S2 | Notification inbox (`core_notifications`) with read state and 30-day purge | APK + server migration and hook |
| S2 | Log export to `diagnostics`, shared as a text summary (Q-6), 30-day purge | APK + server hook |

### 3.2 Deferred and out of scope (logged)

- **`bus.emit`, `bus.on`, `bus.off`, `bus.request`** stay `NOT_IMPLEMENTED` (D-1: deferred until a subapp or a second device needs one; Stride R5 is the first planned user and Stride is not scheduled). Manifests may keep declaring `events`; `validateManifest` still checks them.
- **Cross-device relay** through `core_messages` and the spec's "server message reaches the phone in < 2 s" (D-2).
- **`nav.back`** (`since: 'M5'`) stays `NOT_IMPLEMENTED` (Q-1 (a)): after a cross-app open, Back closes the app and returns to the launcher (SA-U4).
- External app tiles seeded from `core_external_apps` (backlog, Sprint P2-2 §2); per-app storage on the Health screen (backlog).
- App manager install, uninstall and an "available apps" list. Updates already install automatically (ADR-009 #4); uninstall is not in the approved scope.
- The shell's own notifications (daily reach-out reminder) and server pushes (ntfy) in the inbox (Q-4 (a)); a Track S follow-up if Nick misses them.
- Quick add for anything but calories (food search, meals by name, other days).

## 4. Requirements and acceptance criteria

Every criterion names the test that proves it; Russ maps them in D09. "E2E" means `apps/shell/tests/e2e` (hermetic, PocketBase mocked); "D10" means a manual check on the Pixel.

### 4.1 S1 Links

| ID | Requirement | Acceptance criterion | Test |
| :-- | :-- | :-- | :-- |
| M5-01 | Manifests may declare query names on a deep-link pattern (§5.1) | `validateManifest` accepts `/add?name&kcal&meal` and `/person/:id`; rejects `/add?Name`, `/add?a&a`, `/add?`, `/add?a#b` and a pattern with 11 names; every manifest in `subapps/*/app.json` and `published/` still passes | Unit `contracts.test.ts`; Step 0 |
| M5-02 | One shell parser turns a `superapp://` link into (app, route) or a refusal (§5.3) | Table-driven cases pass: declared path and `:param`; trailing slash; root; oversized segment (65 chars); value of 201 chars; 11 parameters; control character; `..` and `%2e%2e`; double-encoded `%252F`; HTML in a value (delivered as text); fragment; undeclared query name; duplicate name; unknown app | Unit `links.test.ts` |
| M5-03 | `nav.open` opens another installed, enabled app on a declared route | From a fixture app holding `nav.open`, `nav.open('superapp://<target>/<declared path>')` resolves; the target opens on that route; its `app.getContext()` returns `{ route, openedBy: '<caller id>' }`; a target already running receives `app.navigate` `{ route, openedBy }` instead of restarting | Unit `router.test.ts`; E2E `links.spec.ts` |
| M5-04 | Refusals are typed and logged | No `nav.open` scope → `SCOPE_DENIED`; unknown or not-installed app, or undeclared path → `NOT_FOUND`; bad value or undeclared query name → `INVALID_PARAMS`; each refusal writes one log entry with caller, target, matched pattern (or none) and code, and **no parameter value** | Unit `router.test.ts`; unit `core.test.ts` link redaction (T-69) |
| M5-05 | Links never reach an app that is off | With safe mode on, or the target disabled, `nav.open` and inbound links return `UNAVAILABLE` and nothing opens | E2E `links.spec.ts` "links are refused in safe mode" (T-66) |
| M5-06 | Loop guard | A second `nav.open` with the same caller and target within 2 s returns `RATE_LIMITED` | Unit loop guard (T-70) |
| M5-07 | Inbound Android links open the matching app route | A `VIEW` intent for `superapp://contacts/person/<id>` opens that contact card with `openedBy: 'android'`; an undeclared path shows a toast ("Supra can't open that link") and is logged; nothing opens | E2E (simulated `appUrlOpen`); **D10:** tap the link in another Android app on the Pixel |
| M5-08 | Inbound links reach only navigation-only shell routes | `superapp://shell/` opens Today; `superapp://shell/person/<id>` opens the contact sheet, whose buttons still need a tap; every other `shell` path is refused and logged; the "Logged it" action runs only from the notification action callback | Unit inbound router (T-71) |
| M5-09 | The intent filter is the only Android change | `AndroidManifest.xml` declares one `VIEW` filter with categories `DEFAULT` and `BROWSABLE` and scheme `superapp` on the main (`singleTask`) activity; Step 0's allow-list includes it; no `<uses-permission>` is added; no new npm dependency (`@capacitor/app` is already installed) | Step 0 (`tools/validate.mjs`) |
| M5-10 | Opening a link never writes | For every pattern declared by a built-in subapp, opening its link creates no outbox op and no server request beyond reads | E2E `links.spec.ts` "an inbound link never writes" (T-66) |
| M5-11 | T-75: agenda items and glance cards link only to their own app | `data.create`/`data.update` on `core_agenda` or `core_glances` with a `deep_link` that is not `superapp://<source_app>` or under `superapp://<source_app>/` returns `INVALID_PARAMS` (as `notify.post` does); an empty link is allowed; Today opens `source_app` only | Unit `router.test.ts` agenda/glance ownership; E2E `today.spec.ts` |
| M5-12 | Built-in subapps declare the routes they accept | Contacts declares `/person/:id` and `/new?name&email`; EatWell declares `/add?name&kcal&meal`; both bump their versions and `sdk` lower bound to `>=1.6`, and are republished | Step 0 "published/ subapp bundles are intact"; E2E `contacts.spec.ts` regression (Today, notification and calendar sheet still open the card and the prefilled form) |
| M5-13 | Quick add calories opens EatWell prefilled (D-4) | Typing "550 cal chicken & rice" shows the chip "EatWell · 550 kcal" and the primary button "Open in EatWell"; tapping it opens EatWell's Quick add calories sheet with Calories 550 and Description "chicken & rice"; the meal is EatWell's default for the hour (`mealForHour`), or the meal word if the text has one (breakfast, lunch, dinner, snack); **no `eatwell_entries` op exists until the owner taps "Add to diary"**; no `core_agenda` item is created | Unit `grammar.test.ts`; E2E `quickadd.spec.ts`, `eatwell.spec.ts` |
| M5-14 | EatWell rejects bad prefill values without failing | `/add?kcal=0`, `kcal=10001`, `kcal=abc` open the sheet with Calories empty; a description over 120 characters is cut to 120 | Unit EatWell route parser |
| M5-15 | Quick add when EatWell cannot open | With EatWell disabled or not installed, the calorie chip shows and "Open in EatWell" is disabled with the reason; the text can still be added as an agenda item | E2E `quickadd.spec.ts` |

### 4.2 S2 Owner view

| ID | Requirement | Acceptance criterion | Test |
| :-- | :-- | :-- | :-- |
| M5-20 | App manager lists every installed subapp | Settings → App manager shows, per app: name and id, state, running version and source (built-in or published), built-in version, rollback target, bundle size, required SDK range and whether this shell meets it, last error, versions never offered again; values match `SubappUpdater.summary()` and the lifecycle status | E2E `updates.spec.ts`; axe |
| M5-21 | One-tap manual rollback | With built-in 1.0.0, published 1.1.0 then 1.2.0 installed, "Roll back to 1.1.0" makes 1.1.0 the running version; a running copy is closed first with a toast; the next open runs 1.1.0; the log has `bundles.rolled_back` with `reason: 'manual'`; 1.2.0 is added to the versions never offered again, as after a crash (Q-2 (a)), and a newer version still installs | Unit `updates.test.ts`; E2E `updates.spec.ts` |
| M5-22 | Rollback only to a trustworthy version (T-74) | The button is absent when there is no rollback target; before activating, the shell checks that the server still lists the target version with the stored SHA-256, and refuses with a reason otherwise; while the server is unreachable the rollback is refused with "Needs your server" (Q-3 (a)). **A-1 (Nick, 2026-12-03):** when no published previous version is kept and the built-in copy differs from the running version, the App manager offers "Roll back to built-in x.y.z" instead; the built-in copy is covered by the APK signature, so it needs no server check and works offline; it is logged as a manual rollback to the built-in copy and the version rolled back from is never offered again (Q-2 (a)) | Unit `updates.test.ts` rollback cases and "manual rollback to the built-in copy (A-1)"; E2E `updates.spec.ts` |
| M5-23 | Disable and enable one app | Disabling hides the app from the launcher and Apps, ends a running session and makes links to it `UNAVAILABLE`; the choice **persists across restarts** (local preference, like safe mode); enabling restores it; safe mode still overrides both | Unit `lifecycle.test.ts`; E2E |
| M5-24 | Each `notify.post` writes an inbox row | Only subapp `notify.post` calls write rows (Q-4 (a)); the shell's own notifications and server pushes do not. An accepted `notify.post` writes one `core_notifications` row through the ops route (§5.4); a repost with the same `id` updates that row and marks it unread; a refused post (`RATE_LIMITED`, `INVALID_PARAMS`, `UNAVAILABLE`) writes nothing; `notify.cancel` removes the row | Unit `notify/handlers.test.ts` |
| M5-25 | Inbox screen | Lists rows whose delivery time has passed, newest first, with app name, title, body, time and unread mark; tapping a row marks it read and opens its deep link through the parser (`openedBy: 'shell'`); tapping the Android notification also marks its row read; "Mark all read" works; it works offline from the mirror | E2E `inbox.spec.ts`; axe |
| M5-26 | Inbox retention | Rows are removed 30 days after posting, read or not (Q-5 (a)) | Server integration; unit purge |
| M5-27 | Owner-only | Another user cannot list or read `core_notifications` or `diagnostics` rows | Server integration "core_notifications owner-only" (T-72) |
| M5-28 | Log export | Diagnostics → "Export logs" shows what will be included, then uploads **one** `diagnostics` record (`device`, zip `file`, `summary`); offline, the button is disabled with "Needs your server" | E2E `diagnostics.spec.ts`; server integration |
| M5-29 | Export redaction (T-73) | A bundle built from logs seeded with a session token, a password field, a full server URL, an email address, an E.164 number and a health value contains none of them; fields outside the allow-list (§5.5) are dropped | Unit `export.test.ts` |
| M5-30 | Share the export | After upload, "Share" opens the Android share sheet with a text summary (record id, versions, counts and the last redacted errors) through the existing share (title/text/url) (Q-6 (a)); the zip itself is not shared; no token or full URL is shared | Unit; D10 on the Pixel |
| M5-31 | Diagnostics retention | `diagnostics` rows are removed 30 days after creation (THREAT_MODEL §D, planned) | Server integration; unit purge |

### 4.3 Bus (deferred, guard only)

| ID | Requirement | Acceptance criterion | Test |
| :-- | :-- | :-- | :-- |
| M5-40 | The bus stays off until D-1 is revisited | `bus.emit`, `bus.on`, `bus.off`, `bus.request` still return `NOT_IMPLEMENTED`; `methods.ts` keeps `since: 'M5'` for them | Existing contracts and router tests (unchanged) |

## 5. Data contract

### 5.1 Manifest `deepLinks` (contract change, API 1.6)

- Pattern: a path as today (`/`-separated literal or `:name` segments, `[A-Za-z0-9_-]`), optionally followed by `?` and 1–10 query names joined by `&`. Names are `[a-z][a-z0-9_]{0,31}`, unique within the pattern. Check:
  `^\/[A-Za-z0-9/:_-]*(\?[a-z][a-z0-9_]{0,31}(&[a-z][a-z0-9_]{0,31}){0,9})?$` plus a uniqueness check.
- Declared query names are optional at call time; undeclared names are refused.
- New declarations:

| App | `deepLinks` | Used by |
| :-- | :-- | :-- |
| `contacts` | `["/person/:id", "/new?name&email"]` | Today reach-outs and dates, server agenda projections, contact notifications, calendar event sheet "Add to Contacts", inbound links |
| `eatwell` | `["/add?name&kcal&meal"]` | Quick add (M5-13) |

**Compatibility:** a shell on API 1.5 rejects a manifest that contains `?` in `deepLinks` (`verifyBundle` → `validateManifest`), so the republished Contacts and EatWell bundles must ship after the 1.6 APK is installed; an older shell logs `bundles.update_rejected` and keeps its copy (§13).

### 5.2 Bridge changes (API 1.6, additive)

| Item | Before | After |
| :-- | :-- | :-- |
| `nav.open` | Declared, `NOT_IMPLEMENTED`; params `{ link }` (≤ 512, `^superapp://`), scope `nav.open` | Implemented. Result `{}` once the target is opening. Errors: `SCOPE_DENIED`, `NOT_FOUND`, `INVALID_PARAMS`, `UNAVAILABLE`, `RATE_LIMITED` (§4.1) |
| SDK | No `nav.open` | `sa.nav.open(link)` |
| `app.getContext()` result | `{ appId, route, hosted }` | adds `openedBy?: string` (`<appId>`, `shell` or `android`); absent on a plain launch |
| `app.navigate` event payload | `{ route }` | `{ route, openedBy }` |
| `route` value | Path only | Canonical path plus the declared query, re-encoded by the shell (`URLSearchParams`), so Contacts' existing `/new?…` parsing keeps working |

`nav.open` is a static scope that also gates `nav.share` (`scopes.ts`); Contacts and `hello` already hold it, so they gain cross-app opens with no new consent (spec §Bridge API: `nav` = open, back, share under one scope).

### 5.3 Link parsing and routing rules (one module, used everywhere)

1. Form: `superapp://<appId>[/<path>][?<query>]`, at most 512 characters; `<appId>` as `ids.ts`; a fragment is refused.
2. `shell` links go to the fixed shell list only (M5-08). Other app ids must be installed; disabled or safe mode → `UNAVAILABLE`.
3. The root (`superapp://<app>` or `superapp://<app>/`) opens the app's home with no parameters and needs no declaration (Q-7 (a)).
4. Otherwise the path must match one declared pattern segment by segment (same count; literal equal; `:param` = `[A-Za-z0-9_-]{1,64}`); a trailing slash is ignored.
5. Query values are percent-decoded once, ≤ 200 characters, ≤ 10 parameters, no control characters, no duplicate names, names declared in the matched pattern. Values reach the app as strings and are rendered as text (existing lint).
6. Log line `nav.opened` or `nav.refused`: caller, target, matched pattern, code. Never parameter values or the raw link.
7. Loop guard: the same caller → target pair within 2 s is refused.
8. Callers: subapps (`nav.open`), Android (`appUrlOpen`, through `CapabilityBroker`, SA-C2), notifications, Today agenda and glances, the inbox, quick add and the calendar sheet (all `openedBy: 'shell'`). A link received before the shell is ready is routed once Today is shown; while signed out it is dropped with a toast.

### 5.4 `core_notifications` (inbox)

Existing synced collection (M1): `appId` (≤ 32), `title` (≤ 120), `body` (≤ 1000), `deepLink` (≤ 512), `readAt`, `targetDevice`, plus the synced-collection fields (version, soft delete, owner). Written only through `POST /api/sa/ops`, which accepts it already (field-based, `pb_hooks/lib/ops.js`).

| Field | Value written by the shell |
| :-- | :-- |
| record id | Deterministic from owner + `appId` + notification `id` (the projection pattern of ADR-011 #3), so a repost updates the same row (ADR-015 #4) |
| `appId` | The posting app |
| `title`, `body` | As composed by `notify/policy.ts` `compose` (what Android showed); ADR-015 copy rules keep health detail out of titles |
| `deepLink` | As posted (already limited to the posting app, T-48) |
| `readAt` | Set when opened from the inbox or from the Android notification |
| `targetDevice` | This device |
| **`at`** (new, date) | Delivery time after quiet hours; the inbox hides rows until then |
| **`channel`** (new, text ≤ 16) | `alerts`, `nudges`, `briefs` or `status` |

- **Migration:** additive `server/pb_migrations/<ts>_core_notifications_inbox.js` adds `at` and `channel`; no schema version bump (additive), no backfill (no rows exist).
- **Retention:** server cron removes rows 30 days after posting, read or not (Q-5 (a)); soft-deleted rows follow ADR-005's 14-day purge if sooner.
- **Data inventory:** THREAT_MODEL §D already lists the planned delta; Priya confirms before `3_BUILD`.

### 5.5 Log export (`diagnostics`)

Existing collection (M1, owner-only, no update rule): `device` (relation), `file` (zip only, ≤ 20 MB, protected), `summary` (≤ 5,000).

| Zip entry | Content |
| :-- | :-- |
| `logs.jsonl` | Shell log ring (500 entries, `shell.ts` `logs`) after the second redaction pass |
| `rejections.jsonl` | Rejected bridge calls: time, app id, method, code, message |
| `inspector.jsonl` | Bridge inspector entries (time, app id, direction, kind, method, ok, code, ms; no params exist in the entry type) |
| `health.json` | Shell version, API version, platform, WebView, reachability state (not the URL), Last start numbers, per-app state, versions and last error (the App manager table) |

- **Second redaction pass (T-73):** field allow-list (`ts`, `level`, `msg`, `appId`, `method`, `code`, `ms`, `state`, `version`, `from`, `to`, `previous`, `reason`, `channel`, `held`, `count`, `pattern`, `target`, `caller`); every other field is dropped. String values are scanned for URLs, email addresses and E.164 numbers and replaced (the patterns T-28 names; `logger.ts` matches keys only today, so this scan is new). Health values are never logged in the first place (ADR-010 #8).
- **`summary`:** counts per level, rejected-call count, app versions; no free text from apps.
- **Retention:** server cron removes rows 30 days after creation (THREAT_MODEL §D).
- The zip is built in the shell with `fflate`, already a shell dependency (`updates.ts` uses `unzipSync`).

### 5.6 App manager state (phone only)

- Read from `SubappUpdater` state (`current`, `previous`, `bad`, stored bundle `installedAt`, `sha256`) and the lifecycle (`state`, `lastError`, `handshakeMs`); built-in versions from the APK bundles.
- **New local preference:** `disabledApps` (list of app ids), read at start like `safeMode`. Not synced (a per-device choice).
- Bundle size: byte length of the stored entry HTML (published) or the built-in bundle.

## 6. Lo-fi wireframes (phone; Anansi's D03 decides layout, tokens and states)

```text
Settings → App manager                      App detail: EatWell
┌──────────────────────────────────┐        ┌──────────────────────────────────┐
│ ← App manager                    │        │ ← EatWell                        │
│ [ Check for updates ]            │        │ Running   0.7.0 · published      │
│ ──────────────────────────────── │        │ Built-in  0.6.1                  │
│ Contacts   0.6.0 published   ›   │        │ Previous  0.6.2 (roll back to)   │
│ EatWell    0.7.0 published   ›   │        │ Size      412 KB                 │
│   ⚠ last error 10:42             │        │ Needs SDK >=1.6 <2.0  ✓          │
│ Hello      1.1.0 built-in    ›   │        │ Last error  —                    │
│ Weather    0.1.0 built-in    ›   │        │ Never offered again: 0.6.3       │
│ Disabled: —                      │        │ [ Roll back to 0.6.2 ]           │
└──────────────────────────────────┘        │ [ Disable ]                      │
                                            └──────────────────────────────────┘
Inbox                                       Diagnostics → Export logs
┌──────────────────────────────────┐        ┌──────────────────────────────────┐
│ ← Inbox            [Mark all read]│        │ ← Export logs                    │
│ ● EatWell · 12:31                │        │ Included:                        │
│   Lunch not logged yet           │        │  · Shell log (last 500 lines)    │
│ ● Weather · 07:02                │        │  · Rejected calls (12)           │
│   Rain from 3 pm                 │        │  · Bridge inspector              │
│   Contacts · yesterday           │        │  · Versions and app states       │
│   Reach out to Ava               │        │ Not included: tokens, addresses, │
│ (empty: "Nothing yet. Apps'      │        │  numbers, health values          │
│  notifications appear here.")    │        │ [ Upload to my server ]          │
└──────────────────────────────────┘        │ [ Share ] (after upload)         │
                                            └──────────────────────────────────┘
Quick add (Today)
┌──────────────────────────────────┐        EatWell, opened prefilled
│ 550 cal chicken & rice           │        ┌──────────────────────────────────┐
│ [EatWell · 550 kcal]             │  ──▶   │ Quick add calories               │
│ [ Open in EatWell ]  [ Add item ]│        │ Meal [Lunch ▾]  Calories [550]   │
└──────────────────────────────────┘        │ Description [chicken & rice]     │
                                            │ [ Add to diary ]                 │
                                            └──────────────────────────────────┘
```

Where the inbox is entered from (Today header, Settings or both) is for Anansi's D03.

## 7. Input model notes (Profile: touch first, D-pad ready)

- Every control is a real `<button>` or link with a visible focus state; touch targets ≥ 48 px; no hover-only UI.
- Focus order. App manager: Back → Check for updates → each app row (top to bottom). App detail: Back → Roll back → Disable/Enable. Inbox: Back → Mark all read → rows (newest first). Export: Back → Upload → Share. Quick add: input → chips → Open in EatWell → Add item.
- When a sheet or page opens, focus moves to its heading; when it closes, focus returns to the control that opened it.
- Android Back closes the topmost surface (SA-U4). After a cross-app open, Back closes the target app and returns to the launcher, as today (Q-1 (a)); there is no back stack.
- Rollback and disable are one tap each, then a toast in the `aria-live` region (SA-U2); no `confirm()`.

## 8. Non-functional requirements

| Area | Requirement | Verified by |
| :-- | :-- | :-- |
| Speed | Inbound link to a usable target screen < 2 s cold, < 500 ms when the target is suspended | D10 on the Pixel |
| Speed | App manager and inbox render from local state in < 300 ms with 500 inbox rows | E2E timing (browser); D10 |
| Offline | Links, App manager, disable/enable and the inbox work offline; export and rollback state why they need the server | E2E offline cases |
| Accessibility | WCAG 2.1 AA on App manager, app detail, inbox, export and the EatWell prefilled sheet | axe in E2E |
| Motion and theme | ≤ 0.2 s, reduced motion honoured; light and dark tokens only (no new tokens without Jane) | D03; lint |
| Compatibility | Bridge API minor bump only (1.6); existing subapps unchanged unless they opt in | Contracts tests; E2E regression |
| Platform | No new Android permission; no new npm or native dependency | Step 0; `pnpm-lock.yaml` diff |
| Size | SDK stays within its size budget | CI "SDK size" |
| Logging | Every refused link logged (K1); no parameter values in logs (T-69) | Unit |

## 9. Security and privacy

- Threat rows **T-66..T-75** (THREAT_MODEL §C.11) are accepted for `2.5`; each has a control and a test mapped in §4. An independent review is still needed at `5_REVIEW` (Janus 4.1.0).
- New attack surface: an exported `superapp://` intent filter; cross-app `nav.open`; route parameters; notification text stored on the server; a log bundle that leaves the phone.
- Data inventory delta (THREAT_MODEL §D, planned): `core_notifications` inbox rows and `diagnostics` export records, owner-only, 30-day purge. **Priya to confirm before `3_BUILD`.** (§D review deferred to the Phase 2 milestone board review (Nick, 2026-12-03); not blocking the sprint.) This PRD adds two non-personal fields (`at`, `channel`) to the inbox rows.
- Spec §Security "Subapp isolation" is unchanged: links only navigate; subapps still cannot reach the network or each other's collections.

## 10. Rationale and constraints

- **Links before a bus.** No subapp declares `events` (`subapps/*/app.json`), and the one real cross-app flow (quick add → EatWell) is navigation with context. D-1 and D-2 (approved) defer the transports.
- **Prefilled, never silent (D-4).** Writes belong to EatWell (ADR-011 #4); the owner confirms with one tap. This also keeps T-66's rule "links only navigate".
- **One parser.** Today, notifications, the calendar sheet and the future `nav.open` each built routes their own way; one module makes T-67 testable in one place (B-1 in Sprint P2-2 Appendix D).
- **Manual rollback reuses `SubappUpdater.rollback()`**, so manual and automatic rollbacks share one tested path. T-74 asks for SHA-256 re-verification: the shell keeps the entry HTML, not the zip, so the check this PRD specifies is "the server still lists this version with the stored SHA-256" (M5-22). Jules and Mara to confirm that this meets T-74.
- **Spec deviations (recorded, not hidden):** M5 exit criteria "a bus event from app A reaches app B" and "a message written on the server arrives within 2 s" are deferred (D-1, D-2; M5 closes in parts, D-3). "A broken update auto-rolls back" is already met (§2). "Log export lands in `diagnostics`" is M5-28. Spec App manager "install … uninstall" and "manifest" display are not in the approved scope.
- **ADR-009 is Accepted** (Nick, 2026-12-03, Q-8); its pull path has run on the phone since 2026-11-28 and the App manager builds on it.

## 11. RAID log

| Type | Item | Owner |
| :-- | :-- | :-- |
| Risk | Republished Contacts/EatWell bundles reach a phone still on the API 1.5 APK and are rejected (manifest `?`) | Theo (release order, §13) |
| Risk | Inbound links are a new entry point for any app on the phone | Mara (T-66..T-71); Russ (E2E) |
| Risk | Redaction by pattern can miss a format; the allow-list is the main control | Mara (T-73) |
| Assumption | `@capacitor/app` `appUrlOpen` delivers links on cold start and while running with the `singleTask` activity | Jules (spike before build) |
| Assumption | The ops route accepts shell writes to `core_notifications` (field-based check) | Jules (integration test) |
| Dependency | Sprint P2-1 done (v0.1.0, M4 D10 PASS); D03 for App manager, inbox and EatWell prefill; Priya's §D confirmation | Janus |
| Decision | D-1..D-4 approved by Nick 2026-12-02 (Sprint P2-2 Plan §6) | Nick |
| **Decided (Nick, 2026-12-03)** | Q-1..Q-7 as recommended (§12); ADR-009 accepted (Q-8); PRD approved (Q-9) | Nick |
| **Decided (Nick, 2026-12-03)** | A-1: manual rollback to the built-in copy when no published previous version is kept (§12 Q-10); THREAT_MODEL T-74 amended for it | Nick |

## 12. Decisions (Nick, 2026-12-03)

Nick approved every Qz recommendation on 2026-12-03. The options are kept for the record. Q-10 is D03's decision A-1, decided by Nick later the same day.

| # | Question | Options | Qz recommendation | Cost of the other option | Decision |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Q-1 | After one app opens another, where does Android Back go? | (a) Close the app and return to the launcher, as today (SA-U4); `nav.back` stays unimplemented. (b) Return to the app that opened it; implement `nav.back` | **(a)** for P2-2. The two real flows start from Today (the launcher) or from another Android app | (b): a back stack in the shell, `nav.back`, more lifecycle tests, and SA-U4 changes | **Decided (Nick, 2026-12-03): (a).** Back closes the app and returns to the launcher; `nav.back` stays `NOT_IMPLEMENTED` |
| Q-2 | Should a version you roll back by hand be treated like a crashed one and never offered again? | (a) Yes, as ADR-009 #5 (a newer version still installs). (b) No, it is offered again at the next check. (c) (a) plus an "Allow again" button | **(a)**; reuses the tested rollback path | (b): the next check (≤ 6 h) reinstalls it; (c): one more control and state to test | **Decided (Nick, 2026-12-03): (a).** A version rolled back by hand is never offered again; a newer version still installs |
| Q-3 | Manual rollback while the server is unreachable? | (a) Refuse: T-74 allows only versions the server still lists. (b) Allow, to the locally kept version, and amend T-74 | **(a)**; keep the accepted control | (b): a T-74 amendment and a second review | **Decided (Nick, 2026-12-03): (a).** Refused while the server is unreachable; T-74 unchanged |
| Q-4 | Which notifications go into the inbox? | (a) Subapp `notify.post` only (approved scope). (b) Also the shell's own (daily reach-out reminder). (c) Also server pushes over ntfy (Weather warnings, the 7 pm brief), written by the server | **(a)** now; (b) and (c) as a Track S follow-up if you miss them | (b): small; (c): a server hook writes rows and de-duplicates with the phone | **Decided (Nick, 2026-12-03): (a).** Subapp `notify.post` only; (b) and (c) a Track S follow-up if missed |
| Q-5 | When do inbox items expire? | (a) 30 days after posting, read or not (THREAT_MODEL §D wording). (b) Unread items stay until read; cleared items 30 days after clearing (Sprint P2-2 §2 wording) | **(a)**: simplest, one purge rule | (b): unread rows can grow without limit; two rules to test | **Decided (Nick, 2026-12-03): (a).** 30 days after posting, read or not |
| Q-6 | What does "Share" send after a log export? | (a) A text summary (record id, versions, counts and the last redacted errors) through the existing share (title/text/url). (b) The zip file itself through the share sheet | **(a)**: no new plugin; the full zip is in `diagnostics` on your server | (b): a file-writing capability in the broker (likely `@capacitor/filesystem`, a new dependency) and a file share path | **Decided (Nick, 2026-12-03): (a).** A text summary through the existing share; no new plugin |
| Q-7 | May a link to an app's home (`superapp://weather`, `superapp://eatwell/`) open without the app declaring it? | (a) Yes, the root needs no declaration. (b) No, every path must be declared | **(a)**: server pushes and agenda projections already send root links; the root carries no parameters | (b): every subapp must declare `/` and be republished, or those pushes stop working | **Decided (Nick, 2026-12-03): (a).** The root needs no declaration |
| Q-8 | Accept ADR-009 (then `Proposed`), since manual rollback builds on it? | Accept now; or keep Proposed | **Accept** | None | **Decided (Nick, 2026-12-03): accepted.** ADR-009 status Accepted |
| Q-9 | Approve this PRD (SA-2026-005 v0.1) for Sprint P2-2? | Approve; approve with changes; defer | **Approve** once Q-1..Q-8 are answered | Deferring holds Sprint P2-2 (its gate P2) | **Decided (Nick, 2026-12-03): approved.** SA-2026-005 v0.2 approved for Sprint P2-2 |
| Q-10 (D03 A-1) | Manual rollback to the **built-in** copy when no published previous version is kept? | (a) Not offered: the button shows only with a kept published version. (b) Offer "Roll back to built-in x.y.z": the copy ships inside the signed APK, so no server check, works offline | **(b)** (Anansi, D03 §D) | (a): an owner on a first published version has no manual way back | **Decided (Nick, 2026-12-03): (b).** Shown only when no published previous version is kept and the built-in copy differs from the running version; App manager only; logged as a manual rollback to the built-in copy. Q-3's offline refusal applies to published targets only. THREAT_MODEL T-74 amended (built-in target: APK signature, no server check, allowed offline; every other control unchanged) |

## 13. Release and operations

1. Server: deploy the inbox migration and the purge hooks (`tools/deploy-server.ps1`) before installing the APK, so inbox writes have their fields.
2. APK (shell, bridge 1.6, intent filter): through the release pipeline (D12), signed; tested rollback = reinstall the previous APK (runbook). Additive changes only, so a rollback leaves inbox rows unused but harmless.
3. Subapps: after the APK is on the phone, publish Contacts and EatWell with their `deepLinks` and `sdk: ">=1.6 <2.0"` (`pnpm publish:subapp`, ADR-009). Their built-in copies in the APK carry the same manifests.
4. D10 on the Pixel: K3, K4, M5-07, M5-30.
5. Roadmap: M5 row records "links + owner view closed" with evidence; bus and relay stay open (D-3).

## 14. Governance

Sign-off: Qz (content), Anansi (D03), Mara (T-66..T-75, accepted for `2.5`; independent review at `5_REVIEW`), Priya (§D delta), Russ (D09), Nick (approval: given 2026-12-03, §12).

## Gate Self-Check (Qz 4.1.0)

| Gate item | Section | Present |
| :-- | :-- | :-- |
| KPIs (measurable, with target and source) | §1.3 | ☑ |
| Data Contract | §5 | ☑ |
| Lo-Fi Wireframe | §6 | ☑ |
| Input Model notes (focus order for touch, D-pad ready) | §7 | ☑ |
| NFRs | §8 | ☑ |
| Scope confirmation recorded in the header | Header (Nick, 2026-12-02, Sprint P2-2 Plan) | ☑ |

## Appendix: Change log

- 0.1 (2026-12-03): first draft for Nick's approval, scoped by Sprint P2-2 Plan §2 and D-1..D-4.
- 0.2 (2026-12-03): approved by Nick; Q-1..Q-7 decided as recommended (all option (a)), ADR-009 accepted (Q-8), PRD approved (Q-9); body updated to the decisions (§3.2, §4, §5, §7, §10, §11, §12).
- 0.2 build note (2026-12-03, Jules, branch `p2-2-s1-links`): S1 Links built to this version and to the DoR revisions (D03 copy and `aria-disabled`, D09 test names, T-74 amended). Bridge API 1.6, SDK 1.6.0, Contacts 0.6.0 and EatWell 0.7.0 with `deepLinks`; Hello (built-in bridge test app, never published) declares `/echo?text` without a version bump. **Not published** (no `published/` change): phones on API 1.5 reject the new manifests (§5.1) and the P2-1 gate is unmet. Body unchanged.
- 0.3 (2026-12-03): Nick decided D03 A-1 as recommended (option (b), §12 Q-10): manual rollback to the built-in copy when no published previous version is kept. M5-22 and the RAID log updated; T-74 amended in THREAT_MODEL. Nick also approved pushing Sprint P2-2 to PR #57. Workflow change (Nick, 2026-12-03): §D review deferred to the Phase 2 milestone board review (Nick, 2026-12-03), so §9's "Priya to confirm before `3_BUILD`" no longer blocks the sprint.
