# Super app: Sprint P2-2 Plan (Apps link to each other; the owner sees what is installed)

**Doc ID:** D01   ·   **Project Profile:** [`project-profile.md`](../../../project-profile.md)   ·   **From:** Qz (Product Manager)   ·   **To:** Nick   ·   **Date:** 2026-12-02   ·   **Status:** Proposal, **awaiting Nick's scope confirmation** (decisions D-1..D-4 in §6)

**How this plan was made:** Qz drafted it from the repository. The base agent (Claude, no persona) reviewed the draft, and Qz revised it. No other persona was used; where another perspective is still needed, the row says so. The draft, the review findings and what changed are in the [Appendix](#appendix-planning-record).

**Sprint Goal:** One app can open another at a specific screen with context, Android links reach the right app, and the owner can see, roll back and export what the apps are doing, without building message transports that nothing uses yet.

---

## 1. Prerequisites & Assumptions

| # | Prerequisite | Verified how (and by whom) | Status |
| :-- | :-- | :-- | :-- |
| P1 | Sprint P2-1 done: v0.1.0 released, M4 D10 PASS | P2-1 Definition of Done | ☐ |
| P2 | SA-2026-005 (M5) PRD approved and scoped by §6's decisions | Written in P2-1 by Qz; Nick approves | ☐ |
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
| SA-2026-005 / SA-2026-008 | S1 | Quick add "550 cal chicken & rice" opens EatWell's add screen **prefilled for confirmation** (EatWell declares `/add`; never a silent write). Contacts declares `/person/:id` formally | same; `SA-2026-008_EatWell.md` | F | `1_PRD` | Qz |
| SA-2026-005 | **S2 Owner view** (APK) | App manager page in Settings: per app version, source (built-in or published), size, last error, required SDK; keep the previous published version and offer **one-tap rollback**; disable/enable | same | F | `1_PRD` | Qz |
| SA-2026-005 | S2 | Notification inbox: each `notify.post` also writes a `core_notifications` row; list with read state and the deep link back; cleared items stay 30 days | same | F | `1_PRD` | Qz |
| SA-2026-005 | S2 | Log export: shell logs, rejected calls and diagnostics (already redacted by `logger.ts`) uploaded to the `diagnostics` collection, then shareable through `nav.share` | same | F | `1_PRD` | Qz |

**Threat model (needed before `3_BUILD`):** inbound links and `nav.open` are new entry points. Rows needed for a hostile app on the phone firing `superapp://` links, parameter injection into routes, and links that trigger writes. *A security reviewer's perspective (Mara) is warranted here*; the base agent can draft the rows, but they should be reviewed by someone other than the author (Janus 4.1.0).

**Deferred (out of scope, logged):**
- `bus.*` local transport: decision D-1 (recommend defer until a real consumer exists).
- Durable local bus and cross-device relay through `core_messages`: D-2 (one device today).
- External app tiles seeded from `core_external_apps`: moved to backlog. Apps already lists allow-listed phone apps; seeding is a small Track S item once Nick names the apps (NewPipe, Metrolist …).
- Per-app storage figures on the Health screen: backlog.

**Scope changes during the sprint** (Janus fills this; §2 is not edited retroactively, ADR-002):

| Date | Requested by | Items added / removed | Janus note |
| :-- | :-- | :-- | :-- |
| | | | |

## 3. Workflow

`core/workflow/state-machine.md` (V4) without modification. Deviation: none. Review at `5_REVIEW` needs a reviewer identity other than the author (Janus 4.1.0); for agent-authored PRs that is the base agent reviewing a persona's work, or Nick.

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
