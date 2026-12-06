[QA Lead / Test Strategist] - [Russ]
[[CONTEXT: core/personas/russ.md, core/personas/jules.md, project-profile.md]]
To: Janus (and Nick)

## UAT reconciliation: Sprint P2-1 Pixel run 1 (2026-12-06)

> Prepared by Claude acting as **Russ** (reconciliation, classification, exit status), with **Jules** investigating root causes in the code (Jules's findings are marked "Jules"). One agent played both personas; there was no independent review. **Nothing was run on a device or in CI for this document.** Every root cause below comes from reading the code: the P2-1 APK source at `cc69c1a` (PR #57 merge, bridge API 1.5, shell 0.1.0) and the pinned native plugins in `pnpm-lock.yaml`. Each one is labelled *confirmed in code* or *likely*. No code was changed (Nick's instruction): the defects are listed so they can be scheduled. Board review is deferred to the Phase 2 milestone review ([ADR-022](../../../adr/ADR-022_Sprint_Review_Workflow.md) #a).

### A. The run

| Field | Value |
| :-- | :-- |
| Report | Nick, 2026-12-06, from the **Test checklist** subapp (`uat` 0.1.2), checklist **P2-1 Pixel checks** |
| Build | Shell 0.1.0, bridge API 1.5 (P2-1 APK; source `cc69c1a`) |
| Device | Pixel 10 Pro XL, Android 17, WebView 158 |
| Totals | 25 of 51 done: **PASS 18, FAIL 3, BLOCKED 3, N/A 1**; 26 not done. Screenshots: 0 of 66 ticked |
| PASS (owner-attested, no screenshots) | 0.1–0.8, N-1, S1-1..S1-5, S3-3, Z-1, Z-2, UAT-1 |
| N/A | Z-3 |
| Not done | N-2..N-4, S1-6, S1-7, S2-1, S2-2, S3-1, S3-4..S3-6, S4-1, S4-2, F-1..F-7, UAT-2..UAT-7 |
| Nick's feedback | "I couldn't upload screenshots." "Many of the tasks I can't complete manually." "Tasks are not written in plain English." "We need testing semi-automated, with text scripts, and for it to run with human validation as opposed to fully human run." The conversion plan is [Test_Automation_Plan.md](../Test_Automation_Plan.md) |

The 18 PASS rows are recorded as Nick's attestation. They have no screenshots, so D10's Evidence column for them reads "owner-attested, run 1" (CORE-01). The N-1 values were not in the summary the agent received; they come from Nick's report file.

### B. Reconciliation of FAIL and BLOCKED items

**Type** is one of: *product defect* (the app is wrong), *test-design defect* (the check is wrong or can't be run as written), *environment* (phone, mini PC or network). **Severity** uses D10's rule: Critical blocks the release, High blocks the sprint DoD, Medium and Low are filed as follow-ups.

| Item | Nick saw | Root cause and evidence | Type | Sev | Proposed fix · owner |
| :-- | :-- | :-- | :-- | :-- | :-- |
| **S2-3** Phone contacts read | FAIL: "Does not show any contacts, may be Google account contacts vs internal to phone." | **Confirmed in code (Jules): the contacts permission can never be granted, so every read fails. The Google-versus-local guess is not the cause.** The plugin `@capacitor-community/contacts@8.0.0` puts **READ_CONTACTS and WRITE_CONTACTS under one alias**, `contacts` (`android/src/main/java/getcapacitor/community/contacts/ContactsPlugin.java:27`). Supra declares only `READ_CONTACTS` (`apps/shell/android/app/src/main/AndroidManifest.xml:91` at `cc69c1a`; Step 0 allow-list `tools/validate.mjs:48`; T-47 read-only). Capacitor reports an alias as granted only when every permission in it is granted (`@capacitor/android@8.6.2` `Bridge.java:1238-1259`), so `contacts` is never `granted`. The broker therefore calls `requestPermissions()` (`apps/shell/src/native/CapabilityBroker.ts:329-330` at `cc69c1a`). Android shows the READ prompt and refuses the undeclared WRITE, and then Capacitor **rejects the call**: "Missing the following permissions in AndroidManifest.xml: WRITE_CONTACTS" (`Bridge.java:1200-1208`). The plugin's own `getContacts` would also refuse with "Permission is required to access contacts." (`ContactsPlugin.java:48-55`). That error is not a `DevicePermissionError`, so the handler rethrows it (`apps/shell/src/bridge/device-handlers.ts:111-114` at `cc69c1a`), and the router turns it into `INTERNAL` "The shell could not complete this call." (`apps/shell/src/bridge/router.ts:154-157`). Contacts shows "Couldn't read your phone contacts (INTERNAL)…" (`subapps/contacts/src/main.ts:1143` at `cc69c1a`). **Accounts:** the query reads `ContactsContract.Data.CONTENT_URI` with no selection and no account filter (`Contacts.java:146`), so Google-synced and phone-only contacts are both included once the permission works. The projection (name, phones, emails) is correct. A side note: the plugin reads every Data row of the whole address book on each call and the shell filters in JS (`apps/shell/src/device/sensors.ts:72`); that is fine at Nick's size and is not the bug. Why nothing caught it: the unit tests stub the broker, and no test runs the native plugin | Product defect | **High** | **UR-1.** Replace the community plugin call with a small in-repo, read-only `ContactsReader` plugin (Kotlin, a single READ_CONTACTS alias), following the `DeviceCalendarPlugin` precedent, behind `CapabilityBroker.contacts()`. Declaring WRITE_CONTACTS is rejected (SA-C8, T-47). Add a Step 0 check that every `@Permission` string of a plugin the broker uses is declared in the manifest, and an emulator test that reads seeded contacts (plan §8). Needs a new APK. **Jules** builds; **Mara** reviews against T-47 |
| **S2-4** Contacts access leaves only counts in logs | BLOCKED, no note | **Confirmed in code:** it depends on S2-3. The `contacts.read` log line with counts is written only after a successful read (`device-handlers.ts:117-119` at `cc69c1a`), so after the S2-3 failure there was nothing to inspect. The row's precondition ("S2-3 done") did not say "S2-3 *passed*". The failure line that *was* written (`bridge.handler_failed`) carries only the plugin's message, with no names or numbers | Test-design defect (blocked by UR-1) | High | **UR-2.** Re-run after UR-1. **Russ** rewrites the precondition as "Only after S2-3 passed". In the new runner it is automated: search the Diagnostics log and Supra's logcat for the test contact's name and number, and expect no hits (plan §6) |
| **S3-2** Private on the lock screen | FAIL: "Still shows all details on locked screen." | **Confirmed in code: the app behaves as Nick decided on 2026-11-29. The check did not carry that decision.** Channels are created with `visibility: 0` (`VISIBILITY_PRIVATE`; `CapabilityBroker.ts:352` at `cc69c1a`), which the plugin applies as the channel's `lockscreenVisibility` (`@capacitor/local-notifications@8.3.1` `NotificationChannelManager.kt:70`). Each notification is `VISIBILITY_PRIVATE` (`LocalNotificationManager.kt:198`) and has **no public version**: the plugin has no `setPublicVersion`. Android hides a private notification's text only when the phone's lock-screen setting is "hide sensitive content", so with "show all content" the full text shows. This exact result was recorded in [ADR-015](../../../adr/ADR-015_Notification_Policy.md) #5 (D10 2026-11-29): "**Nick decided to leave it as is**: the phone's own lock-screen setting governs." The row's expected text puts a condition on that setting, but the run did not record which setting the phone had | Test-design defect (product as decided) | Medium | **UR-3.** **Russ** rewrites the row: first read the setting (`adb shell settings get secure lock_screen_allow_private_notifications`), then check both settings: "hide sensitive" means the text is hidden; "show all" means the text shows, which is expected per ADR-015 #5. Decision **R-D1** for Nick if he now wants the text hidden whatever the setting (§F) |
| **S4-3** Share in: image, several images, PDF | BLOCKED: "None of my subapps accept this." | **Confirmed in code: Supra received the share correctly. No subapp can be a target, by design.** The manifest's SEND and SEND_MULTIPLE filters (`AndroidManifest.xml:35-45` at `cc69c1a`) put Supra in Android's share sheet, and the Share-to sheet shows the item count (`apps/shell/src/ui/ShareTarget.svelte:9`). No installed subapp declares `intents: [{ action: "share.receive" }]` (`subapps/{hello,contacts,eatwell,weather}/app.json` at `cc69c1a`: `"intents": []`), and deprecated test apps are left out of the targets anyway (`apps/shell/src/shell.ts:752-754` at `cc69c1a`, `isLauncherApp`). So "None of your apps accepts this yet." (`ShareTarget.svelte:34`) is the correct result. D10 had this as open question **Q-3**, still unanswered when the run started, and the expected text ("Sheet says '1 file'") never said that the "none" line is expected | Test-design defect | Low | **UR-4.** **Russ** rewrites the expected result: "Supra is listed; the sheet says 1 file / 2 files / 1 file and 'None of your apps accepts this yet.'" On re-run with the sheet captured this is likely a PASS. Delivery into an app stays covered by the e2e suite. Whether a real subapp should accept shares (e.g. Contacts vCard, EatWell photo) is a backlog item for **Qz**, not a P2-1 defect |
| **S4-4** Pick, upload, read back | BLOCKED: "Hello unavailable." | **Cause not established from code.** Hello is **installed and not removed** on the P2-1 APK: it is a built-in (`apps/shell/package.json` `build:builtins` at `cc69c1a` includes `@superapp/subapp-hello`), hidden from the launcher as deprecated (ADR-012 #6, `apps/shell/src/host/deprecated.ts:5`), and opened from Settings → Diagnostics → Bridge test apps (`apps/shell/src/ui/Diagnostics.svelte:79-83`). Its button is greyed only when the app is `disabled`, which in P2-1 means safe mode. Nick used Hello successfully in S1-2..S1-5 in the same run. **Likely** Hello printed "File rejected: UNAVAILABLE". The shell turns *any* server-side error during upload or read-back into `UNAVAILABLE` "Your server could not be reached: …" (`apps/shell/src/files/handlers.ts:45-48`), and Hello prints only the code, never the message (`subapps/hello/src/main.ts:155`), so the real cause is only in Diagnostics → Error log. Candidates: the upload route refused the file (`server/pb_hooks/files.pb.js:19-22`), the read-back fetch of the signed URL failed (`ServerClient.ts` `downloadFile`), or the hooks deployed on the mini PC are older than `1991733` (S4 files route) | Unconfirmed (environment or product); test-tooling defect in Hello | High (until diagnosed) | **UR-5.** (1) Re-run S4-4 with the runner capturing the Diagnostics error-log line and Supra's logcat (plan T0/T1); **Russ**. (2) Hello prints the code **and** the message for every failure (test fixture only, no APK needed if published; **Jules**). (3) Precondition: confirm the deployed hooks SHA on the mini PC (D10 §A field "Deployed hooks SHA ☐", never filled); **Theo** |
| **S4-5** Short-lived share link | FAIL: "Shell could not complete." | **Likely (Jules), consistent with the exact message.** "The shell could not complete this call." is the router's `INTERNAL` text, used only for unexpected handler errors (`router.ts:154-157`). Contacts export runs `files.upload` → `files.getUrl` → `nav.share` (`subapps/contacts/src/main.ts:1224-1226` at `cc69c1a`). The first two wrap every failure as `UNAVAILABLE` (`handlers.ts:45-48, 88-90`), so the `INTERNAL` came from **`nav.share`**. `nav.share` has no error handling (`handlers.ts:93-99`), and the broker calls `Share.share` directly (`CapabilityBroker.ts:415` at `cc69c1a`). `@capacitor/share@8.0.3` **rejects with "Share canceled"** when the chooser returns `RESULT_CANCELED` and Supra was not stopped (`android/src/main/java/com/capacitorjs/plugins/share/SharePlugin.java:78-79, 216-218`). That is what happens when the owner taps the sheet's own **Copy** action (the step tells him to) or backs out: no other app comes to the front. So the file was saved and the link probably copied, but Supra reported a failure. **S4-1 will fail the same way**: its step says "pick Copy (or … back out)". Second issue (test design): the expiry check "fails after 3 minutes" relies on the PocketBase file-token lifetime, which is not set in `server/pb_migrations` (server default) while the shell assumes 110 s (`ServerClient.ts:249` at `cc69c1a`). A check at exactly 3 minutes may be borderline | Product defect (+ test-design) | **High** (it also fails S4-1, High) | **UR-6.** Treat a cancelled or Copy share as a normal result: the broker catches the plugin's cancel and returns `{ shared: false }`, and Contacts says "Saved to your Supra files; the share was cancelled" (**Jules**; new APK for the broker part). Unit test with a rejecting share port. **Russ**: read the server's file-token lifetime (admin UI → users → Options), then check expiry at lifetime + 60 s, by fetching from the mini PC in the runner |

### C. Findings from Nick's feedback (process items)

| # | Finding | Root cause and evidence | Type | Sev | Proposed fix · owner |
| :-- | :-- | :-- | :-- | :-- | :-- |
| **UR-7** | "I couldn't upload screenshots." | **By design, and the design was wrong for the job.** SA-2026-013 §2 put attaching screenshots out of scope ("Out of scope: taking screenshots …, attaching screenshots to the report"). The subapp has no scope to read images (`subapps/uat/app.json`: `data.own`, `nav.open`, `files.write`, `device.info`). It only offers a "Taken" tick and asks Nick to rename each phone screenshot by hand (`subapps/uat/src/main.ts:178`). That means 66 phone screenshots to rename and attach to chat, and each one is taken on the device under test | Test-design defect | Medium | Screenshots come from the runner on the mini PC (`adb exec-out screencap`), named and zipped automatically; nothing goes through the subapp. Plan §6. **Kumi Wai**, **Theo** |
| **UR-8** | "Many of the tasks I can't complete manually." "Tasks are not written in plain English." | Rows carry IDs, standards and API names in the step text ("§2.2 S2, T-47", "`device.contacts.list`", "`SCOPE_DENIED`"). Several need two screens and a stopwatch at once (N-4, F-3, F-4). Some can't be done as written (S4-3, see Q-3). Some steps need a tool on the phone (`chrome://inspect` in N-3's fallback, which cannot work: §D) | Test-design defect | Medium | Plain-English wording rules and machine-run steps. Plan §5 and §7. **Anansi** (wording), **Russ** (design) |
| **UR-9** | (Found while writing the plan) WebView debugging is off in every build | `apps/shell/capacitor.config.ts:9` sets `webContentsDebuggingEnabled: false` for all builds, and Step 0 enforces it (`tools/validate.mjs:37`). Capacitor would otherwise enable it in debug builds only (`CapConfig.java:286`). So N-3's `chrome://inspect` fallback and any DevTools-driven test fail on the debug APK | Test-design defect / security decision | Low (for D10) | Plan decision **D-3**: enable it in **debug builds only**, and have Step 0 assert that release stays off. **Mara** decides the control, **Jules** builds it |

### D. The 26 items not done: what each needs and whether it can be automated

"A" = automated; "A+H" = automated plus a human confirmation or physical step; "H" = human only. The runner and its tools are described in the plan.

| Item | What it needs before it can run | Can it be automated? |
| :-- | :-- | :-- |
| N-2 Snapshot first paint | Nothing new: same runs as N-1 | A: read Diagnostics "Last start" from the WebView |
| N-3 Local write frame | Three test tasks on Today (setup 0.5) | A: quick-add three tasks, tap Done, read "Last write" |
| N-4 R1 time-to-exit | An exception on Today; a person doing the walkthrough | H: it measures a person's speed. The runner times it (screen on/off events and a recording) |
| S1-6 Grants mirrored | Mini PC admin access | A: the runner queries `grants` with a superuser credential Nick types at run start (never stored) |
| S1-7 Device capabilities | Hello open | A |
| S2-1 Location fix, coarse | Location permission removed first | A: `pm revoke` on Supra's package; UI Automator taps *While using the app* |
| S2-2 Location refused | Same | A |
| S3-1 Notification arrives | Notification permission reset | A: `pm revoke … POST_NOTIFICATIONS`; `dumpsys notification` confirms the post |
| S3-4 ntfy push arrives | One-time ntfy subscription on the phone (human) | A+H: after the one-time setup, the runner taps *Send a test push* and finds the ntfy notification |
| S3-5 Push with Supra closed | As S3-4 | A: the runner force-stops Supra right after asking for a push |
| S3-6 Server healthy, no text in logs | Mini PC PowerShell | A: `Get-Service`, `tailscale serve status`, PocketBase log search |
| S4-1 Share out | **UR-6 fixed** (otherwise a predicted FAIL) | A: UI Automator sees the chooser and backs out |
| S4-2 Share in: text | UR-4 wording | A: `am start -a android.intent.action.SEND` to Supra |
| F-1 Upload 24 MiB | Test files pushed (setup 0.4) | A: the runner drives the system picker with UI Automator (Nick taps the file if the picker layout changes) |
| F-2 26 MiB refused | Same | A |
| F-3 Offline, no VPN | Nick turns the Tailscale VPN off on the phone | A+H: the runner must not drive another app, so Nick flips Tailscale when prompted and the runner measures |
| F-4 Offline, mini PC unreachable | Phone on **USB** (wireless ADB over the tailnet would drop) | A+H: Nick confirms he is at the console, then the runner runs `tailscale down` and measures |
| F-5 Offline writes sync | Follows F-4 | A |
| F-6 Black status bar | Theme changes | A+H: the runner sets each theme and samples the status-bar pixels; Nick glances at three screenshots |
| F-7 Handshake | — | A |
| UAT-2..UAT-7 | The rows above | H: Nick's acceptance decisions. The runner fills in the evidence; UAT-7 reads CI status with `gh` |

So **15 of the 26 are fully automated, 4 are automated with a human step, and 7 stay human**: N-4, and the six acceptance decisions UAT-2..UAT-7, which Nick answers on one screen. The full classification of every P2-1 and P2-2 row is in plan §7.

### E. P2-1 exit status (Russ)

**D10 status: FAIL as of run 1.** It cannot be PASS while a High row fails or is unrun. Against the Sprint P2-1 Definition of Done ([Plan](../Sprint_P2-1_Plan.md) §5):

| DoD item | Status | Evidence / what is missing |
| :-- | :-- | :-- |
| v0.1.0 tagged from `main` with D12, SBOM and provenance | **Accepted by Nick (UAT-1 PASS)** | The tag is not visible from this clone (no tags fetched); D12 in the repo is still a draft with ☐ fields. Theo fills the tag SHA and the release run link (CORE-01) |
| M4 D10 PASS on the Pixel (or failures filed with owners) | **Not met** | S2-3 FAIL (High, UR-1); S2-4 and S4-4 BLOCKED (High); 13 High or Critical rows not run (N-4, S2-1, S3-1, S3-4, S3-6, S4-1, S4-2, F-1..F-5, F-7). The failures are now filed with owners (§B), but "or failures filed" does not cover rows that were never run |
| R1 walkthrough < 15 s; cold start, first paint, write frame recorded | **Partly**: N-1 run; N-2, N-3, N-4 not | N-1 values from Nick's report file still have to go into the roadmap |
| `files.upload` 24 MB accepted, 26 MB refused clearly | **Not checked on device** (F-1, F-2) | Built in `58f849b`; unit and e2e green in CI 47006056635 |
| Offline state < 1 s with the mini PC unreachable | **Not checked on device** (F-3, F-4) | Built in `7b6a4cc` |
| SA-2026-005 PRD meets Definition of Ready | **Met** (approved 2026-12-03); UAT-6 not yet ticked by Nick | Janus log P2-2 |
| Quality: required checks green on `main`; D08 and D10 PASS | **Not met** | D10 FAIL; no P2-1 D08 for the S1 fixes in `docs/sprints/phase-2/p2-1/` (the README lists it as "still to come") |
| Hardening: D11 CVH PASS for v0.1.0 | **Not started** | No D11 in the repo |
| Release: D12 complete, signed artifacts, SBOM, tested rollback | **Not met** | D12 draft; "rollback last tested on ☐" |
| D14 from every delivery persona | **Not started** for P2-1 | — |

**What passed on the device:** setup 0.1–0.8; N-1 cold start (values recorded); launching Netflix from the launcher; the consent sheet with Allow, Allow once, revoke and a refused undeclared scope logged (S1-1..S1-5); quiet hours holding a notification (S3-3); put-back (Z-1, Z-2).

**What blocks D10 PASS, in order:**
1. **UR-1** (contacts permission alias) and **UR-6** (share cancel reported as INTERNAL). Both need a new APK, so a Track S slice "P2-1 S3 fixes" comes before run 2.
2. **UR-5**: S4-4 diagnosed (it may be environment only).
3. The 13 High or Critical rows that were not run. Run 2 should use the runner from plan T0/T1, so these come back with evidence instead of attestations.
4. Wording fixes UR-3 and UR-4 (no APK needed), so S3-2 and S4-3 can pass or fail cleanly. As Medium/Low rows they do not block PASS.

### F. Decisions for Nick (from this reconciliation)

| # | Question | Options | Russ recommendation | Cost of a yes |
| :-- | :-- | :-- | :-- | :-- |
| R-D1 | Lock-screen privacy (S3-2): keep ADR-015 #5 as decided? | (a) Keep it: the phone's setting governs; only the test is fixed. (b) Hide the text whatever the setting: add a public version ("‹App›: new update") through an in-repo notification poster, since the plugin has none. (c) Use `VISIBILITY_SECRET` on the channels: nothing shows on the lock screen. (d) Defer to ADR-021 (widgets and lock screen, P2-5) | **(a)**, revisit with ADR-021 | (a) a wording change only. (b) about a 1–2 day plugin plus a new APK and threat-row update (Mara). (c) a one-line change, but you lose glanceable alerts such as Weather warnings |
| R-D2 | Fix UR-1 and UR-6 now as a Track S "P2-1 S3" slice, then run D10 again? | (a) Yes, before run 2. (b) Run the remaining 26 items manually first, fix later. (c) Defer contacts import (S2) to a later sprint and accept S2-3 as a known failure | **(a)** | About 1–2 agent days and one new APK. (b) repeats the manual run that stalled. (c) leaves the Contacts "Import from your phone" screen broken on the phone |
| R-D3 | Run 2 with the runner (plan T0/T1) or manually? | (a) Runner: T0 spike first, then run 2. (b) Manually, with the reworded rows | **(a)**: see the plan, decision D-1 | (a) adds T0 (2–3 agent days) before run 2 |

### G. Coach Bill's notes on the flow

To: Nick, all delivery personas / From: Executive Coach

1. **The checklist was written for the reviewer, not the runner.** Russ wrote rows that trace to standards; Nick needed rows he can follow while holding a phone. The person who runs a test reads its wording before it ships. Anansi checks every step's wording, not only the UI.
2. **A known-unrunnable row went out anyway.** Q-3 (share-in) was open in D10 §E at hand-off, and the row failed exactly as Q-3 predicted. Rule: no open question in a checklist at hand-off. Close it or take the row out.
3. **A decision did not reach its test.** ADR-015 #5 recorded Nick's 2026-11-29 choice; S3-2 still expected the opposite. When an ADR records a device result, Russ updates the checks that test it in the same commit.
4. **The mocks hid a native bug.** Every contacts test stubs the broker. The only test that touched the real plugin was Nick, a sprint later. Evidence over attestation applies to the tests themselves: anything that crosses the native boundary gets at least one emulator or device test before a person is asked to run it.
5. **Vague errors cost a round trip each.** "The shell could not complete this call" and Hello printing only a code turned two diagnosable failures into guesses. Every failure the runner records carries the log line that explains it.
6. **One 51-row manual pass is too big to fail well.** When it stalled half-way, nothing closed. Smaller suites that the machine runs, and a human only confirms, close part by part.
7. **Eval case:** this run's rejection of the checklist format ("not plain English", "can't complete manually") is logged as an eval case for Russ's D10 prompt (Janus).

From: Russ
