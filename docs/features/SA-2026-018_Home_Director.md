# Feature Name: Supra Home Director — Flexible Tasks & Residential CMMS

**Feature ID:** SA-2026-018
**Status:** Approved (Nick, 2026-12-08 — `HD-Q1..HD-Q6` locked)
- **Doc ID:** D02 (PRD) · **Producer:** Qz (`gemini-antigravity`) · **Consumers:** Anansi (D03), Mara (D04), Priya (D18), Russ (D09), Jules, Jane
- **Version:** 1.0 · **Date:** 2026-12-08 (EST)
- **Sprint:** [Sprint P3-1 Plan](../sprints/phase-3/Sprint_P3-1_Plan.md) (Zero APK — `subapps/tasks` + PocketBase migration `1766900000_home_director.js`)

---

## 1. Vision & North Star Alignment

**Brand promise:** *"One door, no surprises."*
Supra Home Director unifies personal tasks, family/kids' chores, residential preventive maintenance (CMMS), and breakdown issue tracking into a single calm subapp built around **flexible soft planning instead of rigid overdue guilt**.

### Locked Decisions (`HD-Q1..HD-Q6`)
- **`HD-Q1` (Unified Subapp):** One unified subapp (`Home Director`, id `tasks`) with four tabs: `Today`, `Upcoming`, `Chores`, `Home Assets`.
- **`HD-Q2` (Kids' Chores Access):** Managed on the parent phone in R1 (48 px calm checklist view to hand over or check off together), preserving owner-only PocketBase isolation (`ADR-005`).
- **`HD-Q3` (Weather Proposals):** Deterministic weather-driven insights appear as **1-tap calm proposals** (`Add` / `Flip to Fri` / `Already winterized`), never silently mutating the user's task list.
- **`HD-Q4` (Today Projection):** Time-blocked tasks & scheduled contractor visits project onto Today's chronological timeline (`core_agenda`); soft/unscheduled tasks stay in a compact Today task block.
- **`HD-Q5` (Outsource Vendor Matching):** Pick an existing contractor from Contacts (`core_people` / `contacts_organizations`) OR type a new contractor name with 1-tap `Save to Contacts`.
- **`HD-Q6` (Breakdown & Issue Tracking — Home-Sized):** 1-tap **`+ Flag issue`** right at task/PM completion (plus standalone `+ Flag Issue`), auto-linking to the Equipment Asset, surfacing pre-use heads-up warnings on the next parent task recurrence, and clearly distinguishing **`Specific` (one-off) vs `Repetitive`** issues — **no industrial root-cause forms or receipt/cost tracking**.

---

## 2. Flexible Soft-Deadline Task Engine (`HD-1..HD-3`)

1. **Planned Window vs Hard Deadline (`HD-1`):**
   - Every task has a **Soft Target Window** (`Today`, `Tomorrow`, `This Week`, `This Weekend`, `This Month`, or a specific soft `planned_day`) and an optional **Hard Deadline** (`hard_due_on`, used strictly for real cutoffs like freeze nights, warranty expiry, or scheduled visits).
   - Only missed hard deadlines ever render warning emphasis; unfinished soft tasks roll quietly into a compact **"Carry over from yesterday (N)"** tray with 1-tap `Today`, `Weekend`, or `This Week`.
2. **1-Tap Day-Flipping & Completion-Based Recurrence (`HD-2`):**
   - Every task offers 1-tap flip actions (`Tomorrow`, `This Weekend`, `Next Week`, `Pick Day`, or weather-suggested `Flip to Dry Day`) with zero red overdue counters.
   - Routine tasks and PMs default to **floating recurrence (`every! N days/weeks/months`)** anchored to actual completion date (preventing stacked overdue duplicates); fixed calendar schedules remain available (`recurrence_mode: 'fixed' | 'after_completion'`).
3. **Calendar-Aware Capacity Guard (`HD-3`):**
   - Reads Today's free time (`core_agenda`) to display a calm capacity summary (*"2h 15m free today · 3 tasks (~45m)"*) without blocking task creation.

---

## 3. Residential CMMS: Home Assets, Preventive Maintenance & Issue Tracking (`HD-4..HD-6`)

1. **Home Equipment & Asset Registry (`tasks_assets`, `HD-4`):**
   - Categories: `HVAC`, `Plumbing & Water`, `Appliances`, `Electrical & Power`, `Exterior & Roof`, `Lawn & Yard`, `Vehicles`, `Safety`.
   - Fields: `name`, `category`, `location`, `make`, `model_number`, `serial_number`, `installed_on`, `warranty_until`, `expected_life_years`, `consumables` (e.g. `20x25x1 MERV-11 filter`, `GE XWFE`), `preferred_contractor_id` (Contacts entity id), `status` (`running` | `issue_open` | `out_of_service`), optional `manual_file_ids` (`files.upload` for owner's manual or nameplate photo), `notes`.
   - Consumables include a privacy-safe encoded retail search link via `launcher.open` (zero home address, serial number, or owner info in URLs, `T-111`).
2. **Preventive Maintenance Starter Kit (`tasks_pm_rules`, `HD-5`):**
   - Opt-in New England / Milford starter templates (HVAC filter `every! 90d`, seasonal HVAC tune-ups, dryer vent `every! 6m`, water heater flush `every! 12m`, fridge filter/coils `every! 6m`, sump pump `every! 6m`, smoke/CO DST check, gutters, exterior spigots/irrigation winterization, chimney sweep, lawn care, generator/snowblower).
   - Three calm criticality tiers: **Protect the House**, **Keep It Running**, **Nice to Have**.
3. **Breakdown & Issue Tracking (`PM → Issue`, `HD-6`):**
   - Completing any task/PM stays 1 tap, with an inline **`+ Flag issue`** action on the completion toast/sheet (plus standalone **`+ Flag Issue`** from Home Assets or Today).
   - Quick-capture pre-links the **same Asset**, sets `kind: 'issue'`, captures a short plain note + **`Specific` (one-off) vs `Repetitive`** toggle (plus automatic repeat-count detection when an asset logs multiple issues in 12 months), and sets operational impact:
     - `usable`: flexible soft-window follow-up task (`This Week`).
     - `check_before_next_use`: follow-up task **and** pins a pre-use heads-up badge (`⚠ Open issue: <note>`) onto the next recurrence of the parent task/PM so damaged equipment isn't run blindly.
     - `out_of_service`: sets Asset status to `out_of_service`, promotes to **Protect the House**, and offers 1-tap **Outsource → Call Preferred Contractor**.
   - Resolving a PM or issue appends a lightweight dated entry to **`tasks_service_logs`** (date, DIY vs contractor, short note, and `specific` vs `repetitive` tag — zero root-cause forms or receipt/cost accounting).

---

## 4. Ownership: Us, Kids' Chores & 2-Step Outsource Workflow (`HD-7..HD-8`)

- **Us (`Nick`, `Partner`, `Either`):** Personal tasks, DIY PMs, and issue follow-ups.
- **Kids' Chores (`Kid 1`, `Kid 2`, `HD-7`):** Calm 48 px checklist view with positive checkmarks & weekly streak count (zero shame/red badges; optional parent verification toggle).
- **2-Step Outsource Work Order (`HD-8`):**
  1. Marking any task, PM, or issue as **Outsource** linked to a Contacts contractor spawns **Step 1**: `"Call <Contractor> — Schedule <Task>"` with a **Phone-Ready Brief** (1-tap Call/Text/Email beside the Asset's Make, Model #, Serial #, Open Issue Note, and Last Service Date).
  2. Tapping **`Mark Scheduled`** completes Step 1, creates a Calendar event in `core_agenda` (linked to the contractor Contact so `CA-14c` / `CA-12` track it), and sets the work order to `Scheduled · <Day Time>`.
  3. After the visit time passes, a 1-tap close-out marks it done (optional short note), appends to `tasks_service_logs`, closes linked issues, and resets the Asset's PM clock.

---

## 5. Deterministic Weather-Driven Insights (`HD-9`, Sprint P3-2)

Reads local mirrored `core_forecast` and `weather_alerts` with zero external calls or PII (`T-112`), offering opt-in per-rule Eye-Icon visibility toggles:
1. **Dry-Window Flip:** Tasks tagged `needs_dry: true` (e.g., *Mow lawn*, *Clean gutters*) planned on a day with ≥ 50% precip suggest flipping to an adjacent dry day with free calendar time (`[Flip to Fri]` / `[Keep Sat]`).
2. **First-Freeze & Deep-Freeze Guard:** First seasonal forecast ≤ 32°F (Oct–Dec) proposes exterior spigot/hose/plant winterization (suppressed for the season via `Already winterized`); ≤ 15°F proposes pipe/cabinet check.
3. **Pre-Storm Prep:** Active NWS High Wind, Winter Storm, Blizzard, Nor'easter, or Hurricane alerts propose tailored prep checklists (deduplicated by `cap_id`, quiet-hours safe).
4. **Post-Storm / Heavy-Rain Check:** After High Wind/Hail alerts or ≥ 2" rain, proposes sump-pump / roof-and-yard inspection for enabled assets.

---

## 6. Data Model (`server/pb_migrations/1766900000_home_director.js`)

Owner-only collections synced via `/api/sa/ops` (`version`, `deleted`, `owner`, `origin_device`), prefixed `tasks_` to match the `subapps/tasks` manifest id (`validateManifest`):
- `tasks_assets` — equipment registry, specs, consumables, warranty, preferred contractor, operational status.
- `tasks_pm_rules` — recurring PM templates (`after_completion` or `fixed`/seasonal, criticality tier, default owner/outsource, `needs_dry`).
- `tasks_items` — soft-deadline tasks, chores, PM instances, issue follow-ups (`kind: 'task' | 'chore' | 'pm' | 'issue' | 'outsource_call'`), `issue_pattern` (`'specific' | 'repetitive'`), impact level, contractor link, scheduled calendar link.
- `tasks_service_logs` — lightweight dated history (`asset`, `occurred_on`, `summary`, `actor: 'diy' | 'contractor'`, `issue_pattern?: 'specific' | 'repetitive'`). No receipt/cost fields.
- `tasks_weather_state` — seasonal suppression & `cap_id` dismissal ledger (so `"Already winterized"` or dismissed storm tips never nag twice).
