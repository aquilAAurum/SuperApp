# Supra Phase 2: sprint detail and deliverables

- **From:** Qz (Product Manager)   · **To:** Nick   · **Date:** 2026-12-02   · **Status:** Approved (Nick, 2026-12-02: E-1..E-4 as recommended). P2-1 and P2-2 restate approved D01s; this document is the scope check for the P2-3, P2-4 and P2-5 D01s
- **How this was made:** Qz drafted it from the [Phase 2 Plan](Phase_2_Plan.md) and the repository; the base agent (Claude, no persona) reviewed it against the code; Qz revised. Findings and changes are in the [Appendix](#appendix-planning-record). No other persona was used; rows that need one say so.
- **Pace assumed:** Phase 1's, a few days per sprint, two or three slices each, one PR and one APK per slice. Nick runs every Pixel check (D10).

## 1. At a glance

| Sprint | Goal | Slices | Gate to start | Exit (what Nick can see) | D01 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| **P2-1** Stabilise and release | What is built is checked, measured and released | S1 fixes · S2 Pixel checks and numbers · S3 release · S4 M5 PRD | None | v0.1.0 installed from a signed APK; offline state in < 1 s | [Approved](Sprint_P2-1_Plan.md) |
| **P2-2** Links and owner view | Apps open each other with context; the owner sees and rolls back | S1 links · S2 owner view | P2-1 done; M5 PRD approved | "550 cal …" opens EatWell prefilled; a link from another app opens a Contacts card; manual rollback | [Approved](Sprint_P2-2_Plan.md) |
| **P2-3** Weather close-out, Today/Settings UX & The Aerie R1 | Weather R1 checked on Pixel + Today weather/people indicators & UX upgrades + Aerie subapp for browsing all older Digest/Milford items | S1 Weather Pixel checks · S2 forecast on Today · S2b Today & Settings UX (multi-step Settings, swipe/fade, names, schedule reach-out, editable kid names, easy calendar hide) · S3 Aerie/Digest archive server · S4 `aerie` subapp v0.1.0 + `I-3` long-link cap | M4 D10 PASS (P2-1); ADR-023 + `T-78..T-86` | Tomorrow's 3 pm dentist shows weather & people indicators on Today; Today/Settings UX polished; **Aerie** subapp browses all older items offline — in one P2-3 APK | [Approved](Sprint_P2-3_Plan.md) |
| **P2-4** Leave on time, Veridian & EatWell Groceries | Time-critical items need no app open; Veridian default dark theme; EatWell Target & Shaw's grocery pills | S1 leave-by · S2 departure alert & Navigate · S3 Veridian dark mode (`SA-2026-015`, 4th & default dark theme) · S4 EatWell dual Target & Shaw's grocery pills | ADR-020 accepted; `T-88..T-91`; D03 & D09 | Leave-by alert fires on time locked; one tap opens Maps; Veridian axe-clean; Target/Shaw's pills open store search | [Approved](Sprint_P2-4_Plan.md) |
| **P2-5** Contacts v2 Redesign *(zero APK)* | Lighter Obsidian-like editing, Model C Relationship Health + `Acolyte` circle, Merge, Discovery Graph v2, Org enrichment + Contact-card news since last touch | S1 People list health flags + `Acolyte`, seniority/recency, LinkedIn/Baypath exclusion, Merge & cleanup · S2 Obsidian-style Markdown/`[[wikilink]]` editing · S3 Discovery Graph v2 · S4 Mini PC Org enrichment & company RSS/Google News on Org & Contact cards | SA-2026-007 R2; Mara threat rows; D03 & D09 | Fast `.md`-like editing; zero LinkedIn/Baypath noise; lossless Merge; Contact card shows org headlines since last touch | After P2-4 |
| **P2-6** Glanceable *(1 APK)* | The next block is visible without opening Supra | S1 home-screen widget · S2 opt-in status-bar chip | ADR-021 accepted; E-1, E-4; Priya §D | Widget shows the next block; lock screen shows nothing private | After P2-5 |
| **P2-7** Stride R1 ("Log & Plan") *(zero APK)* | Training tracker & progressive trainer R1 | `stride_*` migration + `subapps/stride` v0.1.0 (Garmin/Peloton import, check-in + body map, 28-day ACWR proposals, Today glance, EatWell link) | Priya D18; Mara threat rows | ST-1..ST-7 passing; zero APK needed | After P2-6 |
| **Next** | Decided after P2-7 (Q-3) | Stride R2 (Health Connect + APK), M6, Weather R2, Aerie R2, or Week lanes & transitions (E-1) | Nick | — | — |

Change from the original sequence (Nick, 2026-12-07): Veridian (`SA-2026-015`) and EatWell grocery deep-link pills join P2-4; Contacts v2 Redesign slots into P2-5 (zero APK); Glanceable moves to P2-6; Stride R1 slots into P2-7 (zero APK).

## 2. P2-1 Stabilise and release (approved)

| Slice | Deliverable | Where | Done when | Who |
| :-- | :-- | :-- | :-- | :-- |
| S1 Fixes (APK) | `files.upload` limit: schema raised to 34,952,536 base64 chars (25 MiB) or the promise lowered, with a boundary test | `packages/contracts`, `apps/shell/src/bridge` | 24 MB file accepted, 26 MB refused with a clear error | Jules |
| S1 | Reachability fast-fail: short first probe, skip it when no network or VPN interface is up | `ServerClient.health`, a `ConnectivityManager` check | Mini PC off → offline state in < 1 s | Jules |
| S1 | Black status bar and margins on the dark theme | Shell theme / `MainActivity` | Seen on the Pixel | Jules |
| S2 Pixel checks (manual) | M4 D10: launch, location, contacts, notifications + ntfy, share, files, in one checklist | D10 file per APK | D10 PASS, or failures filed with owners | Russ drafts, Nick runs |
| S2 | Refresh R1 exit: time-to-exit walkthrough; cold start, first paint, write frame time (Diagnostics → Last start) | Roadmap numbers table | < 15 s walkthrough; numbers recorded | Nick runs, Russ records |
| S3 Release | v0.1.0: D12 Release Record, signed APK, SBOM, provenance, rollback by reinstalling the previous APK (tested) | `release` environment, D12 | Tag on `main`; CVH (D11) PASS | Theo |
| S4 M5 PRD | SA-2026-005 written to P2-2's approved scope (links, owner view; bus deferred), with the Gate Self-Check | `docs/features/SA-2026-005_App_Manager_Bus.md` | Nick approves; Janus validates | Qz |

**Documents out of P2-1:** D10 (M4, R1), D12, D11, SA-2026-005, roadmap numbers, D14 per persona.

## 3. P2-2 Links and owner view (approved)

| Slice | Deliverable | Done when |
| :-- | :-- | :-- |
| S1 Links (APK) | Cross-app `nav.open` to declared `deepLinks`; inbound `superapp://` intent filter (Step 0 allow-list updated); API minor: query names in `deepLinks`, `openedBy` in context; one shell link parser | Undeclared path refused and logged; safe mode and disabled apps refuse links |
| S1 | T-75 fix: agenda and glance links only to their own app | Test: a glance pointing at another app is rejected on write |
| S1 | EatWell declares `/add?name&kcal&meal`; quick add "550 cal …" opens it prefilled; Contacts declares `/person/:id` | Nothing logged until the owner taps Add |
| S2 Owner view (APK) | App manager in Settings: version, source, size, last error, SDK; keep the previous published version; one-tap rollback; disable/enable | Rolled-back app reopens on the previous version |
| S2 | Notification inbox from `core_notifications`, read state, deep link back, 30-day purge | Every subapp notification appears with a working link |
| S2 | Log export to `diagnostics`, shareable with `nav.share` | Test: no token, password or full URL in the export |

**Documents out of P2-2:** D03 (App manager, inbox, EatWell prefill), D09, D08 by a reviewer other than the author, D10, Priya's confirmation of the §D delta (before build), roadmap M5 row "closed in parts", D14.

## 4. P2-3 Weather close-out (proposal)

**Starting point (checked in code):** the server already writes 15-minute slots for today and tomorrow, each with outdoor and drive verdicts (`server/pb_hooks/lib/weather-core.js`, `driveVerdict`). The shell does not read `core_forecast` anywhere yet (finding R-3), so "weather on calendar events" is a shell feature, not a server one.

| Slice | Deliverable | Where | Done when | Who |
| :-- | :-- | :-- | :-- | :-- |
| S1 Pixel checks and fixes | Weather D10 against PRD §10 WX-1..14: location consent and 0.01° rounding, warnings on the `alerts` channel, the 7 pm brief via ntfy, the `weather/now` tile, Milford fallback after 24 h | D10 file; fixes in `subapps/weather`, `weather-core.js` | D10 PASS or issues filed with owners | Russ drafts, Nick runs |
| S2 Forecast on Today (APK) | Shell mirrors `core_forecast` read-only and matches **phone-calendar** events and timed Supra items to their slots; shows a one-line condition on the row (outdoor verdict; drive verdict when the item has a drive buffer); matching happens on the phone only (T-54, T-59) | `apps/shell/src/today/agenda.ts`, sync config, `Today.svelte` | An event at 3 pm tomorrow shows its slot's condition; no event data leaves the phone (test) | Jules |
| S2 | ADR-012 #7 amendment text (phone matching) and the T-59 "planned" note closed | `docs/adr/ADR-012…`, `THREAT_MODEL.md` | Janus validates | Qz, Mara (row update only) |

**Out (E-2, deferred to Weather R2):** UV and air quality (AirNow): needs an API key, a new outbound host and a threat row. Radar stays in Weather R2.

**Documents out of P2-3:** Weather D10, D09 for S2, ADR-012 amendment, roadmap Weather row (R1 closed), D14.

## 5. P2-4 Leave on time, and P2-5 Glanceable (proposal)

### 5.1 P2-4 Leave on time

**Starting point (checked in code):** quick add parses `+25m drive` / `+10m prep` and saves a separate buffer block before the item (`today/grammar.ts:76`, `today/service.ts:151`). Phone-calendar events are read-only and have no buffer (R-4). Notifications are scheduled with `allowWhileIdle` and no exact-alarm permission (`native/CapabilityBroker.ts:356`; manifest), so Android may deliver them minutes late in Doze (R-2).

| Slice | Deliverable | Done when | Who |
| :-- | :-- | :-- | :-- |
| Pre-sprint | **ADR-020** Leave-by with fixed times: leave time = start − drive − prep; where drive times come from (E-3); exact-alarm permission and its fallback; Navigate allowlist (`google.navigation:`, `geo:`); auto-expiry; no routing provider (Q-4) | Accepted by Nick | Arthur drafts, Qz reviews |
| Pre-sprint | Threat rows: alert content on the lock screen, exact-alarm permission, address in a Navigate URL | Rows with control and test | Mara, checked by the base agent |
| S1 Leave-by (APK) | Today shows "Leave 2:35 · 25m drive (fixed)" on items with a drive time; edit inline; preset chips (+10, +15, +25, +40 min); Weather's drive verdict shown when it is not "ok" ("Snow: allow extra time") | Editing the drive time moves the leave time; poor-weather verdict visible | Jules |
| S2 Alert and Navigate (APK) | Departure alert on `alerts` at leave time (exact alarm, or inexact with a stated tolerance if the permission is refused), auto-expires at the start time; action **Navigate** opens Maps to the event location; quiet hours do not hold it (it is time-critical, ADR-015) | Phone locked and idle: alert within 1 min of leave time; Navigate opens Maps | Jules |

**Exit:** on a travel day, time-to-exit < 15 s; the alert arrives on time with the phone locked.

### 5.2 P2-5 Glanceable

**Starting point:** no native widget code exists (`MainActivity.java` and four plugins only). Background sync is deferred (ADR-016), and widgets are one of its listed revisit triggers.

| Slice | Deliverable | Done when | Who |
| :-- | :-- | :-- | :-- |
| Pre-sprint | **ADR-021** Widget and chip: the plaintext snapshot (next block title, time, leave-by; nothing else), lock-screen redaction, refresh policy (E-4); records the ADR-016 revisit outcome | Accepted by Nick | Arthur drafts, Qz reviews |
| Pre-sprint | Threat rows and §D entry for the snapshot outside SQLCipher | Priya confirms §D | Mara, Priya |
| S1 Home-screen widget (APK) | Kotlin `AppWidgetProvider` reading the snapshot; updated when Supra writes an agenda change or resumes; tap opens Today | Widget shows the next block with no app open; empty state when nothing is due | Jules |
| S2 Status-bar chip (APK) | Opt-in ongoing notification for the next leave-by only, off by default, redacted on the lock screen | Off by default; when on, shows only "Leave 2:35" on the lock screen | Jules |

**Exit:** widget shows the next block without opening Supra; nothing private on the lock screen.

## 6. Decisions (Nick, 2026-12-02: all approved as recommended)

| # | Question | Options | Qz recommendation (**approved**) | Cost of yes |
| :-- | :-- | :-- | :-- | :-- |
| E-1 | P2-4 as approved holds nine items (leave-by, chips, verdict, alert, Navigate, widget, chip, lanes, transitions) and two ADRs | (a) keep as one sprint; (b) **split** into P2-4 Leave on time and P2-5 Glanceable, with Week lanes and transitions moved to "Next"; (c) split, and also defer widgets | **(b)**. Week lanes and transitions are polish and optional | (a) a sprint three times Phase 1's size; (b) one more sprint; (c) the widget exit criterion moves out of Phase 2 |
| E-2 | UV and air quality in P2-3 | (a) add AirNow now (key, host, threat row); (b) **defer** to Weather R2 | **(b) defer** | (a) a credential, a new external host and a third slice |
| E-3 | Leave-by for phone-calendar events, which have no drive time | (a) only items with a typed `+drive`; (b) **a drive time added from the event sheet**, kept on the phone by event id; (c) one default drive time for every event with a location | **(b)**: the owner sets it once per event, nothing is guessed | (b) a small local table and a sheet control; (c) wrong leave times on events that need no driving |
| E-4 | Widget refresh while Supra is closed | (a) **only on agenda changes and resume**, plus Android's 30-min widget update reading the local snapshot (no network); (b) ADR-016's read-only background refresh from the mini PC | **(a)**. Revisit (b) only if the widget is stale in use | (b) reopens ADR-016: a background job, battery and threat rows |

---

## Appendix: Planning record

### A. Qz draft

P2-3 and P2-4 as rows in the approved Phase 2 Plan §2, expanded into slices: P2-3 = Weather D10, calendar matching, UV/AQ if a key is approved; P2-4 = leave-by, chips, drive verdict, Navigate, departure alert, widget, status chip, Week lanes, transitions, in one sprint.

### B. Base agent review (findings)

| # | Finding | Evidence |
| :-- | :-- | :-- |
| R-1 | P2-4 is about three of Phase 1's sprints: two ADRs, new native widget code, an alarm permission, and four UI features | Phase 1 sprints shipped two or three slices; no widget code in `apps/shell/android` |
| R-2 | Departure alerts may arrive late: scheduling uses `allowWhileIdle` with no exact-alarm permission | `apps/shell/src/native/CapabilityBroker.ts:356`; `AndroidManifest.xml` has no `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM` |
| R-3 | "Today matches calendar events to slots" assumes the shell reads `core_forecast`; it does not yet | No reference to `core_forecast` under `apps/shell/src` |
| R-4 | Leave-by only works where a drive time exists, and phone-calendar events never have one | `today/grammar.ts:76` (typed buffers only); CalendarProvider is read-only (ADR-013) |
| R-5 | Widgets put agenda text outside SQLCipher and need native code; a data-inventory and threat step is warranted (Mara, Priya) | THREAT_MODEL §D; ADR-004 |
| R-6 | UV/AQ needs a credential and a new host, which the draft treated as a detail | Profile network rules; T-60 covers NWS only |

### C. What Qz changed

| Finding | Change |
| :-- | :-- |
| R-1 | P2-4 split into P2-4 and P2-5; lanes and transitions to "Next" (E-1) |
| R-2 | ADR-020 covers the exact-alarm permission and its fallback; Step 0 allow-list change named; exit criterion "within 1 min, phone locked" |
| R-3 | P2-3 S2 is a shell slice (mirror plus matching), not a check |
| R-4 | Decision E-3 |
| R-5 | Pre-sprint threat rows and Priya's §D confirmation for P2-5 |
| R-6 | Decision E-2, default defer |
