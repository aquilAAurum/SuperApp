# Sprint P2-5b Plan: Supra Calendar Adds & Edits + Aerie History Fix

- **Doc ID:** D01 (Sprint Plan) · **Producer:** Janus / Qz (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Status:** Approved scope (Nick, 2026-12-08 Pixel feedback; [`SA-2026-017`](../../features/SA-2026-017_Calendar_Adds_Edits.md))
- **Sequence:** High-friction bugs first (**Slice A**), then Agenda & Layout (**Slice B**), then Contacts/CRM Sync (**Slice C**).
- **Ship path:** Aerie history fix deploys immediately to Mini PC (`deploy-server.ps1`); shell UI updates ship in **1 APK** (either standalone right after P2-5 S4, or paired with P2-6 Glanceable + Recipe Book R1 if desired).

---

## Slices

| Slice | Focus | Items (`SA-2026-017`) | Primary Files |
| :--- | :--- | :--- | :--- |
| **Slice A — High-Friction Bug Fixes & Cleanup** | Immediate reliability & clarity wins | `CA-16` Aerie past news fix (`aerie-adapter.js` `owners()` + auto-seed/poll + `subapps/aerie` archive check), `CA-2` consistent 12h timestamps everywhere (`agenda.ts`, `leave.ts`, `forecast.ts`), `CA-15` remove Weather `"as of"` timestamps, `CA-11` self-email filtering (user + `contacts_identities` + calendar accounts), `CA-13` remove `"In Contacts by name"`, `CA-8` hide `uat` Test Checklist (`deprecated.ts`) | `server/pb_hooks/lib/aerie-adapter.js`, `server/pb_hooks/aerie.pb.js`, `apps/shell/src/today/{agenda,leave,forecast}.ts`, `apps/shell/src/calendar/attendees.ts`, `apps/shell/src/host/deprecated.ts`, `EventSheet.svelte` |
| **Slice B — Agenda Blocking, Meal Slots, Visibility & Layout** | Physical calendar feel & visual clarity | `CA-1` Drive time rendered as blocked timeline segments (deducted from free/focus time), `CA-3` Meal slots (`7:00 AM`, `12:00 PM`, `6:00 PM`) wired to EatWell `eatwell_plan`/`eatwell_entries` projection, `CA-4` horizontal card-slide day transitions (`180 ms`, `0s` reduced motion), `CA-5` standardized eye / eye-off hide icon buttons, `CA-6` in-place calendar collapse (no re-sort), `CA-7` dedicated bounded Apps Launcher zone | `server/pb_hooks/` (EatWell meal-slot projection), `apps/shell/src/today/agenda.ts`, `Today.svelte`, `Settings.svelte`, `EventSheet.svelte`, `Glyph.svelte` |
| **Slice C — Multi-Person, Contacts Sync & Expandable Quick Card** | Deep Today ↔ Contacts workflow | `CA-9` multi-person/family selection (`Nick + Kaylin`, etc.), `CA-10` add attendees from Contacts in `QuickAdd` & `EventSheet`, `CA-12` auto-log meeting contacts (ended meetings only, deduped by `meeting:<eventId>:<date>:<personId>`, ≤ 12 attendees cap), `CA-14` expandable Contact quick-action card (position, clickable company, last touch, Model C health, clickable name → full card) + restored Reach-Out prompt & Stale contacts below calendar alongside News | `apps/shell/src/today/`, `apps/shell/src/shell.ts`, `apps/shell/src/ui/today/{Today,QuickAdd,EventSheet,ContactSheet}.svelte`, `apps/shell/tests/e2e/` |
