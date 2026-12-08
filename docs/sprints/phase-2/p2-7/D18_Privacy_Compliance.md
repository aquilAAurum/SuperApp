# Sprint P2-7 Privacy & Compliance Review: Stride R1 (D18)

- **Doc ID:** D18 (Legal / Privacy Compliance) · **Producer:** Priya (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-012`](../../../features/SA-2026-012_Stride.md) R1 ("Log & Plan", zero APK), [`Sprint_P2-7_Plan.md`](../Sprint_P2-7_Plan.md).

## 1. Data Inventory Delta (`THREAT_MODEL.md` §D Confirmation — `SA-2026-012` S-11)

- **New personal health & training collections on Mini PC PocketBase + encrypted phone mirror (owner-only, writes via `/api/sa/ops`, soft-delete + 14-day purge per ADR-005):**
  - `stride_activities` (canonical deduplicated workouts: sport, start, duration, distance, HR avg/max, load, kcal, power, cadence, Peloton class meta, source ids).
  - `stride_workouts` (strength templates & set/rep/load/RPE logs).
  - `stride_readiness` (daily sleep/fatigue 1–5, regional soreness 0–10 + sharp/joint flag, proposal acceptance state).
  - `stride_recovery` (daily rolled-up acute/chronic load & ACWR).
  - `stride_body_comp` (manual weight/body-fat/muscle metrics + attached Fit Profile image id stored in owner-only `core_files`).
  - `stride_goals`, `stride_physiology` (schema placeholder for R2), `stride_settings`.
- **Health Connect boundary (R1):** Reads **only** daily aggregates already approved in `ADR-010` (steps, active kcal, exercise minutes, sleep minutes, resting HR, weight) — never stores raw Health Connect samples on the server, adds **zero** new Android permissions.
- **Logging & Today glance hygiene (`T-105`):** `sys.log` logs record counts and ids only (never HR, weight, body fat, or soreness text). Today glance never surfaces body-comp numbers or medical/soreness detail.

## 2. Pain & Injury Advice Rules (`SA-2026-012` S-8, `T-106`)

- **Propose, never impose:** Every deload, swap, or region lockout is surfaced as an optional proposal with factual reasons (*Accept* / *Keep plan*).
- **Mandatory clinician wording:** Any pain ≥ 7 or sharp/joint flag MUST display: *"If pain is sharp or lasts more than a few days, check with a clinician."* Stride never diagnoses an injury or prescribes medical treatment.

## 3. Third-Party Dependency Licence Gate (`SA-2026-012 §10`)

- Any bundled FIT / GPX / TCX parsing library (or custom in-repo parser) MUST carry a permissive OSI licence (`MIT`, `BSD-2-Clause`, `BSD-3-Clause`, or `Apache-2.0`) and stay within the `≤ 600 KB` gzip single-file bundle budget.

## 4. Sign-Off
- **Status:** **CONFIRMED** for Sprint P2-7 R1 build entry, subject to `T-104..T-106` tests and licence check in S1 PR review.
