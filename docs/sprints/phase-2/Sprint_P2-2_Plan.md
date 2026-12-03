# Super app: Sprint P2-2 Plan (Apps link to each other; the owner sees what is installed)

**Doc ID:** D01   ·   **Project Profile:** [`project-profile.md`](../../../project-profile.md)   ·   **From:** Qz (Product Manager)   ·   **To:** Nick   ·   **Date:** 2026-12-02   ·   **Status:** Approved (Nick, 2026-12-02: scope confirmed; D-1..D-4 approved as recommended; security check approved to start as Mara and be checked by the base agent)

**How this plan was made:** Qz drafted it from the repository. The base agent (Claude, no persona) reviewed the draft, and Qz revised it. No other persona was used; where another perspective is still needed, the row says so. The draft, the review findings and what changed are in the [Appendix](#appendix-planning-record).

**Sprint Goal:** One app can open another at a specific screen with context, Android links reach the right app, and the owner can see, roll back and export what the apps are doing, without building message transports that nothing uses yet.

---

## 1. Prerequisites & Assumptions

| # | Prerequisite | Verified how (and by whom) | Status |
| :-- | :-- | :-- | :-- |
| P1 | Sprint P2-1 done: v0.1.0 released, M4 D10 PASS | P2-1 Definition of Done | ☐ |
| P2 | SA-2026-005 (M5) PRD approved and scoped by §6's decisions | Written in P2-1 by Qz; approved by Nick 2026-12-03 ([SA-2026-005](../../features/SA-2026-005_App_Manager_Bus.md) v0.2, §12 Q-1..Q-9; ADR-009 accepted), commit on branch `p2-1-m5-prd` | ☑ (2026-12-03) |
| P3 | Already built, so **not** in this sprint: subapp auto-rollback after two crashes (ADR-009, `host/updates.ts`, E2E `updates.spec.ts`); safe mode (`shell.ts`, Settings, Apps banner); device heartbeat (`ServerClient`); bridge inspector (Diagnostics); `core_messages`, `core_notifications`, `diagnostics` and `core_external_apps` collections (M1 migration) | Repository checks by the base agent, 2026-12-02 | ☑ |
| P4 | No subapp declares `deepLinks` today; Contacts reaches `/person/<id>` through `app.getContext()` and `app.navigate` | `subapps/*/app.json`; Refresh R1 phone fixes | ☑ (base agent) |
| P5 | Inbound `superapp://` intent filter is reserved but not declared | `AndroidManifest.xml` comment | ☑ (base agent) |
| P6 | Target environment: Pixel with the P2-1 APK; mini PC unchanged | Nick (manual) | ☐ |
| P7 | Secrets | N/A: no new credential or external service |  |

## 2. Active Scope

| ID | Slice | Feature / User Story | PRD | Track | State | Persona |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| SA-2026-005 | **S1 Links** (APK) | Cross-app `nav.open`: the shell opens `superapp://<appId>/<path>` in the target app if the path matches one of its manifest `deepLinks`; query values arrive as route parameters through the existing `app.getContext()` / `app.navigate` plumbing. Unknown app or undeclared path → `NOT_FOUND`, logged | `docs/features/SA-2026-005_App_Manager_Bus.md` (P2-1) | F | `1_PRD` | Qz |
| SA-2026-005 | S1 | Inbound Android links: `superapp://` intent filter, Step 0 allow-list updated, routed like `nav.open` | same | F | `1_PRD` | Qz |
| SA-2026-005 | S1 | **Contract changes (API minor, additive):** `deepLinks` patterns may declare query names (`/add?name&kcal&meal`); `app.getContext()` and `app.navigate` carry `openedBy`; one shell link parser (T-67, T-68) | same | F | `1_PRD` | Qz |
| SA-2026-005 | S1 | **Fix (existing gap, T-75):** agenda items and glance cards may only deep-link to their own app; Today opens `source_app` | same | F | `1_PRD` | Qz |
| SA-2026-005 / SA-2026-008 | S1 | Quick add "550 cal chicken & rice" opens EatWell's add screen **prefilled for confirmation** (EatWell declares `/add`; never a silent write). Contacts declares `/person/:id` formally | same; `SA-2026-008_EatWell.md` | F | `1_PRD` | Qz |
| SA-2026-005 | **S2 Owner view** (APK) | App manager page in Settings: per app version, source (built-in or published), size, last error, required SDK; keep the previous published version and offer **one-tap rollback**; disable/enable | same | F | `1_PRD` | Qz |
| SA-2026-005 | S2 | Notification inbox: each `notify.post` also writes a `core_notifications` row; list with read state and the deep link back; cleared items stay 30 days | same | F | `1_PRD` | Qz |
| SA-2026-005 | S2 | Log export: shell logs, rejected calls and diagnostics (already redacted by `logger.ts`) uploaded to the `diagnostics` collection, then shareable through `nav.share` | same | F | `1_PRD` | Qz |

**Threat model:** done for `2.5`: [THREAT_MODEL.md §C.11](../../../THREAT_MODEL.md) T-66..T-75, drafted as Mara and checked by the base agent (Appendix D). Priya confirms the §D data-inventory delta before `3_BUILD`; an independent reviewer is still needed at `5_REVIEW`.

**Deferred (out of scope, logged):**
- `bus.*` (local, durable and cross-device relay through `core_messages`): deferred until a subapp or a second device needs it (D-1, D-2 approved).
- External app tiles seeded from `core_external_apps`: moved to backlog. Apps already lists allow-listed phone apps; seeding is a small Track S item once Nick names the apps (NewPipe, Metrolist …).
- Per-app storage figures on the Health screen: backlog.

**Scope changes during the sprint** (Janus fills this; §2 is not edited retroactively, ADR-002):

| Date | Requested by | Items added / removed | Janus note |
| :-- | :-- | :-- | :-- |
| 2026-12-03 | Nick (instruction to start the sprint) | None added or removed. **Gate deviation:** build of S1 and S2 started on 2026-12-03 although prerequisite P1 (Sprint P2-1 done: v0.1.0 released, M4 D10 PASS) is not met (☐ in §1), and before the D03, D09 and §D (Priya) DoR items existed | Logged by Janus ([janus-log](p2-2/janus-log.md)). **Mitigation, binding until P2-1 D10 is PASS:** no tag; no subapp publish that can reach the phone (no `pnpm publish:subapp`, no change to `published/`); no APK release (no D12, no release run). Janus adds, to protect P6: no P2-2 debug APK on the Pixel until that run is done, so P2-1 D10 is measured on the P2-1 build. Build, PRs and review may proceed. DoR result: [Janus DoR validation](p2-2/Janus_DoR_Validation.md) |

## 3. Workflow

`core/workflow/state-machine.md` (V4) without modification. Deviation: none. *(2026-12-03, Janus: a gate deviation was logged in §2 "Scope changes during the sprint"; this sentence is kept as approved.)* Review at `5_REVIEW` needs a reviewer identity other than the author (Janus 4.1.0); for agent-authored PRs that is the base agent reviewing a persona's work, or Nick.

## 4. Definition of Ready (per item, before `3_BUILD`)

- SA-2026-005 approved; Design Brief (D03) for the App manager, inbox and EatWell prefilled screen; D04 rows for links.
- Every acceptance criterion maps to a test in D09.

## 5. Definition of Done (sprint)

- **Functionality:**
  - From quick add, "550 cal chicken & rice" opens EatWell's add screen prefilled; nothing is logged until the owner taps Add.
  - A `superapp://contacts/person/<id>` link tapped in another Android app opens that card; an undeclared path is refused and logged.
  - In the App manager, a published update can be rolled back by hand to the previous version, and the app reopens on it.
  - Every notification raised by a subapp appears in the inbox with a working deep link.
  - Log export creates one `diagnostics` record and can be shared; no token, password or full URL appears in it (test).
- **Quality:** required checks green on `main`; D08 by a reviewer other than the author; D10 PASS on the Pixel.
- **Hardening:** links threat rows closed. CVH (D11): N/A unless this sprint cuts a release.
- **Docs:** roadmap M5 row shows which parts closed; ADRs list superseded docs.
- **Learning:** D14 from each persona used.

## 6. Decisions for Nick

| # | Question | Options | Qz recommendation | Cost of yes |
| :-- | :-- | :-- | :-- | :-- |
| D-1 | Build the local `bus.*` now? | (a) in-memory bus between running apps now; (b) **defer** until a subapp needs it (Stride or a TV shell); (c) full bus incl. durable and cross-device | **(b) defer.** No subapp emits or listens today; `nav.open` covers the one real cross-app flow (quick add → EatWell) | (a) one slice, threat rows, and a fixture-only acceptance test |
| D-2 | Cross-device relay through `core_messages` (spec: server message reaches the phone in < 2 s) | Build now, or defer until a second device exists | **Defer** | A transport with no second endpoint to test against |
| D-3 | Close M5 in parts | Accept that M5 closes as "links + owner view" now and "bus" later; or hold M5 open until all of it ships | **Close in parts**, recorded in the roadmap | None |
| D-4 | Quick add calories | Open EatWell prefilled for confirmation, or log directly | **Prefilled for confirmation** (writes belong to EatWell; matches ADR-011 #4) | Direct logging would need EatWell to accept writes from the shell, a new capability |

---

## Appendix: Planning record

### A. Qz draft (from the Phase 2 Plan row)

Goal "Apps can talk to each other and the owner can manage versions". Items: bus (local + `core_messages`, durable flag), cross-app `nav.open`, generalised deep-link routing, App manager page (installed, available, roll back), notification inbox, diagnostics export, EatWell prefilled-entry route, external app tiles. Gate: SA-2026-005 approved, D04 rows. Exit: A→B bus event; a broken update rolls back; quick add logs "550 cal …" to EatWell.

### B. Base agent review (findings)

| # | Finding | Evidence |
| :-- | :-- | :-- |
| R-1 | One exit criterion is already met: automatic rollback of a broken update exists and is tested | ADR-009 #5, `apps/shell/src/host/updates.ts`, E2E `updates.spec.ts` |
| R-2 | Other M5 spec items are also built: safe mode, heartbeat, bridge inspector, all four collections. The draft would re-plan them | `shell.ts`, `Settings.svelte`, `Apps.svelte`, `Diagnostics.svelte`, `1763740800_core_collections.js` |
| R-3 | The bus has no consumer. No subapp declares `events`; Stride, its first planned user, is deferred | `subapps/*/app.json`; SA-2026-012 status |
| R-4 | Too much for one sprint at Phase 1's pace: three bus transports, links, an Android intent filter, inbox, export, App manager, an EatWell route and external tiles | Phase 1 sprints shipped two or three slices each |
| R-5 | "Quick add logs to EatWell" implies the shell writing EatWell's data, which ADR-011 #4 avoids; opening EatWell prefilled achieves the goal | ADR-011 #4 |
| R-6 | External app tiles are not M5 work, and Apps already shows allow-listed phone apps | `Apps.svelte` (SA-2026-004 §4.3) |
| R-7 | Inbound links are a new attack surface and the draft had no threat-model step for them; a security perspective is warranted | Spec §External apps and deep links; Profile SA-C8 |
| R-8 | The draft did not depend on P2-1, yet its PRD (SA-2026-005) is a P2-1 deliverable | Sprint P2-1 Plan §2 |

### C. What Qz changed

| Finding | Change |
| :-- | :-- |
| R-1, R-2 | Built items moved to prerequisite P3 as "not in this sprint"; rollback exit replaced by **manual** rollback in the App manager |
| R-3 | Bus deferred, as decision D-1 with options and costs |
| R-4 | Two slices (S1 Links, S2 Owner view); bus and relay out |
| R-5 | Quick add opens EatWell prefilled (D-4) |
| R-6 | External tiles moved to backlog |
| R-7 | Threat-model rows required before build; Mara's perspective named as warranted |
| R-8 | P1 and P2 make P2-1 and the M5 PRD explicit gates |

### D. Security check (Mara draft, base-agent review)

Mara's draft covered T-66..T-74: hostile inbound links, parameter injection, confused-deputy `nav.open`, personal data in links, link floods, shell routes, the inbox, log export and manual rollback, and it re-examined the open `welcome` residual risk due at the M5 review. The base agent then checked it against the code:

| # | Finding | Evidence | Change |
| :-- | :-- | :-- | :-- |
| B-1 | T-67 and T-68 rely on declared query names and an `openedBy` field that the contracts cannot express: the manifest pattern rejects `?`, `routeOfLink` drops query strings, and `app.getContext()` has no caller | `packages/contracts/src/manifest.ts:31`, `apps/shell/src/today/agenda.ts:259` | Contract changes added to S1 (API minor) |
| B-2 | Links did not say what happens in safe mode or for a disabled app | Spec §Diagnostics (safe mode) | T-66 control and test added |
| B-3 | T-72 changes the data inventory (notification text now persists on the server); the draft had no §D delta | THREAT_MODEL §D | §D delta added; Priya to confirm |
| B-4 | T-71 named the contact sheet but not that actions only come from the notification callback | `apps/shell/src/shell.ts:418` | Control clarified |
| B-5 | Missing threat: agenda items and glance cards can deep-link to another app, and Today opens the link's app, bypassing `nav.open`; `notify.post` already blocks this, agenda and glances do not | `apps/shell/src/ui/today/Today.svelte:183`, `apps/shell/src/notify/handlers.ts:53` | **T-75** added, fix added to S1 |

No finding was High after the controls; every row maps to a control and a test (Mara's gate). Checks the base agent confirmed in code: notification deep links are limited to the posting app; the main activity is `singleTask`; no app lock exists, so no control relies on one.

