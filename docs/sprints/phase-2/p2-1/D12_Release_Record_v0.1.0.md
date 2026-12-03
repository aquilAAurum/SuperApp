[Release & Site Reliability Engineer] - [Theo]
[[CONTEXT: core/personas/janus.md, project-profile.md]]
To: Janus (and Nick, for the steps marked Nick)

## Release Record: v0.1.0 (Doc ID D12)

> **Draft.** Prepared by Claude acting as Theo from the repository at `934c3b3` (`main`, PR #56 merge, 2026-12-02) and the approved [Sprint P2-1 Plan](../Sprint_P2-1_Plan.md) (S3). Every field that the repository can answer is filled. Every field that needs a tag, a CI run, a secret, a device or Nick's approval is **☐ with an owner**. No secret values appear here or anywhere in the repository; secrets are named only.

- Tag / SHA: ☐ `v0.1.0` → ☐ SHA on `main` (Theo creates the tag after Nick approves; see §6) · CI release run: ☐ (workflow **Release**, `.github/workflows/release.yml`) · Artifacts (signed): ☐ GitHub Release `v0.1.0` · SBOM: ☐ `sbom.cdx.json` on the release · Provenance attestation: ☐ link from the run's *Attestations*
- Rollout plan: one owner, one phone; stages in §6 · Rollback: §7; **last tested on ☐** (Theo + Nick, HB-REL-03)
- Release notes: ☐ GitHub Release (`--generate-notes`) plus §3 summary (Arthur co-writes) · Known issues: §8

---

### 1. Scope

v0.1.0 is the first tagged release. It closes `8_RELEASE` for milestones M1–M3, which were accepted on the Pixel in Sprint 1 ([D10 Sprint 1](../../sprint-1/D10_QA_Test_Report.md): PASS, CI run https://github.com/aquilAAurum/SuperApp/actions/runs/44964342040 at `bfdb2a2`).

| Feature | PRD | Accepted | State before release |
| :-- | :-- | :-- | :-- |
| SA-2026-001 Foundations (M1): monorepo, contracts, PocketBase core migrations, version and idempotency hooks, CI | [`SA-2026-001_Foundations.md`](../../../features/SA-2026-001_Foundations.md) v1.1 | Closed out 2026-11-28 | `8_RELEASE` pending v0.1.0 ([roadmap](../../../roadmap.md)) |
| SA-2026-002 Shell and bridge (M2): Capacitor shell, sign-in, device registration, launcher, iframe host, handshake, `app`/`sys`, SDK | [`SA-2026-002_Shell_And_Bridge.md`](../../../features/SA-2026-002_Shell_And_Bridge.md) v1.1 | Closed out 2026-11-28; handshake 45/47/27 ms on the phone (D10 R-5) | `8_RELEASE` pending v0.1.0 |
| SA-2026-003 Data and sync (M3): SQLCipher mirror, outbox, sync worker, conflicts, Sync centre, `data.*` | [`SA-2026-003_Data_And_Sync.md`](../../../features/SA-2026-003_Data_And_Sync.md) v1.1 | Closed out 2026-11-28; encrypted DB and airplane-mode sync on the phone (D10 R-6, R-8) | `8_RELEASE` pending v0.1.0 |

**What else a tag on `main` contains.** `main` at `934c3b3` also holds work that is built but **not yet accepted on the Pixel**: M4 (SA-2026-004 S1–S4), the Refresh R1–R3 slices (SA-2026-010), Today (SA-2026-009), and the subapps listed in §2. A tag cannot leave them out. Decision for Nick, **☐ D-1**:

| Option | Effect |
| :-- | :-- |
| **(a) Recommended:** tag after the P2-1 S1 fixes are merged **and** the [P2-1 D10](D10_QA_Test_Report.md) passes | Everything in the APK has a device check; the release notes list M4 and R1 as accepted too |
| (b) Tag `934c3b3` now | Release notes must mark M4, the Refresh slices and the subapps as "included, device acceptance pending", and the S1 fixes ship in v0.1.1 |

### 2. Versions in this release (from the repository at `934c3b3`)

| Component | Version | Source |
| :-- | :-- | :-- |
| Shell (Android app label **Supra**, package `dev.superapp.shell`) | `0.1.0`; APK `versionName` 0.1.0, `versionCode` **1000** (computed from the tag: `printf "%d%03d%03d"` of 0.1.0) | `apps/shell/package.json`; `release.yml` step *Signed release APK*; `apps/shell/android/app/build.gradle` |
| Bridge API | 1.5 | `packages/contracts/src/version.ts` |
| SDK `@superapp/sdk` | 1.5.0 | `packages/sdk/package.json` |
| Server: PocketBase | 0.34.2 (pinned) | `tools/pocketbase-ci.sh` |
| Server: migrations and hooks | as at the tag, shipped as `superapp-server-v0.1.0.tar.gz` | `server/pb_migrations`, `server/pb_hooks` |
| Push: ntfy | 2.38.3 (checksum-verified by the installer) | runbook §1.3 |
| Subapps (built in and published, ADR-009) | Contacts 0.5.0, EatWell 0.6.1, Weather 0.1.0; Hello 1.1.0 (deprecated bridge fixture, Diagnostics only) | `subapps/*/app.json`, `published/` |
| Build toolchain | Node from `.nvmrc` (22), pnpm via corepack, JDK 21, ubuntu-24.04 runner | `release.yml` |

### 3. Release notes (draft summary; ☐ Arthur co-writes, ☐ link to the GitHub Release)

**Supra v0.1.0: one door.** The first signed release of the shell.
- Sign in once; every subapp opens inside Supra in a sandbox, with a handshake under half a second on the phone.
- Your data lives on your mini PC; the phone keeps an encrypted copy and a queue, so changes made offline are kept and sync when you're back.
- Sync state and errors are always visible (header, Sync centre, Diagnostics).
- ☐ If D-1 (a): permissions and device features (Phone apps, location, phone contacts, notifications and ntfy push, share in and out, files), the Today home, and the P2-1 fixes (25 MB uploads, fast offline state, black status bar on dark theme).

### 4. Release pipeline (as written in the repository)

**Trigger and protection.** `.github/workflows/release.yml` (workflow name **Release**) runs only on a pushed tag matching `v*.*.*` (HB-REL-01), in the GitHub environment **`release`**, whose protection rule requires Nick's approval. Job permissions: `contents: write`, `id-token: write`, `attestations: write`. All actions are pinned to 40-character SHAs (HB-SUP-01, checked by Step 0).

| # | Step (name in `release.yml`) | What it does | Control |
| :-- | :-- | :-- | :-- |
| 1 | checkout, setup-node, `corepack enable`, `pnpm install --frozen-lockfile` | Clean build from the tag; lockfile enforced | HB-SUP-02 |
| 2 | `pnpm check` | Step 0, lint, typecheck, unit tests | HB-QUAL-01/02/04/05 |
| 3 | *Build web assets and sync Capacitor* | `pnpm build` (packs the subapps) and `cap sync android` | |
| 4 | *Signed release APK* | Decodes the keystore into `$RUNNER_TEMP`, runs `./gradlew assembleRelease -PversionName -PversionCode` from the tag, deletes the keystore file | HB-REL-02 |
| 5 | *Collect artifacts* | `dist/superapp-v0.1.0.apk`, `dist/superapp-server-v0.1.0.tar.gz` (migrations + hooks), `hello-*.zip` and `.sha256`, then `SHA256SUMS` over everything | |
| 6 | *SBOM (CycloneDX)* | `anchore/sbom-action` v0.24.4 → `dist/sbom.cdx.json` (cyclonedx-json) | HB-SUP-06 |
| 7 | *Build provenance* | `actions/attest-build-provenance` v4.2.2 over `dist/*.apk`, `dist/*.tar.gz`, `dist/*.zip` | HB-SUP-07 |
| 8 | *Publish GitHub Release* | `gh release create "$GITHUB_REF_NAME" dist/* --generate-notes --verify-tag` | |

**Secrets** (names only; values live only in the `release` environment, never in the repo, never on the phone):

| Secret name | Used by | Present? |
| :-- | :-- | :-- |
| `SUPERAPP_KEYSTORE_B64` | step 4 (base64 of the release keystore) | ☐ Nick (Settings → Environments → `release`) |
| `SUPERAPP_KEYSTORE_PASSWORD` | step 4 | ☐ Nick |
| `SUPERAPP_KEY_ALIAS` | step 4 | ☐ Nick |
| `SUPERAPP_KEY_PASSWORD` | step 4 | ☐ Nick |
| Environment `release` with required reviewer Nick | job gate | ☐ Nick |

If the keystore does not exist yet, Nick creates it on his own machine (`keytool -genkeypair -v -keystore supra-release.keystore -alias <alias> -keyalg RSA -keysize 4096 -validity 10000`), stores the base64 of the file and the three values as the secrets above, and keeps an **offline backup** of the keystore and passwords: without them no later release can update v0.1.0 in place.

### 5. Gates before the tag

| Gate | Evidence | Status |
| :-- | :-- | :-- |
| Required checks green on the tagged SHA (Profile §7): `CI / Step 0, docs, lint, typecheck, unit, SDK size, audit`; `CI / E2E + accessibility (Playwright, axe-core)`; `CI / PocketBase integration (migrations, version + idempotency hooks)`; `CI / Android debug APK (Writer Deploys)`; `CodeQL / analyze` (the release job itself reruns only `pnpm check`) | CI run link on the SHA | ☐ Kumi Wai |
| Also green on that SHA: `CI / Windows install script (mini PC setup)` | CI run link | ☐ Kumi Wai |
| D08 Peer Review for the P2-1 S1 fixes | PR link | ☐ Jane |
| D10 QA: M1–M3 | [Sprint 1 D10](../../sprint-1/D10_QA_Test_Report.md) PASS | ☑ (2026-11-28) |
| D10 QA: M4, R1 exit, P2-1 fixes (needed for D-1 (a)) | [P2-1 D10](D10_QA_Test_Report.md) | ☐ Nick runs, Russ records |
| D11 CVH for v0.1.0 (MRB) | `docs/sprints/phase-2/p2-1/D11_CVH_Report.md` (to be written) | ☐ MRB (Mara, Russ, Priya, Qz, Theo) |
| No open Critical/High security findings | Security → Code scanning, Dependabot alerts | ☐ Mara |
| HB-SEC-02 secret scanning on | Repo setting (manual) | ☐ Nick |
| Signing secrets present (P2-1 P3) | §4 table | ☐ Nick, confirmed by Theo |

### 6. Rollout (one owner, one phone)

| # | Step | Owner | Done |
| :-- | :-- | :-- | :-- |
| 1 | Nick decides D-1 and D-2 (§8 K-1) | Nick | ☐ |
| 2 | Before installing (because of K-1): on the phone, **Sync centre shows 0 pending** and nothing in *Needs attention*; note Settings (quiet hours, theme, digest sources are server-side and come back) | Nick | ☐ |
| 3 | Tag the approved SHA: `git tag -a v0.1.0 <sha> -m "Supra v0.1.0"` and `git push origin v0.1.0` | Theo, with Nick's go-ahead | ☐ |
| 4 | Approve the **Release** run in the `release` environment | Nick | ☐ |
| 5 | Run finished green; record the run URL, the release URL and the SHA256 of the APK above | Theo | ☐ |
| 6 | Verify, on any machine with the GitHub CLI and Android build-tools: `gh release download v0.1.0 -R aquilAAurum/SuperApp`; `sha256sum -c SHA256SUMS`; `gh attestation verify superapp-v0.1.0.apk -R aquilAAurum/SuperApp`; `apksigner verify --print-certs superapp-v0.1.0.apk` (record the certificate SHA-256 digest here: it is public, not a secret) | Theo (Nick runs if Theo has no machine) | ☐ cert digest: ☐ |
| 7 | Server: compare the mini PC's deployed hooks with the tag. If it already runs `main` at the tagged SHA, nothing to do; otherwise take a PocketBase backup, then `tools\deploy-server.ps1` from a checkout of the tag (runbook §1) | Nick | ☐ deployed SHA: ☐ |
| 8 | Install `superapp-v0.1.0.apk` on the Pixel (K-1: uninstall the debug build first if D-2 says so), sign in, check Diagnostics → Shell version **0.1.0**, Bridge API **1.5** | Nick | ☐ |
| 9 | Smoke check: Today loads, a subapp opens (handshake < 500 ms in Diagnostics → Apps), a write syncs, ntfy test push arrives (re-subscribe if the device record changed) | Nick | ☐ |
| 10 | Rollback test (§7), then record the date at the top of this record | Theo + Nick | ☐ |

### 7. Rollback

Procedure from [`docs/runbook.md`](../../../runbook.md) §5:

| Component | Procedure (runbook) | Test for v0.1.0 | Last tested |
| :-- | :-- | :-- | :-- |
| Shell APK | Install the previous release APK (same signing key; Android keeps app data) | See K-2: there is no previous release, and Android normally refuses to install a lower `versionCode` over a release build. Proposed test: build v0.1.1 from the same SHA (tag `v0.1.1`), install it, then roll back by **reinstalling v0.1.0** and record exactly what the installer says. If it refuses, the tested rollback becomes "roll forward": re-tag the last good commit as the next patch version (higher `versionCode`, same key), and the runbook is updated | ☐ |
| Server hooks / migrations | Stop service → restore the pre-deploy backup → deploy the previous release's `superapp-server-*.tar.gz` → start | For v0.1.0 there is no previous release tarball. Test the restore half: runbook §4 monthly restore test (scratch data dir, other port, check `schema_info` and a known record) | ☐ restore test date |
| Subapps | Built-in subapps roll back with the APK; server-installed bundles roll back in the App manager (M5) | ADR-009 auto-rollback on a broken update already exists; the manual one-tap rollback ships in P2-2 S2 | n/a for v0.1.0 |

### 8. Known issues

| # | Issue | Impact | Owner / decision |
| :-- | :-- | :-- | :-- |
| K-1 | **The phone runs debug-signed builds** (fixed debug key, `apps/shell/android/debug.keystore`); the release APK is signed with the release key. Android refuses to update an installed app signed with a different key, so moving to v0.1.0 needs an **uninstall first**. That deletes the phone's local data: the Keystore sign-in token, the SQLCipher mirror and **outbox**, Preferences (`grants.v1` consent decisions, theme, quiet hours, server URL), the Today snapshot, and Android permissions (location, contacts, notifications, Health Connect). The server is the source of truth, so data comes back on sign-in, but consent is asked again (the server `grants` mirror is never read back, T-45), and the ntfy topic may need re-subscribing | One-time; nothing lost if step 6.2 shows 0 pending | **☐ D-2 (Nick):** (a) switch to release builds now and accept the one-time reinstall; (b) stay on debug builds for daily use and keep the release APK as the signed archive only |
| K-2 | Runbook §5's shell rollback ("install the previous release APK") assumes a downgrade install works; for a non-debuggable release build Android normally refuses a lower `versionCode` without uninstalling. To be confirmed on the Pixel in step 6.10 | HB-REL-03 cannot be marked tested until the procedure is proven | Theo: test, then update runbook §5 |
| K-3 | The release attaches only the Hello bundle (`subapps/hello/release/*.zip`) as a separate subapp artifact; Contacts, EatWell and Weather ship inside the APK and through `published/` (ADR-009), so they are covered by the APK's provenance, not their own | Low; Hello is a deprecated fixture | Theo: decide in P2-2 whether to attach the published bundles instead |
| K-4 | `anchore/sbom-action` has no `path`, so it scans the checked-out workspace (lockfiles). Check that `sbom.cdx.json` lists the Android (Gradle) dependencies as well as npm ones | If missing, HB-SUP-06 is partial for the native layer | ☐ Theo, after the run |
| K-5 | Off-site backup target is still open (roadmap, runbook §4); the monthly restore test has no recorded date | HB-OPS-03 open | Theo, before `9_OPERATE` |
| K-6 | HB-SEC-02 secret scanning is a manual repo setting | Must be on before release | ☐ Nick |
| K-7 | M4 S4 share-in has no subapp that declares `share.receive`, so "Share to Supra" always shows "None of your apps accepts this yet" (P2-1 D10 Q-3) | Feature visible but has no target | Qz |

### 9. Sign-off

| Role | Name | Status |
| :-- | :-- | :-- |
| Release (D12) | Theo | ☐ after §5–§7 are complete |
| QA (D10) | Russ | ☐ |
| MRB (D11) | Mara, Russ, Priya, Qz, Theo | ☐ |
| Owner (release environment approval, merges) | Nick | ☐ |

From: Theo
