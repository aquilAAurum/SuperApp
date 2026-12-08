# Super app: Sprint P2-4 Plan (Leave on time, Veridian Dark Mode & EatWell Groceries)

**Doc ID:** D01   ·   **Project Profile:** [`project-profile.md`](../../../project-profile.md)   ·   **From:** Qz (Product Manager, `gemini-antigravity`)   ·   **To:** Nick   ·   **Date:** 2026-12-07   ·   **Status:** **Approved** (Nick, 2026-12-07: P2-4 scope = Leave on time + Veridian 4th/default dark theme + EatWell dual Target & Shaw's grocery pills)

**Sprint Goal:** Time-critical items tell you when to leave (with fixed drive/prep times, Weather drive verdicts, exact-alarm departure alerts, and one-tap Maps Navigate), Supra gains the **Veridian** dark theme as its new default dark look (with Obsidian Dark still selectable), and **EatWell** grocery items launch directly into **Target** and **Shaw's** app searches — all shipping in one P2-4 APK + EatWell subapp update.

---

## 1. Prerequisites & Assumptions

| # | Prerequisite | Verified how | Status |
| :-- | :-- | :-- | :-- |
| P1 | Sprint P2-3 (Weather on Today, Today/Settings UX, The Aerie R1, Bridge API 1.7 `launcher.open` 2048-char `https:` cap) merged to `main` | PR #85, PR #86 (`dcbdd3d`), PR #87 (Aerie R1) | ☐ awaits Aerie R1 PR |
| P2 | Quick add already parses `+25m drive` / `+10m prep` into buffer blocks (`today/grammar.ts`, `today/service.ts`) | Verified in codebase | ☑ |
| P3 | `launcher.open` accepts `https:` URLs up to 2048 chars (API 1.7) and `geo:` up to 128 chars (`apps/shell/src/launcher/external.ts`) | Verified at `dcbdd3d` | ☑ |
| P4 | Android `AndroidManifest.xml` has no exact-alarm permission yet; `CapabilityBroker.ts` uses `allowWhileIdle` | Verified in `Phase_2_Sprint_Detail.md` R-2 | ☐ addressed by ADR-020 + S2 |
| P5 | Veridian PRD ([`SA-2026-015`](../../features/SA-2026-015_Veridian_Dark_Mode.md)) approved with Nick's `V-1`/`V-4`/`V-5` calls | Nick, 2026-12-07 | ☑ |

## 2. Active Scope

| # | ID | Slice | Feature / User Story | PRD / ADR | Track | State | Persona |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 1 | SA-2026-009 | **Pre-sprint (Leave-by)** | Draft & approve **ADR-020** (fixed drive & prep math `start − drive − prep`, phone-local drive time per calendar event E-3, `SCHEDULE_EXACT_ALARM` + inexact fallback, Navigate allowlist `google.navigation:` / `geo:`, auto-expiry, no routing provider Q-4); add Mara threat rows (`T-88..T-91`); draft D03 & D09 | ADR-020, `THREAT_MODEL.md` | F | `2_DESIGN` | Arthur (Claude) ADR-020; Anansi (Claude) D03; Qz/Mara/Russ (Gemini) review |
| 2 | SA-2026-015 | **Pre-sprint (Veridian)** | Commit `SA-2026-015_Veridian_Dark_Mode.md`; Anansi writes D03 final contrast-audited Veridian token table (`V-1..V-6`) | [SA-2026-015](../../features/SA-2026-015_Veridian_Dark_Mode.md) | F | `2_DESIGN` | Qz (Gemini) PRD; Anansi (Claude) D03; Jane/Mara (Gemini) audit |
| 3 | SA-2026-009 / SA-2026-011 | **S1 Leave-by on Today & EventSheet (APK)** | Today shows `"Leave 2:35 · 25m drive (fixed)"` on items with a drive time; inline edit + preset chips (`+10`, `+15`, `+25`, `+40 min`); add/edit fixed drive time on phone-calendar events in `EventSheet` (stored phone-local by event id, E-3); Weather's per-slot drive verdict surfaced when poor (`"Snow: allow extra time"`) | ADR-020, SA-2026-011 | F | `2_DESIGN` | Jules (Claude) builds; Jane/Mara/Russ (Gemini) review |
| 4 | SA-2026-009 / SA-2026-004 | **S2 Departure Alert & Navigate (APK)** | Departure alert on `alerts` channel at leave time (exact alarm when granted, stated inexact tolerance fallback if refused; bypasses quiet hours as time-critical per ADR-015; auto-expires at event start); **Navigate** action opens Google Maps (`google.navigation:` / `geo:`) to event location; Step 0 manifest allowlist updated | ADR-020, ADR-015 | F | `2_DESIGN` | Jules (Claude) builds; Jane/Mara/Russ (Gemini) review |
| 5 | SA-2026-015 | **S3 Veridian Dark Mode (APK)** | Implement `[data-theme='veridian']` token set in `apps/shell/src/styles/tokens.css`, default dark theme + 4th option in Settings → Display → Theme (`System`, `Veridian`, `Dark`, `Light`), `#1A1E17` system bars in Veridian (`#000000` in Obsidian Dark), subapps receive `'dark'`, CSP-safe texture/depth within P2-1 perf budget, axe-clean across all shell screens | [SA-2026-015](../../features/SA-2026-015_Veridian_Dark_Mode.md) | F | `2_DESIGN` | Jules (Claude) builds; Jane/Mara/Russ (Gemini) review |
| 6 | SA-2026-008 | **S4 EatWell Grocery Deep-Link Pills (Subapp)** | Add `"apps.launch"` to `subapps/eatwell/app.json` optional scopes; render compact **`Target`** and **`Shaw's`** pills on each grocery item row calling `launcher.open` with encoded `https:` store search App Links (`https://www.target.com/s?searchTerm=...` and `https://www.shaws.com/shop/search-results.html?q=...`) so Android opens the search directly inside the Target or Shaw's app (or browser fallback); bump EatWell version & `pnpm publish:subapp eatwell` | [SA-2026-008](../../features/SA-2026-008_EatWell.md) | S | `2_DESIGN` | Jules (Claude) builds; Jane/Mara/Russ (Gemini) review |

**Out of scope (logged):** Live traffic / routing providers (Q-4); Contacts v2 redesign (P2-5); Home-screen widget & status-bar chip (P2-6); Stride R1 (P2-7).

## 3. Workflow & Delivery Order

Core v4.1 + ADR-005 cross-model independence (CORE-08):
1. **Pre-sprint PR:** `ADR-020`, `SA-2026-015`, `THREAT_MODEL.md` (`T-88..T-91`), `D03_Design_Brief.md`, `D09_Test_Plan.md`, updated `Phase_2_Plan.md` / `Phase_2_Sprint_Detail.md`.
2. **Build PR 1 (S4 EatWell Grocery Pills — fast zero-APK win):** `subapps/eatwell` + `published/eatwell/` + E2E.
3. **Build PR 2 (S3 Veridian Dark Mode):** `tokens.css` + Settings Theme + system bars + axe E2E across all themes.
4. **Build PR 3 (S1 + S2 Leave-by, Departure Alert & Navigate):** Today/EventSheet leave-by + exact-alarm scheduling + Navigate allowlist + unit/E2E tests → **one combined P2-4 APK**.

## 4. Definition of Done (sprint)

- **Leave on time (`S1` + `S2`):**
  - Buffered items and phone-calendar events with a locally-saved drive time display `"Leave HH:MM · Nm drive (fixed)"`; preset chips (`+10`, `+15`, `+25`, `+40`) update leave time immediately; poor Weather drive verdict displays clearly.
  - Departure alert fires on `alerts` within 1 min of leave time (exact alarm) with phone locked, bypasses quiet hours, auto-expires at event start, and never leaks private titles beyond ADR-020's lock-screen rule.
  - **Navigate** opens Maps to the event location via allowlisted scheme; travel-day time-to-exit `< 15 s`.
- **Veridian Dark Mode (`S3`):** `VR-1..VR-5` passing; 0 axe-core WCAG 2.1 AA violations across Light, Obsidian Dark, and Veridian; cold-start & frame metrics within P2-1 baselines.
- **EatWell Grocery Pills (`S4`):** Every grocery item has accessible `Target` and `Shaw's` pills (`≥ 48px` tap target or compliant row action), properly URL-encoded `https:` targets via `launcher.open`, verified in unit + Playwright E2E + axe + Pixel check.
- **Hardening & Governance:** All required CI checks green; cross-model D08 review (`gemini-antigravity` reviewing `claude-code`); `THREAT_MODEL.md` `T-88..T-91` closed with tests.
