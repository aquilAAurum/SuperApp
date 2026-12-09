---
id: ADR-024
title: Recipe import proxy (Bridge API 1.8), M5 durable inter-app bus, core_recipes and shared dietary profile
status: Proposed
date: 2026-12-08
decided_by: nick
supersedes: []
---

# ADR-024: Recipe import proxy, durable inter-app bus and shared recipe data

Builds on ADR-003 (subapp isolation, `connect-src 'none'`), ADR-017 and ADR-023 (Mini PC server-side fetch and SSRF hardening via `feed-core.js`) and SA-2026-005 (M5 bus, `nav.open`). Source: [SA-2026-016](../features/SA-2026-016_Recipe_Book.md) (Approved, `RB-Q1..RB-Q6` locked by Nick, 2026-12-08) and the [Sprint P2-6 Plan](../sprints/phase-2/Sprint_P2-6_Plan.md) slices S2-S4. Drafted by Claude acting as Arthur; **awaiting acceptance by Nick**. Nothing here supersedes an ADR. Threat rows: `T-98..T-103` ([D04](../sprints/phase-2/p2-6/D04_Threat_Model_Delta.md)). Privacy: [D18](../sprints/phase-2/p2-6/D18_Privacy_Compliance.md) (Priya: Confirmed, subject to `T-96..T-103` tests). Test plan: D09 `RB-1..RB-10`.

## 1. Context

Recipe Book (`recipes`) must ingest recipes from web pages and YouTube, and cooperate with EatWell. Four constraints shape the answer:

- **Subapps cannot fetch (ADR-003)**, and the phone WebView makes no external requests. Page and video scraping must run on the Mini PC, reached through the shell.
- **Subapps cannot read each other's collections (T-15).** Recipe Book to EatWell needs either a projected read-only collection (EatWell pulls) or a message (Recipe Book pushes). The M5 PRD deferred `bus.*` ("bus later", D-1, D-2); this is the sprint that builds it.
- **A push must survive EatWell being closed.** A local-only bus would lose "Send to Grocery List" if EatWell is not running; delivery needs to be durable and idempotent.
- **One avoid list (`RB-Q6`).** Recipe Book and EatWell must never disagree on whether a dish is safe, so the trigger engine and the personal avoid list are shared, not copied.

## 2. Decisions

### 2.1 Recipe import (Bridge API 1.8)

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **Server route `POST /api/sa/recipes/import`**, guarded by `$apis.requireAuth("users")` (owner only). Body `{ url: string }`: `https:` only, ≤ **2048** characters. The route **returns a draft payload and never writes to the database**; the subapp's Draft Review sheet requires an explicit Save. Logic lives in `server/pb_hooks/recipes-import-core.js` (pure, Node-testable) beside the thin route in `recipes.pb.js`. | Keeps fetch and parsing on the Mini PC, testable without PocketBase; "propose, never blindly auto-save" (PRD §2). |
| 2 | **Bridge method `recipes.importUrl` (API 1.8).** A shell proxy: the subapp calls `recipes.importUrl({ url })`; the shell forwards to the route with the owner's session and returns the draft. The subapp keeps `connect-src 'none'`. The method is declared in `packages/contracts` first, then the SDK wrapper, then the shell handler (AGENTS.md rule 3). It is gated by a manifest-declared scope, shares the validation of #1 (so a bad URL is `INVALID_PARAMS` before any request), is rate-limited per app, and requires network (`UNAVAILABLE` offline). The API version moves **1.7 → 1.8**; `recipes` declares `sdk: ">=1.8 <2.0"`. | One narrow, typed door instead of network access for subapps. |
| 3 | **SSRF hardening reuses `feed-core.js` (T-98).** No new guard is written. Rules: `https:` only; reject IP literals, loopback, private and link-local ranges, Tailscale `100.64.0.0/10`, `.local`, `.ts.net`, userinfo and non-standard ports; **resolve DNS and check every address before connecting**; **max 3 redirects, each hop re-checked**; max body **2 MiB**; **10 s** timeout; generic UA `Supra-recipes/1.0 (self-hosted)`; **zero cookies, no `Authorization` and no Supra session** forwarded to the target. | The guard already survived ADR-017 and ADR-023; one implementation to audit. |
| 4 | **Extraction tiers (deterministic, zero AI keys, `RB-Q3`).** **Tier 1:** `schema.org/Recipe` from JSON-LD (including `@graph`), then Microdata and RDFa. **Tier 2 (heuristic HTML):** drop nav, ads and boilerplate, then lift ingredient and instruction blocks. **YouTube:** video metadata (title, channel, duration), the **description** (ingredients and steps are usually listed there) and **public captions** when present, with no YouTube API key. Optional "Clean up with AI" via `ai.chat` is R2 and out of scope here. The response states the tier used. | Covers about 85-90% of recipe sites deterministically; the owner always reviews. |
| 5 | **YouTube validation (T-100).** Accepted hosts: `youtube.com`, `www.youtube.com`, `m.youtube.com`, `youtu.be` (paths `watch`, `shorts`, short-link). The video id must match `^[A-Za-z0-9_-]{11}$`. Step timestamp links are **built by the server** as `https://youtu.be/<id>?t=<int>` (never copied from page text) and open through `launcher.open` (T-44, T-81). | A crafted link cannot smuggle a scheme or host into a step chip. |
| 6 | **Output is plain text (T-99).** The server strips all HTML, scripts, control characters and bidi overrides and returns UTF-8 strings only; numeric fields are coerced and bounded. The subapp renders with text nodes only (no `innerHTML`). Logs record status, parser tier and counts, **never** page text, URL query strings, notes, guests or dietary data. | Hostile pages and JSON-LD become inert text. |

### 2.2 M5 Durable Inter-App Bus

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 7 | **`bus.emit(topic, payload)` and `bus.on(topic, handler)` over a server-synced `core_events` collection** (owner-only, standard Supra metadata, written through `/api/sa/ops`, mirrored to the phone). An emit writes one event row; delivery is the mirror plus a live subscription while the receiver runs, and **catch-up on open** for events that arrived while it was closed. The bus is **durable**, not guaranteed-instant: a closed EatWell processes pending events the next time it starts. Cross-device relay through `core_messages` stays out of scope. | Reuses the proven sync path; no new transport; survives a closed receiver. |
| 8 | **Scoping (T-101).** The manifest declares `events.emits` and `events.listens`. `canEmit(appId, topic)` allows a subapp to emit **only topics under its own prefix** (`recipes.*` for `recipes`) and only topics it declared; `bus.on` is allowed only for declared `listens` topics. A subapp cannot spoof another app's topic, and the shell stamps `source_app` itself (never trusts the payload). EatWell declares `listens: ["recipes.menu.send", "recipes.groceries.send"]`. Built-in shell topics are unreachable to subapps. | Same ownership rule T-75 applies to links. |
| 9 | **Payload schemas and caps (T-101).** Every topic has an Ajv schema in `packages/contracts`, enforced in the shell on emit **and** by a server hook on write. `recipes.menu.send`: `{ transferId, targetDate, meal, eventTitle?, items: [{ recipeId, name, servings, nutrition? }] }`, **≤ 50** items. `recipes.groceries.send`: `{ transferId, sourceLabel, items: [{ qty?, unit?, name, aisle? }] }`, **≤ 200** items. Strings, numbers and enums are length- and range-bounded; unknown properties are rejected; total payload ≤ 64 KiB. A violation is `INVALID_PARAMS` and nothing is written. A **per-app rate limit** applies to `bus.emit`. | Bounds a flood or an oversized write before it reaches EatWell. |
| 10 | **Idempotency by `transferId`.** The sender generates a unique `transferId` per user action. EatWell records handled ids (in its own collection, a bounded set) and **ignores a repeated delivery**, so a replay, a double sync or a retry never writes two plan rows or doubles groceries. Receivers must be idempotent; the bus itself is at-least-once. | RB-6: duplicate `transferId` is ignored. |
| 11 | **Retention and ownership.** `core_events` is owner-only; rows are **purged after 30 days** by a scheduled server job (separate from the 14-day soft-delete purge of ADR-005, because events are not user-restorable). Event rows carry transfer payloads only (menus and groceries); they hold no guest names, dietary profile or recipe notes. Handled events are marked, not edited in place by subapps. | D18: the shortest retention that still covers a phone left closed for weeks. |
| 12 | **First consumers: `recipes.menu.send` and `recipes.groceries.send`.** EatWell turns a menu event into scaled `eatwell_plan` rows and a grocery event into `eatwell_groceries` via its existing `mergeIntoList()` and `aisleFor()`. After a send, Recipe Book may offer `nav.open` to `superapp://eatwell/plan` or `/groceries` (its own app only; no change to the router). The `recipes` manifest `events.emits` lists both topics. | Delivers `RB-Q4` and `RB-Q5` without cross-app data reads. |

### 2.3 Shared data and the nutrition package

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 13 | **`core_recipes`: server-projected, read-only.** A PocketBase hook (`recipes.pb.js`) rewrites `core_recipes` whenever `recipes_items` changes (id, title, yield, ingredients, per-serving nutrition, FODMAP and allergen flags, tags, favorite, source URL, `deleted`). `core_recipes` has **`null` create, update and delete rules**, and `/api/sa/ops` **refuses client writes** to it (T-102). EatWell declares scope `core.recipes.read` and lists recipes beside `eatwell_foods` and USDA SR28 **from its offline mirror**. Legacy `eatwell_recipes` is moved by a one-tap idempotent importer (`RB-Q2`), after which EatWell is read-only on recipes with an "Edit in Recipe Book" `nav.open` link. | EatWell pulls offline without reading another app's collection; one source of truth. |
| 14 | **`core_dietary_profile`: shared read/write (`RB-Q6`).** One owner record `{ avoid_ids: string[], updated_by }` readable and writable by `eatwell` and `recipes` through the scopes `core.dietary_profile.read` and `core.dietary_profile.write`, using the normal outbox and conflict policy (ADR-004). It is sensitive health preference data: never logged, never sent to a third party, never placed in `core_events` or the import route. Updating an avoidance in either app updates flags in both. | One avoid list, so the two apps cannot disagree. |
| 15 | **`@superapp/nutrition` workspace package.** The deterministic trigger engine (`triggers.ts`, `gut.ts`, swap hints) moves out of `subapps/eatwell/src/` into `packages/nutrition/`, consumed by `eatwell` and `recipes` and by the `core_recipes` projection hook where it computes flags. Matching rules, exceptions and conservative behaviour are **unchanged**: Monash FODMAP families (5), US Top-9 allergens, sensitivities and flare-safe status. It never auto-hides allergen warnings, a manual dietary note cannot suppress a badge, and the info sheet shows the mandatory disclaimer: *"Ingredient-scanning help only, not medical advice. Cannot detect cross-contamination, 'may contain' statements, or unlabelled packaged sub-ingredients."* (T-103, D18). Subapps import it as a bundled dependency (they remain single-bundle `srcdoc` apps); the existing EatWell tests move with it, unchanged. | `RB-4`: identical flags in both apps, with one test suite. |

## 3. Options considered

| Option | Verdict |
| :-- | :-- |
| **A. Shell proxy to a hardened server route, durable `core_events` bus, projected `core_recipes`, shared package (chosen)** | Keeps `connect-src 'none'`; delivers while the receiver is closed; one flag engine. |
| B. Give `recipes` network access to fetch pages from the WebView | Rejected: breaks ADR-003 and exposes the phone's IP and context to arbitrary sites. |
| C. Fetch client-side through a third-party scraping or AI service | Rejected: sends owner URLs to a third party and adds cost and keys (`RB-Q3`). |
| D. In-memory local bus only | Rejected: "Send to Grocery List" would be lost when EatWell is closed. |
| E. Let EatWell read `recipes_items` directly | Rejected: breaks T-15 collection isolation. |
| F. Subapp-written `core_recipes` | Rejected: two writers and a spoofing surface (T-102); the projection is derived data. |
| G. Copy `triggers.ts` into `recipes` | Rejected: the two engines would drift and the apps would disagree on safety (T-103). |
| H. Store the avoid list in each app and sync by bus | Rejected: conflicts and replay races for data that is one record (`RB-Q6`). |
| I. Auto-save imports without Draft Review | Rejected: messy sites and descriptions need owner verification. |

## 4. Consequences

- **Contracts, SDK, shell:** `packages/contracts` gains `recipes.importUrl`, `bus.emit`, `bus.on`, the topic schemas and API **1.8**; the SDK gains wrappers; the shell gains the import proxy, `canEmit`, the bus dispatcher and rate limit (`bus.test.ts`). No native plugin or Android permission is added by this ADR.
- **Server:** migration `1766700000_recipes_and_bus.js` (`core_events`, `recipes_*`, read-only `core_recipes`, `core_dietary_profile`); `recipes-import-core.js`, the import route, the projection hook and the 30-day purge; deployed with `deploy-server.ps1`.
- **Packages and subapps:** `packages/nutrition/`; `recipes` `0.1.0` (new) and `eatwell` `0.9.0` (consumes the package, `core_recipes`, the dietary profile and the two bus topics), published per ADR-009 with `published/` committed.
- **Tests and docs:** `recipes-import-core.test.ts` (SSRF, hostile HTML, YouTube adversarial URLs; `RB-1`, `RB-2`, `T-98..T-100`), `bus.test.ts` (spoof, schema, rate limit, `transferId`; `RB-6`, `RB-7`, `T-101`), PocketBase integration (`core_recipes` write refusal; `RB-8`, `T-102`), package tests (`RB-4`, `T-103`). `THREAT_MODEL.md` `T-98..T-103` close with them. D18's data inventory is unchanged by this ADR.
- **Known limits:** import needs the Mini PC and network (a saved recipe works offline; paste import is offline); delivery to a closed EatWell happens at its next open; flags are ingredient matching, not medical advice, and cannot see cross-contamination or unlabelled sub-ingredients; cross-device bus relay and `ai.chat` cleanup are not included.
- **Revisit** if import fails often on sites the two tiers miss (R2 AI cleanup), if events need cross-device relay, or if `core_events` volume makes the 30-day purge or the per-app rate limit too tight.
