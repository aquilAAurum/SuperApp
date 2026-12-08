# Sprint P2-5b Test Plan: Supra Calendar Adds & Edits (D09)

- **Doc ID:** D09 (Test Plan) · **Producer:** Russ (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-017`](../../../features/SA-2026-017_Calendar_Adds_Edits.md) (`CA-1..CA-16`), [`Sprint_P2-5b_Plan.md`](../Sprint_P2-5b_Plan.md), `THREAT_MODEL.md` (`T-107`).

| ID | Slice | Verification |
| :--- | :--- | :--- |
| **CA-2** | A | Unit `agenda.test.ts` & `leave.test.ts`: every formatted time uses 12h (`7:00 AM`, `2:35 PM`); zero 24h strings on Today/EventSheet. |
| **CA-8** | A | Unit `deprecated.test.ts` + E2E: `uat` Test Checklist hidden from Today, Apps launcher, and Settings. |
| **CA-11** | A | Unit `attendees.test.ts`: owner's `user.email`, `contacts_identities` addresses, and calendar account emails are all omitted from matched attendees. |
| **CA-13** | A | E2E `today.spec.ts`: EventSheet never renders `"In Contacts by name"`. |
| **CA-15** | A | Unit `forecast.test.ts` & E2E: zero `"as of"` strings rendered on Today or EventSheet weather lines. |
| **CA-16** | A | Unit + PocketBase integration (`pb-integration.mjs`): `aerie-adapter.js` `owners()` discovers active users without prior `aerie_settings`, seeds starters, populates past `aerie_items`, and `subapps/aerie` renders multi-day past stories cleanly. |
| **CA-1** | B | Unit `agenda.test.ts` + E2E: event with 25m drive renders a blocked `Drive` segment before the event and deducts 25m from `focusWindow` / free time. |
| **CA-3** | B | Unit + PocketBase integration + E2E: 7:00 AM Breakfast, 12:00 PM Lunch, 6:00 PM Dinner slots appear chronologically; planned EatWell menu surfaces inline; logged meal shows compact checkmark; tap opens EatWell on matching meal. |
| **CA-4** | B | E2E `today.spec.ts`: horizontal card-slide classes applied on day switch; `0s` duration under `prefers-reduced-motion: reduce`. |
| **CA-5 / CA-6** | B | E2E `settings.spec.ts` & `today.spec.ts`: eye/eye-off buttons (`aria-pressed`, 48 px) hide/show calendars **in place** without changing list order; axe WCAG 2.1 AA clean in Light, Obsidian, and Veridian. |
| **CA-7** | B | E2E `today.spec.ts`: Dedicated Apps Launcher section has distinct container boundary and landmark heading. |
| **CA-9 / CA-10** | C | Unit `grammar.test.ts` + E2E: multi-person selection (`Nick + Kaylin`) and adding contacts from `core_people` inside `QuickAdd` & `EventSheet` persist and render cleanly. |
| **CA-12** | C | Unit `attendees.test.ts` / `meeting-log.test.ts` (`T-107`): auto-logs only after meeting `end`, skips declined/cancelled, deduplicates `meeting:<eventId>:<date>:<personId>`, and skips auto-logging when matched attendees > 12 (showing manual button). |
| **CA-14** | C | E2E `today.spec.ts`: expandable Contact quick card shows position, clickable company link (`superapp://contacts/org/<id>`), last touch, Model C health, and clickable name → full card; Reach-Out prompt restored; Stale contacts positioned below calendar alongside News; axe WCAG 2.1 AA clean. |
