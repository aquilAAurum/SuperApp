# Super app: Sprint P2-1 Plan (Stabilise and release)

**Doc ID:** D01   ·   **Project Profile:** [`project-profile.md`](../../../project-profile.md)   ·   **From:** Qz (Product Manager)   ·   **To:** Janus   ·   **Date:** 2026-12-02   ·   **Status:** Proposal (Nick approves with [Phase 2 Plan](Phase_2_Plan.md) Q-1)

**Sprint Goal:** Everything already built is merged, checked on the Pixel, measured and released as v0.1.0, and the next two features (M5, Stride) are specified to Definition of Ready.

---

## 1. Prerequisites & Assumptions (pre-flight check)

The pre-flight was run by Qz against the repository on 2026-12-02 (repo checks below); Jules confirms the technical items before `3_BUILD`.

| # | Prerequisite | Verified how | Status |
| :-- | :-- | :-- | :-- |
| P1 | Step 0 validation green on `main` | CI run on the merge of PR #52: link to be added by Kumi Wai | ☐ |
| P2 | Target environment exists: Pixel with the latest debug APK; mini PC with PocketBase, Tailscale Serve, ntfy | Nick (manual; Step 0 reports MANUAL) | ☐ |
| P3 | Release signing secrets present in the `release` environment (names only) | Theo | ☐ |
| P4 | In-flight branches merged by Nick: `claude/zen-sagan-ol2atd` (Contacts 0.5.0), `ccr-07c0cdde-96lbuo` (EatWell 0.6.0, API 1.5, ADR-017), `claude/bold-albattani-o3zsyr` (Weather PRD v0.8 decisions) | `git log origin/main` | ☐ |
| P5 | Subapp CSP blocks workers and WebAssembly (affects Stride OCR) | `apps/shell/src/host/sandbox.ts`: `worker-src 'none'`, no `'wasm-unsafe-eval'` | ☑ (2026-12-02) |
| P6 | Health Connect contract is aggregate-only, 10 metrics (affects Stride R2) | `packages/contracts/src/health.ts`, ADR-010 #3 | ☑ (2026-12-02) |
| P7 | Cross-app `nav.open` and the bus are not implemented (affects Stride R5, quick add → EatWell) | `methods.ts` `since: 'M5'`; no shell handler | ☑ (2026-12-02) |
| D1 | Garmin Connect and Peloton write sessions to Health Connect on the Pixel | Russ, D10 (open the Health Connect app → data sources) | ☐ |

## 2. Active Scope

| ID | Feature / User Story | PRD (repo path) | Track | State | Current persona |
| :-- | :-- | :-- | :-- | :-- | :-- |
| SA-2026-001/002/003 | Release v0.1.0 (M1–M3): D12 Release Record, signed APK, SBOM, tested rollback (reinstall previous APK) | `docs/features/SA-2026-001_Foundations.md` (and 002, 003) | F | `8_RELEASE` | Theo |
| SA-2026-004 | M4 Pixel checks (D10) and close-out for S1–S4: launch, location, contacts, notifications + ntfy, share, files | `docs/features/SA-2026-004_Permissions_And_Device.md` | F | `5_REVIEW` | Russ |
| SA-2026-004 | **Fix:** `files.upload` schema caps `dataBase64` at 20,000,000 chars (≈ 15 MB) while the shell and SDK promise 25 MB; raise the schema to 25 MB of file (34,952,536 base64 chars for 25 MiB) or lower the promise, with a test at the boundary | `docs/features/SA-2026-004_Permissions_And_Device.md` | S | `3_BUILD` | Jules |
| SA-2026-010 | Refresh R1 exit: time-to-exit walkthrough on the Pixel (< 15 s) and cold-start, first-paint and local-write frame numbers recorded (Diagnostics → Last start) | `docs/features/SA-2026-010_Supra_Refresh_Evaluation.md` §9.1 | S | `5_REVIEW` | Russ |
| SA-2026-010 | **Fix:** reachability fast-fail (short first probe instead of 4 s; skip the probe when no network or VPN interface is up) and black status bar on the dark theme | `docs/features/SA-2026-010_Supra_Refresh_Evaluation.md` §9.1 (rows 7.3/8.1, 8.3) | S | `3_BUILD` | Jules |
| SA-2026-005 | M5 App manager, bus, diagnostics: write the PRD (bus contract and durability, cross-app `nav.open`, deep links, App manager page, inbox, export) | `docs/features/SA-2026-005_App_Manager_Bus.md` (to be written this sprint) | F | `1_PRD` | Qz |
| SA-2026-012 | Stride: Nick's decisions N-1..N-5; Anansi D03; Mara D04 rows; Priya D18 (health data, injury wording, FIT parser licence); ADR-018 and ADR-019 drafts (Arthur) | [`docs/features/SA-2026-012_Stride.md`](../../features/SA-2026-012_Stride.md) | F | `1_PRD` | Qz |

**Deferred (out of scope, logged):** Weather R1 (P2-3), Stride build (P2-3), M5 build (P2-2), leave-by/widgets/status chip/Week lanes/transitions (P2-4), M6, two-way calendar publish, family sharing, notification capture, on-device LLM parsing, Stride OCR.

**Scope changes during the sprint** (Janus fills this; §2 is not edited retroactively, ADR-002):

| Date | Requested by | Items added / removed | Janus note |
| :-- | :-- | :-- | :-- |
| | | | |

## 3. Workflow

This sprint follows `core/workflow/state-machine.md` (V4) without modification. Track S items (the two fixes, the R1 exit) skip `1`, `2`, `2.5` and `6.5`.

- Deviations: none.

## 4. Definition of Ready (per item, before `3_BUILD`)

- PRD (D02), Design Brief (D03) and Threat Model rows (D04, Track F) committed and validated by Janus.
- Every acceptance criterion is testable; Russ's Test Plan (D09) maps it.
- For Stride specifically: N-1..N-5 answered, ADR-018 and ADR-019 at least *Proposed*, D18 filed.

## 5. Definition of Done (sprint)

- **Functionality:**
  - v0.1.0 tagged from `main` with D12, SBOM and provenance.
  - M4 D10 PASS on the Pixel (or failures filed as issues with owners).
  - R1 exit walkthrough under 15 s; cold start, snapshot first paint and write frame time recorded in the roadmap.
  - `files.upload` accepts a 24 MB file and rejects a 26 MB file with a clear error.
  - With the mini PC unreachable, the app reaches its offline state in under 1 s.
  - SA-2026-005 PRD and Stride D03/D04/D18 meet Definition of Ready.
- **Quality:** all required checks green on `main`; D08 and D10 PASS.
- **Hardening:** CVH (D11) PASS for v0.1.0. No open Critical/High security findings.
- **Release:** D12 complete, with signed artifacts, SBOM and tested rollback.
- **Docs:** roadmap updated; ADRs list superseded docs (CI governance job green).
- **Learning:** D14 filed by every delivery persona.
