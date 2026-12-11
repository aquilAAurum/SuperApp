# Sprint P3-1 & P3-2 Test Plan: Supra Home Director (D09)

- **Doc ID:** D09 (Test Plan) · **Producer:** Russ (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-018`](../../../features/SA-2026-018_Home_Director.md) (`HD-1..HD-10`), [`Sprint_P3-1_Plan.md`](../Sprint_P3-1_Plan.md), [`D04_Threat_Model_Delta.md`](D04_Threat_Model_Delta.md) (`T-109..T-112`).

| ID | Sprint | Verification |
| :--- | :--- | :--- |
| **HD-1** | P3-1 | Unit `engine.test.ts` + E2E: tasks separate Soft Target Window (`Today` / `This Week` / `Weekend` / soft `planned_day`) from optional Hard Deadline; unfinished soft tasks roll cleanly into Morning Triage without red overdue badges. |
| **HD-2** | P3-1 | Unit `engine.test.ts` + E2E: 1-tap Day-Flip (`Tomorrow`, `This Weekend`, `Next Week`) moves soft tasks cleanly; floating `every! N` recurrence calculates next due from actual completion date (zero stacked duplicates when completed late). |
| **HD-3** | P3-1 | Unit + E2E: calendar-aware capacity bar reads Today's `core_agenda` free time and compares against estimated task duration cleanly. |
| **HD-4** | P3-1 | Unit + E2E: Home Asset CRUD (Make, Model #, Serial #, Warranty, Consumables, Manual/Photo via `files.upload`); consumables search link encodes part string only (zero serial/PII, `T-111`). |
| **HD-5** | P3-1 | Unit + E2E: New England Starter PM templates opt-in cleanly by equipment category and respect criticality tiers (`Protect the House`, `Keep It Running`, `Nice to Have`). |
| **HD-6** | P3-1 | Unit `engine.test.ts` + E2E: completing a task/PM offers 1-tap `+ Flag issue`; flagging pre-links the same Asset with `Specific` vs `Repetitive` indicator (and auto-highlights recurring issues on the Asset); `check_before_next_use` pins a pre-use heads-up onto the next parent task recurrence; `out_of_service` updates Asset badge to `Out of service` and offers Outsource; resolving writes a lightweight dated entry to `tasks_service_logs`. |
| **HD-7** | P3-2 | E2E `tasks.spec.ts`: Kids' Chores view renders 48 px checklist targets, weekly completion streak, zero red guilt states, and parent-phone owner isolation (`HD-Q2`). |
| **HD-8** | P3-1 | Unit + E2E: marking any task/PM/issue as **Outsource** spawns Step 1 (`Call <Contractor>`) with Phone-Ready Brief (Contacts Call/Text/Email + Asset specs); `Mark Scheduled` completes Step 1, writes a `core_agenda` event linked to contractor Contact, and moves work order to `Scheduled`; 1-tap post-visit close-out logs a dated note to `tasks_service_logs` and resets PM clock. |
| **HD-9** | P3-2 | Unit `weather-rules.test.ts` + E2E (`T-112`): Dry-Window Flip proposes moving a `needs_dry` task from a ≥ 50% rain weekend to a dry Friday; First-Freeze (`≤ 32°F`) fires once per season and suppresses on `Already winterized`; Pre-Storm Prep deduplicates by `cap_id`; per-rule Eye-Icon toggles hide/show each weather rule independently. |
| **HD-10** | P3-1 / P3-2 | PocketBase integration (`tasks_*` owner-only & ops-only, `T-109`); `pnpm check` green; Playwright `tasks.spec.ts` axe WCAG 2.1 AA clean in Light & Dark (`reducedMotion: 'reduce'`, 360 px / 130% reflow, zero `innerHTML`). |
