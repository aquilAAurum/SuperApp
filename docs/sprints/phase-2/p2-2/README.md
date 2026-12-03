# Sprint P2-2 artifacts

Persona outputs for Sprint P2-2 (Apps link to each other; the owner sees what is installed), by Core v4 doc ID. Plan (D01): [`../Sprint_P2-2_Plan.md`](../Sprint_P2-2_Plan.md); PRD (D02): [SA-2026-005](../../../features/SA-2026-005_App_Manager_Bus.md) v0.2.

| Doc | Persona | File | Status |
| :-- | :-- | :-- | :-- |
| D03 Design Brief (App manager, inbox, log export and share, quick add → EatWell prefilled, link feedback) | Anansi | [D03_Design_Brief.md](D03_Design_Brief.md) | Draft; Jane's Input Model Contract audit pending; A-1 decided (Nick, 2026-12-03: (b), roll back to the built-in copy) |
| D09 Test Plan (M5-01..M5-31, M5-40; Pixel rows for the next D10) | Russ | [D09_Test_Plan.md](D09_Test_Plan.md) | Draft; §D.8 records the actual test locations as built |
| Definition of Ready validation | Janus | [Janus_DoR_Validation.md](Janus_DoR_Validation.md) | 8 of 8 items Pass since 2026-12-03, with the S2 inbox and log export §D review deferred to the Phase 2 milestone board review (Nick, 2026-12-03); Jane's D03 audit still open |
| Janus log | Janus | [janus-log.md](janus-log.md) | Gate deviation logged 2026-12-03; S1 and S2 built, in `3_BUILD` |

Elsewhere: D04 [`../../../../THREAT_MODEL.md`](../../../../THREAT_MODEL.md) §C.11 (T-66..T-75, re-checked 2026-12-03, T-73 and T-74 amended) and §C.12 (T-76, T-77) · D16 [`../../../adr/`](../../../adr/).

Still to come this sprint: D07, D08 (S1, S2), D10 (P2-2 rows run on the Pixel after P2-1 D10 PASS), D14 per persona.

### Open items from the S1 and S2 build (Jules, 2026-12-03)

S1 and S2 are built and merged on the integration branch `p2-2-integration`, pushed to `ccr-c5552c86-lcrp33` (PR #57) on Nick's instruction of 2026-12-03. These stay open unless marked closed; none is claimed as done until CI is green on the PR head.

| ID | Item | Where | Closes when |
| :-- | :-- | :-- | :-- |
| P-1 | **No publish.** Contacts 0.6.0 and EatWell 0.7.0 (`sdk >=1.6`, new `deepLinks`) are not in `published/`: phones on API 1.5 reject the new manifests (PRD §5.1) and the gate mitigation forbids it. M5-12's republish is deferred | `subapps/*/app.json`, `published/` unchanged | P2-1 D10 PASS, then `pnpm publish:subapp contacts` and `eatwell` with the shell that carries API 1.6 |
| P-2 | **Hello stays 1.1.0.** The built-in bridge test app declares `/echo?text` without a version bump; it is never published, so nothing installs over it | `subapps/hello/app.json` | Bump if Hello is ever published |
| W-1 | **Weather writes on first launch.** Opening Weather the first time writes its default settings, link or not, so `superapp://weather` (an app root) is excluded from "an inbound link never writes" (M5-10, K2), which covers declared patterns only | `e2e/links.spec.ts` "an inbound link never writes" | Nick decides whether a first-run default write counts against M5-10, or Weather defers the write to the first change |
| R-1 | **National phone numbers are found by a heuristic.** `nationalPhone()` treats seven to fifteen digits with separators as a phone unless it reads as a date, time or version; a number with no separators (for example `5551234567`) passes unredacted, and an unusual format can be missed or over-redacted | `apps/shell/src/diagnostics/export.ts` (T-73, M5-29) | Mara/Priya accept the heuristic at `5_REVIEW`, or more formats are added with tests |
| N-1 | **Repost after purge is untested.** A `notify.post` reusing an id whose inbox row the server purged after 30 days should write a fresh unread row; no unit, E2E or integration case covers it | `apps/shell/src/notify/handlers.test.ts`, `server/tests/integration/server.test.ts` | A test is added |
| N-2 | **The reach-out reminder writing no inbox row is not automated** (Q-4 (a), D09 M5-24 note). E2E covers the shell's test notification only | `e2e/inbox.spec.ts` | A test is added, or the Pixel P2-2-5 row checks it by hand |
| K-1 | ~~App manager, Inbox and Export logs have focus-on-open and focus-return E2E checks but not the planned `Tab`-order traversal tests (D09 §D.6)~~ **Closed 2026-12-03 (Russ/Jules, Nick's instruction):** keyboard-only (`Tab`, `Shift+Tab`, `Enter`) E2E tests added: `updates.spec.ts` "keyboard order: Settings → App manager, App manager and detail; focus returns to the row", `inbox.spec.ts` "keyboard order and focus return", `diagnostics.spec.ts` "keyboard order: Upload → Share; focus moves to Share after upload and returns to Export logs". The inbox test found that **Mark all read** pressed before the mirror read finished said "Nothing unread."; fixed in `Inbox.svelte` (it waits for the read; `aria-disabled` only once loaded). `Escape` is not wired on these screens (Back is the on-screen button and Android Back), so it is not tested; the Pixel P2-2-8 row still covers the phone | `updates.spec.ts`, `inbox.spec.ts`, `diagnostics.spec.ts` | Closed (local run); CI on the PR #57 head confirms |

All files here were prepared by Claude acting as the named personas and are awaiting Nick's review.
