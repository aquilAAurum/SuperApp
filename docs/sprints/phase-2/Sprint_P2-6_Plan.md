# Sprint P2-6 Plan: Glanceable & Recipe Book R1 (1 Combined APK)

- **Doc ID:** D01 (Sprint Plan) · **Producer:** Janus / Qz (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Status:** Approved scope (Nick, 2026-12-07/08; [`Phase_2_Plan.md`](Phase_2_Plan.md), [`SA-2026-016`](../../features/SA-2026-016_Recipe_Book.md) `RB-Q1..RB-Q6` locked)
- **Ship path:** **1 combined APK** (shell + Kotlin widget + M5 durable bus + API 1.8 `recipes.importUrl` proxy) + PocketBase migrations/hooks (`deploy-server.ps1`) + `recipes` `0.1.0` & `eatwell` `0.9.0` subapp bundles (`sync-subapps.ps1`).

---

## 1. Sprint Goal

Pair the two Phase 2 platform-APK deliverables into a single Pixel install cycle (`RB-Q5`):
1. **Glanceable (`ADR-021`):** Surface the next upcoming block on the Android home screen (`AppWidgetProvider`) and via an opt-in lock-screen-redacted status-bar chip — refreshed strictly from phone data (`E-4`, no background sync).
2. **Recipe Book R1 (`SA-2026-016`, `ADR-024`):** Ship Supra's canonical `recipes` subapp (Web URL, YouTube URL, and offline Copy & Paste ingestion; shared `@superapp/nutrition` Monash FODMAP + US Top-9 Allergen flags; Gathering Event Planner with **Confirmed vs Maybe** menus & guest dietary cautions) wired two-way into **EatWell** (`core_recipes` offline pull + durable M5 bus `recipes.menu.send` / `recipes.groceries.send` push).

---

## 2. Slices & Execution Order

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **Pre-Sprint** | `Sprint_P2-6_Plan.md`, `p2-6/D04_Threat_Model_Delta.md` (`T-96..T-103`), `p2-6/D09_Test_Plan.md` (`P26-G1..G4`, `RB-1..RB-10`), `p2-6/D18_Privacy_Compliance.md` (`Priya`); plus `ADR-021`, `ADR-024` (`Arthur`) & `p2-6/D03_Design_Brief.md` (`Anansi`) | `docs/` | All governance docs validated, cross-model audited, ADRs accepted |
| **S1 — Glanceable (Kotlin Widget + Status-Bar Chip)** | Minimal redacted plaintext snapshot (`nextTitle`, `timeLabel`, `leaveBy`, `updatedAt`; zero notes/places/attendees); `SupraNextWidgetProvider.kt` (`AppWidgetProvider`, 30-min local refresh + agenda/resume updates); opt-in `StatusChip` ongoing notification on `status` channel (off by default, `VISIBILITY_PRIVATE`, lock screen shows only `"Leave 2:35"` or `"Next at 3:00"`); Settings → Display/Notifications toggle | `apps/shell/android/`, `apps/shell/src/native/CapabilityBroker.ts`, `apps/shell/src/today/snapshot.ts`, `Settings.svelte` | `P26-G1..G4`, `T-96`, `T-97`, Kotlin APK CI green |
| **S2 — Platform Enablers (API 1.8, Durable M5 Bus, `@superapp/nutrition`, Recipe Import Server)** | Extract shared `@superapp/nutrition` (`triggers.ts` + `gut.ts` + swap hints) consumed by both `eatwell` & `recipes`; implement M5 durable bus (`bus.emit` / `bus.on` over `core_events` with `transferId` dedupe & topic/payload schema checks); PocketBase migration `1766700000_recipes_and_bus.js` (`core_events`, `recipes_*`, read-only `core_recipes`, shared `core_dietary_profile`); SSRF-hardened `POST /api/sa/recipes/import` (`recipes-import-core.js` reusing `feed-core.js` for `schema.org/Recipe` JSON-LD, heuristic HTML, YouTube metadata + description + captions) + Bridge API 1.8 `recipes.importUrl` | `packages/nutrition/`, `packages/contracts/`, `packages/sdk/`, `apps/shell/src/bridge/`, `server/pb_migrations/`, `server/pb_hooks/` | `RB-1`, `RB-2`, `RB-4`, `T-98..T-102`, PocketBase integration + `pnpm check` green |
| **S3 — Recipe Book Core & Ingestion (`subapps/recipes` v0.1.0)** | Library (search, course/dietary/favorite filters), Cook View (serving scaler, checkable ingredients with inline FODMAP/allergen flags & swap hints, timestamped YouTube step links via `launcher.open`), offline Copy & Paste parser + `share.receive` (`text/plain`), Web URL & YouTube URL Draft Review editor, personal avoid list via `core_dietary_profile`, Priya D18 disclaimer | `subapps/recipes/` | `RB-3`, `RB-4`, `RB-10` unit & E2E/axe pass |
| **S4 — Gathering Event Planner & EatWell Two-Way Bridge** | Event Planner (Confirmed vs Maybe menu board by course, linked scaled recipes + free-text ideas, Guest Dietary Cautions & conflict coverage check, 1-tap promote/demote + Undo); Send to Menu (`recipes.menu.send`) & Send to Grocery List (`recipes.groceries.send`) + optional `nav.open` to EatWell; EatWell `0.9.0` pulls `core_recipes` offline alongside `eatwell_foods`/SR28 + ingests durable menu/grocery events + 1-tap `eatwell_recipes` migration; publish `published/recipes/` & `published/eatwell/` | `subapps/recipes/`, `subapps/eatwell/`, `published/recipes/`, `published/eatwell/`, `apps/shell/tests/e2e/` | `RB-5..RB-10`, full CI + combined P2-6 Debug APK green |

---

## 3. Governance & Cross-Model Roles (Core v4.1)

- **Gemini (`gemini-antigravity`):** `janus` (`D01`), `qz` (`SA-2026-016`), `mara` (`T-96..T-103`), `priya` (`D18` & `§D`), `russ` (`D09`), `jane` (independent audit & code review).
- **Claude Code (`claude-code`):** `arthur` (`ADR-021`, `ADR-024`), `anansi` (`p2-6/D03_Design_Brief.md`), `jules` (S1–S4 build & tests).
- **Merge gate (ADR-005):** Green CI, cross-model review, and Nick's explicit merge authorization before every merge.
