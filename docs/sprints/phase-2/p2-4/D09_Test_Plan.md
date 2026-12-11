# Test Plan: Sprint P2-4 (Leave on time, Veridian Dark Mode & EatWell Groceries)

- **Doc ID:** D09   · **Producer:** Russ (QA & Test Engineer, `gemini-antigravity`)   · **Date:** 2026-12-07
- **Sprint Plan:** [`../Sprint_P2-4_Plan.md`](../Sprint_P2-4_Plan.md) (Approved 2026-12-07)
- **PRDs & ADRs:** [`SA-2026-009_Today_Home.md`](../../../features/SA-2026-009_Today_Home.md), [`SA-2026-015_Veridian_Dark_Mode.md`](../../../features/SA-2026-015_Veridian_Dark_Mode.md), [`SA-2026-008_EatWell.md`](../../../features/SA-2026-008_EatWell.md), [`ADR-020_Leave_By_And_Departure_Alerts.md`](../../../adr/ADR-020_Leave_By_And_Departure_Alerts.md)
- **Threat Model:** [`THREAT_MODEL.md`](../../../../THREAT_MODEL.md) (`T-44`, `T-88..T-91`)

---

## 1. Slice S1 & S2: Leave on time (`ADR-020`)

| ID | Requirement / Criterion | Test layer | Exact test / verification |
| :-- | :-- | :-- | :-- |
| P24-L1 | Leave-by math: `leave = start − driveMin − prepMin` using fixed times only (Q-4) | Unit | `apps/shell/src/today/leave.test.ts`: handles drive only, drive + prep, midnight boundary, zero/invalid inputs |
| P24-L2 | Today displays `"Leave HH:MM · Nm drive (fixed)"` on buffered items and surfaces poor Weather drive verdict (`"Snow: allow extra time"`) | Unit + E2E | `leave.test.ts` + `today.spec.ts`: verify Today row renders leave time & poor-weather drive verdict |
| P24-L3 | Inline edit & preset chips (`+10`, `+15`, `+25`, `+40 min`) in `EventSheet` work for both Supra items and phone-calendar events (stored phone-local by event id, E-3, never synced to server) | Unit + E2E | `calendar/service.test.ts` + `today.spec.ts`: adding/editing drive time updates Today immediately, persists across reload, emits zero server ops for phone-calendar events |
| P24-L4 | Departure alert scheduled on `alerts` channel at leave time; bypasses quiet hours (ADR-015); auto-expires at event start (`T-89`); redacted lock-screen text (`"Time to leave"`) | Unit | `apps/shell/src/notify/departure.test.ts`: assert channel `alerts`, quiet-hours bypass, `timeoutAfter` = start time, `visibility: private`, no attendee/note leakage |
| P24-L5 | Exact-alarm permission (`SCHEDULE_EXACT_ALARM`, `T-88`): checks `canScheduleExactAlarms()`, falls back gracefully to inexact `allowWhileIdle` with user-visible notice when denied; Step 0 manifest allowlist updated | Unit + Step 0 + Pixel D10 | `notify/departure.test.ts` + Step 0 check + Pixel D10 (alarm fires within 1 min locked & idle; graceful fallback when OS permission revoked) |
| P24-L6 | Navigate action (`T-90`): opens Maps via allowlisted scheme (`geo:` / `google.navigation:`), URL-encodes location, enforces 128-char cap, refuses scheme/newline/quote injection & `intent:` | Unit + Pixel D10 | `apps/shell/src/launcher/external.test.ts` adversarial cases + Pixel D10 Maps launch |

## 2. Slice S3: Veridian Dark Mode (`SA-2026-015`, `VR-1..VR-5`)

| ID | Requirement / Criterion | Test layer | Exact test / verification |
| :-- | :-- | :-- | :-- |
| VR-1 | Settings → Theme offers `System`, `Veridian` (default dark), `Dark` (Obsidian), `Light`; fresh install resolves to Veridian; selection persists across reload | Unit + E2E | `apps/shell/src/core/theme.test.ts` + `settings.spec.ts` |
| VR-2 | Zero `axe-core` WCAG 2.1 AA violations across Today, Week, QuickAdd, EventSheet, ContactSheet, Apps, Settings hub & all sub-screens in Veridian, Dark, and Light (with `reducedMotion: 'reduce'` before theme switches) | E2E + axe | `settings.spec.ts` + `today.spec.ts` |
| VR-3 | Every Veridian token pair meets ≥ 4.5:1 text / ≥ 3:1 non-text contrast (incl. timeline green & copper `+` glyph) | Unit | `apps/shell/src/core/theme.test.ts` contrast check |
| VR-4 | Subapps receive `theme: 'dark'` when Veridian is active; Android system bars use `#1A1E17` in Veridian and `#000000` in Obsidian Dark | Unit + E2E | `core/theme.test.ts` + `settings.spec.ts` |
| VR-5 | Reduced motion sets transition duration to `0s`; cold-start & local-write frame times stay within P2-1 baseline | E2E + Pixel D10 | `today.spec.ts` + Pixel Diagnostics check |

## 3. Slice S4: EatWell Grocery Deep-Link Pills (`SA-2026-008`, `T-91`)

| ID | Requirement / Criterion | Test layer | Exact test / verification |
| :-- | :-- | :-- | :-- |
| P24-G1 | Store URL builder strips quantities/notes, encodes item name with `encodeURIComponent`, emits only fixed `https://www.target.com/s?searchTerm=` and `https://www.shaws.com/shop/search-results.html?q=` URLs, includes zero calories/meal/health info (`T-91`) | Unit | `subapps/eatwell/src/plan.test.ts` (normal names, quotes/ampersands/spaces, injection attempts) |
| P24-G2 | Each grocery row renders accessible **`Target`** and **`Shaw's`** pills (`aria-label="Search <item> at Target"` / `"Search <item> at Shaw's"`), triggers `launcher.open` with `apps.launch` consent, meets WCAG 2.1 AA at 360px & 130% font scale | E2E + axe | `apps/shell/tests/e2e/eatwell.spec.ts` (assert both pills, `launcher.open` target URL, zero axe violations) |
| P24-G3 | Pixel check: tapping `Target` or `Shaw's` on a grocery item opens that item's search inside the Target / Shaw's app (or browser fallback) | Pixel D10 | `uat` / Pixel D10 run |
