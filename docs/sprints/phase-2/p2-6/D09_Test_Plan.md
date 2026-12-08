# Sprint P2-6 Test Plan: Glanceable & Recipe Book R1 (D09)

- **Doc ID:** D09 (Test Plan) · **Producer:** Russ (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`Sprint_P2-6_Plan.md`](../Sprint_P2-6_Plan.md), [`SA-2026-016`](../../../features/SA-2026-016_Recipe_Book.md) (`RB-1..RB-10`), [`D04_Threat_Model_Delta.md`](D04_Threat_Model_Delta.md) (`T-96..T-103`).

---

## 1. Glanceable Acceptance (`P26-G1..G4`)

| ID | Slice | Requirement | Verification |
| :--- | :--- | :--- | :--- |
| **P26-G1** | S1 | **Minimal widget snapshot (`T-96`):** Snapshot writer emits only `{ nextTitle (<= 60), timeLabel, leaveBy?, updatedAt }` for the single next upcoming block (empty state when none); zero notes, locations, attendees, or contacts; cleared on `Shell.signOut()`. | Unit `apps/shell/src/today/snapshot.test.ts` |
| **P26-G2** | S1 | **Android `AppWidgetProvider`:** Compiles cleanly in CI Kotlin APK build; reads phone-local snapshot only (no network, E-4); updates on agenda write, resume, and Android 30-min cadence; tap launches Today (`superapp://shell/`). | CI `Android debug APK` + Pixel D10 walkthrough |
| **P26-G3** | S1 | **Opt-in status-bar chip (`T-97`):** Off by default in Settings; when toggled on, posts ongoing `status`-channel notification with `VISIBILITY_PRIVATE` and lock-screen public text `"Leave 2:35"` (or `"Next at 3:00"`) only; clears on event start or toggle off. | Unit `status-chip.test.ts`; E2E `settings.spec.ts` + axe |
| **P26-G4** | S1 | **Pixel lock-screen check:** Widget shows next block without opening Supra; locked screen displays zero private titles/places on the status chip. | Manual Pixel D10 checklist |

---

## 2. Recipe Book R1 Acceptance (`RB-1..RB-10`)

| ID | Slice | Requirement | Verification |
| :--- | :--- | :--- | :--- |
| **RB-1** | S2 | **Web URL import & SSRF (`T-98`, `T-99`):** `schema.org/Recipe` JSON-LD extracts title, yield, ingredients, steps, nutrition into Draft Review; heuristic fallback handles plain HTML; SSRF inputs (`127.0.0.1`, `100.64.x.x`, `.ts.net`, `http://`, `file://`, userinfo) are rejected; HTML/script/bidi stripped. | Unit `server/tests/unit/recipes-import-core.test.ts`; PocketBase integration |
| **RB-2** | S2 | **YouTube URL import (`T-100`):** `watch`, `youtu.be`, `shorts`, and Share-to-Supra extract title, description ingredients/steps (or caption transcript fallback), and valid `https://youtu.be/<id>?t=<int>` timestamp links; invalid hosts/IDs refused. | Unit `recipes-import-core.test.ts` with recorded fixtures |
| **RB-3** | S3 | **Offline Copy & Paste (`T-99`):** Pasted recipe text parses 100% offline into structured `qty`/`unit`/`name` ingredients and steps, shows Draft Review, and saves cleanly offline. | Subapp unit `subapps/recipes/src/model.test.ts`; Playwright E2E (offline) |
| **RB-4** | S2/S3 | **Shared `@superapp/nutrition` FODMAP & Allergen engine (`T-103`):** Both `recipes` and `eatwell` flag all 5 Monash FODMAP families, US top-9 allergens, sensitivities, and flare-safe status identically; highlights offending lines with swap hints & displays Priya D18 disclaimer. | Package unit `packages/nutrition/src/triggers.test.ts`; E2E `recipes.spec.ts` & `eatwell.spec.ts` |
| **RB-5** | S4 | **Gathering Event Planner:** Create event with headcount & guest dietary restrictions, add linked scaled recipes + free-text ideas under **Confirmed** vs **Maybe**, 1-tap promote/demote with Undo, and verify per-guest dietary conflict & coverage summary. | Subapp unit + Playwright E2E `recipes.spec.ts` |
| **RB-6** | S2/S4 | **Durable push — Send to Menu (`T-101`):** `bus.emit('recipes.menu.send', { durable: true, ... })` persists in `core_events`; EatWell ingests scaled `eatwell_plan` row(s) both live and on next open; duplicate `transferId` is ignored; topic spoofing refused. | Bridge unit `bus.test.ts`; PocketBase integration; cross-app E2E |
| **RB-7** | S2/S4 | **Durable push — Send to Grocery List (`T-101`):** Single recipe or Event Planner Confirmed host dishes (excluding "Guest bringing", optional Maybe/pantry checkboxes) emit `recipes.groceries.send`; EatWell merges quantities & aisles into `eatwell_groceries`, where `Target` & `Shaw's` pills work. | Bridge unit + cross-app E2E |
| **RB-8** | S2/S4 | **EatWell offline pull (`core_recipes`, `T-102`):** Saving/editing a recipe projects into read-only `core_recipes` (ops rejects client writes); EatWell Plan & Add-Food pickers list `core_recipes` alongside `eatwell_foods` and USDA SR28 offline. | PocketBase integration + EatWell E2E |
| **RB-9** | S4 | **Legacy `eatwell_recipes` 1-tap migration (`RB-Q2`):** Copies existing `eatwell_recipes` into Recipe Book idempotently without duplicating records or breaking `eatwell_plan` history. | Unit + migration E2E |
| **RB-10** | S3/S4 | **Accessibility & reflow:** Library, Detail/Cook, Draft Review, and Event Planner pass `axe-core` WCAG 2.1 AA in Light & Dark (`reducedMotion: 'reduce'`) with zero horizontal scroll at 360 px / 130% font. | Playwright + `axe-core` E2E |
