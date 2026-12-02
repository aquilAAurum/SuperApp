# Supra Phase 2: product map and sprint sequence

- **From:** Qz (Product Manager)   · **To:** Janus (for Nick)   · **Date:** 2026-12-02   · **Status:** Proposal
- **Inputs:** [roadmap](../../roadmap.md); [SA-2026-010 §9](../../features/SA-2026-010_Supra_Refresh_Evaluation.md) (what is left of the redesign spec after re-checking revisions 0–7); [SA-2026-012 Stride](../../features/SA-2026-012_Stride.md) (consultant handoff turned into a PRD); in-flight branches as of 2026-12-02.
- **Rule:** the consultant documents are suggestions. Accepted ADRs win; where a suggestion conflicts with one, it is listed here as rejected or as a decision for Nick, never built silently.

Phase 1 (M1–M4 and the Refresh R1–R3) turned Supra into a working launcher. Phase 2 makes it **finish what it opens** (release, measure, close the platform gaps), then adds **cross-app plumbing (M5)**, the two waiting subapps (**Weather**, **Stride**) and the **zero-open** items the refresh left for later.

## 1. Product map

### 1.1 Shell surfaces

| Surface | State | Phase 2 work |
| :-- | :-- | :-- |
| Today (header, free time, people to reach, agenda, digest, live tiles, suggestions, quick add) | Built (Refresh R1–R3) | Leave-by lead-ins and Navigate (P2-4); Stride and Weather tiles (P2-3, P2-5) |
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
| M6 Integrations (Home Assistant, Jellyfin, Claude) | Backlog | P2-6 or Phase 3 (Nick, Q-3) |

### 1.3 Subapps and server features

| Product | ID | State | Phase 2 work |
| :-- | :-- | :-- | :-- |
| Contacts | SA-2026-007 | 0.5.0 (Sprint R1 complete) on `claude/zen-sagan-ol2atd`, not merged | Merge (Nick), R2 per its plan |
| EatWell | SA-2026-008 | 0.6.0 + API 1.5 (packaged foods, ADR-017 Proposed) on `ccr-07c0cdde-96lbuo`, not merged | Merge; prefilled-entry route for quick add (P2-2); energy loop with Stride (P2-5) |
| Weather & Sky | SA-2026-011 | PRD v0.8 (`aquilAAurum/weather`); coding held until M4 | M4 is built, so R1 can start (P2-3) once its D10 passes |
| Stride | SA-2026-012 | PRD v0.1 (this phase) | R1 subapp-only (P2-3), R2–R3 (P2-5) |
| News digest | ADR-014 | Built (server cron, two headlines) | None |
| Hello | ADR-012 #6 | Deprecated; bridge test fixture | None |
| External apps (NewPipe, Metrolist, Netflix …) | spec §External apps | `launcher.open` built | Seed `core_external_apps` and show external tiles (P2-2) |

## 2. Sprint sequence

Sprints are sized like Phase 1's (a few days each, one PR and APK per slice). Each sprint gets its own D01 when it starts; only P2-1's is written now ([`Sprint_P2-1_Plan.md`](Sprint_P2-1_Plan.md)).

| Sprint | Goal | Main items | Gate to start | Exit |
| :-- | :-- | :-- | :-- | :-- |
| **P2-1 Stabilise and release** | Everything built so far is merged, measured on the Pixel and released | Merge the three in-flight branches (Nick); M4 D10 on the Pixel; Refresh R1 exit walkthrough (< 15 s); cold-start and write-frame numbers; reachability fast-fail + black status bar; `files.upload` limit fix; v0.1.0 release (D12); PRD SA-2026-005 (M5); ADR drafts for Stride (ADR-018, ADR-019) | None | v0.1.0 tagged; D10 PASS; numbers recorded in the roadmap |
| **P2-2 M5 platform** | Apps can talk to each other and the owner can manage versions | Bus (local + `core_messages`, durable flag), cross-app `nav.open`, generalised deep-link routing, App manager page (installed, available, roll back), notification inbox, diagnostics export; EatWell prefilled-entry route; external app tiles | SA-2026-005 approved; D04 rows | A→B bus event; broken update rolls back; quick add logs "550 cal …" to EatWell |
| **P2-3 Weather R1 + Stride R1** | Two subapps land with no new APK where possible | Weather R1 per its PRD (location, warnings, `weather/now` glance, 7 pm brief via ntfy); Stride R1 (log, check-in, planner, file import, dedup, ACWR, proposals, glance and agenda item) | Weather D10 for M4 location/notifications; Stride N-1 decided | Weather WX acceptance; Stride ST-1..ST-8 |
| **P2-4 Zero-open II** | Fewer app opens for time-critical items | Leave-by lead-in and preset chips; Navigate hand-off; departure alert on `alerts` with auto-expiry; routing provider decision (ADR-020); home/lock-screen widget and opt-in status-bar chip (ADR-021, ADR-016 revisit); Week parallel lanes; tile transitions | ADR-020 and ADR-021 accepted | Time-to-exit on a travel day < 15 s; widget shows next block with no app open |
| **P2-5 Stride R2–R3** | Training data from sensors and the EatWell loop | ADR-010 amendment (ADR-018) in the plugin: sessions, HRV, VO2 max, body fat, change tokens; morning check-in and weekly brief; `core_training_day` / `core_nutrition_day` projections (ADR-019) and EatWell's use of them | ADR-018, ADR-019 accepted; Priya D18 | ST R2/R3 acceptance (to be added to SA-2026-012) |
| **P2-6 M6 or Phase 3** | Nick chooses (Q-3) | M6 integrations, or the Later list | — | — |

### 2.1 Proposed ADRs (numbers provisional; Arthur assigns)

| ADR | Subject | Needed by |
| :-- | :-- | :-- |
| ADR-018 | Health data for training: amend ADR-010 (session and physiology reads, Stride stores its own canonical training records) | P2-5 (drafted in P2-1) |
| ADR-019 | Cross-app daily signals: `core_training_day`, `core_nutrition_day` as server projections | P2-5 (drafted in P2-1) |
| ADR-020 | Leave-by and routing: provider (Google Routes, billed; a self-hosted router without live traffic; or no traffic), key on the mini PC, single-shot pull at prep start, Navigate allowlist entry | P2-4 |
| ADR-021 | Widgets and status-bar chip: what the plaintext snapshot may hold, lock-screen redaction, refresh without background sync or with ADR-016's read-only refresh | P2-4 |
| later | On-device OCR (`vision.text`, ML Kit) for Stride R4; notification capture (Phase 3); multi-person family sharing; two-way calendar publish (ADR-013 #3) | Phase 3 |

### 2.2 Rejected or closed consultant suggestions (no further work)

Blanket last-write-wins (ADR-004 kept), Protobuf/MessagePack, device-to-device database transfer, Baseline Profiles as a start-up fix, FCM (ntfy chosen, ADR-015), Hello as a messaging surface (deprecated), in-subapp WASM OCR (sandbox forbids it), Stride's `nav.open` parameter loop (replaced by ADR-019).

## 3. Risks

| Risk | Mitigation |
| :-- | :-- |
| In-flight branches drift further while Phase 2 starts | P2-1 starts with merging them; no new feature branch until they land |
| Pixel checks are manual and only Nick can run them | Batch D10 items into one checklist per APK (Russ) |
| Health data scope grows with Stride | ADR-018 limits it to Stride's declared metrics; Priya D18 before build |
| Paid routing API | ADR-020 includes a no-cost option; spend cap and key stay on the mini PC |
| Widgets put private data outside SQLCipher | ADR-021 defines a minimal, redacted snapshot |

## 4. Decisions needed from Nick

| # | Question | Qz recommendation |
| :-- | :-- | :-- |
| Q-1 | Approve this sequence (P2-1 → P2-5) | Yes |
| Q-2 | Stride as a Supra subapp (SA-2026-012 N-1..N-5) | Yes, R1 in P2-3 |
| Q-3 | After P2-5: M6 integrations or the Later list (widgets done, so travel/family/notification capture)? | M6, since Jellyfin and Claude routes unlock the music and AI ideas already discussed |
| Q-4 | Routing for leave-by: pay for live traffic, or start with fixed drive times? | Start fixed (already parsed), decide traffic in ADR-020 with a cost estimate |
