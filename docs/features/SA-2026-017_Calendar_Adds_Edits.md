# Feature Name: Supra Calendar — Adds & Edits (Today, Shell UX & Aerie History)

**Feature ID:** SA-2026-017
**Status:** Approved (Nick, 2026-12-08 Pixel testing spec)
- **Doc ID:** D02 (PRD / Spec) · **Producer:** Qz (`gemini-antigravity`) · **Consumers:** Anansi (D03), Mara (D04), Jules, Russ, Jane
- **Version:** 1.0 · **Date:** 2026-12-08 (EST)
- **Sprint:** [Sprint P2-5b Plan](../sprints/phase-2/Sprint_P2-5b_Plan.md) (sequenced high-friction bugs first → Agenda & Layout → Contacts/CRM sync)

---

## 1. Track 1 — Calendar & Agenda View (`CA-1..CA-4`, `CA-21..CA-22`)

| ID | Feature | Concrete Specification |
| :--- | :--- | :--- |
| **CA-1** | **Drive Time Blocking** | Render fixed drive/prep times (from `LeaveDriveStore` / event drive buffers) as **actual blocked timeline segments** directly ahead of the event on Today's agenda (e.g. `2:10 PM – 2:35 PM · Drive to Dentist (25m fixed)`), deducting that window from `freeTime` / `focusWindow` math so free-time blocks never overlap drive time. |
| **CA-2** | **Consistent 12h Time Formatting** | Unify `fmtClock()` (`apps/shell/src/today/agenda.ts`) and `fmtLeaveClock()` (`apps/shell/src/today/leave.ts`) to a **single consistent 12-hour format** (`7:00 AM`, `12:00 PM`, `2:35 PM`, `6:00 PM`) across Today, Week, EventSheet, QuickAdd, and Departure Alerts — completely eliminating mixed `14:00` / `2:35 PM` notation. |
| **CA-3** | **Meal Slots (`7:00 AM`, `12:00 PM`, `6:00 PM`)** | Surface Breakfast (`7:00 AM`), Lunch (`12:00 PM`), and Dinner (`6:00 PM`) slots chronologically on Today's agenda. **State rules (density guard):** (a) If EatWell has a **preplanned menu item** in `eatwell_plan` (projected via `core_agenda` / `core_meals` hook) for that date & meal, display it directly on the slot (`6:00 PM · Dinner — Lemon Herb Salmon`) and tap opens EatWell Plan/Log; (b) if **already logged** in `eatwell_entries`, render a compact 1-line logged checkmark (`7:00 AM · Breakfast ✓ Oatmeal`); (c) if neither exists, render a calm muted prompt (`12:00 PM · Lunch — Log or plan`) opening `superapp://eatwell/add?meal=lunch`. Never double-renders both planned and prompt rows for the same meal. |
| **CA-4** | **Card Swipe Transitions** | Replace the fade transition in `Today.svelte` day-switching with directional **horizontal card-slide physics** (`translateX`, `180 ms cubic-bezier(0.22, 1, 0.36, 1)`) so swiping days feels like sliding physical cards. Under `prefers-reduced-motion: reduce`, duration drops cleanly to `0s`. |
| **CA-21** | **Swipe-to-Dismiss Suggested Adds & Stop Repopulation** | Enable horizontal **swipe-to-dismiss** (`use:swipeResolve` + `.swipeable` so `daySwipe` ignores it) on every suggested block row (`li.sg`) in `Today.svelte`, while keeping the accessible `Not today` button for keyboard/screen-reader parity (WCAG 2.5.1) plus a 5 s Undo toast. Dismissing (via swipe or `Not today`) or accepting a reach-out suggestion records slot-level mute key `'reach:*'` alongside the specific `reach:<personId>` key for the rest of today in `today.suggest.dismissed` — completely eliminating the whac-a-mole behavior where dismissing one person immediately repopulates another suggested call. |
| **CA-22** | **Rescheduled Reach-Outs → Suggested Free-Time Slot (+ P3 To-Do Bridge)** | When scheduling/rescheduling a reach-out (`Tomorrow`, `In 3 days`, `Next week`, or `Pick date` in `ContactSheet.svelte`), (a) persist `deep_link: 'superapp://contacts/person/<id>'` on the `core_agenda` reminder and dismiss today's `reach:<personId>` / `reach:*` suggestion so the pushed-out contact disappears from today's suggestions immediately; (b) on the target day (both today and future days viewed via day-swipe/week strip), `suggestBlocks()` automatically slots open scheduled reach-outs into the day's first available **free time window** (starting `now + 5m` today, or `9:00 AM` on future days; tapping `Add` converts the reminder into that timed 15-min call block without duplicating the all-day reminder; swiping/`Not today` dismisses only the suggested slot while keeping the reminder); (c) in **Phase 3 (`SA-2026-018` Home Director)**, these scheduled `core_agenda` reach-out reminders surface directly inside the target day's To-Do / Planned Day list (`planned_day = day`, soft deadline) alongside the free-time suggestion. |

---

## 2. Track 2 — Visibility Controls & Layout (`CA-5..CA-8`)

| ID | Feature | Concrete Specification |
| :--- | :--- | :--- |
| **CA-5** | **Eye-Icon Hide Toggle** | Standardize every hideable control across Today, `EventSheet`, and Settings → Calendars to a clickable **eye / eye-off SVG icon button** (`Glyph.svelte` `eye` / `eye-off`, 48 px target, `aria-pressed` + clear `aria-label` `"Hide <name>"` / `"Show <name>"`), replacing hide sliders/switches. |
| **CA-6** | **In-Place Calendar Collapse** | In Settings → Calendars, hiding a calendar shrinks its row **in place** to a single minimal muted line (`<name> · Hidden` + eye-off toggle) without re-sorting or shifting list order, sharing the unified `180 ms` (`0s` reduced-motion) collapse transition. |
| **CA-7** | **Dedicated Apps Launcher** | Separate the Apps tiles on Today into a clearly bounded **Apps Launcher** zone (`section.launcher`, subtle raised container + header) visually distinct from the chronological agenda and news/stale-contacts footer. |
| **CA-8** | **Test Checklist Cleanup** | Add `'uat'` to `DEPRECATED_APPS` in `apps/shell/src/host/deprecated.ts` so the Test Checklist subapp/section is removed from Today, Apps launcher, and Settings surfaces while keeping existing test fixtures intact. |

---

## 3. Track 3 — Contacts, Invites & Relationship Tracking (`CA-9..CA-14`)

| ID | Feature | Concrete Specification |
| :--- | :--- | :--- |
| **CA-9** | **Multi-Person Selection** | Allow selecting **multiple people/family tags** on an event or quick-add item (e.g., `Nick + Kaylin`, `Nick + Andy`) via multi-select chips (`aria-pressed`), storing additional category/person ids cleanly and rendering combined pills on Today and `EventSheet`. |
| **CA-10** | **Add People from Contacts** | Inside `QuickAdd.svelte` and `EventSheet.svelte`, provide a lightweight **"+ Add person"** picker searching `core_people` (Contacts) so attendees can be linked directly during event creation or editing. |
| **CA-11** | **Self-Email Filtering (Root-Cause Fix)** | `matchAttendees()` (`apps/shell/src/calendar/attendees.ts`) previously received only `user.email`. Feed it **all** of the owner's own email addresses: `user.email`, every `contacts_identities` email (USCD, FMCG, Job search, Baypath, Milford, Personal Gmail), and every `DeviceCalendar.account` address — omitting self cleanly from displayed attendees everywhere. |
| **CA-12** | **Auto-Log Meeting Contacts (Dedupe & Noise Guard)** | Automatically log a `contacts_interactions` touchpoint (`kind: 'Meeting'`, `source: 'supra-meeting'`) for matched contacts on a calendar event **with strict anti-noise rules**: (1) fires only after the meeting's `end` time has passed (never future meetings); (2) skips declined/cancelled events; (3) deduplicates deterministically by `meeting:<eventId>:<YYYY-MM-DD>:<personId>` so repeat syncs/opens never double-log; (4) caps automatic logging at **≤ 12 matched attendees** (larger all-hands invites show a 1-tap *"Log meeting for N contacts"* button instead of spamming touchpoints). |
| **CA-13** | **Meeting Detail Cleanup** | Remove the `"In Contacts by name"` provenance string from `EventSheet.svelte:345`; matched attendees display cleanly with their contact name, email/status, and open-contact action. |
| **CA-14** | **Quick-Action Expandable Contact Card & Restored Reach-Out / Stale Placement** | (a) In `ContactSheet.svelte` / Today contact quick-actions, add an **expandable detail block** showing **Position**, **Company** (clickable deep-link opening that Organization card in Contacts), **Last touchpoint**, and **Model C Relationship Health**; tapping the person's name opens their full Contact card (`superapp://contacts/person/<id>`). (b) Restore the suggested **People to reach** prompt cleanly, and place **Stale contacts** below the calendar alongside the **News** section so the top agenda stays uncluttered. |
| **CA-14c** | **Scheduled-Meeting Health Upgrade & Stale Removal** | When a contact has an upcoming non-declined, non-cancelled meeting scheduled on Today/calendar (`startMs > nowMs`, matched via `matchAttendees` or event person links), **remove them from the Stale / overdue reach-out list** and upgrade their displayed health badge to **`Scheduled · <Day Time>`** (on-track) without overwriting `last_touch` (so cancelling reverts health cleanly, and once the meeting finishes `CA-12` auto-logs the touch). |

---

## 4. Track 4 — Weather & News Modules (`CA-15..CA-16`)

| ID | Feature | Concrete Specification |
| :--- | :--- | :--- |
| **CA-15** | **Weather Timestamp Removal** | Remove `" · as of HH:MM"` from Today weather lines (`apps/shell/src/today/forecast.ts`) and `"Forecast as of HH:MM"` from `EventSheet.svelte` (keep internal freshness threshold logic without cluttering the UI with timestamps). |
| **CA-16** | **Aerie Past News History Fix (Root-Cause Fix)** | Root cause found in `server/pb_hooks/lib/aerie-adapter.js:52-60`: `owners(app)` only polled owners who already had an `aerie_settings` row or `aerie_starter` row — returning `[]` on fresh installs until settings were manually saved! **Fix:** (1) Include all active `users` (and `digest_sources` owners) in `aerie-adapter.js` `owners(app)` so `aerie_fetch` automatically seeds starters and populates `aerie_items` history immediately; (2) trigger an immediate non-blocking poll when `aerie_settings` is first created or when `POST /api/sa/aerie/refresh` runs; (3) verify `subapps/aerie` renders all 30 days of archived stories grouped by day cleanly (including Past / Yesterday / earlier days, never empty when `aerie_items` exists). |

---

## 5. Track 5 — Weather & Environmental Events on Agenda (`CA-17..CA-20`, `T-108`)

| ID | Feature | Concrete Specification |
| :--- | :--- | :--- |
| **CA-17** | **Precipitation Start Alerts (Agenda View)** | Scan a day's 15-minute `core_forecast` slots for dry → rain/snow/sleet/mix onset transitions (probability ≥ 40% or measurable precip, debounced by ≥ 90 min) and insert lightweight non-blocking chronological agenda markers at the exact forecasted start time (e.g. `3:15 PM · Rain starts (70%)`, `6:30 PM · Snow starts`). Never deducts from free time / `focusWindow`; tapping opens `superapp://weather/`. |
| **CA-18** | **Severe Weather Marking (Day View)** | Mirror NWS `weather_alerts` read-only in the shell and flag major weather systems (Hurricane, Blizzard, Winter Storm, Nor'easter, Severe Thunderstorm, Tornado, Flood, High Wind) directly as a prominent Day-View Severe Weather banner/marker for any covered day (plus a subtle day-dot indicator on the week strip). Tapping opens `superapp://weather/`. |
| **CA-19** | **Astronomical & Environmental Events (Agenda View)** | Surface notable cosmic and terrestrial events on matching dates as calm non-blocking agenda entries: (a) pure offline deterministic ephemeris (`2026–2030`) for major meteor shower peaks, solar/lunar eclipses, and solstices/equinoxes; (b) optional NOAA SWPC public Kp-index forecast (`services.swpc.noaa.gov`, fixed host, zero API key/PII, `T-108`) surfacing predicted geomagnetic storms (`Kp >= 5`) such as `9:00 PM · Possible Northern Lights (Kp 6)`. |
| **CA-20** | **Weather Visibility Settings** | Persist phone-local `weather.agenda.v1` (`{ precipStarts, severeWeather, astroEvents }`, all default `true`) and provide granular standardized **Eye / Eye-off icon toggle buttons** (`CA-5`, 48 px, `aria-pressed`) in Weather Settings so users independently show or hide each category on Today's agenda. |
