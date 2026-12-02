# Super app: Sprint P2-3 Plan (Weather close-out)

**Doc ID:** D01   ·   **Project Profile:** [`project-profile.md`](../../../project-profile.md)   ·   **From:** Qz (Product Manager)   ·   **To:** Nick   ·   **Date:** 2026-12-02   ·   **Status:** Proposal. Scope confirmed by Nick on 2026-12-02 through the [sprint detail](Phase_2_Sprint_Detail.md) (E-2: UV and air quality deferred); awaiting Nick's approval of this plan

**How this plan was made:** Qz drafted it from the sprint detail and the repository; the base agent (Claude, no persona) reviewed it against the code; Qz revised. No other persona was used. Mara updates one threat row (T-59) and the plan says so. The record is in the [Appendix](#appendix-planning-record).

**Sprint Goal:** Weather R1 passes its Pixel checks, and Today shows the forecast on timed items and phone-calendar events for today and tomorrow, matched on the phone.

---

## 1. Prerequisites & Assumptions

| # | Prerequisite | Verified how (and by whom) | Status |
| :-- | :-- | :-- | :-- |
| P1 | M4 D10 PASS (location, notifications, ntfy on the Pixel), so Weather's checks don't re-test the platform | Sprint P2-1 Definition of Done | ☐ |
| P2 | Weather R1 is on `main`: server hooks, `core_forecast` slots with outdoor and drive verdicts, subapp 0.1.0 | PR #55 via #56; `server/pb_hooks/lib/weather-core.js` (`driveVerdict`, slot builder); `subapps/weather/app.json` 0.1.0. Checked by the base agent | ☑ |
| P3 | The shell can mirror `core_forecast` read-only: the collection is owner-readable, hook-written, and the sync layer mirrors collections by name | `server/pb_migrations/1766100000_weather.js` (`listRule`/`viewRule` owner, write rules null, T-60); `today/service.ts` uses `sync.refresh` by name. Base agent | ☑ |
| P4 | The shell does not read `core_forecast` today | No reference under `apps/shell/src`. Base agent | ☑ |
| P5 | SA-2026-011's PRD lives in `aquilAAurum/weather` (v0.9), not in this repository; the D01 gate needs an in-repo link | Roadmap row; `docs/features/` has no SA-2026-011 file. Base agent | ☐ fixed by item 1 in §2 |
| P6 | Target environment: Pixel with the P2-2 APK; mini PC running the Weather hooks and ntfy; NWS reachable from the mini PC | Nick (manual) | ☐ |
| P7 | Secrets | N/A: NWS needs no key; AirNow deferred (E-2) | |

## 2. Active Scope

| # | ID | Slice | Feature / User Story | PRD | Track | State | Persona |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 1 | SA-2026-011 | Pre-sprint | In-repo pointer `docs/features/SA-2026-011_Weather.md`: PRD location, version, the commit it was built from, and the WX-1..14 acceptance list that D10 checks | the file itself | S | `1_PRD` | Qz |
| 2 | SA-2026-011 | **S1 Pixel checks** (manual + fixes) | Weather D10: location consent and 0.01° rounding; Milford fallback after 24 h; warnings and watches on `alerts`, skipping the nudge budget; 7 pm brief via ntfy; outlook-change pushes; `weather/now` tile on Today; subapp Home, brief and settings screens. Failures fixed in this slice or filed with owners | SA-2026-011 §10 | F | `5_REVIEW` | Russ drafts D10, Nick runs |
| 3 | SA-2026-011 / SA-2026-009 | **S2 Forecast on Today** (APK) | Shell mirrors `core_forecast` read-only. Today and the Event sheet show one line per timed item for today and tomorrow: the slot's outdoor condition ("Rain 70% · 52°"); the drive verdict instead when the item has a drive buffer and the verdict is not "ok". Phone-calendar events are matched **on the phone only**. No line when there is no slot (all-day items, beyond tomorrow, no forecast yet). Stale forecast (> 3 h old) shows "as of 2:15" | SA-2026-011 §3.5, ADR-012 #7 | F | `2_DESIGN` | Jules |
| 4 | SA-2026-011 | S2 | ADR-012 #7 amendment (phone-side matching) and T-59 "planned" note closed | — | F | `2_DESIGN` | Qz (ADR text), Mara (row) |

**Deferred (out of scope, logged):** UV and air quality (E-2, Weather R2); radar (R2); slots beyond tomorrow (server writes two days, PRD §3.5); weather on the Week view.

**Scope changes during the sprint** (Janus fills this; §2 is not edited retroactively, ADR-002):

| Date | Requested by | Items added / removed | Janus note |
| :-- | :-- | :-- | :-- |
| | | | |

## 3. Workflow

`core/workflow/state-machine.md` (V4) without modification. Item 1 is Track S. Item 2 enters at `5_REVIEW` because R1 is built. Items 3 and 4 are Track F under the existing Weather PRD; `2.5` is the T-59 row update, not a new threat model. Deviation: none. `5_REVIEW` needs a reviewer other than the author.

## 4. Definition of Ready (per item, before `3_BUILD`)

- Item 1 merged, so every in-scope item links to a PRD path in this repository.
- D03 for the forecast line: placement on the row and in the Event sheet, wording, the stale state, and 130% font scale.
- Every acceptance criterion maps to a test in D09.

## 5. Definition of Done (sprint)

- **Functionality:**
  - Weather D10 PASS on the Pixel, or failures filed with owners.
  - A phone-calendar event at 3 pm tomorrow shows its slot's condition on Today and in the Event sheet.
  - An item with "+25m drive" shows the drive verdict when it is not "ok".
  - No line for all-day items or days without slots.
  - Test: no device-calendar title, location or attendee is written to any server collection or log during matching (T-54, T-59).
  - Today's first paint is unchanged: matching runs after the snapshot paint (R3 S2 budget).
- **Quality:** required checks green on `main`; D08 by a reviewer other than the author.
- **Hardening:** T-59 updated. CVH (D11): N/A unless this sprint cuts a release.
- **Docs:** roadmap Weather row shows R1 closed and the follow-ups; ADR-012 amended; SA-2026-010 §9.1 row 4.6 unchanged (tile already built).
- **Learning:** D14 from each persona used.

## 6. Decisions for Nick

None open. E-2 (UV and air quality deferred) was decided in the [sprint detail](Phase_2_Sprint_Detail.md). Approving this plan is the only ask.

---

## Appendix: Planning record

### A. Qz draft (from the sprint detail §4)

S1 Weather D10 against WX-1..14; S2 shell mirrors `core_forecast` and matches phone-calendar events and timed items to slots, with the outdoor verdict, and the drive verdict for items with a buffer; ADR-012 #7 amendment and T-59 note.

### B. Base agent review (findings)

| # | Finding | Evidence |
| :-- | :-- | :-- |
| R-1 | The D01 gate needs every item to link to a PRD in this repository; SA-2026-011's PRD is in another repository | Qz gate contract; `docs/features/` has no SA-2026-011 file |
| R-2 | The draft did not say what shows when there is no slot: slots cover today and tomorrow only, and all-day items have no time | `weather-core.js` builds slots for `dates` = today, tomorrow; agenda all-day items |
| R-3 | The draft did not say what shows when the forecast is old (mini PC offline, NWS down) | `core_forecast.issued_at` field exists; offline-first rule (ADR-004) |
| R-4 | Matching on every Today reload could cost first-paint time, which R3 S2 budgeted | `today/snapshot.ts`; SA-2026-010 §9.1 row 7.2 |
| R-5 | T-59 says phone matching keeps event data on the phone; the draft had no test proving it | THREAT_MODEL T-59 ("planned; T-54 holds") |
| R-6 | Weather D10 would re-test location and notifications unless M4 D10 has passed first | Sprint P2-1 scope (M4 D10) |

### C. What Qz changed

| Finding | Change |
| :-- | :-- |
| R-1 | Pointer file added as item 1 and a Definition of Ready condition |
| R-2 | "No line" cases listed in item 3 and the Definition of Done; Week view and later days deferred |
| R-3 | Stale state ("as of …" after 3 h) added to item 3 and D03 |
| R-4 | Definition of Done: matching runs after the snapshot paint |
| R-5 | Definition of Done: a test that no calendar data reaches the server or logs |
| R-6 | Prerequisite P1 made explicit |
