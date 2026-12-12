# Supra Phase 2: product map and sprint sequence

- **From:** Qz (Product Manager)   · **To:** Janus (for Nick)   · **Date:** 2026-12-02   · **Status:** Approved (Nick, 2026-12-02: Q-1 approved; Stride not built now; Q-3 not scheduled; Q-4 fixed drive times; E-1..E-4 in the [sprint detail](Phase_2_Sprint_Detail.md))
- **Inputs:** [roadmap](../../roadmap.md); [SA-2026-010 §9](../../features/SA-2026-010_Supra_Refresh_Evaluation.md) (what is left of the redesign spec after re-checking revisions 0–7); [SA-2026-012 Stride](../../features/SA-2026-012_Stride.md) (consultant handoff turned into a PRD); in-flight branches as of 2026-12-02.
- **Rule:** the consultant documents are suggestions. Accepted ADRs win; where a suggestion conflicts with one, it is listed here as rejected or as a decision for Nick, never built silently.

Phase 1 (M1–M4 and the Refresh R1–R3) turned Supra into a working launcher. Phase 2 makes it **finish what it opens** (release, measure, close the platform gaps), then adds **cross-app plumbing (M5)**, finishes **Weather** R1 (built in PR #55) and the **zero-open** items the refresh left for later. Stride is specified but **not built in Phase 2** (Nick, 2026-12-02).

## 1. Product map

### 1.1 Shell surfaces

| Surface | State | Phase 2 work |
| :-- | :-- | :-- |
| Today (header, free time, people to reach, agenda, digest, live tiles, suggestions, quick add) | Built (Refresh R1–R3) | Leave-by lead-ins and Navigate (P2-4); Weather tile built (PR #55); matching phone-calendar events to `core_forecast` slots (P2-3) |
| Week | Built as a filtered list | Parallel lanes and FYI strips (Next, E-1) |
| Quick add (grammar, chips) | Built | "550 cal …" to EatWell (P2-2); `+drive` becomes a leave-by (P2-4) |
| Apps | Built | External app tiles seeded from `core_external_apps` (P2-2) |
| Settings: Notifications, Calendars, Permissions, Digest, System (Sync centre, Diagnostics, bridge test apps) | Built | App manager page: installed versions, roll back (P2-2) |
| Contact sheet, Event sheet, Consent sheet, Share target | Built | None |
| Notifications (local + ntfy, channels, quiet hours, actions) | Built | Departure alerts (P2-4), status-bar chip (P2-5) |
| Home and lock-screen widgets | Not built | P2-5 (ADR-021 first) |
| Background sync | Deferred (ADR-016) | Stays deferred (E-4): departure alerts are scheduled on the phone and the widget reads phone data only |

### 1.2 Platform milestones

| Milestone | State | Phase 2 work |
| :-- | :-- | :-- |
| M1–M3 | Merged; `8_RELEASE` pending v0.1.0 | Release v0.1.0 (P2-1) |
| M4 Permissions and device | All slices built; Pixel checks (D10) pending | D10 and close-out (P2-1); `files.upload` limit bug (P2-1) |
| M5 App manager, bus, diagnostics | Backlog (update pull path built early, ADR-009) | PRD SA-2026-005 (P2-1), build (P2-2) |
| M6 Integrations (Home Assistant, Jellyfin, Claude) | Backlog | Not scheduled (Nick, 2026-12-02, Q-3) |

### 1.3 Subapps and server features

| Product | ID | State | Phase 2 work |
| :-- | :-- | :-- | :-- |
| Contacts | SA-2026-007 | 0.5.0 (Sprint R1 complete), merged (PR #54 via #56) | **P2-5 Contacts v2 Redesign (Approved 2026-12-07, zero APK):** Obsidian-style lightweight Markdown editing, Model C Relationship Health + first-class `Acolyte` circle (6-mo rhythm, Inner-level trust), seniority & recency indicators, LinkedIn/Baypath excluded from `sharedBackground()`, Merge contacts, Discovery Graph v2, Org enrichment (public sources + company RSS/Google News via `feed-core.js` surfaced on Org card & Contact card since last touch) |
| EatWell | SA-2026-008 | 0.6.1 + API 1.5 (packaged foods, ADR-017), merged (PR #53 via #56) | Prefilled-entry route for quick add (P2-2); **P2-4 S4 dual Target & Shaw's grocery deep-link pills** via API 1.7 `launcher.open` |
| Weather & Sky | SA-2026-011 | PRD v0.9 (`aquilAAurum/weather`); **R1 built**, merged (PR #55 via #56), P2-3 S2 Today indicators merged (`dcbdd3d`) | Phone check and R1 close-out (P2-3); radar & UV/AQ stay in Weather R2 |
| Stride | SA-2026-012 | PRD v0.2 | **Slotted into P2-7 (Approved 2026-12-07, zero APK):** R1 "Log & Plan" (28-day ACWR, base-building default + 1-tap target event setup, Garmin/Peloton import, Today glance, EatWell link) |
| The Aerie | SA-2026-014 | PRD v0.4 Approved; R0 exit met; **R1 in P2-3 PR #87** | Shared `feed-core.js` archive + `subapps/aerie` v0.1.0 + API 1.7 `I-3` long-link cap (P2-3); R2 later |
| News digest | ADR-014 / ADR-023 | Built (reads shared archive via `feed-core.js`) | Powered by shared `feed-core.js` archive (P2-3) |
| Hello | ADR-012 #6 | Deprecated; bridge test fixture | None |
| Veridian dark mode | [SA-2026-015](../../features/SA-2026-015_Veridian_Dark_Mode.md) | **PRD Approved (2026-12-07)** | **Slotted into P2-4 S3 (paired in P2-4 APK):** 4th theme option **and** new default dark theme (`#1A1E17` bars, shell-only R1, classic Obsidian Dark still selectable) |
| Recipe Book | [SA-2026-016](../../features/SA-2026-016_Recipe_Book.md) | **PRD Approved (2026-12-08; RB-Q1..RB-Q6)** | **Slotted into P2-6 (paired in P2-6 APK with Glanceable):** Web URL, YouTube URL & offline copy-paste ingestion; shared `@superapp/nutrition` FODMAP + top-9 allergen flags; Gathering Event Planner (Confirmed vs Maybe + guest dietary cautions); two-way EatWell bridge (`core_recipes` offline pull + durable M5 bus push to Plan & Groceries) |
| External apps (NewPipe, Metrolist, Netflix …) | spec §External apps | `launcher.open` built (API 1.7 `https:` 2048 chars) | Seed `core_external_apps` and show external tiles (P2-2); Navigate allowlist (P2-4) |

## 2. Sprint sequence

Sprints are sized like Phase 1's (a few days each, focused PRs batched into minimal APK installs). Each sprint gets its own D01: [P2-1](Sprint_P2-1_Plan.md) (approved), [P2-2](Sprint_P2-2_Plan.md) (approved), [P2-3](Sprint_P2-3_Plan.md) (approved), [P2-4](Sprint_P2-4_Plan.md) (approved). Deliverables for every sprint are in [Phase 2 sprint detail](Phase_2_Sprint_Detail.md). Core, shell and server items deferred for Antigravity (not yet in a sprint) are in the [core deferred backlog](Backlog_Core_Deferred_for_Antigravity.md).

| Sprint | Goal | Main items | Gate to start | Exit |
| :-- | :-- | :-- | :-- | :-- |
| **P2-1 Stabilise and release** | Everything built so far is merged, measured on the Pixel and released | Merge in-flight branches (PR #56); M4 D10 on Pixel; Refresh R1 exit walkthrough (< 15 s); cold-start & write-frame numbers; reachability fast-fail + black status bar; `files.upload` limit fix; v0.1.0 release (D12); PRD SA-2026-005 (M5) | None | v0.1.0 tagged; D10 PASS; numbers recorded in roadmap |
| **P2-2 M5 links and owner view** | Apps open each other with context; the owner sees, rolls back and exports | Cross-app `nav.open`, inbound `superapp://` links, quick add → EatWell prefilled, App manager page with manual rollback, notification inbox, log export, `uat` Test checklist subapp | P2-1 done; SA-2026-005 approved; links threat rows | Prefilled EatWell from quick add; external link opens Contacts card; manual rollback; inbox; export |
| **P2-3 Weather close-out, Today/Settings UX & The Aerie R1** | Weather R1 checked on Pixel + forecast/people indicators + Nick's 10 Today/Settings UX upgrades + The Aerie R1 archive subapp | Weather D10 + Today weather indicators (`ADR-012 #7`); S2b Today & Settings UX (Agenda above Contacts, full/abbreviated names, ContactSheet Log + Schedule, swipeable days + fade, people indicators, editable family labels, easy calendar hide, multi-step Settings sub-menus); **The Aerie R1 (`SA-2026-014`):** shared archive + `aerie` v0.1.0 + `I-3` 2048-char `launcher.open` cap | M4 D10; ADR-023 + `T-78..T-86` | Weather WX acceptance; Today/Settings UX live; Aerie browses all older Digest/Milford items offline — in one P2-3 APK |
| **P2-4 Leave on time, Veridian & EatWell Groceries** | Time-critical items need no app open; Veridian becomes the default dark look; EatWell groceries launch directly into Target & Shaw's | **S1 Leave-by** (fixed drive & prep times, preset chips, per-event drive time in `EventSheet`, Weather drive verdict); **S2 Departure alert & Navigate** (exact alarm on `alerts`, auto-expiry, Maps Navigate, `ADR-020`); **S3 Veridian dark mode** (`SA-2026-015`, 4th option + default dark theme, `#1A1E17` bars, shell-only R1); **S4 EatWell grocery deep-link pills** (both `Target` & `Shaw's` pills per grocery item via API 1.7 `launcher.open`) | ADR-020 accepted; `T-88..T-91`; D03 & D09 | Travel-day time-to-exit < 15 s; alert fires on time locked; Veridian axe-clean; Target/Shaw's pills open store search in app |
| **P2-5 Contacts v2 Redesign** *(zero APK)* | Lighter Obsidian-like editing, real relationship health, restored graph discovery, and org news context before every reach-out | **S1** People list **Model C Relationship Health + `Acolyte` circle** (6-mo rhythm, Inner trust), seniority & recency badges, **LinkedIn & Baypath excluded** from `sharedBackground()`, **Merge contacts**, list/org cleanup; **S2** Obsidian-style inline Markdown/`[[wikilink]]` editing; **S3** Discovery Graph v2 (network nodes, trusted-bridge spotlight, build-out from nodes); **S4** Mini PC Org enrichment (public sources + company RSS/Google News via `feed-core.js`) surfaced on **Org card & Contact card ("News since last touch")** | SA-2026-007 R2 amendment; Mara org-enrichment threat rows; D03 & D09 | Fast `.md`-like editing; Acolytes & health flags clear; zero LinkedIn/Baypath shared-background noise; merge lossless; Contact card shows org news since last touch |
| **P2-6 Glanceable & Recipe Book R1** *(1 combined APK)* | Next block visible without opening Supra + canonical Recipe Book & gathering planner wired to EatWell | **Glanceable:** Home-screen widget (`AppWidgetProvider`) and opt-in status-bar chip (`ADR-021`), phone data only (E-4). **Recipe Book R1 (`SA-2026-016`):** durable M5 bus (`bus.emit`/`bus.on` over `core_events`) + Mini PC URL/YouTube import (`ADR-024`, API 1.8), shared `@superapp/nutrition` FODMAP & allergen engine, Gathering Event Planner (Confirmed vs Maybe + guest dietary cautions), `core_recipes` offline pull & push to EatWell Plan/Groceries | ADR-021 & ADR-024 accepted; threat rows; Priya confirms §D & D18 | Widget shows next block with nothing private on lock screen; RB-1..RB-10 passing in one combined P2-6 APK |
| **P2-7 Stride R1 ("Log & Plan")** *(zero APK)* | Training log, Garmin/Peloton import, readiness & 28-day ACWR proposals | `stride_*` migration + `subapps/stride` v0.1.0: workout log, Garmin/Peloton import + dedupe, check-in + body map, fixed 28-day ACWR + rule-engine proposals (base-building default + 1-tap target event setup), Today glance, `"Open in EatWell"` link | Priya D18 (pain rules + data inventory); Mara threat rows | ST-1..ST-7 passing; Garmin/Peloton import deduped; proposals shown; zero APK needed |
| **Next** | Decided after P2-7 (Q-3) | Stride R2 (Health Connect sessions, ADR-010 amendment + APK) & R3/R4, Recipe Book R2/R3 (AI cleanup, prep timeline, cookbook OCR), M6 integrations, Week parallel lanes & tile transitions (E-1), Weather R2 (radar, UV/AQ), The Aerie R2 (Events, followed boards, T-80 owner feeds) | Nick | — |

### 2.1 Proposed ADRs (numbers provisional; Arthur assigns)

| ADR | Subject | Needed by |
| :-- | :-- | :-- |
| ADR-023 | The Aerie ingestion & shared Digest archive (amends ADR-014: shared `lib/feed-core.js`, 30-day `aerie_items` retention, K5 `body_hash` restatement `I-5`, updated Milford starter sources) | P2-3 |
| ADR-020 | Leave-by with **fixed** drive and prep times (Nick, Q-4): how buffers become a leave time, the departure alert, and the Navigate allowlist entry (`google.navigation:` / `geo:`). No routing provider and no live traffic; revisit if fixed times prove wrong | P2-4 |
| ADR-021 | Widgets and status-bar chip: what the plaintext snapshot may hold, lock-screen redaction, refresh from phone data only, no background sync (E-4) | P2-6 |
| ADR-024 | Recipe Book URL/YouTube Mini PC import route (`/api/sa/recipes/import`, SSRF-hardened) + M5 durable inter-app bus (`bus.emit`/`bus.on` over `core_events`) + `core_recipes` / `core_dietary_profile` projections (API 1.8) | P2-6 |
| later | Stride: ADR-018 (health data for training, amends ADR-010) and ADR-019 (cross-app daily signals), only if Stride is scheduled; live traffic routing; on-device OCR (`vision.text`, ML Kit); notification capture (Phase 3); multi-person family sharing; two-way calendar publish (ADR-013 #3) | Phase 3 |

### 2.2 Rejected or closed consultant suggestions (no further work)

Blanket last-write-wins (ADR-004 kept), Protobuf/MessagePack, device-to-device database transfer, Baseline Profiles as a start-up fix, FCM (ntfy chosen, ADR-015), Hello as a messaging surface (deprecated), in-subapp WASM OCR (sandbox forbids it), Stride's `nav.open` parameter loop (replaced by the ADR-019 proposal), prep-start live traffic pulls (fixed times chosen, Q-4).

## 3. Risks

| Risk | Mitigation |
| :-- | :-- |
| In-flight branches drift further while Phase 2 starts | Resolved: merged in PR #56 (2026-12-02) |
| Pixel checks are manual and only Nick can run them | Batch D10 items into one checklist per APK (Russ) |
| Fixed drive times are wrong on bad-traffic days | Leave-by shows the assumption ("25m drive, fixed"); the owner edits it inline; revisit live traffic only if this happens often |
| Widgets put private data outside SQLCipher | ADR-021 defines a minimal, redacted snapshot |

## 4. Decisions (Nick, 2026-12-02)

| # | Question | Decision |
| :-- | :-- | :-- |
| Q-1 | Approve this sequence | **Approved** |
| Q-2 | Stride as a Supra subapp | **Not built now.** SA-2026-012 stays a Proposal; its ADRs are not drafted until Stride is scheduled |
| Q-3 | After P2-4: M6 or the Later list | **Not scheduled now.** Decide after P2-4 |
| Q-4 | Leave-by routing | **Fixed drive and prep times.** No routing provider, no live traffic |
| E-1..E-4 | Sprint detail decisions | **Approved as recommended**: P2-4 split into P2-4 and P2-5; UV/air quality deferred; drive time per calendar event from the event sheet; widget refreshed from phone data only ([detail](Phase_2_Sprint_Detail.md) §6) |
