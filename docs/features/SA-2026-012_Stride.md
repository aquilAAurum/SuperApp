# Feature Name: Stride (training tracker and progressive trainer subapp)

- **Feature ID:** SA-2026-012
- **Doc ID:** D02 (PRD)   · **Producer:** Qz   · **Consumers:** Anansi (D03), Mara (D04), Priya (D18), Jules, Russ, Kumi Wai
- **Version:** 0.3   · **Status:** Approved (Nick, 2026-12-07: R1 "Log & Plan" slotted into Sprint P2-7, zero APK; Qz defaults accepted: fixed 28-day ACWR, base-building default + 1-tap target event setup; R2–R4 deferred to Next)   · **Date:** 2026-12-08
- **Owner(s):** Qz (content), Nick (approval)
- **Subapp id:** `stride`
- **Source:** *Stride — Activity Tracker & Progressive Trainer: DevOps PRD* (consultant handoff, 5 pages, received 2026-12-02). The handoff is treated as input, not as a decision: §9 lists where it conflicts with Supra's contracts and accepted ADRs.
- **Depends on:** SA-2026-003 (data and sync), SA-2026-004 (files, share-in, notifications; built), ADR-009 (subapp updates by pull), ADR-010 (Health Connect; **needs an amendment**, §9 S-2), ADR-015 (notification policy), SA-2026-008 EatWell (energy loop, §6), M5 (bus and cross-app `nav.open`, for R4 only).

## 1. Problem and goal

The owner trains toward events (5K to marathon, triathlon, obstacle races) and body recomposition. Data is scattered across Garmin Connect, Peloton, a Fit Profile smart scale and Health Connect; none of them plans week-over-week progression against recovery, and none talks to EatWell.

**Goal:** one calm subapp that shows *what to do today and why*, adjusts the plan when recovery or soreness says so, and feeds EatWell the right energy and protein targets, without becoming a second social fitness app.

**Brand fit (project-profile §1, "One door, no surprises"; redesign North Star "time-to-exit < 15 s"):** Stride's daily use is a 10-second check-in and a glance at today's session. Plan changes are proposed, never silent.

## 2. Principles (input to Anansi's D03)

1. **Today first.** One screen: readiness state, today's session, one primary action (*Start*, *Log*, or *Check in*).
2. **Propose, don't impose.** Every automatic adjustment (swap, deload, lockout) appears as a proposal with its reason ("HRV 18% below your 7-day average") and one-tap *Accept* / *Keep plan*.
3. **Facts with sources.** Every metric shows where it came from (Garmin, Peloton, Health Connect, scale image, manual).
4. **Not medical advice.** Pain flags suggest rest and seeing a clinician; Stride never diagnoses (Priya, §10).
5. **Andon on Today.** Supra's Today shows Stride only when something needs attention (missed check-in, deload proposed, pain lockout) or as one tile metric; never a feed.

## 3. Scope by release

| Release | Scope | Needs | Ship path |
| :-- | :-- | :-- | :-- |
| **R1 "Log and plan"** | Today screen; workout log (cardio and strength templates, sets/reps/load/RPE); readiness check-in (sleep and fatigue 1–5, body map with side and severity 0–10, sharp/joint flag); goals and periodization planner (Base/Build/Peak/Taper, 5–10% build cap, deload weeks, taper cuts); ACWR from logged and imported sessions; rule-based adjustments (§5) as proposals; **file import** of Garmin (CSV, TCX, GPX, FIT) and Peloton `workouts.csv` via `files.pick`; dedup engine (§4.3); body composition **manual entry** plus the Fit Profile image kept as an attached source (`files.upload`, share-in); Health Connect **daily aggregates already in the contract** (steps, active kcal, exercise minutes, sleep minutes, resting HR, weight); Today glance. | Nothing new in the platform | Subapp update (ADR-009), no APK |
| **R2 "Sensors"** | Health Connect **session and physiology reads**: exercise sessions (type, start, duration, distance, avg/max HR, power, cadence where present), HRV (RMSSD), VO2 max, body fat %, lean mass, BMR, sleep efficiency; change-token incremental reads; morning check-in nudge and weekly summary brief (ADR-015). | ADR-010 amendment (S-2), new APK | APK + subapp update |
| **R3 "Energy loop"** | Two-way loop with EatWell through server-projected shared records (§6): Stride publishes daily training load, recovery state and protein/maintenance modifiers; EatWell publishes intake and adherence. | New ADR (S-6), core collections, EatWell change | Subapp updates + server migration |
| **R4 "Scale OCR" (optional)** | Fit Profile report image → extracted fields with a review screen and low-confidence highlights. | New ADR + native ML Kit plugin (S-4) | APK |
| **R5 "Bus"** | `stride.*` events on the M5 bus; "Open in EatWell" with context via cross-app `nav.open`. | M5 | Subapp update |

**Out of scope (logged):** social features, leaderboards, coaching chat, live GPS recording (Garmin and Peloton own recording), structured workout push to devices, Strava, nutrition logging inside Stride (EatWell owns it), any medical diagnosis.

## 4. Data contract

### 4.1 Manifest (`subapps/stride/app.json`, R1)

The handoff's manifest does not pass `validateManifest` (§9 S-1). Corrected:

```json
{
  "id": "stride",
  "name": "Stride",
  "version": "0.1.0",
  "sdk": ">=1.4 <2.0",
  "entry": "index.html",
  "formFactors": ["phone", "tablet"],
  "scopes": {
    "required": ["data.own", "core.agenda.write", "core.glances.write"],
    "optional": ["device.health.read", "files.read", "files.write", "notify.post", "device.haptics"]
  },
  "collections": [
    "stride_activities", "stride_workouts", "stride_readiness", "stride_recovery",
    "stride_body_comp", "stride_physiology", "stride_goals", "stride_settings"
  ],
  "events": { "emits": [], "listens": [] },
  "deepLinks": ["/today", "/checkin", "/activity/:id", "/plan"],
  "intents": [{ "action": "share.receive", "types": ["image/*", "text/csv", "application/vnd.garmin.tcx+xml", "application/gpx+xml", "application/octet-stream"] }],
  "car": null,
  "background": { "tasks": [] }
}
```

- R3 adds `core.training_day.write` and `core.nutrition_day.read` (names subject to the ADR in S-6).
- R5 adds `events.emits`: `stride.bodycomp.logged`, `stride.workout.completed`, `stride.readiness.alert`, and `nav.open`.

### 4.2 Collections (server migration `server/pb_migrations/<ts>_stride.js`; all synced: version, soft delete, owner-only, writes through `/api/sa/ops`)

| Collection | Key fields | Notes |
| :-- | :-- | :-- |
| `stride_activities` | `sport`, `start` (ISO), `duration_s`, `distance_m`, `hr_avg`, `hr_max`, `load` (TRIMP or sRPE), `kcal`, `power_avg_w`, `power_max_w`, `cadence_avg`, `output_kj`, `dynamics` (JSON: GCT, VO, stride length), `class_meta` (JSON: Peloton class, instructor), `core_flag`, `sources` (JSON array of `{source, external_id}`), `merged_from` (JSON) | Canonical, deduplicated sessions (§4.3) |
| `stride_workouts` | `kind` (`template` or `log`), `name`, `sets` (JSON: exercise, reps, load_kg, rpe), `progression` (JSON), `rtl_stage` (return-to-load stage 0–4), `activity` (relation id string) | Strength templates and logs |
| `stride_readiness` | `date`, `sleep_q` 1–5, `fatigue` 1–5, `regions` (JSON: `{region, side, severity, sharp, joint}`), `adjustment` (JSON: rule id, proposal, accepted) | One per day plus optional post-workout entries |
| `stride_recovery` | `date`, `hrv_ms`, `rhr_bpm`, `sleep_min`, `sleep_eff`, `acute_load`, `chronic_load`, `acwr` | Daily rollup; R1 fills what aggregates allow |
| `stride_body_comp` | `date`, `weight_kg`, `body_fat_pct`, `skeletal_muscle_kg`, `bmr_kcal`, `visceral`, `segments` (JSON: L/R arm, trunk, L/R leg: mass, % normal), `extra` (JSON: remaining Fit Profile fields), `source` (`manual`, `fitprofile_image`, `health_connect`), `image_file` (file id) | Field list from handoff §3.1 kept in `extra` until R4 proves which fields are used |
| `stride_physiology` | `date`, `sport`, `vo2max`, `aerobic_eff`, `decoupling_pct` | R2 |
| `stride_goals` | `event_type`, `event_date`, `target` (JSON), `phases` (JSON: block, start, end, weekly targets), `core_volume_target`, `eatwell_feedback` (JSON, R3) | |
| `stride_settings` | units, HR zones, sport toggles, check-in time, notification toggles | One live record |

Units are SI on the wire (kg, m, s, kcal), matching ADR-010; the UI converts to the owner's units.

### 4.3 Deduplication (handoff §3.2, kept)

Two sessions are the same activity when `|startA − startB| ≤ 120 s` and `|durA − durB| ≤ 15%` of the longer one, and the sports are compatible (Peloton "cycling" ≈ Garmin "indoor cycling"). The canonical record keeps the richest value per field (HR from Garmin, power/output/class from Peloton), records every `sources` entry, and counts load and calories **once**. A re-import of the same file is idempotent (`external_id`). Unit-tested with fixtures from both exports.

### 4.4 Body-composition dedup

A scale entry and a Health Connect weight within 30 minutes of each other are one measurement; the image or manual entry wins (it carries more fields).

## 5. Readiness and load engine (R1 rules; thresholds in one tested module)

| Trigger | Proposed training change | Proposed EatWell signal (R3) |
| :-- | :-- | :-- |
| Mild soreness (1–3) | Keep session; add warm-up/mobility block | None |
| Moderate soreness (4–6) or ACWR > 1.5 | Swap impact run for Zone 2 ride, or move heavy lift 24–48 h | Protein target up |
| Soreness ≥ 4 for 3+ days, or HRV ≥ 15% under 7-day mean, or RHR ≥ 5 bpm over 7-day mean (R2) | Unscheduled deload: −25% volume, progression paused | Shift to maintenance |
| Pain ≥ 7, or sharp/joint flag | Lock out movements loading that region; offer cross-training, core or rest; return-to-load ramp | Maintenance, protein up |

- **ACWR:** 7-day acute load ÷ 28-day chronic load (rolling average, coupled). Shown with its inputs; under 21 days of history the ratio is hidden ("Building baseline").
- **Subjective vs objective mismatch** (feels great, HRV suppressed) is shown as a note, never a block.
- **Periodization guardrails:** weekly volume growth capped at 10% (owner can set 5–10%), a deload every 3rd or 4th week, taper cuts volume 40–60% over the last 1–3 weeks by event type, intensity kept.
- Pain rules always add: "If pain is sharp or lasts more than a few days, check with a clinician."

## 6. EatWell integration (R3, replaces the handoff's `nav.open` loop)

Subapps cannot read each other's collections (T-15), and cross-app `nav.open` and the bus are M5. The loop is durable daily state, so it belongs in shared records, not in deep-link parameters:

```text
stride_* ──(server hook projection)──▶ core_training_day  ──read──▶ EatWell (core.training_day.read)
eatwell_entries ──(server hook)──────▶ core_nutrition_day ──read──▶ Stride  (core.nutrition_day.read)
```

- `core_training_day`: `date`, `planned_load`, `actual_load`, `recovery_state` (`normal`, `elevated_protein`, `maintenance`, `repair`), `protein_g_per_kg` modifier.
- `core_nutrition_day`: `date`, `intake_kcal`, `budget_kcal`, `protein_g`, `logged_meals`, `adherence` (0–1).
- **No double counting:** EatWell already adds Health Connect active calories to its budget (SA-2026-008 §5). Stride never sends burned calories; it sends only the recovery state and the protein modifier.
- Projections follow the `core_people` / EatWell-intake pattern (ADR-011 #3): computed by server hooks, owner-only, read-only to subapps, so neither app can write the other's numbers.

## 7. Supra integration (Today and notifications)

- **Glance** (`core_glances`, `app_id: stride`, written by Stride with `core.glances.write`; the shell enforces per-record ownership, ADR-011 #2): "Easy 40 min ride" or "Check in" or "Deload proposed". Tile colour stays neutral unless an exception exists (redesign Andon rule, ADR-012).
- **Agenda:** today's planned session as a `core_agenda` item with `source_app: stride` (`core.agenda.write`) (category `you`, commitment `soft`), so it shows in Today's timeline and free-time math.
- **Notifications (R2, ADR-015):** morning check-in on `nudges` (one per 3 h budget; same id updates), weekly summary on `briefs`; quiet hours apply; actions *Check in* and *Snooze*. No `alerts` channel use.

## 8. Lo-fi wireframes (phone, dark-first tokens v2)

```text
┌ Stride ─────────────────────── ⋯ ┐      ┌ Check in · Wed ──────────────┐
│ Today · Wed 2 Dec                │      │ Sleep      ① ② ③ ④ ⑤          │
│ ┌──────────────────────────────┐ │      │ Fatigue    ① ② ③ ④ ⑤          │
│ │ Readiness  ● Normal          │ │      │ Sore?  [ No ]  [ Yes → map ]  │
│ │ HRV 62 ms · RHR 51 · 7h10    │ │      │ ┌ Body map (front/back) ────┐ │
│ └──────────────────────────────┘ │      │ │  tap region → L / R       │ │
│ ┌ Today's session ─────────────┐ │      │ │  severity 0 ─────●── 10   │ │
│ │ Zone 2 ride · 45 min         │ │      │ │  [ ] Sharp  [ ] Joint     │ │
│ │ Build wk 3 of 4 · load 60    │ │      │ └───────────────────────────┘ │
│ │ [ Start log ]   [ Swap ]     │ │      │        [ Save check-in ]      │
│ └──────────────────────────────┘ │      └───────────────────────────────┘
│ ┌ Proposal (only when needed) ─┐ │      ┌ Body comp review ─────────────┐
│ │ Calves 5/10 for 3 days →     │ │      │ From Fit Profile image · 1 Dec│
│ │ deload −25% this week        │ │      │ Weight     82.4 kg            │
│ │ [ Accept ]   [ Keep plan ]   │ │      │ Body fat   18.9 %  ⚠ check    │
│ └──────────────────────────────┘ │      │ Muscle     37.1 kg            │
│ Week ▁▃▅▂▆▁▃  ACWR 1.12          │      │ [ Save ]  [ Edit fields ]     │
│ [Today] [Log] [Plan] [Trends]    │      └───────────────────────────────┘
└──────────────────────────────────┘
```

Import flow: *Log → Import* → picker (or share from Garmin/Peloton) → "Found 42 sessions · 9 already in Stride · 3 merged with Health Connect" → *Import 33*.

## 9. Handoff review: issues against Supra's parameters

| # | Sev | Handoff says | Supra reality | Resolution |
| :-- | :-- | :-- | :-- | :-- |
| S-1 | High | `scopes` is a flat list with `data.read`, `data.write`, `health.read` | Manifest needs `{required, optional}`; scopes are `data.own`, `device.health.read`; `sdk`, `entry`, `formFactors`, `collections`, `events`, `deepLinks` are required | Corrected manifest §4.1 (validated by `tools/pack.mjs` in R1) |
| S-2 | High | Health Connect reads of sessions, HRV, VO2 max, body fat, sleep efficiency, running dynamics | ADR-010 #3: **daily aggregates only, 10 metrics, no raw records**; #8: health readings are **never stored** on the server | Needs **ADR-010 amendment** (Nick): add metrics and a bounded session-list read for exercise sessions, and allow Stride to store *its own canonical training records* derived from them. Priya D18 + Mara threat rows first. R1 works without it. |
| S-3 | Med | Garmin and Peloton activities arrive through Health Connect | Not verified for this phone and these app versions | Verify on the Pixel before R2 (Russ D10). File import (R1) is the guaranteed path either way. |
| S-4 | High | OCR "inline/on-device OCR bundle" inside the subapp, or a shell vision bridge | Subapp CSP has `worker-src 'none'` and no `'wasm-unsafe-eval'`, so Tesseract-style WASM OCR cannot run; no vision bridge exists | R1: manual entry with the image attached. R4 (optional): native **ML Kit text recognition** plugin behind a `vision.text` bridge method (on-device; no image leaves the phone), new ADR. Rejected: sending scale images to a cloud vision API. |
| S-5 | Low | 25 MB per-file bridge limit | Shell enforces 25 MB, but the `files.upload` schema caps `dataBase64` at 20,000,000 chars (≈ 15 MB of file) | Scale images are well under either. Platform bug scheduled in Sprint P2-1 (contract vs shell mismatch). |
| S-6 | High | EatWell loop via `superapp://eatwell/...` with parameters, and EatWell data flowing back | Cross-app `nav.open` and the bus are M5 (not built); subapps cannot read each other's collections | Server-projected core collections (§6), new ADR. Bus events added in R5 once M5 exists. |
| S-7 | Med | `stride.*` events emitted on save | `bus.emit` answers `NOT_IMPLEMENTED` before M5 | Emits omitted from the R1 manifest; R5 adds them. |
| S-8 | Med | "Lock out aggravating movements", "graded return-to-load" as automated actions | Health and injury advice is a legal/privacy matter; EatWell's principle is "facts, not advice" | Proposals with reasons, owner accepts; clinician wording; Priya D18 before R1 ships the pain rules. |
| S-9 | Low | `pnpm publish:subapp stride`, `published/stride/`, mini PC pull ≤ 15 min, 2 crashes in 60 s → rollback | Matches ADR-009 and the spec | Kept as written. |
| S-10 | Low | Notifications: quiet hours, `held`, 1 per 3 h, same id updates, lock-screen privacy | Matches ADR-015, except lock-screen redaction, which Nick left to Android's own setting (ADR-015 #5 device result) | Copy keeps health detail out of titles ("Stride: check-in ready"). |
| S-11 | Med | Store all body-comp and activity data | New personal health data on the mini PC (data inventory change) | project-profile §5 row added at R1 (Priya); backups already encrypted off-box. |

## 10. Non-functional requirements

- **Performance:** Today renders from the local mirror in < 300 ms after `sa.ready`; import of 1,000 sessions completes in < 10 s on the Pixel without blocking input (chunked, with progress).
- **Bundle:** single-file `index.html` ≤ 600 KB gzip (FIT parser included; licence must be MIT/BSD/Apache, Priya checks).
- **Accessibility:** axe WCAG 2.1 AA on every screen; body map has a list alternative (region picker) for screen readers and D-pad.
- **Privacy:** no network from the subapp (CSP); images stored only via `files.upload` on the owner's server; health values never in logs (`sys.log` carries ids and counts).
- **Offline:** check-in, logging and import work offline; proposals recompute locally.
- **Reliability:** dedup and ACWR are deterministic and unit-tested; a re-import never changes totals.

## 11. Decisions needed from Nick

| # | Question | Qz recommendation |
| :-- | :-- | :-- |
| N-1 | Build Stride as a Supra subapp now (R1 needs no platform work)? | **Decided (Nick, 2026-12-02): not now.** Kept as a Proposal for a later phase |
| N-2 | Amend ADR-010 to allow exercise-session and physiology reads and storing Stride's own training records on the server (S-2)? | Yes, scoped to Stride's declared metrics; aggregates-only stays the default for other apps |
| N-3 | EatWell loop through server-projected core collections (S-6) rather than waiting for the M5 bus? | Yes |
| N-4 | Scale OCR: manual entry first, native ML Kit later (S-4)? | Yes; R4 only if manual entry proves tedious after 4 weeks |
| N-5 | Confirm event targets for the first plan (event type and date) | Owner input |

## 12. Acceptance (R1)

| ID | Criterion | Evidence |
| :-- | :-- | :-- |
| ST-1 | `app.json` passes `validateManifest`; single-file build; versions match | CI (pack step) |
| ST-2 | Garmin CSV/TCX/GPX/FIT and Peloton CSV fixtures import; overlapping sessions merge per §4.3; re-import is idempotent | Unit `import.test.ts`, `dedup.test.ts` |
| ST-3 | ACWR, periodization caps and the §5 rules produce the documented proposals | Unit `engine.test.ts` |
| ST-4 | Check-in with body map saves one `stride_readiness` record through ops; works offline | E2E `stride.spec.ts` |
| ST-5 | Every screen passes axe WCAG 2.1 AA; body map has a list alternative | E2E |
| ST-6 | Server accepts `stride_*` writes only through ops, owner-only | PocketBase integration |
| ST-7 | Today shows the Stride glance and the planned session; exceptions only when a proposal is open | E2E `today.spec.ts` |
| ST-8 | Time-to-exit: open Supra → check in → lock in < 15 s on the Pixel | Manual D10 |

## Appendix: Change Log
- 0.2 (2026-12-02): N-1 decided: not built now; removed from Phase 2.
- 0.1 (2026-12-02): first PRD from the consultant DevOps handoff; issues S-1..S-11; releases R1–R5; decisions N-1..N-5.
