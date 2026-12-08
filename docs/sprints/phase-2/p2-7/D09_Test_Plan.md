# Sprint P2-7 Test Plan: Stride R1 "Log & Plan" (D09)

- **Doc ID:** D09 (Test Plan) · **Producer:** Russ (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`Sprint_P2-7_Plan.md`](../Sprint_P2-7_Plan.md), [`SA-2026-012 §12`](../../../features/SA-2026-012_Stride.md) (`ST-1..ST-8`), [`D04_Threat_Model_Delta.md`](D04_Threat_Model_Delta.md) (`T-104..T-106`).

---

## 1. Test Cases (`ST-1..ST-8`)

| ID | Slice | Requirement | Verification |
| :--- | :--- | :--- | :--- |
| **ST-1** | S1/S3 | **Manifest & Bundle Budget:** `subapps/stride/app.json` passes `validateManifest`; single-file published bundle `published/stride/stride-0.1.0.*` ≤ 600 KB gzip; versions match; Step 0 passes; zero Android changes. | CI Step 0 + `tools/published.test.mjs` |
| **ST-2** | S1 | **Garmin & Peloton Import + Dedupe (`T-104`):** Parses Garmin CSV, TCX, GPX, FIT and Peloton `workouts.csv` fixtures; merges overlapping sessions (`|startA - startB| <= 120 s`, `|durA - durB| <= 15%`, compatible sports) preserving richest HR/power/class fields and counting load once; re-import is idempotent (`external_id`); rejects XXE/malformed/oversized hostile files cleanly. | Unit `subapps/stride/src/import.test.ts` & `dedup.test.ts` |
| **ST-3** | S2 | **Fixed 28-Day ACWR & Proposal Engine (`T-106`):** Computes 7d/28d ACWR (hiding ratio under 21 days as `"Building baseline"`); enforces 5–10% weekly build cap, deload weeks, base-building default + 1-tap target event setup; triggers exact proposals for mild/moderate soreness, ACWR > 1.5, 3-day soreness ≥ 4, and pain ≥ 7 / sharp / joint flag with mandatory clinician disclaimer. | Unit `subapps/stride/src/engine.test.ts` |
| **ST-4** | S2 | **Offline Readiness Check-In & Body Map:** Completing sleep/fatigue + front/back body map (or list picker) saves one `stride_readiness` record through ops, works offline, displays proposal card with *Accept* / *Keep plan* and clinician wording on pain ≥ 7. | Playwright E2E `apps/shell/tests/e2e/stride.spec.ts` |
| **ST-5** | S2/S3 | **WCAG 2.1 AA & Body-Map Accessibility:** Today, Log, Plan, Trends, and Check-in pass `axe-core` in Light & Dark (`reducedMotion: 'reduce'`) with zero horizontal scroll at 360 px / 130% font; body map has full keyboard/screen-reader list alternative. | Playwright + `axe-core` E2E `stride.spec.ts` |
| **ST-6** | S1 | **Server Enforcement (`T-105`):** PocketBase migration `1766800000_stride.js` applies cleanly; `/api/sa/ops` accepts owner writes and rejects direct API or cross-owner writes to `stride_*`. | PocketBase integration (`tools/pb-integration.mjs`) |
| **ST-7** | S3 | **Today Glance, Agenda & EatWell Link (`T-105`):** Today shows neutral Stride glance (only highlighting when a proposal/exception is open), soft-commitment session on agenda, and `"Open in EatWell"` launches `superapp://eatwell/` cleanly via `nav.open`. | Playwright E2E `stride.spec.ts` & `today.spec.ts` |
| **ST-8** | S3 | **Time-to-exit (< 15 s):** Open Supra → Check in → lock in < 15 s on Pixel. | Manual Pixel D10 walkthrough |
