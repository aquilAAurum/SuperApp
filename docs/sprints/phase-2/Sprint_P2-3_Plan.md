# Super app: Sprint P2-3 Plan (Weather close-out & The Aerie R1)

**Doc ID:** D01   ·   **Project Profile:** [`project-profile.md`](../../../project-profile.md)   ·   **From:** Qz (Product Manager)   ·   **To:** Nick   ·   **Date:** 2026-12-07 (revised from 2026-12-02)   ·   **Status:** **Approved** (Nick, 2026-12-07: Weather close-out + S2b Today/Settings UX polish with multi-step Settings sub-menus + The Aerie R1 `SA-2026-014` & `I-3` long-link cap bundled into one P2-3 APK; E-2 deferred)

**How this plan was made:** Qz drafted the Weather scope on 2026-12-02 (reviewed against code by Claude); on 2026-12-07 Qz (Gemini) added The Aerie R1 (`SA-2026-014`, PRD already approved 2026-12-06) per Nick's request for a subapp to view all older Digest/Milford feed items, plus S2b Today/Settings UX polish and the `I-3` long-link cap fix (`launcher.open` 128 → 2048 chars for `https:` URLs). Mara updates `T-59` and promotes Aerie `T-78..T-86`. The record is in the [Appendix](#appendix-planning-record).

**Sprint Goal:** Weather R1 passes its Pixel checks with phone-side forecast indicators on Today, **Today & Settings get Nick's 10 usability upgrades** (agenda-first layout, full/abbreviated names, quick reach-out scheduling, swipeable days/weeks with fade, people indicators, editable family labels, easy calendar hiding, multi-step Settings sub-menus), **and** The Aerie R1 (`aerie` subapp + shared server archive) ships so Nick can browse all older Digest/Milford items offline with working long-link open — all in one P2-3 APK.

---

## 1. Prerequisites & Assumptions

| # | Prerequisite | Verified how (and by whom) | Status |
| :-- | :-- | :-- | :-- |
| P1 | M4 D10 PASS (location, notifications, ntfy on the Pixel), so Weather's checks don't re-test the platform and new subapp publishing mitigation lifts (`SA-2026-014` D-1) | Sprint P2-1 Definition of Done; `superapp-ntfy` running on mini PC (2026-12-07) | ☐ (Pixel checklist run pending) |
| P2 | Weather R1 is on `main`: server hooks, `core_forecast` slots with outdoor and drive verdicts, subapp 0.1.0 | PR #55 via #56; `server/pb_hooks/lib/weather-core.js` (`driveVerdict`, slot builder); `subapps/weather/app.json` 0.1.0. Checked by the base agent | ☑ |
| P3 | The shell can mirror `core_forecast` read-only: the collection is owner-readable, hook-written, and the sync layer mirrors collections by name | `server/pb_migrations/1766100000_weather.js` (`listRule`/`viewRule` owner, write rules null, T-60); `today/service.ts` uses `sync.refresh` by name. Base agent | ☑ |
| P4 | The shell does not read `core_forecast` today | No reference under `apps/shell/src`. Base agent | ☑ |
| P5 | SA-2026-011's PRD lives in `aquilAAurum/weather` (v0.9), not in this repository; the D01 gate needs an in-repo link | In-repo pointer created: [`docs/features/SA-2026-011_Weather.md`](../../features/SA-2026-011_Weather.md) | ☑ |
| P6 | Target environment: Pixel with latest APK (`66b7f4f`); mini PC running Weather hooks and `superapp-ntfy`; NWS and all 5 Milford digest feeds reachable from mini PC | Verified live by Nick on 2026-12-07 | ☑ |
| P7 | Secrets | N/A: NWS and public RSS/Atom feeds need no key; AirNow deferred (E-2) | ☑ |
| P8 | The Aerie PRD (`SA-2026-014`) approved and R0 live feed validation complete | `docs/features/SA-2026-014_The_Aerie.md` v0.4 (Approved 2026-12-06, PR #67 `b285c07`); 5 Milford starter feeds verified working on mini PC 2026-12-07 | ☑ |
| P9 | `launcher.open` currently caps `target` at 128 chars (`packages/contracts/src/methods.ts:150`), which truncates/refuses Google News article links (`SA-2026-014` I-3 / F-7) | Checked at `66b7f4f`; fixed in item 8 (S4 APK alongside S2/S2b) | ☐ fixed by item 8 in §2 |

## 2. Active Scope

| # | ID | Slice | Feature / User Story | PRD | Track | State | Persona |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| 1 | SA-2026-011 | Pre-sprint | In-repo pointer [`docs/features/SA-2026-011_Weather.md`](../../features/SA-2026-011_Weather.md): PRD location, version, the commit it was built from, and the WX-1..14 acceptance list that D10 checks | [SA-2026-011](../../features/SA-2026-011_Weather.md) | S | `5_REVIEW` | Qz (Gemini) |
| 2 | SA-2026-011 | **S1 Weather Pixel checks** (manual + fixes) | Weather D10: location consent and 0.01° rounding; Milford fallback after 24 h; warnings and watches on `alerts`, skipping the nudge budget; 7 pm brief via ntfy; outlook-change pushes; `weather/now` tile on Today; subapp Home, brief and settings screens. Failures fixed in this slice or filed with owners | SA-2026-011 §10 | F | `5_REVIEW` | Russ (Gemini) drafts D10, Nick runs |
| 3 | SA-2026-011 / SA-2026-009 | **S2 Forecast indicator on Today** (APK) | Shell mirrors `core_forecast` read-only. Today and the Event sheet show a compact **weather indicator** next to each timed agenda item for today and tomorrow: the slot's outdoor condition ("Rain 70% · 52°"); the drive verdict instead when the item has a drive buffer and the verdict is not "ok". Phone-calendar events are matched **on the phone only**. No indicator for all-day items or days without slots; stale (> 3 h) shows "as of 2:15" | SA-2026-011 §3.5, ADR-012 #7 | F | `2_DESIGN` | Jules (Claude) builds; Jane/Mara/Russ (Gemini) review |
| 4 | SA-2026-011 | S2 docs | ADR-012 #7 amendment (phone-side matching) and T-59 "planned" note closed | — | F | `2_DESIGN` | Qz (Gemini), Mara (Gemini) |
| 5 | SA-2026-009 / SA-2026-010 | **S2b Today & Settings UX Polish** (APK — Nick, 2026-12-07) | **Today layout & navigation:** (a) move **Agenda above People to reach**; (b) show **full first + last names** on People to reach, falling back to an **abbreviated form** (`First L.` / `F. Last`) when overflowing so chips never clip; (c) add **Schedule reach-out** with quick buttons (**Today**, **Tomorrow**, **In 3 days**, **Next week**, custom date) alongside **Log a touch** inside `ContactSheet.svelte`; (d) make **Today swipeable** left/right across days (without conflicting with item swipe-to-resolve or horizontal strips) and add subtle **swiped fade transitions** (`≤ 200 ms`, `prefers-reduced-motion`-safe) between days and weeks; (e) show a compact **people indicator** on Agenda events (person/category chip + attendee/linked-contact indicator). **Calendars & Settings:** (f) allow **editable names** for `kid1`, `kid2`, `partner`, etc. across Today, Week, QuickAdd, EventSheet & CalendarSettings (internal keys unchanged); (g) add one-tap **Show/Hide calendar** toggles in `CalendarSettings.svelte` (preserving assigned category) + quick hide from `EventSheet.svelte`; (h) reorganize `Settings.svelte` into **multi-step sub-menus** (1-line live summaries on the main Settings hub opening dedicated sub-screens for Calendars & Labels, Digest, Notifications, App manager, Sync centre, Permissions, Diagnostics, Server & About, with Android Back support) | [SA-2026-009](../../features/SA-2026-009_Today_Home.md), [SA-2026-010](../../features/SA-2026-010_Supra_Refresh_Evaluation.md) | F | `2_DESIGN` | Anansi (Claude) D03; Jules (Claude) builds; Jane/Mara/Russ (Gemini) review |
| 6 | SA-2026-014 | **Pre-sprint (Aerie)** | Draft & approve **ADR-023** (Aerie ingestion amending ADR-014: shared `lib/feed-core.js`, 30-day archive, updated starter URLs, K5 restated per `I-5` to `body_hash` skip rate ≥ 80%); promote `T-78..T-86` from PRD Appendix C into `THREAT_MODEL.md`; verify D09 mapping (`AE-01..AE-18`) | [SA-2026-014](../../features/SA-2026-014_The_Aerie.md) §7–§9 | F | `2_DESIGN` | Arthur (Claude) drafts ADR-023; Qz/Mara/Russ (Gemini) review |
| 7 | SA-2026-014 | **S3 Aerie / Digest Archive Server** | Shared `server/pb_hooks/lib/feed-core.js` powering both Today's 2-headline Digest and The Aerie archive; migrations for extended `digest_sources` + `aerie_items`, `aerie_feeds`, `aerie_settings`; 30-day retention (200/source, 3,000 total, soft-delete + 14-day purge), cross-feed dedupe (native over Google News), Town Alert Center `nudges` push + `aerie/alert` Today glance (`AE-01..AE-10`) | [SA-2026-014](../../features/SA-2026-014_The_Aerie.md) §7–§9.2 | F | `2_DESIGN` | Jules (Claude) builds; Jane/Mara/Russ (Gemini) review |
| 8 | SA-2026-014 | **S4 `aerie` Subapp v0.1.0 + Long-Link Cap (APK)** | Build & publish `subapps/aerie` (`0.1.0`, launcher label **Aerie**): browse all older items across **Town**, **News** (incl. Google News & YouTube), and **Meetings**, grouped by day, offline from the encrypted mirror, item sheet with link-out, Sources/health & Settings (`AE-11..AE-18`). Raise `launcher.open` `target` cap for `https:` URLs from `128` to `2048` chars in `packages/contracts/src/methods.ts` (`I-3` / `F-7`, API 1.7) so Google News & long article URLs open directly | [SA-2026-014](../../features/SA-2026-014_The_Aerie.md) §7.10, §9.3, §10 | F | `2_DESIGN` | Anansi (Claude) D03 check; Jules (Claude) builds; Jane/Mara/Russ (Gemini) review |

**Deferred (out of scope, logged):** UV and air quality (E-2, Weather R2); radar (Weather R2); forecast slots beyond tomorrow; weather on Week view; The Aerie R2 (Events section, opt-in followed boards on Today, saved/read flags, owner-added arbitrary feeds pending T-80); Shop & Eat (Later); AI summaries (out of scope).

**Scope changes during the sprint** (Janus fills this; §2 is not edited retroactively after approval, ADR-002):

| Date | Requested by | Items added / removed | Janus note |
| :-- | :-- | :-- | :-- |
| 2026-12-07 | Nick | Added **The Aerie R1 (`SA-2026-014`)** (items 6–8: shared Digest/Aerie archive server + `aerie` subapp to browse all older items + `I-3` 2048-char `launcher.open` cap) into P2-3 (superseding `SA-2026-014` Q-3 deferral to after P2-5) | Added while P2-3 is still in Proposal prior to sprint start; PR #81 fixes Windows `ntfy` YAML and Digest starter seeds ahead of P2-3 |
| 2026-12-07 | Nick | Added **S2b Today & Settings UX Polish** (item 5: full/abbreviated names, ContactSheet Log + quick Schedule reach-out, Agenda above Contacts, swipeable days + swiped fade between days/weeks, people indicator on events, editable `kid1`/`kid2`/family names, easy calendar hiding, multi-step Settings sub-menus); weather indicator on agenda events already covered by item 3 (S2) | Nick confirmed bundling S2 + S2b + S4 (`I-3`) into one P2-3 APK and chose multi-step Settings sub-menus |

## 3. Workflow

`core/workflow/state-machine.md` (Core v4.1 + ADR-005) with cross-model independence (CORE-08): Claude Code (`jules`, `anansi`, `arthur`) authors code/design/ADRs; Gemini (`janus`, `qz`, `jane`, `mara`, `russ`) plans, reviews, audits, and orchestrates. Item 1 is Track S. Item 2 enters at `5_REVIEW` because Weather R1 is built. Items 3–8 are Track F. Delivery order inside P2-3: **Pre-sprint (items 1 & 6) → S1+S2+S2b Weather & Today/Settings UX (items 2–5) → S3+S4 Aerie R1 + I-3 (items 7–8)**, batching S2, S2b, and S4's `I-3` contract bump into a single P2-3 APK so Nick flashes the Pixel once.

## 4. Definition of Ready (per item, before `3_BUILD`)

- **Weather & Today/Settings UX (items 1–5):** Item 1 merged (`docs/features/SA-2026-011_Weather.md`); D03 covering the Today forecast/people indicators, Agenda-above-Contacts order, name abbreviation rule, ContactSheet quick-schedule buttons, day/week swipe + fade (`prefers-reduced-motion`), editable family labels, calendar toggle, and multi-step Settings sub-menus; D09 test mapping.
- **The Aerie R1 (items 6–8):** ADR-023 accepted by Nick; `T-78..T-86` added to `THREAT_MODEL.md` (Mara); `SA-2026-014` Appendix B D03 + §9 D09 (`AE-01..AE-18`) confirmed by Anansi/Russ; P2-1 D10 PASS before publishing `aerie` 0.1.0 to the phone (`SA-2026-014` D-1).

## 5. Definition of Done (sprint)

- **Weather R1 & Today:**
  - Weather D10 PASS on the Pixel, or failures filed with owners.
  - A phone-calendar event at 3 pm tomorrow shows its weather indicator on Today and in the Event sheet; items with `+25m drive` show the drive verdict when not `"ok"`; no indicator for all-day items or days without slots.
  - Test: no device-calendar title, location or attendee is written to any server collection or log during matching (`T-54`, `T-59`).
  - Today's first paint is unchanged: matching runs after the snapshot paint (R3 S2 budget).
- **Today & Settings UX Polish (S2b):**
  - Agenda renders above People to reach; People to reach displays `First Last` and abbreviates cleanly on overflow with zero clipping.
  - Opening a contact on Today offers both **Log a touch** and **Schedule reach-out** with quick buttons (Today, Tomorrow, In 3 days, Next week, custom) creating a synced `core_agenda` item.
  - Today supports left/right day swiping with subtle fade transitions between days and weeks (`≤ 200 ms`, reduced-motion safe) without breaking item swipe-to-resolve or keyboard/D-pad focus.
  - Agenda events show people/attendee indicators and custom user-edited labels for `kid1`, `kid2`, `partner`, etc.
  - Calendars have one-tap Show/Hide toggles (preserving category choice) and Settings uses clean multi-step sub-menus with 1-line summaries and Android Back navigation; all axe-clean.
- **The Aerie R1 (`aerie` subapp & Digest archive):**
  - `AE-01..AE-10` passing (unit + PocketBase integration): shared `lib/feed-core.js` powers both Today's 2-headline Digest and `aerie_items` (30-day retention, dedupe, DTD/size caps, hooks-only writes, Town alert `nudges` push).
  - `AE-11..AE-18` passing (Playwright E2E + axe-core + D10 Pixel checks): Nick can open **Aerie** from Apps, browse all older items across Town/News/Meetings offline from the mirror, view source health / hide sources, and tap any item (including > 128-char Google News URLs via `I-3` `launcher.open` 2048-char cap) to open it in the browser.
- **Quality & Hardening:** All required CI checks green on `main`; cross-model D08 review (`gemini-antigravity` reviewing `claude-code`); `T-59` updated and `T-78..T-86` recorded in `THREAT_MODEL.md`.
- **Docs & Learning:** `roadmap.md` updated (Weather R1 closed, Aerie R1 shipped); `ADR-012` amended; `ADR-023` accepted; D14 retrospectives recorded.

## 6. Decisions for Nick

1. **Approve this revised Sprint P2-3 Plan** (Weather close-out + Today/Settings UX polish + The Aerie R1 archive subapp + `I-3` long-link cap in one P2-3 APK).
2. *(Optional)* Run `tools\validate-aerie-feeds.ps1` once on the mini PC to confirm the remaining Town/Library/School feeds from your residential network before S3 seeds the full Aerie R1 catalogue.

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
