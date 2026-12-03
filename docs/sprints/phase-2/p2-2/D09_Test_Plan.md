[QA Lead / Test Strategist] - [Russ]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (S1 and S2 build), Janus

## Test Plan: Sprint P2-2, SA-2026-005 links and owner view (Doc ID D09)

> Prepared by Claude acting as Russ, from [SA-2026-005](../../../features/SA-2026-005_App_Manager_Bus.md) v0.2 (approved 2026-12-03), [D03](D03_Design_Brief.md) and [THREAT_MODEL.md](../../../../THREAT_MODEL.md) §C.11–C.12 as amended 2026-12-03, at `556c9b7`. Gate (Russ 4.0.0): every PRD acceptance criterion, every D03 Input Model Contract path and every High threat maps to an automated test or a named manual check. Nothing here is claimed as passing (CORE-01); results go in D10 with CI run links.

### A. Context
| Field | Value |
| :-- | :-- |
| Project / Profile | [`project-profile.md`](../../../../project-profile.md) |
| Sprint | P2-2 (S1 Links, S2 Owner view) |
| Artifact under review | S1 and S2 PRs (branches `p2-2-s1-links`, `p2-2-s2-owner`): PR # ☐ · SHA ☐. Built and run locally on the local integration branch `p2-2-integration` (S1 + S2 trial merge `e454b3e` + DoR `c8dd493`; not pushed, no PR) |
| Evidence | CI `ci.yml` jobs (Step 0, lint, typecheck, unit, E2E + axe, PocketBase integration, Android build) for the PR head ☐ |
| Gate deviation | Build started before P2-1 D10 PASS ([Plan §2 Scope changes](../Sprint_P2-2_Plan.md)). Pixel rows (§E) run only after P2-1 D10 is PASS and the P2-2 debug APK may be installed |

### B. Summary
**Coverage status:** all 28 acceptance criteria (M5-01..M5-15, M5-20..M5-31, M5-40) are mapped to an automated test; nine also have a Pixel row in §E (M5-05, M5-07, M5-09, M5-13, M5-21, M5-23, M5-25, M5-28, M5-30), as do K3 and K4. No threat in §C.11–C.12 is High; all twelve rows are mapped anyway. One criterion is **tightened** by the threat model: M5-29 also covers national-format phone numbers, JWTs and `superapp://` links (T-73 amendment).

Levels: **Unit** (Vitest, in CI "unit"), **E2E** (`apps/shell/tests/e2e`, Playwright, hermetic, PocketBase mocked, axe-core), **Integration** (`server/tests/integration/server.test.ts`, real PocketBase, CI), **Step 0** (`tools/validate.mjs`), **Pixel** (manual, §E, Nick runs, Russ records). "new" = the test file or case does not exist at `556c9b7`; the build creates it under the name given (the PRD's names). Where the build put a test somewhere else, or under another name, §D.8 gives the actual location; it wins over the planned one in §D.1–D.7.

### C. Learning & Preference Signal (populated by Janus after Nick's decision)
| Field | Value |
| :-- | :-- |
| Human_Preference_Rating | Pending Nick |
| Eval case | ☐ (only if NO or FAIL) |

### D. Test Cases

#### D.1 S1 Links (SA-2026-005 §4.1)

| AC | Criterion (short) | Level | Test | Notes |
| :-- | :-- | :-- | :-- | :-- |
| M5-01 | `deepLinks` may declare query names; bad patterns rejected; all manifests still pass | Unit + Step 0 | `packages/contracts/src/contracts.test.ts` "deepLinks query names" (new): accepts `/add?name&kcal&meal`, `/person/:id`; rejects `/add?Name`, `/add?a&a`, `/add?`, `/add?a#b`, 11 names. Step 0 "published/ subapp bundles are intact" and manifest validation of `subapps/*/app.json` | Uniqueness is a separate check from the regex: test it on its own |
| M5-02 | One parser: link → (app, route) or refusal | Unit | `links.test.ts` (new), table-driven, one row per case in the AC: declared path, `:param`, trailing slash, root, 65-char segment, 201-char value, 11 params, control char, `..`, `%2e%2e`, `%252F`, HTML value (returned as text), fragment, undeclared name, duplicate name, unknown app; plus 513-char link and `superapp://<app>` root without declaration (Q-7) | Every refusal case asserts the code |
| M5-03 | `nav.open` opens the target on the route with `openedBy`; running target gets `app.navigate` | Unit + E2E | `apps/shell/src/bridge/router.test.ts` `nav.open` cases (new); `links.spec.ts` (new) "nav.open opens the target with openedBy" and "a running target receives app.navigate instead of restarting" | Fixture app holding `nav.open` (bridge test app) |
| M5-04 | Typed refusals, one log line each, no parameter values | Unit | `router.test.ts`: `SCOPE_DENIED`, `NOT_FOUND` (unknown app, not installed, undeclared path), `INVALID_PARAMS`; `apps/shell/src/core/core.test.ts` "link log carries pattern, not values" (new, T-69) | Assert the log entry has caller, target, pattern, code and no raw link |
| M5-05 | Safe mode or disabled target → `UNAVAILABLE`, nothing opens | E2E + Pixel | `links.spec.ts` "links are refused in safe mode", "links to a turned-off app are refused" (new, T-66), "the turned-off toast opens the App manager (D03 §C.4)" (the toast's action); **P2-2-4** | |
| M5-06 | Loop guard: same caller → target within 2 s → `RATE_LIMITED` | Unit | `router.test.ts` "loop guard" (new, T-70), fake clock: 1.9 s refused, 2.1 s allowed, other target allowed | |
| M5-07 | Inbound `VIEW` link opens the route with `openedBy: 'android'`; undeclared path → toast, logged, nothing opens | E2E + **Pixel** | `links.spec.ts` simulated `appUrlOpen` (new); **P2-2-1**, **P2-2-2** | Toast copy from D03 §C.4 |
| M5-08 | Inbound links reach only navigation-only shell routes; "Logged it" only from the notification callback | Unit | Inbound router cases in `links.test.ts` (new, T-71): `superapp://shell/` → Today; `/person/<id>` → sheet with no action run; any other shell path refused and logged | Assert no outbox op after the sheet opens |
| M5-09 | One `VIEW` filter (DEFAULT, BROWSABLE, scheme `superapp`) on the `singleTask` main activity; no permission, no new dependency | Step 0 | `tools/validate.mjs` intent-filter allow-list check (new) and the existing permission allow-list; CI `pnpm-lock.yaml` unchanged for new packages (dependency review) | |
| M5-10 | Opening any declared link never writes | E2E | `links.spec.ts` "an inbound link never writes" (new, T-66): for every pattern declared by built-in subapps, open it and assert no outbox op and no non-GET server request | Iterate the manifests, not a hand list |
| M5-11 | T-75: agenda/glance `deep_link` must point at `source_app`; Today opens `source_app` only | Unit + E2E | `router.test.ts` agenda/glance ownership (new): foreign link → `INVALID_PARAMS`, own link and empty allowed; `today.spec.ts` "a foreign agenda link opens its own app" (new) | Includes `superapp://<source>` without slash |
| M5-12 | Contacts declares `/person/:id`, `/new?name&email`; EatWell `/add?name&kcal&meal`; versions and `sdk >=1.6` bumped; republished | Step 0 + E2E | Step 0 manifest validation of `subapps/*/app.json`; `contacts.spec.ts` regression (Today, notification and calendar sheet still open the card and the prefilled form) | **Republish deferred** by the gate mitigation (no change to `published/` until P2-1 D10 PASS); this row closes with the publish |
| M5-13 | "550 cal chicken & rice" → chip and "Open in EatWell" → EatWell sheet prefilled; meal from text or `mealForHour`; no `eatwell_entries` op until "Add to diary"; no agenda item | Unit + E2E + **Pixel** | `apps/shell/src/today/grammar.test.ts` calorie cases (new: "550 cal", "550 kcal", "550 calories", meal words, no false hit on "5 cal st" style text); `quickadd.spec.ts` "calories open EatWell prefilled" (new); `eatwell.spec.ts` "prefilled sheet writes nothing until Add to diary" (new); **P2-2-3** (K3) | |
| M5-14 | EatWell rejects bad prefill values without failing | Unit | EatWell route parser test in `subapps/eatwell/src/model.test.ts` (new cases): `kcal=0`, `10001`, `abc` → empty Calories; 121-char description cut to 120; unknown meal → `mealForHour` | |
| M5-15 | EatWell off or missing → chip shows, "Open in EatWell" unavailable with reason; agenda add still works | E2E | `quickadd.spec.ts` "EatWell off: Open in EatWell explains why" (new): button has `aria-disabled="true"` and the reason text (D03 §C.3); "Add to agenda" creates the item | |

#### D.2 S2 Owner view (SA-2026-005 §4.2)

| AC | Criterion (short) | Level | Test | Notes |
| :-- | :-- | :-- | :-- | :-- |
| M5-20 | App manager lists each app with state, versions, source, rollback target, size, SDK range and fit, last error, never-offered list; values match `summary()` and lifecycle | E2E + axe | `updates.spec.ts` "App manager shows every installed app" (new; moves the `settings-subapps` assertions); axe on App manager and App detail | Seed one app with a last error and one with an unmet SDK range |
| M5-21 | One-tap rollback 1.2.0 → 1.1.0: running copy closed with toast; next open runs 1.1.0; log `reason: 'manual'`; 1.2.0 never offered again; newer still installs | Unit + E2E + **Pixel** | `apps/shell/src/host/updates.test.ts` "manual rollback" (new); `updates.spec.ts` "roll back by hand from the App manager" (new); **P2-2-6** | Pixel row needs two published versions: runs only after the mitigation lifts |
| M5-22 | No button without a target; server must still list target with the stored SHA-256; refused offline | Unit | `updates.test.ts` rollback cases per amended T-74: same hash → ok; delisted → refused; other hash → refused; unreachable → refused "Needs your server"; target on never-offered list → refused; stored manifest invalid → refused; list fetched fresh (a cached list is not used) | Nick picked D03 A-1 (b) on 2026-12-03: row M5-22 A-1 below |
| M5-22 A-1 | Built-in target (D03 A-1, Nick 2026-12-03; T-74 amended): offered only when a published version runs, no published previous version is kept and the built-in copy differs; no server check, works offline; logged as manual to `builtin`; the version rolled back from is never offered again | Unit + E2E | `updates.test.ts` "manual rollback to the built-in copy (D03 A-1…)" (new): offline with no list call, logged, never offered again, not offered with a kept published version / no built-in copy / built-in running, offered after a crash rollback; `app-manager.test.ts` row case (new); `updates.spec.ts` "roll back by hand to the built-in copy, offline, when no published version is kept (D03 A-1)" (new) | Pixel: P2-2-6 step 4 |
| M5-23 | Turn off / on: hidden from launcher and Apps, session ended, links `UNAVAILABLE`; persists across restart; safe mode overrides | Unit + E2E | `apps/shell/src/host/lifecycle.test.ts` "disabled apps persist" (new); E2E in `updates.spec.ts` or `links.spec.ts` "turned-off app is hidden and refuses links, also after reload" (new) | Reload the page to simulate restart |
| M5-24 | Each subapp `notify.post` writes one inbox row via ops; repost updates and marks unread; refused post writes nothing; `notify.cancel` removes; shell's own notifications do not write | Unit | `apps/shell/src/notify/handlers.test.ts` inbox cases (new); deterministic record id test | Q-4 (a): assert the reach-out reminder writes no row |
| M5-25 | Inbox: due rows newest first; tap marks read and opens the link (`openedBy: 'shell'`); Android tap marks read; Mark all read; works offline | E2E + axe + **Pixel** | `inbox.spec.ts` (new): ordering, hidden until `at`, tap → read + route, Mark all read, offline from the mirror; axe; **P2-2-5** for the Android-notification tap | |
| M5-26 | Inbox rows removed 30 days after posting, read or not | Integration + Unit | `server/tests/integration/server.test.ts` "core_notifications purge" (new); unit purge function test (new, server unit) | Boundary: 29 d 23 h kept, 30 d removed |
| M5-27 | Another user cannot list or read `core_notifications` or `diagnostics` | Integration | `server.test.ts` "core_notifications owner-only", "diagnostics owner-only" (new, T-72) | Second user in the fixture |
| M5-28 | Export shows contents, uploads one `diagnostics` record (`device`, zip, `summary`); offline disabled "Needs your server" | E2E + Integration | `diagnostics.spec.ts` (new): contents list, one upload request, offline state; `server.test.ts` "diagnostics create by owner" (new) | |
| M5-29 | Export redaction (tightened by T-73) | Unit | `apps/shell/src/diagnostics/export.test.ts` "M5-29 export redaction (T-73 amended)" (planned as `apps/shell/src/core/export.test.ts`; built here): seeded session token, password field, full server URL, `superapp://` link with parameters, email, E.164 **and** national-format numbers, JWT, health value → none in any zip entry, `summary` or share text; ISO `ts`, versions, durations and 15-char record ids survive; non-allow-listed fields dropped; rejection `message` scanned | **Required control for S2** (THREAT_MODEL M-2) |
| M5-30 | Share opens the share sheet with the text summary only; no zip, token or URL | Unit + **Pixel** | Unit "share summary" (new): text built per D03 §C.5, `url` field absent, passes the redaction scan; **P2-2-7** | |
| M5-31 | `diagnostics` rows removed 30 days after creation | Integration + Unit | `server.test.ts` "diagnostics purge" (new); unit purge (new) | |

#### D.3 Bus guard (SA-2026-005 §4.3)

| AC | Criterion | Level | Test |
| :-- | :-- | :-- | :-- |
| M5-40 | `bus.emit|on|off|request` still `NOT_IMPLEMENTED`; `since: 'M5'` kept | Unit | Existing `contracts.test.ts` and `router.test.ts` `NOT_IMPLEMENTED` cases, unchanged; add `bus.*` to the router's not-implemented table if it is not listed (check at review) |

#### D.4 KPIs (SA-2026-005 §1.3)

| KPI | Test |
| :-- | :-- |
| K1 refused links logged 100 % | M5-04 unit; `links.test.ts` asserts a log line per refusal case |
| K2 zero writes from opening a link | M5-10 E2E |
| K3 quick add → EatWell logged < 15 s | **P2-2-3** (Pixel, stopwatch, median of 3) |
| K4 inbound link < 2 s cold, < 500 ms suspended | **P2-2-1** (Pixel) |
| K5 rollback in 1 tap | M5-21 E2E (one click on "Roll back") |
| K6 zero personal values in an export | M5-29 unit |

#### D.5 Threats (THREAT_MODEL §C.11, §C.12; none High)

| Threat | Test |
| :-- | :-- |
| T-66 hostile inbound link acts | M5-05, M5-10 E2E; D03 source line on prefilled sheet checked in `eatwell.spec.ts` |
| T-67 parameter injection | M5-01, M5-02 unit |
| T-68 confused deputy | M5-03 unit (`openedBy` delivered for each caller kind) |
| T-69 personal data in link logs | M5-04 `core.test.ts` |
| T-70 link flood / loop | M5-06 unit |
| T-71 inbound to acting shell routes | M5-08 unit; rollback not reachable from a link: `links.test.ts` "no shell route reaches the App manager actions" (new) |
| T-72 inbox text on server | M5-26, M5-27 integration |
| T-73 export leaks | M5-29, M5-30 unit |
| T-74 manual rollback | M5-22 unit (amended cases) |
| T-75 foreign agenda/glance links | M5-11 unit + E2E |
| T-76 network state leak | `device-handlers.test.ts` "device.network never returns the VPN flag" (new); `reachability.test.ts` (existing) |
| T-77 wrong network answer | `reachability.test.ts` (existing); P2-1 D10 F-3 |

#### D.6 Input Model Contract paths (D03 §C.2)

Automated: one Playwright test per screen in the spec named, driving **keyboard only** (`Tab`, `Shift+Tab`, `Enter`, `Escape`) and asserting the focused element's accessible name in order, focus on open, and focus return on close.

| Screen | Automated | Manual |
| :-- | :-- | :-- |
| Settings System rows (Inbox, App manager) | `updates.spec.ts` "keyboard order: Settings → App manager" (new) | P2-2-8 |
| Today header Inbox button (only when unread) | `inbox.spec.ts` "header button appears with unread and is in order" (new) | P2-2-8 |
| App manager, App detail | `updates.spec.ts` "keyboard order: App manager and detail; focus returns to the row" (new) | P2-2-8 |
| Inbox | `inbox.spec.ts` "keyboard order and focus return" (new) | P2-2-8 |
| Export logs | `diagnostics.spec.ts` "keyboard order: Upload → Share; focus moves to Share after upload" (new) | P2-2-8 |
| Quick add (calories) | `quickadd.spec.ts` "keyboard order with calories: What → Open in EatWell → … → Add to agenda" (new) | P2-2-8 |
| EatWell prefilled sheet | `eatwell.spec.ts` "prefilled sheet focus: heading, Back, Meal, Calories, Description, Add to diary" (new) | P2-2-8 |
| `aria-disabled` reasons reachable | `quickadd.spec.ts` (M5-15) and `updates.spec.ts` offline rollback: the control is focusable and announces its reason | P2-2-8 |

#### D.7 Non-functional (SA-2026-005 §8)

| Area | Test |
| :-- | :-- |
| WCAG 2.1 AA | axe in `updates.spec.ts` (App manager, detail), `inbox.spec.ts`, `diagnostics.spec.ts` (export), `eatwell.spec.ts` (prefilled sheet), `quickadd.spec.ts` (calorie block) |
| Render < 300 ms with 500 inbox rows | `inbox.spec.ts` timing with 500 seeded rows (browser figure, recorded, not a gate); P2-2-5 notes the phone feel |
| Offline | E2E offline cases in M5-22, M5-23, M5-25, M5-28 |
| No new permission or dependency | M5-09 Step 0; CI dependency review |
| SDK size | CI "SDK size budget" after `sa.nav.open` lands |
| No `alert`/`confirm`/`prompt` | Lint (existing) and the E2E dialog guard |
| API minor bump only | `contracts.test.ts` API version 1.6; E2E regression suites unchanged |

#### D.8 As built: actual test locations (Jules, 2026-12-03, `p2-2-integration`)

Recorded from the code, not from a run; results go in D10 with CI run links (CORE-01). Paths are from the repository root; `e2e/` is `apps/shell/tests/e2e/`.

| AC / item | Unit | E2E / Integration / Step 0 |
| :-- | :-- | :-- |
| M5-01 | `packages/contracts/src/contracts.test.ts` "deepLinks query names"; `tools/published.test.mjs` "manifests in the repository (API 1.6)" | Step 0 manifest validation |
| M5-02 | `apps/shell/src/links/links.test.ts` "parseLink" | — |
| M5-03 | `apps/shell/src/bridge/router.test.ts` "nav.open (API 1.6)"; `packages/sdk/src/sdk.test.ts` "nav.open sends the link…" | `e2e/links.spec.ts` "nav.open opens the target with openedBy", "a running target receives app.navigate instead of restarting" |
| M5-04, K1 | `router.test.ts` "refuses with %s, logged with caller and code and no value (M5-04)"; `apps/shell/src/core/core.test.ts` "link redaction" › "link log carries pattern, not values"; `links.test.ts` "K1: every refusal is logged…" | — |
| M5-05 | `links.test.ts` "M5-05: safe mode or a disabled target → UNAVAILABLE, nothing opens" | `e2e/links.spec.ts` "links are refused in safe mode", "links to a turned-off app are refused", "the turned-off toast opens the App manager (D03 §C.4)" |
| M5-06 | `router.test.ts` "loop guard (M5-06, T-70)…"; `links.test.ts` "loop guard…" | — |
| M5-07 | — | `e2e/links.spec.ts` "an Android link opens the card cold with openedBy android; an undeclared one is refused with a toast" |
| M5-08, T-71 | `links.test.ts` "inbound router: shell routes", "no shell route reaches the App manager actions" | — |
| M5-09 | — | `tools/validate.mjs` check "Main activity intent filters are allow-listed; one superapp:// VIEW filter (SA-2026-005 M5-09)" |
| M5-10, K2 | — | `e2e/links.spec.ts` "an inbound link never writes" (declared patterns only; app roots excluded, see open item W-1 in [README](README.md)) |
| M5-11 | `router.test.ts` "agenda/glance deep-link ownership" | `e2e/today.spec.ts` "a foreign agenda link opens its own app" |
| M5-12 | — | Step 0 manifest validation; `e2e/contacts.spec.ts` regression. Publish deferred (open item P-1) |
| M5-13 | `apps/shell/src/today/grammar.test.ts` "quick add calorie cases"; `subapps/eatwell/src/model.test.ts` "route parser /add" | `e2e/quickadd.spec.ts` "calories open EatWell prefilled"; `e2e/eatwell.spec.ts` "prefilled sheet writes nothing until Add to diary" |
| M5-14 | `subapps/eatwell/src/model.test.ts` "route parser /add" | `e2e/eatwell.spec.ts` "a bad prefill value leaves Calories empty" |
| M5-15 | — | `e2e/quickadd.spec.ts` "EatWell off: Open in EatWell explains why" |
| M5-20 | `apps/shell/src/host/app-manager.test.ts` "App manager rows (SA-2026-005 M5-20)" | `e2e/updates.spec.ts` "App manager shows every installed app (M5-20)" (axe on list and detail) |
| M5-21, K5 | `apps/shell/src/host/updates.test.ts` "manual rollback (SA-2026-005 M5-21, M5-22, T-74 amended)" | `e2e/updates.spec.ts` "roll back by hand from the App manager (M5-21)" |
| M5-22, T-74 | `updates.test.ts` "manual rollback…" and "refuses a version already marked never-offered-again by a crash rollback" | `e2e/updates.spec.ts` "offline: Roll back is aria-disabled with its reason and changes nothing (M5-22, Q-3)" |
| M5-22 A-1 (built-in target) | `updates.test.ts` "manual rollback to the built-in copy (D03 A-1, Nick 2026-12-03; T-74 amended)" (4 cases); `app-manager.test.ts` "offers the built-in copy only when…(D03 A-1)" | `e2e/updates.spec.ts` "roll back by hand to the built-in copy, offline, when no published version is kept (D03 A-1)" (no `subapps` list request at tap time) |
| M5-23 | `apps/shell/src/host/lifecycle.test.ts` "disables one app: ends its session, refuses launches, survives safe mode and re-registration (M5-23)" | `e2e/updates.spec.ts` "turned-off app is hidden from the launcher and stays off after reload (M5-23)" |
| M5-24 | `apps/shell/src/notify/handlers.test.ts` "notify.post writes the inbox (SA-2026-005 M5-24)" | `e2e/inbox.spec.ts` "a subapp's notify.post lands in the inbox; the shell's own test notification does not (M5-24, Q-4)"; `server/tests/integration/server.test.ts` "M5-24 core_notifications takes inbox rows…". Repost after purge and the reach-out reminder are not covered (open items N-1, N-2) |
| M5-25 | `apps/shell/src/notify/inbox.test.ts` "inbox (SA-2026-005 M5-25, M5-26)" | `e2e/inbox.spec.ts` "notification inbox (M5-25)" (ordering, hidden until due, tap, Mark all read, offline, axe) |
| M5-26 | `server/tests/unit/owner-core.test.ts` "owner view retention" › "M5-26 removes inbox rows 30 days after posting…" | `server.test.ts` "M5-26 core_notifications purge and M5-31 diagnostics purge…" |
| M5-27, T-72 | — | `server.test.ts` "M5-27 core_notifications owner-only…", "M5-27 diagnostics owner-only…" |
| M5-28 | — | `e2e/diagnostics.spec.ts` "log export (M5-28)"; `server.test.ts` "M5-28 diagnostics create by owner…" |
| M5-29, K6, T-73 | **`apps/shell/src/diagnostics/export.test.ts`** "M5-29 export redaction (T-73 amended)" (national-format numbers by heuristic, open item R-1) | — |
| M5-30 | `export.test.ts` "M5-30 share summary (Q-6 (a), D03 §C.5)" | `e2e/diagnostics.spec.ts` "shows the contents, uploads one diagnostics record, then shares the text summary only" |
| M5-31 | `owner-core.test.ts` "M5-31 removes diagnostics records 30 days after creation" | `server.test.ts` "M5-26 … and M5-31 diagnostics purge…" |
| M5-40 | `router.test.ts` "bus.* and nav.back stay NOT_IMPLEMENTED (M5-40)" | — |
| T-76 | `apps/shell/src/bridge/device-handlers.test.ts` "reports device info without the device name, plus battery and network" (asserts the exact `{ connected, type }` shape, so no VPN flag; no separately named case) | — |
| D.6 keyboard paths | — | Built: `e2e/quickadd.spec.ts` "keyboard order with calories…", `e2e/eatwell.spec.ts` "prefilled sheet focus…". Added 2026-12-03 (open item K-1 closed): `e2e/updates.spec.ts` "keyboard order: Settings → App manager, App manager and detail; focus returns to the row (D09 §D.6, D03 §C.2)" (covers the Settings System rows too), `e2e/inbox.spec.ts` "keyboard order and focus return (D09 §D.6, D03 §C.2)" (from the Today header button and from Settings; Mark all read keeps focus), `e2e/diagnostics.spec.ts` "keyboard order: Upload → Share; focus moves to Share after upload and returns to Export logs (D09 §D.6, D03 §C.2)". Keys: `Tab`, `Shift+Tab`, `Enter`; `Escape` is not wired on these screens. The Today header row has no separate traversal test (the inbox test opens from the header button and checks focus returns to it) |

### E. Pixel rows to append to the next D10 (Part 7, Sprint P2-2)

Run after P2-1 D10 is PASS (gate P1), with the P2-2 debug APK from the merged S1 + S2 CI run and the server migration deployed (SA-2026-005 §13 step 1). Rows P2-2-6 and the M5-12 publish need the subapp-publish mitigation lifted.

| ID | Check · Standard | Steps | Expected | Sev | PASS/FAIL | Evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| P2-2-1 | Inbound link from another app, cold and warm · M5-07, K4 | 1. In Contacts, open any person; note the id from Diagnostics → Bridge inspector or the server. 2. Swipe Supra away. 3. From the mini PC, send an ntfy test push with click URL `superapp://contacts/person/<id>` (runbook ntfy section), or on a computer `adb shell am start -a android.intent.action.VIEW -d "superapp://contacts/person/<id>"`. 4. Tap the push. Stopwatch from tap to the card usable. 5. Repeat with Supra in Recents (Contacts suspended). 3 runs each | The contact card opens (no other screen first). Cold median **< 2 s**; warm median **< 500 ms**. Diagnostics error log has no entry | High | | cold ☐/☐/☐ s · warm ☐/☐/☐ ms |
| P2-2-2 | Undeclared link refused · M5-07, T-66 | Same as P2-2-1 with `superapp://contacts/secret/1` and with `superapp://nosuchapp/` | Toast "Supra can't open that link."; nothing opens; Diagnostics shows `nav.refused` with target and code, **no** link text | High | | screenshot ☐ |
| P2-2-3 | Quick add calories → EatWell · M5-13, K3 | 1. Today → +. 2. Type `550 cal chicken & rice`. 3. Tap **Open in EatWell**. 4. Check Meal, Calories 550, Description "chicken & rice". 5. Tap **Add to diary**. Stopwatch from step 1 to the diary showing the entry. 3 runs (delete the entries after) | Chip "EatWell · 550 kcal"; sheet prefilled with the source line "From Supra quick add…"; **before** step 5 nothing is in the diary or the Sync centre outbox; median **< 15 s** | High | | ☐/☐/☐ s |
| P2-2-4 | Links refused in safe mode and for a turned-off app · M5-05, M5-23 | 1. Settings → Safe mode on; repeat P2-2-1 step 3–4. 2. Safe mode off; App manager → Contacts → **Turn off**; repeat. 3. Restart Supra; check Contacts is still off and hidden in Apps. 4. **Turn on** | 1: toast "Safe mode is on, so apps can't open." 2: toast "Contacts is off. Turn it on in App manager." Nothing opens in either. 3: still off after restart. 4: back on Apps | High | | ☐ |
| P2-2-5 | Inbox from a real notification · M5-24, M5-25 | 1. Let EatWell (or Hello) post a notification (Settings → Send a test notification uses the shell, so use an app's own reminder). 2. Today header shows the Inbox button with 1. 3. Tap the Android notification. 4. Open Inbox | The row exists with app, title, time; after step 3 it is read and the header button is gone; tapping the row opens the same screen; inbox opens without a visible wait | Medium | | ☐ |
| P2-2-6 | Manual rollback on the phone · M5-21, M5-22, K5 | Needs two published versions of one app (after the mitigation lifts). 1. App manager → the app → **Roll back to x.y.z**. 2. Open the app. 3. Turn Tailscale off and try again on another app with a kept version. 4. With Tailscale still off, on an app running its first published version (no previous kept): **Roll back to built-in x.y.z** | 1: one tap; toast names both versions; 2: runs x.y.z (title or Diagnostics). 3: Roll back explains "Needs your server" and nothing changes. 4: works offline; toast "… rolled back to built-in x.y.z …"; the app runs its built-in version | High | | ☐ |
| P2-2-7 | Log export and share · M5-28, M5-30, T-73 | 1. Diagnostics → **Export logs** → **Upload to my server**. 2. **Share summary** → share to a notes app or an email draft to yourself (do not send). 3. Read the text. 4. On the mini PC, open the `diagnostics` record in the PocketBase admin, download the zip, search it for your server host name, `@`, `superapp://` and a known contact's number | One record created; shared text matches D03 §C.5; **no** host name, URL, email, phone number or token in the text or in the zip (search returns nothing) | High | | ☐ |
| P2-2-8 | Input model on the phone · D03 §C.2 | With a Bluetooth keyboard (or `adb shell input keyevent` 19–23, 66, 4), traverse: Settings System rows, App manager, App detail, Inbox, Export logs, quick add with calories, EatWell prefilled sheet. Then TalkBack once over the inbox and App detail | Order matches D03 §C.2; focus always visible; focus returns to the opener on Back; unavailable buttons are reachable and announce their reason | Medium | | ☐ |
| P2-2-9 | No new permission · M5-09 | Android Settings → Apps → Supra → Permissions; compare with the P2-1 list | Same list as P2-1 | Medium | | ☐ |

From: Russ
