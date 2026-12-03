[Technical Writer & Documentarian] - [Arthur]
[[CONTEXT: core/personas/vinod.md, project-profile.md]]
To: Nick

## Sprint Review Report: Sprints P2-1 and P2-2 (Doc ID D13)

> Draft assembled by Claude acting as Janus from the linked artifacts; finalised by Claude acting as Arthur, 2026-12-03. Awaiting Nick's sign-off. Per [ADR-022](../../../adr/ADR-022_Sprint_Review_Workflow.md) #d (amended §4) it carries the standard package: the PowerShell commands (§6), the APK as a download link (§7), the UAT checklist (§8) and Coach Bill's notes (§10). **Evidence:** P2-1 has CI; **P2-2 has local runs only** until CI runs on PR #58 (CORE-01). Nothing below claims a P2-2 check passed in CI.

### 1. Sprint goals

- **P2-1** (D01): "Everything already built is merged, checked on the Pixel, measured and released as v0.1.0, and M5 is specified to Definition of Ready."
- **P2-2** (D01): "One app can open another at a specific screen with context, Android links reach the right app, and the owner can see, roll back and export what the apps are doing, without building message transports that nothing uses yet."

**Result: P2-1 partly met, P2-2 built but not accepted.** P2-1's code and the M5 PRD are merged; its Pixel run (D10), the v0.1.0 release (D12) and decisions D-1/D-2 are still open. P2-2 is built and reviewed on the branch, with every check passing **locally**; it has no CI run yet, no Pixel run, and it is not merged.

### 2. Outcome

| Item | What it is | State | Evidence |
| :-- | :-- | :-- | :-- |
| **P2-1 Track S fixes** | `files.upload` takes a whole 25 MiB file and refuses bigger ones with a toast (`58f849b`); Offline shown in under 1 s (`7b6a4cc`); black status bar and margins in the dark theme (`3a1608e`); Diagnostics shows the local-write frame time (`9d556c7`); docs (`7befaad`) | **Merged to `main`** (PR #57, merge `cc69c1a`, 2026-12-03 00:57 UTC). Device acceptance pending (P2-1 D10) | CI [47006056635](https://github.com/aquilAAurum/SuperApp/actions/runs/47006056635) and CodeQL 47006056592 on `556c9b7`, both success |
| **M5 PRD** | [SA-2026-005](../../../features/SA-2026-005_App_Manager_Bus.md) v0.2 approved by Nick (Q-1..Q-9), v0.3 adds A-1 (Q-10); ADR-009 accepted | Merged (v0.2 in PR #57); v0.3 on this branch | Janus log 2026-12-03 |
| **P2-2 S1 Links** | Bridge API 1.6: `nav.open` between apps, declared `deepLinks` with typed query names, the link parser (T-66, T-67), Android `superapp://` links, refusal toasts, EatWell prefilled entry from quick add calories (M5-13) | `3_BUILD`, on the branch | Local: unit, E2E (`links.spec.ts`, `quickadd.spec.ts`, `eatwell.spec.ts`) |
| **P2-2 S2 Owner view** | Settings → App manager (installed apps, versions, previous kept, roll back, turn off), notification inbox, log export with redaction and Share summary, 30-day purge on the server | `3_BUILD`, on the branch | Local: `updates.spec.ts`, `inbox.spec.ts`, `diagnostics.spec.ts`; PocketBase integration |
| **A-1** | Roll back to the built-in copy, offline, when no published version is kept (Nick, 2026-12-03, option (b)) | Built | `updates.spec.ts` "roll back by hand to the built-in copy" |
| **K-1** | Keyboard-only `Tab` order tests for App manager, Inbox and Export logs (D09 §D.6) | Built; found and fixed a Mark all read defect | `updates.spec.ts`, `inbox.spec.ts`, `diagnostics.spec.ts` keyboard tests |
| **Test checklist subapp** (`uat`, [SA-2026-013](../../../features/SA-2026-013_Test_Checklist.md)) | The P2-1 D10 and P2-2 Pixel checklists as an app; results sync; the report is shared as text or saved as `.md` | Built and **published as 0.1.1** (0.1.0 kept), the one publish ADR-022 §3 allows during the P2-2 mitigation; runs on the P2-1 APK (API 1.5) | `uat.spec.ts` (6), `tools/uat-manifest.test.mjs`, integration |
| **ADR-022** | Board review per milestone; persona check-offs by the agent; PR at sprint end; the standard package. **Amended §4:** APK as a download link | Accepted (Nick, 2026-12-03) | [ADR-022](../../../adr/ADR-022_Sprint_Review_Workflow.md) |

**Reviews (honest status):**

| Review | Who | Result | Open |
| :-- | :-- | :-- | :-- |
| [D08](D08_Peer_Review.md) §A–§E: D03 Input Model Contract and a11y audit of S1/S2 | Jane (session 2) | PASS with follow-ups; J-2, J-3 fixed | J-1, J-5, J-6, J-7 |
| [Threat review](Threat_Review_T-66_T-77.md) of T-66..T-77 | Base agent (session 2) | PASS with findings; TR-1..TR-6 fixed | TR-7..TR-13 |
| [D08 §F.1](D08_Peer_Review.md): second look at the fix commits `40707ba`..`93450d0` | Jane (session 3; Vinod has no repo access, see D08 §F) | PASS with findings; SL-1 fixed (`7e8944c`) | SL-2 Minor, SL-3 Low |
| [D08 §F.2](D08_Peer_Review.md): J-4 flaky test | Jane/Russ (session 3) | **Closed** `d13cea4`: root cause was the start-up update check racing the test; fixed in the app (a tap reads the server after the tap) and in the test's synchronization | — |
| [D08 §F.3](D08_Peer_Review.md): Test checklist audit | Jane (session 3) | PASS with follow-ups; U-1..U-3 fixed (`bebc241`) | U-4..U-6 Info |

Independence: all authors and reviewers are Claude sessions. Session 3's own fixes (`d13cea4`, `7e8944c`, `bebc241`) have **not** had a second look; Janus does not apply the `5_REVIEW` exit until CI is green on PR #58 and those three commits get one (Nick or another session).

**Still open from P2-1:** Nick's Pixel run of [P2-1 D10](../p2-1/D10_QA_Test_Report.md); the [v0.1.0 release (D12)](../p2-1/D12_Release_Record_v0.1.0.md) with its signing secrets (`SUPERAPP_KEYSTORE_B64`, `SUPERAPP_KEYSTORE_PASSWORD`, `SUPERAPP_KEY_ALIAS`, `SUPERAPP_KEY_PASSWORD`, environment `release`); decisions **D-1** (tag after D10 passes, recommended, or tag now) and **D-2** (switch the phone to release builds with a one-time reinstall, or stay on debug builds).

### 3. KPI and exit status

| Measure | Status | Evidence |
| :-- | :-- | :-- |
| P2-1 numbers (cold start, snapshot paint, write frame, time-to-exit, offline < 1 s) | Not measured: needs the Pixel run | P2-1 D10 Part 1, F-3, F-4 |
| P2-2 exit "a broken update rolls back" | Automated locally (M5-21, M5-22, A-1); Pixel row P2-2-6 after the mitigation lifts | `updates.spec.ts` |
| P2-2 exit "quick add logs 550 cal … to EatWell" | Automated locally (opens EatWell prefilled, ADR-011 #4); Pixel row P2-2-3 | `quickadd.spec.ts`, `eatwell.spec.ts` |
| Critical/High findings open | 0 (no BLOCKER or Major open in any review) | §2 Reviews |
| Hardening Baseline | No control weakened; no test skipped; no new Android permission (M5-09) | Diff; `tools/validate.mjs` |

### 4. Artifacts (Core doc registry)

| ID | Artifact | Status | Path |
| :-- | :-- | :-- | :-- |
| D01 | Sprint plans | P2-1, P2-2 approved; scope changes recorded | `../Sprint_P2-1_Plan.md`, `../Sprint_P2-2_Plan.md` |
| D02 | PRDs | SA-2026-005 v0.3; SA-2026-013 v0.1 | `docs/features/` |
| D03 | Design briefs | S1/S2 audited; UAT audited | `D03_Design_Brief.md`, `D03_UAT_Design_Brief.md` |
| D04 | Threat model | §C.11 T-66..T-75, §C.12 T-76, T-77 | `THREAT_MODEL.md` |
| D06 | PR + evidence | PR #57 merged (P2-1); **PR #58** open (P2-2) | GitHub |
| D07 | Integration report | Not written: no CI on the P2-2 head yet | — |
| D08 | Peer review | PASS with follow-ups (§A–§F) | `D08_Peer_Review.md` |
| D09 | Test plan | 28 criteria mapped; Pixel rows P2-2-1..9 | `D09_Test_Plan.md` |
| D10 | QA report | P2-1: checklist ready, run pending; P2-2: after P2-1 D10 PASS | `../p2-1/D10_QA_Test_Report.md` |
| D11 | CVH | Not produced: MRB runs at the Phase 2 milestone (ADR-022 #a) | — |
| D12 | Release record v0.1.0 | Draft; tag, secrets, D-1/D-2 pending | `../p2-1/D12_Release_Record_v0.1.0.md` |
| D13 | Sprint review | This document | |
| D14 | Retrospectives | 8 delivery personas | `D14_Retrospectives.md` |
| D15 | Retro synthesis | 8 root causes, 10 recommendations | `D15_Retrospective_Synthesis.md` |
| D16 | ADRs | ADR-022 accepted and amended | `docs/adr/` |
| — | Janus log | Updated at close | `janus-log.md` |

### 5. Tests (local; CI pending on PR #58)

All **local** runs in this container, on the code at `1e6f124` (later commits change docs only). Labelled local because no CI run exists for any P2-2 commit (CORE-01). No test was skipped, quarantined or weakened.

| Check | Result (local) |
| :-- | :-- |
| `corepack enable && pnpm install --frozen-lockfile && pnpm check` (Step 0, lint, typecheck, unit) | Pass; unit **800 passed in 68 files** (694 at `93450d0`, 658 at `a4fb01b`). Run from a clean worktree: in the main checkout, lint also scans other sessions' `.claude/worktrees` (D15 RC-4) |
| E2E, Playwright + axe-core, full suite, `--trace off`, port 4223 | **121 passed** (115 at `93450d0`) |
| PocketBase 0.34.2 integration (`tools/pocketbase-ci.sh`, run on port 8297) | **46 passed** |
| J-4 proof: `updates.spec.ts -g "M5-21" --repeat-each=30` | 16 failed before the fix; **30 passed** after |
| J-4 proof: `updates.spec.ts --repeat-each=20` | **180 passed** |

### 6. PowerShell commands for Nick

Checked against `tools/deploy-server.ps1`, `tools/sync-subapps.ps1` and `docs/runbook.md` at this commit. Windows PowerShell 5.1 is enough (`pwsh` not needed). **Order:** P2-1 first. Merge PR #58 (or decide not to yet; see the merge-order note in §11), deploy the mini PC (A), put the **P2-1** APK on the Pixel (B), then run P2-1 D10 with the Test checklist (C–F). The P2-2 APK goes on the Pixel only after P2-1 D10 passes (G).

**A. Mini PC, after you merge PR #58.** Windows PowerShell **as Administrator, at the console**. Take a PocketBase backup first: admin UI `http://127.0.0.1:8090/_/` → Settings → Backups. `deploy-server.ps1` installs the new migrations (`core_notifications` fields `at` and `channel`, the `uat_runs` and `uat_results` collections) and the one new hook file `owner.pb.js` (the nightly 03:29 purge of inbox rows and log exports older than 30 days, and the superuser-only `POST /api/sa/owner/purge`), and restarts the service. None of them changes the schema version, so the P2-1 APK keeps syncing. `sync-subapps.ps1` copies `published\` (Test checklist 0.1.0 and 0.1.1) to the server's inbox; the scheduled task would do it within 15 minutes anyway.

```powershell
cd C:\superapp\repo
git switch main
git pull --ff-only
git log --oneline -1                                                   # note the SHA: P2-1 D10 §A "Deployed hooks SHA"
powershell -ExecutionPolicy Bypass -File tools\deploy-server.ps1       # migrations + hooks; restarts superapp-pocketbase
powershell -ExecutionPolicy Bypass -File tools\sync-subapps.ps1        # published\ -> C:\superapp\pocketbase\subapps_inbox now
Get-Service superapp-pocketbase, superapp-ntfy, Tailscale              # all Running
Invoke-RestMethod http://127.0.0.1:8090/api/health                     # code 200
tailscale serve status                                                 # still lists :443 and :8443
```

Within a minute the admin UI shows collections `uat_runs` and `uat_results`, and `subapps` has `uat` 0.1.0 and 0.1.1 (PocketBase log `subapps.imported`). On the phone: Settings → **Check for updates** → "Test checklist updated to 0.1.1.".

**B. Install an APK** (any PC with the Pixel on USB and USB debugging on). Download the artifact from the link in §7 (GitHub gives a zip; rename it if your browser added "(1)"). For the P2-1 run use the **P2-1** artifact:

```powershell
cd $HOME\Downloads
Expand-Archive -Force .\superapp-debug-apk.zip -DestinationPath .\superapp-debug-apk
adb devices                                                            # the Pixel is listed as "device"
adb install -r .\superapp-debug-apk\app-debug.apk                      # -r updates in place; data kept (same debug key)
adb shell getprop ro.build.version.release                             # Android version, for D10 §A
adb shell dumpsys package com.google.android.webview | Select-String versionName   # WebView version, for D10 §A
```

Then Settings → Diagnostics: **Shell version** and **Bridge API 1.5** for the P2-1 build.

**C. Test files for F-1 and F-2** (same PC; sizes are MiB):

```powershell
[IO.File]::WriteAllText("$PWD\supra-24mib.txt", ('a' * 25165824))     # 24 MiB = 25,165,824 bytes
[IO.File]::WriteAllText("$PWD\supra-26mib.txt", ('a' * 27262976))     # 26 MiB = 27,262,976 bytes
(Get-Item .\supra-24mib.txt, .\supra-26mib.txt).Length                  # 25165824 and 27262976
adb push .\supra-24mib.txt /sdcard/Download/
adb push .\supra-26mib.txt /sdcard/Download/
```

**D. N-1 cold start with `adb`** (optional row; three runs):

```powershell
adb shell am force-stop dev.superapp.shell
adb shell am start -W -n dev.superapp.shell/.MainActivity              # note TotalTime
```

**E. F-4 and F-5 on the mini PC** (Administrator PowerShell **at the console**, not over Tailscale or RDP), and S3-6:

```powershell
tailscale down                                                         # F-4: VPN up on the phone, mini PC unreachable
tailscale up --unattended                                              # F-5: reconnect; wait up to 30 s
tailscale serve status                                                 # §Z: :443 and :8443 still listed
Get-Service superapp-ntfy                                              # S3-6: Running
```

**F. Put things back** (P2-1 D10 §Z):

```powershell
adb shell rm /sdcard/Download/supra-24mib.txt /sdcard/Download/supra-26mib.txt
Remove-Item .\supra-24mib.txt, .\supra-26mib.txt
```

**G. Later, only after P2-1 D10 PASS:** install the **P2-2** APK with block B (Bridge API **1.6** in Diagnostics), then the P2-2 Pixel rows. P2-2-1 sends an Android link with `adb shell am start -a android.intent.action.VIEW -d "superapp://contacts/person/<id>"`; P2-2-8 can use `adb shell input keyevent` 19–23 (D-pad), 66 (Enter) and 4 (Back) instead of a keyboard.

### 7. APK (download links)

| Build | Link | Use |
| :-- | :-- | :-- |
| **P2-1** debug APK (`556c9b7`, = `main` at `cc69c1a`) | https://github.com/aquilAAurum/SuperApp/actions/runs/47006056635/artifacts/15671973974 | **The one for the Pixel now**: P2-1 D10 |
| **P2-2** debug APK | The `superapp-debug-apk` artifact of the **latest CI run on PR #58**: https://github.com/aquilAAurum/SuperApp/pull/58/checks (job "Android debug APK (Writer Deploys)", Summary → Artifacts) | **Do not install on the Pixel until P2-1 D10 passes** (Janus mitigation, Janus log 2026-12-03) |

ADR-022 §4: links only; no APK or zip is committed or attached.

### 8. UAT: the Test checklist subapp

1. After block A, open **Test checklist** on the Pixel (Apps). Pick **P2-1 Pixel checks**. Type the build under test (e.g. "P2-1 debug APK, run 47006056635, 556c9b7").
2. Each item is one screen: before-you-start, numbered steps, expected result, fields for the numbers (N-1, N-2, N-3, N-4, F-3, F-4, F-7), a tick and label per screenshot with the file name to use (e.g. `P2-1_F-2.png`; take screenshots with power + volume down), then PASS, FAIL, BLOCKED or N/A and a note. **Next** moves on; filters show *Not done* or *Failed or blocked*. Results sync to the mini PC and survive a restart; offline they wait on the phone.
3. When done, **Report** → **Share as text** and paste it into the chat (it is cut at 4,000 characters with a pointer to the file), or **Save .md to my server** (needs the `files.write` OK once). **That report is what you attach in chat; Russ reconciles it into P2-1 D10** (§B summary, PASS/FAIL columns, numbers to the roadmap), with the screenshots it lists.
4. The **P2-2 Pixel checks** list is in the same app for the later run (after P2-1 D10 PASS and the P2-2 APK).

### 9. Open items

| ID | Item | Owner | Closes when |
| :-- | :-- | :-- | :-- |
| P2-1 D10 | Pixel run of the P2-1 checklist | Nick runs, Russ records | Report attached and reconciled |
| D12, D-1, D-2 | v0.1.0 tag, signing secrets, the two decisions | Nick, Theo | Tagged (on `cc69c1a` if PR #58 is merged first) |
| P-1 | Contacts 0.6.0 and EatWell 0.7.0 (API 1.6) not published; M5-12 republish deferred | Jules | P2-1 D10 PASS, then publish with the API 1.6 shell |
| P-2 | Hello stays 1.1.0 (declares `/echo?text` without a bump; never published) | Jules | If Hello is ever published |
| W-1 | Weather writes its default settings on first launch, so `superapp://weather` is excluded from "an inbound link never writes" (M5-10) | Nick decides | Decision, or Weather defers the write |
| R-1 / TR-9 | Export redaction residuals: digit-only phone numbers, slash formats, full-width digits, bare public hosts, `Basic` without a key, emails without a TLD (Low) | Mara accepts at the milestone review, or more cases | Phase 2 board review |
| N-1 | Repost after the 30-day purge is untested | Jules | A test is added |
| N-2 | The reach-out reminder writing no inbox row is not automated | Jules / Russ | A test, or Pixel row P2-2-5 |
| J-1 | Android Back on App manager, App detail, Inbox, Export logs goes to Today (Minor) | Jules; Anansi rules on D03 "Back" | Routed through each screen's back, with a test |
| J-5 | EatWell prefill source reads "From Supra quick add." for every shell open (Info) | Anansi | Neutral copy, with the next EatWell publish |
| J-6 | Export upload error toast loses its full stop when the reason has none (Info) | Jules | Copy fix |
| J-7 | A link arriving while Supra starts is not timeable in E2E (Info) | Russ | Pixel row P2-2-8 |
| TR-7 | Same as J-7, from the threat review (Info) | Russ | Pixel row P2-2-8 |
| TR-8 | Bidi and line-separator characters pass the link parser (Low) | Mara | Refuse or strip, with tests |
| TR-10 | Export phone heuristic redacts two four-digit groups by design (Info) | — | No change |
| TR-11 | Link loop guard keyed per pair; Android links to the same app with different URLs within 2 s are dropped (Info) | Mara | Accept, or key Android links by URL |
| TR-12 | `openedBy: 'shell'` for notification, inbox and Today opens (Info; copy only, J-5) | Anansi | With J-5 |
| TR-13 | Integration coverage confirmed locally (46 now), not yet in CI (Info) | Kumi Wai | CI green on PR #58 |
| **SL-2** (new) | Export over-redacts source locations (`App.svelte:12`) and four-part versions as `[host]` (Minor) | Jules, Mara decides | Pattern narrowed with guard cases |
| **SL-3** (new) | Export secret-name pattern is quadratic on long `_`/`-` joined runs (57 ms at 8 KB locally) (Low) | Jules | Bounded pattern or length cap, with a timing test |
| **U-4..U-6** (new) | Test checklist: Previous/Next natively disabled at the ends; arrow keys save each radio; theme read once (Info) | Anansi | Decide or accept |
| **2nd look** (new) | Session 3's own fixes `d13cea4`, `7e8944c`, `bebc241` need a second look (ADR-002) | Nick or another session | Reviewed on PR #58 |
| **CI** (new) | No CI run on any P2-2 commit yet | Kumi Wai | Required checks green on PR #58 |
| **DI-1** (new) | Profile §5 data inventory does not yet list the inbox rows (`core_notifications`, 30-day purge), log exports (`diagnostics`, 30-day purge) or the Test checklist's `uat_runs` / `uat_results` (owner-only test notes and numbers) | Priya (§D deferred to the Phase 2 board review, ADR-022 #a) | Rows added at the milestone review |
| **Coach drafts** (new) | D15 recommendations 1–10 (draft PR at kickoff, checkpoints, `E2E_PORT`/`PB_PORT`/ESLint ignore, deviation expiry) | Coach drafts, Nick decides | Accepted or declined |

Closed this sprint: **K-1** (keyboard tests), **J-2**, **J-3**, **TR-1..TR-6**, **J-4** (`d13cea4`), **SL-1** (`7e8944c`), **U-1..U-3** (`bebc241`).

### 10. Coach Bill's notes on the flow

Summary of [D15](D15_Retrospective_Synthesis.md) (root causes with evidence, and D14 per persona). The top recommendations:

1. Open the sprint PR as a draft at kickoff, one PR per sprint, and check its state before every PR step; never push new sprint work to the head branch of a merged PR.
2. Checkpoint every build session: commit at each green step and write one resume line in the Janus log; size slices to finish in one session.
3. Make parallel worktrees collision-free by configuration: `E2E_PORT`, `PB_PORT`, `.claude/**` ignored by ESLint, a port base per worktree.
4. Give every gate deviation an owner, an expiry and a re-check date, and give late scope a mini-DoR before code.
5. Run the reviews as one combined pass per sprint, in one fresh session that does not write code; Jules fixes what it finds.
6. Keep the board per milestone and drop per-sprint persona documents that only restate evidence.
7. Nick spot-checks one fixed finding per sprint and answers YES or NO; Janus records it.
8. Fix the class, not the instance (name the search in the commit), and run new E2E specs with `--repeat-each=10` before hand-off.
9. Only the integrating session edits shared docs (README, roadmap, Janus log).
10. Keep this hand-off package (§6–§8) as a living section updated with each merge.

### 11. Merge-order note

- Merging PR #58 to `main` brings the Test checklist subapp to the phones: the mini PC's 15-minute task pulls `main` and imports `published/uat`, and phones install it on their next check. Contacts and EatWell stay unpublished (P-1).
- Deploying the server after that merge (§6 A) also deploys the P2-2 migrations and hooks. They are additive (no schema version change), and the `uat_*` collections need them.
- `main`'s tip then carries the P2-2 shell (API 1.6). The v0.1.0 tag (D12, D-1) should go on `cc69c1a`, the PR #57 merge that matches the P2-1 APK, not on the tip.
- **Do not install the P2-2 APK on the Pixel until P2-1 D10 passes.**

### 12. Learning & preference signal
| Field | Value |
| :-- | :-- |
| Human_Preference_Rating | Pending Nick (and one spot-checked finding, D15 recommendation 7) |
| Eval cases | None new; candidates: PR state assumed from conversation (D15 RC-1), J-2 fixed by instance (RC-8) |

From: Arthur
