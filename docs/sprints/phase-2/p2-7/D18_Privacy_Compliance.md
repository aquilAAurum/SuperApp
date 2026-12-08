# Sprint P2-7 Privacy & Compliance Review: Stride R1 (D18)

- **Doc ID:** D18 (Legal / Privacy Compliance) · **Producer:** Priya (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-012`](../../../features/SA-2026-012_Stride.md) v1.0 R1 ("Log, Progress & Run" — Boston Marathon 2028, Zero APK), [`Sprint_P2-7_Plan.md`](../Sprint_P2-7_Plan.md).

## 1. Data Inventory Delta (`THREAT_MODEL.md` §D Confirmation — `SA-2026-012` S-11)

- **New personal health & training collections on Mini PC PocketBase + encrypted phone mirror (owner-only, writes via `/api/sa/ops`, soft-delete + 14-day purge per ADR-005):**
  - `stride_activities` (manual-first & secondary imported workouts: sport, category, duration, distance, HR/zones, cadence, VO2/VDOT, cardiac drift, load, power, running dynamics, shoe id, workout sensation onsets).
  - `stride_workouts` (strength templates & progressive overload set/rep/load/RPE logs, inline form cues, onset flags).
  - `stride_readiness` (daily sleep/fatigue 1–5, 4-state sensation onsets `tiredness`/`soreness`/`discomfort`/`pain` + timing + body-map L/R location + severity/sharp/joint flags, proposal acceptance state).
  - `stride_recovery` (daily rolled-up acute/chronic load & fixed 28-day ACWR).
  - `stride_body_comp` (manual weight/body-fat/muscle metrics + optional Fit Profile image id stored in owner-only `core_files`).
  - `stride_goals` (Boston Marathon 2028 target, pace/weight trajectory, periodization blocks), `stride_physiology` (VO2/VDOT/aerobic efficiency history), `stride_settings` (units, HR zones, shoes list, weather swap prefs).
- **Server-derived read-only projection (`T-106b`):**
  - `core_nutrition_day` (daily summary totals projected by PocketBase hook from `eatwell_entries` + `eatwell_weights` + `eatwell_settings`; owner-only read, `null` client write rules, `SERVER_DERIVED` in `ops.js`; contains numerical daily totals only — never meal notes or gut symptom logs).
- **Health Connect boundary (R1):** Reads **only** daily aggregates already approved in `ADR-010` — never stores raw Health Connect samples on the server, adds **zero** new Android permissions (ADR-010 amendment locked for Phase 3).
- **Logging & Today glance hygiene (`T-105`):** `sys.log` logs record counts and ids only (never HR, weight, calories, or pain text). Today glance never surfaces weight, body comp, or pain detail.

## 2. Pain, Form & Goal-Impact Disclaimers (`SA-2026-012` S-8, `T-106`)

- **Propose, never impose:** Every deload, swap, fueling cue, or progression bump is surfaced as an optional proposal (*Accept* / *Keep plan*), never silently enforced.
- **Mandatory clinician wording:** Any pain ≥ 7 or sharp/joint flag MUST display: *"If pain is sharp or lasts more than a few days, check with a clinician."* Stride never diagnoses injuries or prescribes medical treatment.
- **Transparent estimates:** Goal-Horizon Impact deltas (days/weeks toward Boston 2028 pace or goal weight) are clearly labelled as deterministic estimates from logged volume and weight trends.

## 3. Third-Party Dependency Licence Gate (`SA-2026-012 §10`)

- Any bundled FIT / GPX / TCX parsing library (or custom in-repo parser) MUST carry a permissive OSI licence (`MIT`, `BSD-2-Clause`, `BSD-3-Clause`, or `Apache-2.0`) and stay within the `≤ 600 KB` gzip single-file bundle budget.

## 4. Sign-Off
- **Status:** **CONFIRMED** for Sprint P2-7 R1 build entry, subject to `T-104..T-106b` tests and licence check in S1 PR review.
