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
| Contacts | SA-2026-007 | 0.5.0 (Sprint R1 complete), merged (PR #54 via #56) | R2 per its plan |
| EatWell | SA-2026-008 | 0.6.1 + API 1.5 (packaged foods, ADR-017), merged (PR #53 via #56) | Prefilled-entry route for quick add (P2-2) |
| Weather & Sky | SA-2026-011 | PRD v0.9 (`aquilAAurum/weather`); **R1 built**, merged (PR #55 via #56), `5_REVIEW` | Phone check and R1 follow-ups (P2-3); radar is R2 |
| Stride | SA-2026-012 | PRD v0.2 | **Deferred** (Nick, 2026-12-02); **queued for planning** (Nick, 2026-12-08), Qz (`gemini-antigravity`) to slot it: [intake](Intake_2026-12-08_Stride_and_Veridian.md) §1 |
| News digest | ADR-014 | Built (server cron, two headlines) | None |
| Hello | ADR-012 #6 | Deprecated; bridge test fixture | None |
| "Veridian" dark mode | none yet | Design brief received 2026-12-08 | **Queued for planning** (Nick, 2026-12-08), Qz (`gemini-antigravity`): shell theme option, conflicts V-1..V-6 in the [intake](Intake_2026-12-08_Stride_and_Veridian.md) §2 |
| External apps (NewPipe, Metrolist, Netflix …) | spec §External apps | `launcher.open` built | Seed `core_external_apps` and show external tiles (P2-2) |

## 2. Sprint sequence

Sprints are sized like Phase 1's (a few days each, one PR and APK per slice). Each sprint gets its own D01: [P2-1](Sprint_P2-1_Plan.md) (approved), [P2-2](Sprint_P2-2_Plan.md) (approved), [P2-3](Sprint_P2-3_Plan.md) (proposal). Deliverables for every sprint, and the P2-4 / P2-5 split (E-1), are in [Phase 2 sprint detail](Phase_2_Sprint_Detail.md).

| Sprint | Goal | Main items | Gate to start | Exit |
| :-- | :-- | :-- | :-- | :-- |
| **P2-1 Stabilise and release** | Everything built so far is merged, measured on the Pixel and released | Merge the three in-flight branches (Nick); M4 D10 on the Pixel; Refresh R1 exit walkthrough (< 15 s); cold-start and write-frame numbers; reachability fast-fail + black status bar; `files.upload` limit fix; v0.1.0 release (D12); PRD SA-2026-005 (M5) | None | v0.1.0 tagged; D10 PASS; numbers recorded in the roadmap |
| **P2-2 M5 links and owner view** | Apps open each other with context; the owner sees, rolls back and exports | Cross-app `nav.open`, inbound `superapp://` links, quick add → EatWell prefilled, App manager page with manual rollback, notification inbox, log export. Bus and cross-device relay pending decisions D-1/D-2 ([D01](Sprint_P2-2_Plan.md)) | P2-1 done; SA-2026-005 approved; links threat rows | Prefilled EatWell from quick add; external link opens a Contacts card; manual rollback; inbox; export |
| **P2-3 Weather close-out, Today/Settings UX & The Aerie R1** | Weather R1 checked on Pixel with forecast indicators on Today, Nick's 10 Today & Settings UX upgrades ship, and The Aerie R1 (`aerie` subapp) lets Nick browse all older Digest/Milford items offline | Weather D10 + Today weather indicators (`ADR-012 #7`); **S2b Today & Settings UX (Nick 2026-12-07):** Agenda above Contacts, full/abbreviated contact names, ContactSheet Log + quick Schedule reach-out, swipeable days + swiped fade between days/weeks, people indicator on events, editable `kid1`/`kid2`/family labels, one-tap calendar hiding, multi-step Settings sub-menus; **The Aerie R1 (`SA-2026-014`):** shared archive + `aerie` v0.1.0 + `I-3` 2048-char `launcher.open` cap | M4 D10 (P2-1); ADR-023 + `T-78..T-86` | Weather WX acceptance; Today/Settings UX upgrades live; Aerie subapp browses all older Digest/Milford items offline with working long-link open — all in one P2-3 APK |
| **P2-4 Leave on time** | Time-critical items need no app open | Leave-by lead-in from **fixed drive and prep times** (typed in quick add, or set per phone-calendar event from the event sheet, E-3) and preset chips, with Weather's per-slot **drive verdict** (PR #55) shown when conditions are poor; departure alert on `alerts` (exact alarm) with auto-expiry; Navigate hand-off | ADR-020 accepted; threat rows | Time-to-exit on a travel day < 15 s; alert on time with the phone locked |
| **P2-5 Glanceable** | The next block is visible without opening Supra | Home-screen widget and opt-in status-bar chip (ADR-021), refreshed from the phone's own data only (E-4; background sync stays deferred) | ADR-021 accepted; threat rows; Priya confirms §D | Widget shows the next block with no app open; nothing private on the lock screen |
| **Next** | Not scheduled (Q-3) | **Queued for planning by Qz (`gemini-antigravity`), Nick 2026-12-08: Stride R1 and the Veridian dark mode ([intake](Intake_2026-12-08_Stride_and_Veridian.md)).** Chosen after P2-5: M6 integrations, Stride, Week parallel lanes and tile transitions (E-1), Weather UV/air quality (E-2, Weather R2), The Aerie R2 (Events, followed boards), or the Later list | Nick | — |

### 2.1 Proposed ADRs (numbers provisional; Arthur assigns)

| ADR | Subject | Needed by |
| :-- | :-- | :-- |
| ADR-023 | The Aerie ingestion & shared Digest archive (amends ADR-014: shared `lib/feed-core.js`, 30-day `aerie_items` retention, K5 `body_hash` restatement `I-5`, updated Milford starter sources) | P2-3 |
| ADR-020 | Leave-by with **fixed** drive and prep times (Nick, Q-4): how buffers become a leave time, the departure alert, and the Navigate allowlist entry (`google.navigation:` / `geo:`). No routing provider and no live traffic; revisit if fixed times prove wrong | P2-4 |
| ADR-021 | Widgets and status-bar chip: what the plaintext snapshot may hold, lock-screen redaction, refresh from phone data only, no background sync (E-4) | P2-5 |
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
