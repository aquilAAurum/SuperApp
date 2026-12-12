# Feature Name: Test checklist (`uat` subapp) for Pixel UAT runs

- **Feature ID:** SA-2026-013
- **Version:** 0.1   · **Status:** Proposal   · **Date:** 2026-12-03
- **Owner(s):** Qz (PRD), Anansi (D03), Jules (build)   · **T-Shirt Size:** S
- **Requested by:** Nick, 2026-12-03, as a late Sprint P2-2 deliverable. **Scope confirmation:** Nick's request names the scope (content, run, persistence, report, compatibility, tests, publish); Nick asked to proceed without a separate scope check (Qz §2), recorded here.
- **Prepared by:** Claude acting as Qz, then Anansi ([D03](../sprints/phase-2/p2-2/D03_UAT_Design_Brief.md)), then Jules. Nick has not reviewed it yet.

## 1. Executive summary

### 1.1 Problem
Nick validates each build on the Pixel from a Markdown checklist (D10, D09 §E) open on another screen, notes results by hand and pastes them into the chat. Steps are hard to read on the phone, numbers and screenshot names get lost, and the agent has to reconcile free text against the rows.

### 1.2 Solution
A small subapp, **Test checklist** (`uat`), that carries each build's checklist as data in the bundle (one per sprint: P2-1 from [D10](../sprints/phase-2/p2-1/D10_QA_Test_Report.md), P2-2 from [D09 §E](../sprints/phase-2/p2-2/D09_Test_Plan.md), each with its setup, put-back and a UAT section for Nick's acceptance of the sprint exit criteria). Nick walks the items on the phone, marks each PASS / FAIL / BLOCKED / N/A, types the numbers, notes what he saw and ticks each screenshot he took. A **Report** view turns the run into one concise Markdown document that he shares as text or saves to his server as a `.md` file, and attaches to the chat with the screenshots. It is the "UAT checklist results" part of every sprint review package ([ADR-022](../adr/ADR-022_Sprint_Review_Workflow.md) #d).

### 1.3 KPIs

| KPI | Target | Source |
| :-- | :-- | :-- |
| U1 Every checklist row reaches the report | 100 % of items, each with result, value and screenshot names | Unit test on the report generator |
| U2 Reconciliation needs no follow-up question about a row's result or number | 0 questions per run | Next sprint review (Russ) |
| U3 Progress survives a restart and reaches the server | Results visible after reopening the app; rows in `uat_results` | E2E (reload), PocketBase integration |
| U4 Runs on the P2-1 APK (bridge API 1.5) | Installs and opens on API 1.5 | Unit test against the API 1.5 rules; Pixel |

### 1.4 Hypothesis
A checklist that is data, run on the device under test, gives complete and consistent results with less effort than a document read on another screen.

## 2. Requirements and acceptance criteria

| ID | Requirement | Test |
| :-- | :-- | :-- |
| U-1 | Checklists are data in the bundle (`subapps/uat/src/checklists/`), one per build/sprint. P2-1 has every D10 row, including setup (0.1–0.8) and put-back (§Z); P2-2 has every D09 §E Pixel row plus setup and put-back. Each has a UAT section: Nick accepts or rejects each sprint exit criterion (D01 §5 Functionality) | `checklists.test.ts`: every D10 / D09 §E row id is present; UAT rows match the DoD |
| U-2 | Every item has id, section, title, preconditions, numbered steps, expected result, the measurement to record if any, at least one screenshot spec (what must be visible) and severity | `checklists.test.ts` |
| U-3 | Per item: PASS / FAIL / BLOCKED / N/A; numbers per measurement; a note; per screenshot a "taken" tick and a short label. The app says the screenshot is Nick's (Android power + volume down) and names the file, e.g. `P2-1_F-2.png` | E2E `uat.spec.ts` |
| U-4 | Progress (done of total, failed, blocked) and filters: All, Not done, Failed or blocked | `model.test.ts`; E2E |
| U-5 | Results persist in the app's own synced collections (`uat_runs`, `uat_results`, `data.own`), survive a restart and reach the server; owner-only, written only through ops | E2E (reload); `server.test.ts` "uat collections" |
| U-6 | Report: header (build under test, shell version, bridge API, app version, device model, Android and WebView versions, date), summary counts, failures and blocked items with notes first, a table of every item (result, value, screenshot labels), the screenshot file names to attach | `report.test.ts` |
| U-7 | Delivery with existing bridge methods only: (1) `nav.share` with title and text (the text is cut to the 4,000-character limit with a pointer to the file when longer); (2) `files.upload` of a `.md` file (≤ 25 MiB) into `core_files` | `report.test.ts` (share text length); E2E (share and upload) |
| U-8 | Runs on bridge API 1.5: no 1.6-only method, no `deepLinks` with query names, `sdk` range `>=1.5 <2.0`; the manifest passes the API 1.5 validator rules and the current one | `tools/uat-manifest.test.mjs` |
| U-9 | Readable on a phone: one item per screen, large type, 48 px targets; touch and D-pad focus order per D03; axe-clean | E2E (axe, keyboard order) |

Out of scope: taking screenshots (no bridge method; Android's own screenshot is used), attaching screenshots to the report, editing checklists on the phone, results for more than one owner.

## 3. Data contract

Two synced collections (server migration `server/pb_migrations/1766400000_uat.js`; owner-only list/view; create/update/delete only through `POST /api/sa/ops`; synced markers `version`, `deleted`, `owner`, `origin_device`).

| Collection | Field | Type | Notes |
| :-- | :-- | :-- | :-- |
| `uat_runs` | `checklist` | text, required, `^[a-z0-9-]{1,32}$` | Checklist id in the bundle (`p2-1`, `p2-2`) |
| | `build` | text ≤ 200 | What Nick typed: APK, CI run, SHA |
| | `started_at` | text ≤ 40 | ISO time the run started |
| `uat_results` | `run` | text, required, 15 chars `a-z0-9` | `uat_runs` id |
| | `checklist`, `item` | text ≤ 32 | Item id (`F-2`, `0.4`, `UAT-3`) |
| | `result` | text, empty or `pass` `fail` `blocked` `na` | Empty = not done |
| | `values` | json ≤ 4 KB | `{ <measure key>: (number \| null)[] }` |
| | `note` | text ≤ 2,000 | |
| | `shots` | json ≤ 8 KB | `{ <shot key>: { taken, label } }` |
| | `at` | text ≤ 40 | ISO time of the last change |

One result record per run and item; its id is derived from both (15 chars), so two taps never make two rows. Starting a new run keeps the old one on the server. The report `.md` goes to `core_files` with `sourceApp` `uat` (existing `files.upload` route, 25 MiB limit).

Data inventory (Profile §5): test notes and numbers about Supra itself; no personal data is asked for. Nick's free-text notes could contain some, so the collections are owner-only like every app collection.

## 4. Lo-fi wireframe

```text
Checklists            P2-1 Pixel checks           F-2  26 MiB refused        Report
┌──────────────────┐  ┌─────────────────────┐    ┌─────────────────────┐    ┌─────────────────────┐
│ Test checklist   │  │ ← Checklists        │    │ ← List      2 of 47 │    │ ← List              │
│ P2-2 Pixel …   › │  │ Build under test [ ]│    │ Part 6 · High       │    │ 18 of 47 done …     │
│  0 of 22 done    │  │ ███░░░ 18 of 47     │    │ Before: setup 0.4   │    │ [Share as text]     │
│ P2-1 Pixel …   › │  │ 1 failed · 1 blocked│    │ 1. Hello → Pick …   │    │ [Save .md to server]│
│  18 of 47 done   │  │ [All][Not done][Fail]│   │ Expected: toast …   │    │ ┌─────────────────┐ │
│                  │  │ [Report]            │    │ Screenshot ☐ P2-1_… │    │ │ # UAT report …  │ │
│ Screenshots: …   │  │ Part 1 Numbers      │    │ Result ○PASS ○FAIL… │    │ └─────────────────┘ │
└──────────────────┘  │  N-1 Cold start PASS│    │ Note [            ] │    └─────────────────────┘
                      └─────────────────────┘    │ [Previous] [Next]   │
                                                 └─────────────────────┘
```

## 5. Input model notes (Profile: touch first, D-pad ready)

DOM order is the focus order; every control is a native button, radio, checkbox or field with a visible focus ring; no hover-only UI. Opening a view moves focus to its heading; Back (button or Android Back, API 1.2) returns focus to the control that opened it. Full contract: D03 §C.2.

## 6. Non-functional requirements

- **Compatibility:** bridge API 1.5 (P2-1 APK) and later; `sdk` `>=1.5 <2.0`; methods used: `app.*` (incl. `handleBack`), `sys.capabilities`, `data.*`, `device.info`, `nav.share`, `files.upload`. Each optional call degrades: no share sheet → message; no `files.write` consent → message; no `device.info` → "unknown".
- **Security:** imports only `@superapp/sdk`; DOM built with `createElement`/`textContent`; no `innerHTML`, `alert`, network or storage (CSP-safe single file). No new scope beyond existing ones, no new plugin, no new dependency.
- **Performance:** opens in under 1 s on the Pixel with both checklists (≈ 75 items) and their results.
- **Accessibility:** WCAG 2.1 AA, axe-clean on every view; meaning never by colour only (results are words).

## 7. Release

Publish by pull (ADR-009): `pnpm publish:subapp uat` writes `published/uat/`; after Nick merges to `main`, the mini PC pulls it within 15 minutes and the phone installs it on its next check (Settings → Check for updates). The `uat_*` collections need the server migration first (`tools\deploy-server.ps1`). It is also a built-in from the next APK (shell `build:builtins`). This publish is the one exception to the P2-2 "no publish" mitigation (ADR-022 §3).

## Gate Self-Check (Qz 4.1.0)

| Gate item | Section | Present |
| :--- | :--- | :--- |
| KPIs (measurable, with target and source) | §1.3 | ☑ |
| Data Contract | §3 | ☑ |
| Lo-Fi Wireframe | §4 | ☑ |
| Input Model notes (focus order for the Profile's primary input model) | §5; D03 §C.2 | ☑ |
| NFRs | §6 | ☑ |
| Scope confirmation recorded in the header | Header | ☑ (Nick's request, 2026-12-03, proceed without a separate check) |

---

## Addendum: Test checklist 0.1.3, Veridian readiness (2026-12-12)

**Test checklist 0.1.3 (2026-12-12, subapp-only, zero APK):** Veridian readiness from Nick's request that Veridian carry through to subapps. The shell still sends `theme: 'dark'` for Veridian (V-5), so this release adds `src/theme.ts` (reads `palette` or `theme`; adds `data-palette="veridian"`) and a Veridian token block, with every text colour at least 4.5:1 and every control at least 3:1 on the Veridian surfaces. It paints Veridian as soon as the shell change CD-14 ships; until then nothing changes on the phone. Root cause, values and tests: [SA-2026-015 §5](SA-2026-015_Veridian_Dark_Mode.md). Tests: `theme.test.ts`; `uat.spec.ts` runs its every-screen WCAG sweep in Veridian as well as Dark.

## Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 0.2 | 2026-12-12 | Test checklist 0.1.3: Veridian readiness (SA-2026-015 §5; shell part CD-14). Jules with Qz. |
