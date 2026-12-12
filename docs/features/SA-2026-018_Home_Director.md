# Feature Name: Supra Home Director — Flexible Tasks & Residential CMMS

**Feature ID:** SA-2026-018
**Status:** Approved (Nick, 2026-12-08 — `HD-Q1..HD-Q6` locked)
- **Doc ID:** D02 (PRD) · **Producer:** Qz (`gemini-antigravity`) · **Consumers:** Anansi (D03), Mara (D04), Priya (D18), Russ (D09), Jules, Jane
- **Version:** 1.2 · **Date:** 2026-12-12 (EST) · see §7 for the 0.3.0 addendum, §8 for 0.4.0 and the change log
- **Sprint:** [Sprint P3-1 Plan](../sprints/phase-3/Sprint_P3-1_Plan.md) (Zero APK — `subapps/tasks` + PocketBase migration `1766900000_home_director.js`)

---

## 1. Vision & North Star Alignment

**Brand promise:** *"One door, no surprises."*
Supra Home Director unifies personal tasks, family/kids' chores, residential preventive maintenance (CMMS), and breakdown issue tracking into a single calm subapp built around **flexible soft planning instead of rigid overdue guilt**.

### Locked Decisions (`HD-Q1..HD-Q6`)
- **`HD-Q1` (Unified Subapp):** One unified subapp (`Home Director`, id `tasks`) with four tabs: `Today`, `Upcoming`, `Chores`, `Home Assets`. *0.3.0 (§7): three tabs, `Checklist`, `Chores`, `Appliances`.*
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

## 3. Residential CMMS: Appliances, Preventive Maintenance & Issue Tracking (`HD-4..HD-6`)

*"Home Assets" is called **Appliances** in the UI from 0.3.0 (§7.5). The data names (`tasks_assets`, the `asset` field) are unchanged.*

1. **Appliance Registry (`tasks_assets`, `HD-4`):**
   - Categories: `HVAC`, `Plumbing & Water`, `Kitchen & Laundry` (stored value `appliances`), `Electrical & Power`, `Exterior & Roof`, `Lawn & Yard`, `Vehicles`, `Safety`.
   - Fields: `name`, `category`, `location`, `make`, `model_number`, `serial_number`, `installed_on`, `warranty_until`, `expected_life_years`, `consumables` (e.g. `20x25x1 MERV-11 filter`, `GE XWFE`), `preferred_contractor_id` (Contacts entity id), `status` (`running` | `issue_open` | `out_of_service`), optional `manual_file_ids` (`files.upload` for owner's manual or nameplate photo), `notes`.
   - Consumables include a privacy-safe encoded retail search link via `launcher.open` (zero home address, serial number, or owner info in URLs, `T-111`).
2. **Preventive Maintenance Starter Kit (`tasks_pm_rules`, `HD-5`):**
   - Opt-in New England / Milford starter templates (HVAC filter `every! 90d`, seasonal HVAC tune-ups, dryer vent `every! 6m`, water heater flush `every! 12m`, fridge filter/coils `every! 6m`, sump pump `every! 6m`, smoke/CO DST check, gutters, exterior spigots/irrigation winterization, chimney sweep, lawn care, generator/snowblower).
   - Three calm criticality tiers: **Protect the House**, **Keep It Running**, **Nice to Have**.
3. **Breakdown & Issue Tracking (`PM → Issue`, `HD-6`):**
   - Completing any task/PM stays 1 tap, with an inline **`+ Flag issue`** action on the completion toast/sheet (plus standalone **`+ Flag Issue`** from Appliances or Today).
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

---

## 7. Addendum: Home Director 0.3.0, the simple Checklist (`HD-11..HD-16`, Zero APK)

**Source:** Nick's feedback after using 0.2.0 on the phone (2026-12-12): *roll back to a simple checklist that keeps the weather inputs.* Everything below is in `subapps/tasks` only. There are no shell, SDK, server, migration or APK changes. Data from 0.1.0 and 0.2.0 stays readable and is never rewritten in bulk.

### 7.1 Simple Checklist (`HD-11`)
- `Today` and `Upcoming` become one **Checklist** tab (`/today`; `/upcoming` still opens it). The first control is **Add an item**: a title is the only required field (`kind: 'task'`, `soft_window: 'today'`, no repeat). Undo is on the toast.
- Each row has a check-off box, chips for the facts that matter (needs dry weather with the forecast hint, a date, a hard deadline, who, appliance, steps done, waiting for a parent check), a one-touch **repeat button** and a **Details** button.
- Sections: **To do** (no date, or a date today or earlier; nothing is ever called overdue), **Coming up (n)** (collapsed; dated after today, usually the next turn of a repeating item) and **Done today (n)** (collapsed).
- **Kept:** the weather tips strip, the Eye-Icon *Weather rules* sheet, `needs_dry` (now a switch in Details and a forecast hint on the row), hard deadlines, the pre-use issue badge, the scheduled-visit close-out, and the Today glance (count of items planned for today or earlier).
- **Hidden (still in the data):** the carry-over tray, the per-row Day-Flip buttons (now under Details → When), the Outsource button (Details → More) and the estimated minutes. **Retired:** the `HD-3` capacity bar and the "On your calendar" list; the engine functions and their unit tests stay.

### 7.2 One-touch recurrence (`HD-11`)
- The row's **↻** button opens *How often*: **Does not repeat, Daily, Weekly, Monthly, Seasonal / Quarterly, Yearly, Custom…** One tap saves, closes and offers Undo. Custom takes *every N days / weeks / months* (up to 3,650 days).
- It is stored in the existing fields: `interval_days` 1 / 7 / 30 / 91 / 365, or N days. An item that did not repeat becomes `after_completion` (floating, so missed turns never stack); a `fixed` seasonal PM stays fixed.
- Month-based intervals step by calendar months: 30 → 1 month, 91 → 3 months, 182 → 6 months, 365 → 1 year, and any multiple of 30 → that many months. **Behaviour change:** a 30-day item done on Dec 9 is next due Jan 9 (it used to be Jan 8).

### 7.3 Item details and steps (`HD-16`)
- **Long-press** a row (500 ms, cancelled by a scroll) opens the item's details. The **⋯ Details** button on every row does the same, so keyboard, switch and TalkBack users don't need a long press.
- Details: name, **Steps** (subtasks), Who, Repeat, Weather (*Needs dry weather*), When (Today, Tomorrow, This Weekend, Next Week, This Week, Pick Day), Appliance, Notes, More (Outsource / Open brief / + Flag issue), Delete.
- Steps are `tasks_items` rows with `kind: 'task'` and `parent_task` set to the item (up to 40). They never show as their own rows. The row shows *N of M steps*. When a repeating item is checked off, its steps are copied, unchecked, to the next turn.

### 7.4 Family assignment (`HD-12`)
- Same method and design as Agenda's *Whose event*. Chips for **You, Partner, Kid 1, Kid 2, Family** use the Agenda category colours. Several can be pressed, and the first one is the primary. Below them, **People you added** comes from Contacts (`core_people`), with **+ Add person** search.
- Storage matches Agenda: the primary category goes in `assignee` (`you↔nick`, `partner`, `kid1`, `kid2`, `family↔either`). Extra categories and Contacts people go in Agenda's hidden notes tag, `⟦x cat:partner,kid2 ppl:<id>,<id>⟧`, which is never shown as text. `outsource` is kept.
- A **Whose items** filter (Everyone + the five) appears once any item is assigned. An item added while the filter is on is assigned to that person.
- **Blocker (names from Settings):** the shell keeps the family names (Kid1/Kid2 renames) in the phone-local pref `labels.v1`, and no bridge method exposes it to subapps. The subapp uses the default names. The minimal core change is to add a read-only `familyLabels` to `app.getContext()`. Home Director already reads that field when it is present, so no subapp change is needed after that.

### 7.5 Appliances and Amazon links (`HD-13`)
- "Home Assets" is called **Appliances** everywhere in the UI. `/assets` still works and `/appliances` is added. The stored category `appliances` is labelled **Kitchen & Laundry** so it does not clash with the tab name.
- The appliance detail has **Buy on Amazon** links: *Buy this model*, *Parts for this model* and *Filters for this model* (make + model number), or *Buy this appliance* (make + name) when there is no model number. Each consumable and each manual part has *Buy on Amazon* (by part number, or by name).
- Links use `https://www.amazon.com/s?k=<words>` through `launcher.open` (https is allowed). Android opens the Amazon app through its verified app links when it is installed. The words searched are shown. Serial numbers, locations, notes and owner details are never sent (`T-111`).

### 7.6 Appliance manuals and the sidecar (`HD-14`, `HD-15`)
- **Add manual (PDF) or photo** (`files.pick`, PDF or image, up to 8 per appliance, 25 MB each by the shell) saves the original with `files.upload`. A PDF is then read **on the phone**: a small built-in PDF text reader that needs no network, eval or workers. It handles FlateDecode, object streams, Type 0 / ToUnicode fonts, positioned text and bookmarks, and is capped at 1,500 pages and 400,000 characters.
- A heuristic parser sorts the text into **routine maintenance** (actions with a cadence, such as *every 6 months*, *monthly* or *twice a year*), a **spare parts catalog** (name + part number), **warranty and service** lines, **troubleshooting**, the **table of contents** (from bookmarks or dotted contents lines) and the **full text by page**.
- The parsed result is saved as a JSON file beside the original (`files.upload`, tag `tasks-manual-parsed`). `manual_file_ids` keeps only the two ids and a few counts, which fits the existing 5,000-character field with no migration. A stored parsed file is re-validated on every read.
- **Sidecar panel** (*Open manual panel*): a side sheet with *Show:* Summary, Maintenance, Parts, Warranty & service, Troubleshooting, Contents and Full text, and buttons to open the original. **Add to checklist** turns a routine into a repeating maintenance item linked to the appliance (`kind: 'pm'`, `after_completion`, its interval). *Add all N with an interval* never adds an item twice. Parts link to Amazon. Contents jumps to the page in Full text, which loads 15 pages at a time.
- **Limits:** scanned PDFs (no text layer) and password-protected PDFs are saved and can be opened but not read, and the app says so. There is no OCR. Parsing is heuristic, so the full text is always there to check. Opening a panel or the original needs the server (`files.get` / `files.getUrl`).
- **Blocker (download by URL):** subapps have `connect-src 'none'`, and the shell has no file-import-by-URL method. *Find it online* opens a web search for the model's manual instead; the owner downloads the PDF and then picks it. The minimal core change is a `files.importUrl({ url, accept })` bridge method backed by a server route, with an https-only SSRF guard, a 25 MB cap, a content-type check and the same consent as `files.write`.

### 7.7 Tests
- Unit tests: `recur.test.ts`, `family.test.ts`, `manual.test.ts` (a PDF builder covering compressed, Type 0, object-stream, outline, encrypted and Chromium-style positioned text, plus the parser on a sample manual and the Amazon links), and an updated `engine.test.ts` (monthly calendar stepping).
- E2E: `apps/shell/tests/e2e/tasks.spec.ts`. It covers add by title, the repeat sheet, long-press and Details, steps, Who chips with the notes tag and a Contacts person, the Whose filter, Appliances and Amazon URLs, and a Chromium-made manual PDF read through to the sidecar. It runs axe (WCAG 2.1 AA) on every new view in light and dark, checks 360 px with no horizontal scroll, and runs the innerHTML scan.

## 8. Addendum: Home Director 0.4.0, a people palette that stands out (2026-12-12, subapp-only, zero APK)

**Source:** Nick (2026-12-12): *make the colour coding pop more; the colours match a style but are not distinct enough.* Nick used Google Calendar colours before: **Banana** for Addy, **Amethyst** for Ryleigh, **Peacock** for Kaylin, **Sage** for Nick and **Orange** for family.

**Where the colours live.** The Agenda family colours are core: `--color-cat-*` in `apps/shell/src/styles/tokens.css` (Light, Obsidian Dark and Veridian blocks), used by Today, Week, QuickAdd and the Event sheet. Home Director copies them into `--hd-cat-*` (`subapps/tasks/index.html`) for its Who chips (§7, HD-12). The shell's set is backlogged as CD-13. This addendum changes Home Director only.

**People palette** (one swatch per family chip; *ink* is the text-safe and edge-safe tone, at least 4.5:1 on every surface; *on* is the text on the swatch, at least 4.5:1):

| Chip | Google colour | Swatch (all themes; Amethyst varies) | Ink, Light | Ink, Dark | Ink, Veridian |
| :-- | :-- | :-- | :-- | :-- | :-- |
| You (Nick) | Sage | `#33B679` | `#237C52` | `#33B679` | `#33B679` |
| Partner (Kaylin) | Peacock | `#039BE5` | `#0274AC` | `#039BE5` | `#1AA4E7` |
| Kid 1 (Ryleigh) | Amethyst | `#A26FB3` Light · `#9E69AF` Dark · `#A472B5` Veridian | `#8B5C9A` | `#A878B7` | `#B58DC2` |
| Kid 2 (Addy) | Banana | `#F6BF26` | `#876915` | `#F6BF26` | `#F6BF26` |
| Family | Pumpkin (orange) | `#EF6C00` | `#B35100` | `#EF6C00` | `#F17B19` |

Text on a swatch: `#111827` in Light, `#0B0E14` in Dark, `#1A1E17` in Veridian. The five hues are green, yellow, purple, blue and orange: distinct from each other and close to what Nick already reads. The chip label always carries the name, so colour is never the only cue. **Mapping confirmed by Nick (2026-12-12, Home Director `0.4.1`):** Partner is Kaylin (Peacock), Kid 1 is Ryleigh (Amethyst) and Kid 2 is Addy (Banana). `0.4.0` had assumed Partner Addy and Kid 2 Kaylin from the order Nick listed them in; `0.4.1` swaps the Partner and Kid 2 colours. The same mapping is in CD-13.

**Who chips.** Each family chip shows a swatch dot ringed in ink beside the name, with a 4 px ink edge. A pressed chip fills with the person's swatch and uses the "on" text colour, instead of the app accent. That makes it easy to see at a glance whose item it is. Also in 0.4.0: Veridian readiness ([SA-2026-015 §5](SA-2026-015_Veridian_Dark_Mode.md)).

**Tests.** `palette.test.ts` reads `index.html` and checks every ink on every surface and every swatch against its text, in Light, Dark and Veridian, and that the swatches are Nick's Google hues. `tasks.spec.ts`: pressed Kid 1 and Partner chips paint their swatches, the five edges are five different colours, and axe passes in all three palettes. The HD-10 axe sweep now also runs in Veridian.

**Phone check (D10):** open an item's Details and tap Kid 1 and Partner. Each pressed chip should fill with its own colour (purple, blue) and the names should stay easy to read in Light and Dark.

## Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 1.0 | 2026-12-08 | Approved by Nick (`HD-Q1..HD-Q6`); Home Director 0.1.0 / 0.2.0. |
| 1.1 | 2026-12-12 | §7 addendum for Home Director `0.3.0` (Zero APK), from Nick's phone feedback. Simple Checklist with add by title and the weather inputs kept; one-touch repeat; long-press / Details with steps; Agenda-style family assignment; Home Assets renamed **Appliances**; Amazon links; manuals read on the phone into maintenance, parts, warranty, troubleshooting and contents; and a sidecar panel. The capacity bar UI is retired. Two blockers need core changes: family names from Settings (`familyLabels` in `app.getContext()`) and manual download by URL (`files.importUrl`). Jules. |
| 1.2 | 2026-12-12 | §8 addendum for Home Director `0.4.0` (Zero APK): people palette from Nick's Google Calendar colours (Sage, Banana, Amethyst, Peacock, Pumpkin) with WCAG-checked ink and swatch per theme; pressed Who chips fill with the person's colour. Veridian readiness (SA-2026-015 §5). The shell's Agenda palette is backlogged as CD-13. Jules with Qz. |
| 1.3 | 2026-12-12 | §8 mapping confirmed by Nick, Home Director `0.4.1` (Zero APK): You Sage, Partner/Kaylin Peacock `#039BE5`, Kid 1/Ryleigh Amethyst `#9E69AF`, Kid 2/Addy Banana `#F6BF26`, Family Pumpkin. Partner and Kid 2 swap colours compared with `0.4.0`, in Light, Dark and Veridian; CD-13 updated to match. Jules. |
