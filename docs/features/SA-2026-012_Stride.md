# Feature Name: Stride — Boston Marathon 2028 Training, Strength Progression & Endurance Companion

- **Feature ID:** SA-2026-012
- **Doc ID:** D02 (PRD) · **Producer:** Qz (`gemini-antigravity`) · **Consumers:** Anansi (D03), Mara (D04), Priya (D18), Jules, Russ, Jane
- **Version:** 1.0 · **Status:** Approved (Nick, 2026-12-08 — Boston Marathon 2028 North Star locked; R1 in Sprint P2-7, Zero APK; R2/R3/R4 locked for Phase 3) · **Date:** 2026-12-08 (EST)
- **Owner(s):** Qz (content), Nick (approval)
- **Subapp id:** `stride`
- **Depends on:** SA-2026-003 (data & sync), SA-2026-004 (files, share-in), ADR-009 (subapp updates by pull), ADR-010 (Health Connect daily aggregates in R1; amendment locked for Phase 3), SA-2026-008 EatWell (`core_nutrition_day` read-only projection in R1; two-way `core_training_day` loop in Phase 3), SA-2026-011 Weather (`core_forecast` read-only outdoor→indoor swap proposals).

---

## 1. North Star Goal & Product Principles

- **Long-Term North Star (`N-5` Locked):** **2028 Boston Marathon (April 2028)** — multi-year macro-periodization (`2026–2028`: Aerobic Base & Durability → Stepping-Stone Milestones 5K/10K/Half/BQ Qualifier → Marathon Build, Peak & Taper) paired with sustainable body recomposition toward goal race weight.
- **Brand Fit ("One door, no surprises", time-to-exit `< 15 s`):**
  1. **Manual-First Speed:** Fast 2-tap quick-log & prepopulated strength logging are top priority in R1; Garmin/Peloton file imports remain supported as a secondary convenience path.
  2. **Distinct Strength vs Endurance Worlds:** Strength training and cardio/running have separate dedicated experiences, metrics, and progression models — never mashed into one generic workout form.
  3. **Goal-Horizon Impact, Never Harsh Red Guilt:** Instead of red `"MISSED WORKOUT!"` nags, Stride supports **1-tap Flexible Day-Flipping** (`Flip to Tomorrow`, `Swap with Rest Day`) and shows calm, factual **Long-Term Goal Impact** (*"Flipping to tomorrow: 0 days impact on Boston 2028"* or *"Skipping this week's long run shifts current pace trajectory by ~+4 days / goal weight pace by ~+1 week"*).
  4. **Propose, Don't Impose:** Every load adjustment, weather outdoor→indoor swap, or fueling insight appears as a transparent proposal (*Accept* / *Keep plan*) with exact inputs shown.
  5. **Not Medical Advice (Priya D18):** Pain flags suggest modification/rest and consulting a clinician; Stride never diagnoses.

---

## 2. Release Scope (R1 in P2-7 Zero APK · R2–R4 Locked for Phase 3)

| Release | Sprint | Scope | Ship Path |
| :--- | :--- | :--- | :--- |
| **R1 "Log, Progress & Run"** | **P2-7** | **Manual-first Today & Logging**; **Strength Progressive Overload** (auto-prepopulated last weights/reps + next-step double-progression cues + inline **Form & Muscle-Isolation cues**); **World-Class Endurance Running** (cadence `spm`, VO2 max / VDOT marathon pace tracker, aerobic efficiency / cardiac drift `Pa:Hr`, HR zones & 80/20 intensity split, running dynamics, shoe mileage tracker, run form cues); **Onset Tracking** (`Tiredness` / `Soreness` / `Discomfort` / `Pain` + onset timing + accessible Body Map L/R); **Flexible Day-Flipping + Goal-Horizon Impact** (no harsh red reminders); **Weather Outdoor→Indoor Swaps** (`core_forecast`); **Weigh-In & EatWell Food-Log Insights** (read-only server-projected `core_nutrition_day` from `eatwell_entries` + `eatwell_weights`); fixed 28-day ACWR (`"Building baseline"` < 21d); secondary Garmin/Peloton file import + dedupe; manual body comp + Fit Profile image attachment; existing Health Connect daily aggregates; neutral Today glance & `"Open in EatWell"`. | **Zero APK** (`deploy-server.ps1` + `sync-subapps.ps1`) |
| **R2 "Sensors & Auto-Sync"** | **Phase 3** | **ADR-010 Amendment:** Health Connect full exercise sessions, HRV (RMSSD), VO2 max, body fat %, lean mass, BMR, sleep efficiency, incremental change-token sync; morning check-in & weekly summary notifications (`ADR-015`). | Phase 3 APK + subapp update |
| **R3 "Two-Way Energy Loop"** | **Phase 3** | Stride writes server-projected `core_training_day` so EatWell dynamically adjusts daily protein & maintenance targets from Stride recovery state. | Zero APK (server + subapp) |
| **R4 "On-Device Scale OCR"** | **Phase 3** | Optional native ML Kit text recognition (`vision.text`) for Fit Profile smart-scale reports with human review screen. | Phase 3 APK |

---

## 3. Core R1 Feature Specifications (`ST-1..ST-12`)

### 3.1 Distinct Strength / Weight Training (`ST-9`, Top Priority)
- **Dedicated Strength Logger & Templates:** Pre-seeded marathon-runner durability templates (*Lower Body & Posterior Chain*, *Upper Push/Pull*, *Runner's Core & Single-Leg Stability*) plus custom user templates (`stride_workouts`).
- **Auto-Prepopulated Forward Progression:** Opening a workout template automatically fills every exercise with the **exact sets, reps, and weights from your last completed session** and shows a calm **Forward Progression Cue** (double-progression rule: when previous session RPE ≤ 8 and zero pain/discomfort reported on that movement, suggest `+2.5–5 lb` or `+1 rep`, e.g. *"Last: 3×8 @ 135 lb (RPE 7) → Try **140 lb** or **3×9**"*).
- **Simple Form & Muscle-Isolation Cues (`ST-9`):** Every built-in movement includes a calm, 1-line inline **Form & Muscle-Isolation tip** (100% offline, zero video bloat — e.g., *RDL: "Soft knees, hinge hips straight back, bar tight to shins — load hamstrings, neutral spine"*; *Single-Leg Calf Raise: "3-sec slow lower off step, pause at bottom — isolates soleus/Achilles for marathon durability"*). Users can add custom cues to their own exercises.

### 3.2 World-Class Endurance Running & Cardio (`ST-10`)
- **Manual-First Fast Logging:** 2-tap Quick-Log Templates (*Easy Run*, *Long Run*, *Tempo / Threshold*, *Intervals*, *Peloton PZ Ride*, *Peloton Recovery Ride*, *Core & Mobility*) plus clean cardio detail form.
- **Marathon-Grade Endurance Metrics (`stride_activities`):**
  - **Cadence (`spm`):** Tracked per run with marathon efficiency guidance (`170–185 spm` trend) and late-run cadence drop note.
  - **VO2 Max & Estimated VDOT / Marathon Pace Equivalent:** Accepts manual/Garmin VO2 max or estimates VDOT from timed runs/races, plotting progress toward **Boston Marathon 2028 Qualifying pace**.
  - **Aerobic Efficiency & Cardiac Drift (`Pa:Hr` decoupling %):** Tracks pace-per-heartbeat trend and first-half vs second-half drift on long runs (`< 5%` indicates strong aerobic base).
  - **HR Zones (Z1–Z5) & 80/20 Intensity Split:** Weekly visual split showing % easy aerobic (Z1–Z2) vs moderate/hard (Z3–Z5) so marathon base stays truly aerobic.
  - **Running Dynamics (Optional):** Ground Contact Time (`ms`), Vertical Oscillation (`cm`), Stride Length (`m`), Running/Cycling Power (`W`), Output (`kJ`).
  - **Shoe / Gear Mileage Tracker (`stride_shoes` or `stride_settings.shoes`):** Lightweight mileage counter per pair of running shoes with calm wear alert around 350–450 mi.
  - **Contextual Run Form Cues:** 1-line calm reminders per run type (*Easy Run: "Conversational pace, tall posture, quick light steps"*; *Long Run: "Practice fueling every 35–40 min, relax shoulders late"*).

### 3.3 Onset Tracking: Tiredness, Soreness, Discomfort & Pain (`ST-4`, `ST-11`)
- **4-State Sensation Taxonomy:** Distinct tracking for **`Tiredness`** (systemic/muscular fatigue), **`Soreness`** (normal DOMS), **`Discomfort`** (tightness/pinch/early warning), and **`Pain`** (sharp/joint/stop signal).
- **Onset Timing & Exact Location:** Can be captured during Daily Readiness Check-In **AND** inline right inside/after any Strength or Cardio workout:
  - **When did it start?** (`Before`, `Warm-up`, `Mid-session / Set # or Mile #`, `Late-session`, `Post-workout`, `Next morning`).
  - **Where?** Accessible Front/Back Body Map + full keyboard/SR region picker (`Left` / `Right` / `Both`), Severity `0–10`, and `Sharp` / `Joint` flags.
- **Pattern Awareness & Proposals:** Recurring onset in the same region (e.g., *"Right Achilles discomfort onset at Mile 5 twice in 14 days"*) surfaces a calm prehab/modification proposal (*Accept* / *Keep plan*); Pain ≥ 7 or `Sharp`/`Joint` always displays Priya's mandatory clinician disclaimer.

### 3.4 Flexible Day-Flipping, Goal-Horizon Impact & Weather Swaps (`ST-3`, `ST-11`)
- **Zero Harsh Red Reminders:** Unfinished or skipped workouts never render red overdue banners.
- **1-Tap Day-Flipping:** `Flip to Tomorrow`, `Swap with Rest Day`, `Pick Day`, or `Skip`.
- **Factual Goal-Horizon Impact Calculator (`goalImpact()`):**
  - Moving a session within the same week (`Flip to Tomorrow` / `Swap with Rest Day`) shows **`0 days impact on Boston 2028`** (weekly volume preserved).
  - Skipping a session computes transparent, deterministic trajectory deltas:
    - **Speed / Aerobic Pace Impact:** Estimated shift in days/weeks toward the next Boston 2028 pace milestone based on weekly aerobic volume deficit (e.g., *"+3–5 days on current aerobic build pace"*).
    - **Goal Weight Impact:** Estimated shift in weeks toward goal race weight using current 14-day weight trend and EatWell calorie balance (e.g., *"+0.5–1 week on goal weight pace if intake stays unchanged"*).
- **Weather-Aware Outdoor → Indoor Swaps:** Reads local `core_forecast` — if an outdoor run/ride collides with rain (≥ 50%), storms, ice, or extreme temps, proposes a calm 1-tap swap (e.g., *"Rain & 34°F at 5 PM — swap Outdoor Run for 45m Peloton Zone 2 Ride?"* `[Swap]` `[Keep Outdoor]`).

### 3.5 Weigh-In & EatWell Food-Log Insights (`ST-12`, Zero APK in R1!)
- **Server-Projected Read-Only `core_nutrition_day`:** PocketBase hook projects daily totals from `eatwell_entries` + `eatwell_weights` + `eatwell_settings` into read-only `core_nutrition_day` (`date`, `intake_kcal`, `budget_kcal`, `protein_g`, `carbs_g`, `logged_meals`, `weight_kg`, `goal_weight_kg`; `null` client write rules + `SERVER_DERIVED` in `ops.js`, `T-106b`).
- **Actionable Fueling & Weight Insights in Stride:**
  - **7-day / 14-day Smoothed Weight Trend** & **Estimated Weeks to Goal Race Weight** (never reacting to single-day water spikes).
  - **Protein Adequacy vs Load:** Compares 7-day protein (`g/kg`) against training load (highlighting recovery support during heavy strength/running weeks).
  - **Long-Run Carb Readiness:** Calm pre-long-run reminder when EatWell shows low logged carbs/intake ahead of a long session.
  - **No Double Counting:** EatWell continues to own all food logging & calorie budgets (`"Open in EatWell"` via `nav.open("superapp://eatwell/")`); Stride reads only summary totals for training insights.

### 3.6 Secondary Garmin / Peloton File Import & Deduplication (`ST-2`, Lower Priority than Manual)
- Supports optional Garmin (CSV, TCX, GPX, FIT — pure TS or OSI-licensed parser within ≤ 600 KB gzip) and Peloton `workouts.csv` via `files.pick` / `share.receive`, with deterministic deduplication (`|startA - startB| ≤ 120 s`, `|durA - durB| ≤ 15%`, compatible sports, idempotent `external_id`, hostile-file bounds `T-104`).

---

## 4. Data Contract (`server/pb_migrations/1766800000_stride.js`)

### 4.1 Manifest (`subapps/stride/app.json`, R1)
- `required`: `["data.own", "core.agenda.write", "core.glances.write"]`
- `optional`: `["device.health.read", "files.read", "files.write", "device.haptics", "nav.open"]`
- `collections`: `stride_activities`, `stride_workouts`, `stride_readiness`, `stride_recovery`, `stride_body_comp`, `stride_physiology`, `stride_goals`, `stride_settings` (read/write) + `core_nutrition_day`, `core_forecast` (read-only).
- `deepLinks`: `["/today", "/checkin", "/log", "/plan", "/trends"]`

### 4.2 Collections
- **Owner-only via `/api/sa/ops`:**
  - `stride_activities`: `sport`, `category` (`cardio` | `strength` | `mobility`), `start`, `duration_s`, `distance_m`, `hr_avg`, `hr_max`, `hr_zones` (JSON), `cadence_avg`, `vo2max_est`, `vdot_est`, `decoupling_pct`, `load`, `kcal`, `power_avg_w`, `output_kj`, `dynamics` (JSON: GCT, VO, stride length), `shoe_id`, `class_meta`, `onsets` (JSON array of `{ kind: 'tiredness'|'soreness'|'discomfort'|'pain', timing, marker?, region, side, severity, sharp, joint }`), `sources`, `merged_from`.
  - `stride_workouts`: `kind` (`template` | `log`), `name`, `sets` (JSON: `{ exercise, cue, target_sets, target_reps, sets: [{ reps, load_kg, rpe }] }`), `progression`, `rtl_stage`, `onsets`, `activity`.
  - `stride_readiness`: `date`, `sleep_q` 1–5, `fatigue` 1–5, `regions` (JSON: `{ kind, timing, region, side, severity, sharp, joint }`), `adjustment` (JSON).
  - `stride_recovery`: `date`, `hrv_ms`, `rhr_bpm`, `sleep_min`, `acute_load`, `chronic_load`, `acwr`.
  - `stride_body_comp`: `date`, `weight_kg`, `body_fat_pct`, `skeletal_muscle_kg`, `bmr_kcal`, `extra`, `source`, `image_file`.
  - `stride_physiology`: `date`, `sport`, `vo2max`, `vdot`, `aerobic_eff`, `decoupling_pct`.
  - `stride_goals`: `event_name` (default `"Boston Marathon 2028"`), `event_type` (`marathon`), `event_date` (`2028-04-17`), `target` (JSON: target pace/time, goal weight, weekly miles), `phases` (JSON: macro/meso blocks & flexible daily plan).
  - `stride_settings`: units (`mi`/`lb` or SI), HR zones, shoes list (`[{ id, name, miles, maxMiles }]`), weather swap toggle, check-in prefs.
- **Server-derived read-only (`null` client write rules + `SERVER_DERIVED` in `ops.js`):**
  - `core_nutrition_day`: projected automatically by PocketBase hook from `eatwell_entries`, `eatwell_weights`, and `eatwell_settings` (`date`, `intake_kcal`, `budget_kcal`, `protein_g`, `carbs_g`, `logged_meals`, `weight_kg`, `goal_weight_kg`).

---

## 5. Readiness, Load & Proposal Engine (Deterministic, Pure & Tested)

- **Fixed 28-day coupled ACWR (`7d / 28d`):** Hidden under 21 days of history (`"Building baseline"`).
- **Periodization Guardrails:** Base-building default toward **Boston Marathon 2028** (5–10% weekly build cap, deload every 3rd–4th week, taper 2–3 wks before race).
- **Proposals (Never Silent):**
  - Mild soreness (1–3) → keep session + warm-up/mobility cue.
  - Moderate soreness/discomfort (4–6) or ACWR > 1.5 → swap impact run for Zone 2 Peloton ride or flip heavy lower-body lift 24–48 h.
  - Recurring onset (same region ≥ 2× in 14d) or soreness ≥ 4 for 3+ days → unscheduled deload (−25% volume) + prehab tip.
  - Pain ≥ 7 or `Sharp`/`Joint` flag → modify/lock out aggravating movements + mandatory clinician disclaimer: *"If pain is sharp or lasts more than a few days, check with a clinician."*

---

## 6. Locked Decisions (`N-1..N-5` — All Resolved by Nick, 2026-12-08)

| # | Decision | Status |
| :--- | :--- | :--- |
| **N-1** | Ship Stride R1 in Sprint P2-7 (Zero APK) | **Approved** |
| **N-2** | Amend ADR-010 for full Health Connect exercise sessions & HRV/physiology reads | **Approved — Scheduled for Phase 3** |
| **N-3** | EatWell loop: read-only `core_nutrition_day` insights in R1 (Zero APK); two-way `core_training_day` loop in Phase 3 | **Approved** |
| **N-4** | Scale OCR: manual entry + image attach in R1; optional on-device ML Kit OCR in Phase 3 | **Approved** |
| **N-5** | Primary long-term target event & priorities | **Boston Marathon 2028 (April 2028)** · Distinct Strength (prepopulated forward progression + form/isolation cues) vs World-Class Endurance Running (cadence, VO2/VDOT, cardiac drift, 80/20, shoes) · Onset tracking (tiredness/soreness/discomfort/pain + where/when) · Goal-Horizon Impact instead of red reminders · Flexible Day-Flipping + Weather Swaps · Manual-first priority over Garmin/Peloton file import. |

---

## 7. Addendum: Stride 0.1.1, a moved session moves its Agenda item (2026-12-12, subapp-only, zero APK)

**Source:** Nick (2026-12-12): *when a Stride exercise is moved, the Agenda item doesn't move.*

**How Stride publishes to Agenda.** Stride does not use a bus event or calendar entries. It writes its own `core_agenda` rows through `data.create`/`data.update` (scope `core.agenda.write`), with `source_app: 'stride'` and `source_key: 'stride:session:<session id>'`. These are soft focus blocks (`glance.ts`, `buildAgenda`, ST-5). The shell's data handler allows a subapp to write only rows whose `source_app` is its own (`apps/shell/src/sync/handlers.ts`, `APP_OWNED_FIELD`), and Stride's rows qualify.

**Root cause.** `publish()` only upserted **today's** sessions (`main.ts` passed `todaySessions()`). Flip to Tomorrow, Swap with Rest Day and Pick Day (`impact.ts` `moveSession`) keep the session id and change only its date. A session moved off today therefore dropped out of the list, and its row was never touched again, so it stayed on today's Agenda. A session moved to another future day was not touched either.

**Fix (in Stride, existing channel).** `publish(data, input, todaySessions, plan)` now also receives the whole plan. After the usual upserts, `staleAgenda()` finds Stride rows from today on whose session now sits on another day, and rewrites them through the same upsert (start, end and status from `buildAgenda`). It also finds rows whose session is no longer in the plan and removes them with `data.delete`. Rows before today are history and are never touched. Rows of other apps are never touched. The publish signature includes every future session's day, so a move always triggers a publish, and Undo moves the row back. No shell, contract or server change.

**Tests.** `glance.test.ts`: flip moves the row and creates the incoming session's row; idempotent second publish; orphan removal; past rows untouched; works without `delete` and without a plan; `staleAgenda` unit cases. `stride.spec.ts`: *a flipped session moves its Agenda item, and Undo moves it back* (it fails on 0.1.0: the row stayed on Monday), with axe. Also in 0.1.1: Veridian readiness ([SA-2026-015 §5](SA-2026-015_Veridian_Dark_Mode.md)).

**Phone check (D10):** flip today's session to tomorrow in Stride, open Today in Supra, and check that the workout is gone from today and shows on tomorrow in the Week view. Tap Undo in Stride and check that it is back on today.

## Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 1.0 | 2026-12-08 | Approved by Nick (`N-1..N-5`); Stride 0.1.0. |
| 1.1 | 2026-12-12 | §7 addendum, Stride 0.1.1: a flipped, swapped or picked session moves its `core_agenda` row (the root cause was a today-only projection), and orphan rows from today on are removed. Veridian readiness. Jules with Qz. |
