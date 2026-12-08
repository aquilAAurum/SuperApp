# Sprint P2-7 Plan: Stride R1 "Log & Plan" (Zero APK)

- **Doc ID:** D01 (Sprint Plan) · **Producer:** Janus / Qz (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Status:** Approved scope (Nick, 2026-12-07: Qz defaults locked — fixed 28-day ACWR, base-building default + 1-tap target event setup; [`Phase_2_Plan.md`](Phase_2_Plan.md), [`SA-2026-012`](../../features/SA-2026-012_Stride.md))
- **Ship path:** **Zero APK** — PocketBase migration `1766800000_stride.js` (`deploy-server.ps1`) + `subapps/stride` `0.1.0` bundle (`published/stride/stride-0.1.0.*`, `sync-subapps.ps1`). Zero new Android permissions (`ADR-010` R1 daily aggregates only).

---

## 1. Sprint Goal

Deliver **Stride R1 ("Log & Plan")** inside Supra so training logs (manual + Garmin/Peloton imports), daily readiness check-ins with an accessible body map, fixed 28-day ACWR & rule-based training proposals, and a neutral Today glance run cleanly offline and sync to the owner's Mini PC — with **zero APK changes**.

---

## 2. Slices & Execution Order

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **Pre-Sprint** | `Sprint_P2-7_Plan.md`, `SA-2026-012` status update, `p2-7/D04_Threat_Model_Delta.md` (`T-104..T-106`), `p2-7/D09_Test_Plan.md` (`ST-1..ST-8`), `p2-7/D18_Privacy_Compliance.md` (`Priya`), plus `p2-7/D03_Design_Brief.md` (`Anansi`) | `docs/` | All governance docs validated & audited |
| **S1 — Schema, Workout Log & Garmin/Peloton Import** | PocketBase migration `1766800000_stride.js` (`stride_activities`, `stride_workouts`, `stride_readiness`, `stride_recovery`, `stride_body_comp`, `stride_physiology`, `stride_goals`, `stride_settings`, owner-only via `/api/sa/ops`); `subapps/stride` scaffold (`app.json` passes `validateManifest`); pure Garmin (CSV, TCX, GPX, FIT) & Peloton CSV parsers + deterministic dedup engine (`|startA - startB| <= 120 s`, `|durA - durB| <= 15%`, compatible sports, idempotent `external_id`); manual cardio/strength workout logger + body-comp manual entry with Fit Profile image attachment (`files.upload`) | `server/pb_migrations/`, `subapps/stride/`, `tools/pb-integration.mjs` | `ST-1`, `ST-2`, `ST-6`, `T-104`, PocketBase integration + `pnpm check` green |
| **S2 — Readiness, Body Map, Fixed 28-Day ACWR & Proposals** | Daily readiness check-in (sleep 1–5, fatigue 1–5, front/back body map with accessible list picker, side L/R, severity 0–10, sharp/joint flag); fixed 28-day coupled ACWR engine (`7d / 28d`, hidden under 21 days as `"Building baseline"`); base-building default + 1-tap target event setup (`Base`/`Build`/`Peak`/`Taper`, 5–10% build cap, deload every 3–4 wks); rule-based adjustment proposals (*Accept* / *Keep plan* + mandatory Priya D18 clinician disclaimer on pain rules); read-only existing Health Connect daily aggregates | `subapps/stride/src/` | `ST-3`, `ST-4`, `T-105`, `T-106` unit & E2E pass |
| **S3 — Today Glance, EatWell Link & Publish `0.1.0`** | Write Today glance (`core_glances`, `app_id: stride`, neutral unless proposal/exception open) + today's planned session (`core_agenda`, `source_app: stride`, soft commitment); `"Open in EatWell"` `nav.open("superapp://eatwell/")` link; axe WCAG 2.1 AA across all screens (Light & Dark, body-map list alternative); `pnpm publish:subapp stride` (`published/stride/stride-0.1.0.*`, bundle ≤ 600 KB gzip) | `subapps/stride/`, `published/stride/`, `apps/shell/tests/e2e/stride.spec.ts` | `ST-1..ST-7`, full CI green |

---

## 3. Governance & Cross-Model Roles (Core v4.1)

- **Gemini (`gemini-antigravity`):** `janus` (`D01`), `qz` (`SA-2026-012`), `mara` (`T-104..T-106`), `priya` (`D18`), `russ` (`D09`), `jane` (independent audit & code review).
- **Claude Code (`claude-code`):** `anansi` (`p2-7/D03_Design_Brief.md`), `jules` (S1–S3 build & tests).
- **Merge gate (ADR-005):** Green CI, cross-model review, and Nick's explicit merge authorization.
