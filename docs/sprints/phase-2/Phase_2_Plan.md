# Supra Phase 2: product map and sprint sequence

- **From:** Qz (Product Manager)   · **To:** Janus (for Nick)   · **Date:** 2026-12-02   · **Status:** Approved (Nick, 2026-12-02: Q-1 approved; Stride not built now; Q-3 not scheduled; Q-4 fixed drive times)
- **Inputs:** [roadmap](../../roadmap.md); [SA-2026-010 §9](../../features/SA-2026-010_Supra_Refresh_Evaluation.md) (what is left of the redesign spec after re-checking revisions 0–7); [SA-2026-012 Stride](../../features/SA-2026-012_Stride.md) (consultant handoff turned into a PRD); in-flight branches as of 2026-12-02.
- **Rule:** the consultant documents are suggestions. Accepted ADRs win; where a suggestion conflicts with one, it is listed here as rejected or as a decision for Nick, never built silently.

Phase 1 (M1–M4 and the Refresh R1–R3) turned Supra into a working launcher. Phase 2 makes it **finish what it opens** (release, measure, close the platform gaps), then adds **cross-app plumbing (M5)**, finishes **Weather** R1 (built in PR #55) and the **zero-open** items the refresh left for later. Stride is specified but **not built in Phase 2** (Nick, 2026-12-02).

## 1. Product map

### 1.1 Shell surfaces

| Surface | State | Phase 2 work |
| :-- | :-- | :-- |
| Today (header, free time, people to reach, agenda, digest, live tiles, suggestions, quick add) | Built (Refresh R1–R3) | Leave-by lead-ins and Navigate (P2-4); Weather tile built (PR #55); matching phone-calendar events to `core_forecast` slots (P2-3) |
| Week | Built as a filtered list | Parallel lanes and FYI strips (P2-4) |
| Quick add (grammar, chips) | Built | "550 cal …" to EatWell (P2-2); `+drive` becomes a leave-by (P2-4) |
| Apps | Built | External app tiles seeded from `core_external_apps` (P2-2) |
| Settings: Notifications, Calendars, Permissions, Digest, System (Sync centre, Diagnostics, bridge test apps) | Built | App manager page: installed versions, roll back (P2-2) |
| Contact sheet, Event sheet, Consent sheet, Share target | Built | None |
| Notifications (local + ntfy, channels, quiet hours, actions) | Built | Departure alerts (P2-4), status-bar chip (P2-4) |
| Home and lock-screen widgets | Not built | P2-4 (ADR first) |
| Background sync | Deferred (ADR-016) | Revisit in P2-4: widgets and departure alerts are listed triggers |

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
| Stride | SA-2026-012 | PRD v0.1 | **Deferred** (Nick, 2026-12-02): kept as a Proposal, not built in Phase 2 |
| News digest | ADR-014 | Built (server cron, two headlines) | None |
| Hello | ADR-012 #6 | Deprecated; bridge test fixture | None |
| External apps (NewPipe, Metrolist, Netflix …) | spec §External apps | `launcher.open` built | Seed `core_external_apps` and show external tiles (P2-2) |

## 2. Sprint sequence

Sprints are sized like Phase 1's (a few days each, one PR and APK per slice). Each sprint gets its own D01: [P2-1](Sprint_P2-1_Plan.md) (approved), [P2-2](Sprint_P2-2_Plan.md) (approved). Deliverables for every sprint, and the proposed split of P2-4 (decision E-1), are in [Phase 2 sprint detail](Phase_2_Sprint_Detail.md).

| Sprint | Goal | Main items | Gate to start | Exit |
| :-- | :-- | :-- | :-- | :-- |
| **P2-1 Stabilise and release** | Everything built so far is merged, measured on the Pixel and released | Merge the three in-flight branches (Nick); M4 D10 on the Pixel; Refresh R1 exit walkthrough (< 15 s); cold-start and write-frame numbers; reachability fast-fail + black status bar; `files.upload` limit fix; v0.1.0 release (D12); PRD SA-2026-005 (M5) | None | v0.1.0 tagged; D10 PASS; numbers recorded in the roadmap |
| **P2-2 M5 links and owner view** | Apps open each other with context; the owner sees, rolls back and exports | Cross-app `nav.open`, inbound `superapp://` links, quick add → EatWell prefilled, App manager page with manual rollback, notification inbox, log export. Bus and cross-device relay pending decisions D-1/D-2 ([D01](Sprint_P2-2_Plan.md)) | P2-1 done; SA-2026-005 approved; links threat rows | Prefilled EatWell from quick add; external link opens a Contacts card; manual rollback; inbox; export |
| **P2-3 Weather R1 close-out** | Weather R1 (built in PR #55) is checked on the Pixel and its follow-ups land | D10 on the Pixel (location consent, warnings on `alerts`, 7 pm brief via ntfy, `weather/now` tile); Today matches phone-calendar events to `core_forecast` slots (ADR-012 #7 amendment); UV and air quality if an AirNow key is approved | M4 D10 (P2-1) | Weather WX acceptance; calendar events show their forecast slot |
| **P2-4 Zero-open II** | Fewer app opens for time-critical items | Leave-by lead-in from **fixed drive and prep times** (already parsed by quick add) and preset chips, with Weather's per-slot **drive verdict** (PR #55) shown on the leave-by when conditions are poor; Navigate hand-off; departure alert on `alerts` with auto-expiry; home/lock-screen widget and opt-in status-bar chip (ADR-021, ADR-016 revisit); Week parallel lanes; tile transitions | ADR-020 and ADR-021 accepted | Time-to-exit on a travel day < 15 s; widget shows next block with no app open |
| ~~P2-5 Stride R2–R3~~ | Removed (Nick, 2026-12-02: Stride not built now) | — | — | — |
| **Next** | Not scheduled (Q-3) | Chosen after P2-4: M6 integrations, Stride, or the Later list | Nick | — |

### 2.1 Proposed ADRs (numbers provisional; Arthur assigns)

| ADR | Subject | Needed by |
| :-- | :-- | :-- |
| ADR-020 | Leave-by with **fixed** drive and prep times (Nick, Q-4): how buffers become a leave time, the departure alert, and the Navigate allowlist entry (`google.navigation:` / `geo:`). No routing provider and no live traffic; revisit if fixed times prove wrong | P2-4 |
| ADR-021 | Widgets and status-bar chip: what the plaintext snapshot may hold, lock-screen redaction, refresh without background sync or with ADR-016's read-only refresh | P2-4 |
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
