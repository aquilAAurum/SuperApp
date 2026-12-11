# Sprint P2-7 Plan: Stride R1 "Log, Progress & Run" — Boston Marathon 2028 (Zero APK)

- **Doc ID:** D01 (Sprint Plan) · **Producer:** Janus / Qz (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Status:** **Approved** (Nick, 2026-12-08 — Boston Marathon 2028 North Star, distinct Strength progression vs World-Class Endurance Running, Onset Tracking, Goal-Horizon Impact, EatWell nutrition/weight insights, Flexible Day-Flipping & Weather Swaps; [`SA-2026-012`](../../features/SA-2026-012_Stride.md) v1.0)
- **Ship path:** **Zero APK** — PocketBase migration `1766800000_stride.js` + `core_nutrition_day` hook projection (`deploy-server.ps1`) + `subapps/stride` `0.1.0` bundle (`published/stride/stride-0.1.0.*`, `sync-subapps.ps1`). Zero new Android permissions (`ADR-010` R1 daily aggregates only; Health Connect sessions, two-way `core_training_day`, and Scale OCR locked for Phase 3).

---

## 1. Sprint Goal

Deliver **Stride R1 ("Log, Progress & Run")** as a manual-first, zero-APK subapp built around **Boston Marathon 2028**: distinct **Strength Progressive Overload** (prepopulated last weights + form/isolation cues), **World-Class Endurance Running** (cadence, VO2/VDOT, cardiac drift, 80/20 split, shoes), **4-State Onset Tracking** (tiredness/soreness/discomfort/pain + timing/location), **Goal-Horizon Impact & Flexible Day-Flipping** (zero harsh red reminders), **Weather Outdoor→Indoor Swaps**, **Weigh-In & EatWell Food-Log Insights** (`core_nutrition_day`), and secondary Garmin/Peloton file import.

---

## 2. Slices & Execution Order

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **Pre-Sprint** | `SA-2026-012` v1.0 (`Qz`), `Sprint_P2-7_Plan.md` (`Janus`), `p2-7/D04_Threat_Model_Delta.md` (`T-104..T-106b`), `p2-7/D09_Test_Plan.md` (`ST-1..ST-12`), `p2-7/D18_Privacy_Compliance.md` (`Priya`); plus `p2-7/D03_Design_Brief.md` (`Anansi`) | `docs/` | All governance docs validated & audited |
| **S1 — Schema, `core_nutrition_day` Projection, Strength Progression & Endurance Core** | Migration `1766800000_stride.js` (`stride_*` owner-only + server-derived read-only `core_nutrition_day` added to `SERVER_DERIVED` in `ops.js`); PocketBase hook projecting `eatwell_entries` + `eatwell_weights` → `core_nutrition_day`; `subapps/stride` scaffold (`app.json`); pure Strength **double-progression & auto-prepopulate engine** + built-in **Form & Muscle-Isolation cues**; pure **Endurance Running metrics** (cadence, VO2/VDOT marathon pace, cardiac drift `Pa:Hr`, 80/20 split, shoe mileage); pure **Garmin/Peloton secondary importer & dedupe** (`T-104`) | `server/pb_migrations/`, `server/pb_hooks/`, `subapps/stride/src/` | `ST-1`, `ST-2`, `ST-6`, `ST-9`, `ST-10`, `T-104`, `T-106b` unit & PocketBase integration green |
| **S2 — Onset Tracking, Goal-Horizon Impact, EatWell/Weather Insights & Stride UI** | 4-state **Onset Tracking** (`Tiredness`/`Soreness`/`Discomfort`/`Pain` + timing + accessible Body Map & list picker); fixed 28-day ACWR (`"Building baseline"` < 21d); **Boston Marathon 2028** macro-planner + **Flexible Day-Flipping** + deterministic **Goal-Horizon Impact calculator** (zero harsh red reminders!); **Weather Outdoor→Indoor Swap proposals** (`core_forecast`); **Weigh-In & Food-Log Insights** (`core_nutrition_day` 7/14-day weight trend, protein vs load, pre-long-run carb check); full manual-first Strength & Endurance UI (`main.ts`) with Priya D18 clinician disclaimer | `subapps/stride/src/` | `ST-3`, `ST-4`, `ST-9..ST-12`, `T-105`, `T-106` unit & typecheck green |
| **S3 — Today Glance, EatWell Link, Publish `0.1.0` & Full E2E/Axe** | Neutral Today glance (`core_glances`, `app_id: stride`) + today's soft-commitment session (`core_agenda`, `source_app: stride`); `"Open in EatWell"` (`nav.open("superapp://eatwell/")`); `pnpm publish:subapp stride` (`published/stride/stride-0.1.0.*`, ≤ 600 KB gzip, OSI licence verified); Playwright `apps/shell/tests/e2e/stride.spec.ts` covering Strength prepopulate/progression, Endurance metrics, Onset tracking, Goal-Impact flip, Nutrition insights, secondary CSV import, and axe WCAG 2.1 AA in Light & Dark | `subapps/stride/`, `published/stride/`, `apps/shell/tests/e2e/stride.spec.ts` | `ST-1..ST-12`, full CI green |

---

## 3. Governance & Cross-Model Roles (Core v4.1)

- **Gemini (`gemini-antigravity`):** `janus` (`D01`), `qz` (`SA-2026-012`), `mara` (`T-104..T-106b`), `priya` (`D18`), `russ` (`D09`), `jane` (independent audit & code review).
- **Claude Code (`claude-code`):** `anansi` (`p2-7/D03_Design_Brief.md`), `jules` (S1–S3 build & tests).
- **Merge gate (ADR-005):** Green CI, cross-model review, and Nick's explicit merge authorization.
