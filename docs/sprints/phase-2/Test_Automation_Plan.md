# Supra: semi-automated Pixel testing (conversion plan)

> **Status: Proposal**, awaiting Nick's decisions (§13). Drafted by Claude acting as **Qz**. Contributions, all by the same agent with no independent review: **Russ** (test design, script format, classification), **Kumi Wai** (CI emulator lane), **Theo** (mini PC tooling and the PowerShell entry point), **Anansi** (plain-English wording and the console prompts), **Mara** (security, §11). Written 2026-12-06 from Nick's P2-1 UAT report and feedback, reconciled in [UAT_Reconciliation_2026-12-06.md](p2-1/UAT_Reconciliation_2026-12-06.md). Nothing here has been built or run (CORE-01). It does not change the approved [Phase 2 Plan](Phase_2_Plan.md); §12 proposes where it fits.

## 1. Goal

**Scripts drive the phone and capture the evidence. A person only validates (looks and confirms) and does the few steps that are physical.**

Nick, 2026-12-06: "We need testing semi-automated, with text scripts, and for it to run with human validation as opposed to fully human run."

| Measure | Today (P2-1 run 1) | Target (after T1) |
| :-- | :-- | :-- |
| Nick's actions per P2-1 run | 51 rows read, done and recorded by hand; 66 screenshots to take, rename and attach | **One command and about 13 yes/no answers** (5 confirmations, N-4, and one acceptance screen of 7) and 2 physical steps (§7) |
| Evidence | Owner notes; 0 of 66 screenshots | A screenshot, a logcat excerpt and timings for every automated step, in one zip |
| Rows that can't be completed | 3 blocked, 26 not done | Every row runs, or stops with the log line that says why |
| Plain-English steps | No (IDs, API names in the steps) | Every human-facing line follows the §9 wording rules |

## 2. Target workflow

1. **Connect.** Nick plugs the Pixel into the mini PC by USB (default), or uses wireless debugging on the home Wi-Fi (§11). He opens PowerShell and runs **one command**:
   ```powershell
   cd C:\SuperApp; .\tools\uat\uat.ps1 -Suite p2-1 -Apk "$HOME\Downloads\app-debug.apk"
   ```
2. **Run.** The runner checks prerequisites (adb, the phone, Supra's package), installs the APK (`adb install -r`, data kept), and sets preconditions: test files, test tasks, permissions reset on Supra's package only. It then drives Supra and its subapps, and captures screenshots, logcat excerpts and timings at every step.
3. **Pause only for a person.** When a step needs eyes or hands, the console shows one plain-English question and waits for Y or N:
   ```text
   [12 of 51] Notifications stay private on the lock screen
   The phone is locked and showing a message from Hello.
   Look at the phone. Is the message "Tap to open Hello" hidden?
   Y = yes   N = no   S = skip   P = show the picture
   ```
4. **One bundle.** At the end the runner restores what it changed and writes `C:\SupraUAT\runs\<date>_<suite>_<build>\`. It holds `report.md` (the result, the failures first, a table of every row), `results.json`, `screenshots\`, `logcat\`, `recordings\`, and a zip of all of it. Nick attaches the zip (or just `report.md`) to the chat. Nothing goes through a subapp, and nothing is uploaded anywhere.

## 3. Tooling options

Supra is Capacitor: the shell runs in an Android WebView, and each subapp runs inside it in a **sandboxed `srcdoc` iframe** (opaque origin, no `allow-same-origin`, ADR-003). Some steps happen *outside* the WebView: Android permission prompts, the share sheet, the notification shade, the lock screen, the file picker, other apps. No single tool covers both sides well, so the question is which pairing to use.

| Option | What it is | Cost to adopt | Fit with Windows on the mini PC | Fit with sandboxed iframe subapps | Verdict |
| :-- | :-- | :-- | :-- | :-- | :-- |
| **A. adb + UI Automator**, driven from PowerShell or Node | `adb shell uiautomator dump`, `input tap/text/keyevent`, `screencap`, `dumpsys` | Free; about 0.5 day; brittle selectors (on-screen text and coordinates), so high upkeep | Excellent: only `platform-tools` | **Weak**: it sees the WebView through the accessibility tree only, with no DOM, no `data-testid`, no JavaScript, so it can't read values that are not on screen | **Needed anyway** for system UI and evidence. Not enough on its own |
| **B. Appium** (UiAutomator2 driver + Chromedriver for the WebView context) | Industry standard; a WebDriver server | Free; 2–3 days. Chromedriver must match the WebView version (158 today, updated monthly), so it drifts | OK: it needs a Java and Node server running | Good: it switches into the WEBVIEW context, then into each frame | Too heavy for one phone and one owner; version drift on every WebView update |
| **C. Maestro** (YAML flows) | Text flows: `tapOn`, `assertVisible`, `runScript` | Free CLI; about 1 day; needs Java 17 | Supported on Windows | Medium: it uses the accessibility tree, sees text inside iframes but no DOM or values; no interactive yes/no step (needs a wrapper); limited branching | **Fallback.** Its readable flows match the "text scripts" ask, and it needs no app change |
| **D. Playwright over the WebView DevTools socket** | `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>`, then `chromium.connectOverCDP()` | Free; 1–2 days. The repo already uses Playwright 1.63 and its `data-testid`s (`apps/shell/tests/e2e`; Diagnostics has `diag-boot`, `diag-write`, `diag-server`, `diag-handshake-<app>`, `error-log`, `tile-hello`) | Good: Node LTS is already on the mini PC (runbook §1, `install-windows.ps1`) | **Best**: full DOM in the shell and in every frame (`frameLocator`), JavaScript in each frame, values read exactly. Android WebView keeps iframes in one renderer, so opaque-origin frames are reachable; **T0 proves this on the Pixel** | **Primary**, paired with A for system UI. **Needs WebView debugging in debug builds**: today it is off in every build (`capacitor.config.ts:9`, enforced by `tools/validate.mjs:37`). Decision D-3 |
| **E. Espresso instrumented tests** in CI on an emulator | Kotlin tests in the Android project; Espresso-Web for the WebView | Free; 3–5 days. A second test language; Espresso-Web handles iframes awkwardly | Runs via Gradle; needs the Android SDK on the mini PC (`-WithAndroid`) | Poor to medium | **Not for the Pixel runs**: no human prompt, no evidence bundle. Keep in mind only for native plugin unit tests (e.g. the UR-1 contacts reader) |

**Recommendation.**
- **Primary: D + A in one Node runner**, started by a PowerShell script on the mini PC. Playwright over the DevTools socket drives Supra and its subapps by `data-testid`, reads Diagnostics values and checks text in the shell and in every iframe. adb with UI Automator handles everything outside the WebView (permission prompts, share sheet, notifications, lock screen, picker) and captures the evidence. The same runner runs on the CI emulator (§8).
- **Fallback: C (Maestro)** if Nick declines D-3, or if T0 shows the DevTools socket can't reach the sandboxed frames on WebView 158. Maestro needs no app change. The script format (§5) is kept close enough to Maestro's that the conversion is mechanical.

## 4. Runner, in one paragraph (Theo, Kumi Wai)

`tools/uat/uat.ps1` is Nick's only command. It checks for `adb` (Android platform-tools) and Node, finds the phone, refuses any package other than `dev.superapp.shell`, then starts `tools/uat/runner` (Node, TypeScript, Playwright as a dev dependency already in the lockfile). The runner reads the suite's scripts (`tools/uat/suites/p2-1/*.yaml`), runs each step, writes evidence as it goes, and prompts in the console. Server-side checks (the `grants` and `core_files` rows, PocketBase logs) use the PocketBase API on `127.0.0.1:8090` with a superuser credential Nick types at the start of the run; it is held in memory only (D-7). Mini PC steps (`tailscale down/up`, `Get-Service`) come from a fixed allow-list. Everything lives in the repo, so CI lints and unit-tests the runner like any other tool.

## 5. Test script format (Russ, Anansi)

**One YAML file per check**, readable by Nick and by the runner. Every human-facing line is a `say:` (what happens, shown in the console and the report) or an `ask:` (a yes/no question). Every machine action is a `do:`. IDs, selectors and commands appear only in `do:` and metadata, never in `say:` or `ask:`. `kind` is `automated`, `confirm` (automated plus a human look) or `physical` (a person does something). The runner prints the plain-English steps as a checklist in `report.md`, so one file is both the script and its documentation.

**Example 1: fully automated, converted from D10 N-1 (cold start).**
```yaml
id: N-1
title: Supra opens quickly from a cold start
why: The spec wants Supra ready in under 400 ms.
kind: automated
severity: medium
repeat: 3
steps:
  - say: Open Supra once and wait for Today.
    do: { launch: cold, wait: { testid: today } }
  - say: Close Supra completely and wait ten seconds.
    do: [ { app: force-stop }, { wait: 10s } ]
  - say: Open Supra again and time how long Android takes to start it.
    do: { launch: cold, record: { am-start-total-ms: totalTime } }
  - say: Read when Today was ready from Diagnostics.
    do: { open: diagnostics, read: { testid: diag-boot, number-after: "ready at", as: readyAt } }
expect:
  say: Both start times are recorded for every run.
  check: { recorded: [readyAt, totalTime] }
  target: { readyAt: "< 400" }        # over target is a Medium finding, not a FAIL
evidence: [ { screenshot: diagnostics }, logcat, timings ]
```

**Example 2: automated plus a human confirmation, converted from D10 S3-2 (lock screen).**
```yaml
id: S3-2
title: Notifications stay private on the lock screen
why: Messages may hold health or contact details (ADR-015 #5).
kind: confirm
severity: medium
needs: [ S3-1 ]                        # Hello's notification is in the shade
steps:
  - say: Check the phone's lock-screen setting.
    do: { device: { read-setting: secure/lock_screen_allow_private_notifications, as: showAll } }
  - say: Check Supra marked the message as private.
    do: { notification: { from: supra, title: "Hello: Hello there", expect: { visibility: private } } }
  - say: Lock the phone, then wake the screen.
    do: [ { key: sleep }, { wait: 2s }, { key: wakeup }, { screenshot: lock-screen } ]
  - ask: Look at the phone. Is the message "Tap to open Hello" hidden?
    when: { showAll: "0" }
    yes: pass
  - ask: Look at the phone. Can you read the message "Tap to open Hello"?
    when: { showAll: "1" }             # the phone shows everything; ADR-015 #5 says that is expected
    yes: pass
expect:
  say: The message text follows the phone's own lock-screen setting.
evidence: [ { screenshot: lock-screen }, dumpsys-notification ]
```

**Example 3: physical, converted from D10 F-4 (mini PC unreachable), with the PowerShell steps scripted.**
```yaml
id: F-4
title: Supra shows Offline within a second when the mini PC drops off
why: You should never wait to find out the server is gone.
kind: physical
severity: high
needs: [ phone-on-usb ]                # wireless debugging over Tailscale would drop here
steps:
  - ask: Are you sitting at the mini PC itself, not reaching it through Remote Desktop or Tailscale?
    no: stop "Run this check at the mini PC's own keyboard."
  - say: Take the mini PC off Tailscale.
    do: { pc: tailscale-down }         # allow-listed: runs `tailscale down`
  - say: Record the screen and open Supra from cold.
    do: [ { record: start }, { app: force-stop }, { launch: cold } ]
  - say: Time how long Supra takes to show Offline.
    do: { wait: { testid: sync-status, text: Offline, within: 3s, measure: offlineMs } }
  - say: Read what Diagnostics says about the server.
    do: [ { record: stop }, { open: diagnostics, read: { testid: diag-server, as: serverLine } } ]
expect:
  say: Offline shows within one second, and Diagnostics says the server can't be reached.
  check: { offlineMs: "<= 1000", serverLine: { contains: "Server unreachable" } }
after: { keep: tailscale-down }        # F-5 runs next and brings it back with `tailscale up --unattended`
evidence: [ recording, { screenshot: diagnostics }, logcat ]
```
(The `sync-status` test id is illustrative; T1 maps every selector against the real DOM.)

## 6. Evidence capture (Theo)

| Evidence | How | When |
| :-- | :-- | :-- |
| Screenshots | `adb exec-out screencap -p > <row>_<step>.png` (works on the lock screen and over system UI); for WebView-only frames, Playwright `page.screenshot()` too | Every `screenshot:` step, and automatically on any failed check |
| Screen recordings | `adb shell screenrecord --time-limit 30 /sdcard/uat.mp4`, then `adb pull` and delete it from the phone | `record:` steps (F-3, F-4, N-4) |
| Logcat | `adb logcat -c` before each row; afterwards `adb logcat -d --pid=<Supra's pid>` plus the `ActivityTaskManager` "Displayed" lines for start times. Supra's JSON logs arrive through `Capacitor/Console` | Every row; the excerpt is saved per row |
| Diagnostics values | Read from the WebView by `data-testid` (`diag-boot`, `diag-write`, `diag-server`, `diag-handshake-<app>`, `error-log`) | N-1..N-3, F-3..F-5, F-7, and on every failure (the error-log line explains it: Coach note 5) |
| System state | `dumpsys notification --noredact` (posted messages, visibility), `uiautomator dump` (dialogs, share sheet), `am start -W` (TotalTime), `dumpsys package dev.superapp.shell` (permissions) | The rows that need them |
| Server state | PocketBase API on the mini PC (`grants`, `core_files`, logs); `Get-Service`, `tailscale serve status` | S1-6, S3-6, S4-4, P2-2-7 |

Everything is stored on the mini PC under `C:\SupraUAT\runs\` and zipped. Before zipping, the runner scans every text file with the same redaction rules as the log export (M5-29: tokens, URLs with tokens, emails, phone numbers) and replaces matches. Screenshots of personal screens are kept to a minimum: contacts checks search the test contacts only (§11).

## 7. Item classification (Russ)

**A** = automated. **A+H** = automated plus a human confirmation or a physical step. **H** = human only. **CI** = also runs on the emulator lane (§8), so Nick no longer needs it on the Pixel except as a smoke check.

### 7.1 P2-1 (D10 and the checklist's UAT rows, 51)

| Row | What it checks (plain English) | Class | The runner does | The person does, and why | CI |
| :-- | :-- | :-- | :-- | :-- | :-- |
| 0.1 | The test build is installed | A | `adb install -r`; reads Shell version and Bridge API | — | — |
| 0.2 | Tailscale is on, with always-on VPN | A | Reads the VPN state and `always_on_vpn_app`; checks Diagnostics says the server is reachable | Turns Tailscale on if the runner asks | — |
| 0.3 | Netflix, ntfy, Chrome, Photos and Files are installed | A | `pm list packages` (read only); ntfy's battery setting | Installs a missing app (one time) | — |
| 0.4 | Test files are on the phone | A | Creates the 24 and 26 MiB files, a test PDF and two test photos, pushes them and triggers a media scan | — | CI |
| 0.5 | Today has an exception and three test tasks | A | Quick-adds them through the WebView | — | CI |
| 0.6 | Mini PC at hand | A | Replaced: the runner *is* on the mini PC. Physical console use moves into F-4 | — | — |
| 0.7 | Note the settings that will change | A | Records quiet hours, theme and Supra's permissions; restores them at the end | — | CI |
| 0.8 | Find the bridge test app | A | Opens Hello from Diagnostics | — | CI |
| N-1 | Cold start | A | Example 1 | — | — (emulator numbers mean nothing) |
| N-2 | Today from the snapshot, first paint | A | Reads "Today shown at … (from snapshot)" | — | — |
| N-3 | Time to show a task done | A | Taps Done on three test tasks; reads Last write | — | — |
| N-4 | Clear one exception from the lock screen in under 15 s | H | Times it: screen on/off events and a recording; computes the median | **Does the walkthrough three times**: it measures a person | — |
| S1-1 | Netflix opens from Supra's launcher | A | Taps Netflix; checks Netflix is in front; reads the start time | — | — |
| S1-2 | A subapp asks before opening another app | A | Hello → Open netflix.com; checks the consent sheet, taps Allow | — | CI |
| S1-3 | Revoking ends the app's session | A | Permissions → Revoke; checks Hello asks again | — | CI |
| S1-4 | "Allow once" lasts one session | A | As S1-3 | — | CI |
| S1-5 | A call the app didn't declare is refused and logged | A | Hello → Try a denied call; checks the error log line | — | CI |
| S1-6 | Your decisions are copied to the server | A | Queries `grants` on the mini PC (D-7) | Types the server password at run start | — (server) |
| S1-7 | The phone reports what it can do | A | Hello → Show capabilities; checks the list | — | CI |
| S2-1 | Location is asked for in order, and rounded | A | `pm revoke` location (Supra only); checks Supra's sheet comes first, taps Android's prompt, checks two decimals | — | CI (`adb emu geo fix`) |
| S2-2 | Refused location gives a clear message | A | Revokes; checks "UNAVAILABLE" and the log line | — | CI |
| S2-3 | Phone contacts can be searched | A | Searches the two test contacts (one on the phone only, one in the Google account) | Creates the two test contacts once | CI (seeded contacts) |
| S2-4 | Contact reads leave only counts in logs | A | Searches the log and logcat for the test contacts' names and numbers; expects none | — | CI |
| S3-1 | A notification arrives; permission is asked at first use | A | `pm revoke` notifications; checks the prompt comes at the first post; `dumpsys notification` | — | CI |
| S3-2 | Lock-screen privacy | A+H | Example 2 | **Looks at the lock screen**: a person judges what is readable | Partly (visibility flags) |
| S3-3 | Quiet hours hold a notification | A | Sets the quiet hours, checks the toast and that nothing was posted, restores | — | CI |
| S3-4 | A push from the server arrives | A+H | Taps Send a test push; finds the ntfy notification | Subscribes the ntfy app once (another app's UI) | — |
| S3-5 | A push arrives with Supra closed | A | Asks for a push, force-stops Supra, waits for the ntfy notification | — | — |
| S3-6 | Server services are healthy; no message text in logs | A | `Get-Service superapp-ntfy`, `tailscale serve status`, a PocketBase log search | — | — |
| S4-1 | Sharing out opens Android's share sheet | A | Hello → Share; sees the sheet; backs out; checks Hello's result (UR-6 first) | — | CI |
| S4-2 | Sharing text into Supra | A | `am start -a android.intent.action.SEND -t text/plain` to Supra | — | CI |
| S4-3 | Sharing images and a PDF into Supra | A | The same with SEND / SEND_MULTIPLE and content URIs of the test files | — | CI |
| S4-4 | Pick a file, upload it, read it back | A | Drives the photo picker with UI Automator; checks Hello and `core_files` | Taps the file if the picker layout changes | CI (with server, T2) |
| S4-5 | A share link stops working after a few minutes | A | Exports CSV; records the link at the share call; fetches it from the mini PC at once and after the token lifetime + 60 s | — | — |
| F-1 | A 24 MiB file uploads | A | As S4-4, with the 24 MiB file; times it | — | CI (with server) |
| F-2 | A 26 MiB file is refused clearly | A | Checks the toast and that no row appears | — | CI (with server) |
| F-3 | Offline in under 1 s with the VPN off | A+H | Records the screen and measures Offline from the DOM | **Turns Tailscale off and on** on the phone: the runner never drives another app | — |
| F-4 | Offline in under 1 s with the mini PC unreachable | A+H | Example 3 | **Confirms he is at the console**; the phone must be on USB | — |
| F-5 | Writes made offline are kept and sync | A | Quick-adds offline, `tailscale up --unattended`, waits for Synced | — | CI (network toggle) |
| F-6 | Black status bar and margins in the dark theme | A+H | Sets Dark, Light and System (`cmd uimode night`); samples the status-bar pixels; screenshots | **Glances at three screenshots** | CI (pixel check) |
| F-7 | Opening an app is still fast | A | Opens Contacts twice; reads the handshake | — | CI (budget only) |
| Z-1 | Put the settings back | A | Restores what 0.7 recorded | — | CI |
| Z-2 | Tailscale back on | A | `tailscale up --unattended`; checks serve on :443 and :8443 | Turns the phone's VPN back on if F-3 left it off | — |
| Z-3 | Remove the test files | A | Deletes what 0.4 pushed | — | CI |
| UAT-1..UAT-7 | Nick accepts each sprint exit criterion | H | Fills in the evidence for each one; UAT-7 reads CI status with `gh` | **Decides** (one screen, seven answers) | — |

**Totals:** 38 A, 5 A+H, 8 H (N-4 and UAT-1..7). Nick's part of a run: about 13 answers (5 confirmations, N-4, 7 acceptance answers on one screen) and 2 physical steps (the N-4 walkthrough and the F-3 VPN switch), plus one-time setup (the ntfy subscription and the test contacts).

### 7.2 P2-2 Pixel rows (D09 §E)

| Row | What it checks | Class | The runner does | The person does, and why | CI |
| :-- | :-- | :-- | :-- | :-- | :-- |
| P2-2-1 | A Supra link opens the right card, cold and warm | A | `am start -W -a android.intent.action.VIEW -d superapp://contacts/person/<id>`; waits for the card; 3 cold and 3 warm runs | — (one optional run tapping a real ntfy push) | — (timings) |
| P2-2-2 | An unknown link is refused | A | Sends two bad links; checks the toast and the log line has no link text | — | CI |
| P2-2-3 | "550 cal chicken & rice" opens EatWell filled in | A+H | Checks the chip, the prefilled sheet, and that nothing is logged before Add | **Does it once with a stopwatch**: K3 measures a person (< 15 s) | CI (function) |
| P2-2-4 | Links are refused in safe mode and for a turned-off app | A | Safe mode, turns off an app, restarts, turns it on | — | CI |
| P2-2-5 | A real notification lands in the inbox | A | Hello → Notify me; taps it in the shade; checks the inbox | — | CI |
| P2-2-6 | Roll an app back by hand | A+H | App manager → Roll back; checks the version | **Turns Tailscale off** for the offline part; needs two published versions | — |
| P2-2-7 | Log export has no personal data | A | Uploads, downloads the zip on the mini PC, searches it; backs out of the share | — | CI (redaction) |
| P2-2-8 | Keyboard order, and TalkBack | A+H | Drives `input keyevent` and checks the focused element at each step | **One TalkBack pass**: a person judges what is announced | CI (keyboard) |
| P2-2-9 | No new Android permission | A | Compares `dumpsys package` with P2-1's list | — | CI (APK permission check; could move into Step 0) |

The P2-2 setup (0.1–0.5) and put-back (Z-1..Z-3) rows are automated as in 7.1; UAT-1..6 are Nick's decisions (H). **P2-2 totals: 6 A, 3 A+H.**

## 8. Emulator CI lane (Kumi Wai)

A new job, **`CI / Android emulator checks`**, on `ubuntu-24.04` with KVM, using `reactivecircus/android-emulator-runner` pinned to a full SHA (HB-SUP-01). It installs the debug APK from the existing build job's artifact and runs the same runner with `--lane ci`, on the scripts tagged for CI in §7. No prompts: `confirm` steps run their automated part only.

- **Moves to CI** (Nick never runs them again, except as a Pixel smoke run once per APK): S1-2..S1-5, S1-7, S2-1..S2-4 (seeded contacts and `adb emu geo fix`; the emulator is thrown away, so seeding is safe), S3-1, S3-3, the automated half of S3-2, S4-1..S4-3, F-5, F-6 (pixels), F-7 (budget), P2-2-2, -4, -5, -7, -8 (keyboard), -9. That job would have caught UR-1 (contacts) and UR-6 (share cancel) before the Pixel run.
- **Server-backed rows** (S4-4, F-1, F-2, S1-6, P2-2-1): the APK requires HTTPS (cleartext is off, SA-C6). Two ways: (1) start in T2 with the rows that need no server; (2) later, add a CI-only TLS front end with a test CA, trusted through a `debug-overrides` network-security entry that applies to debug builds only. Option 2 changes what a debug APK trusts, so Mara must approve it (D-6 notes).
- **Stays on the Pixel:** start-up numbers (N-1..N-3, P2-2-1 timings), anything with Tailscale, ntfy or the mini PC (F-3, F-4, S3-4..S3-6, S1-6), Netflix (S1-1), what a person sees (S3-2, F-6 glance, TalkBack), human-speed KPIs (N-4, P2-2-3), and rollback with real published versions (P2-2-6).
- **Gate:** non-required at first. Kumi Wai proposes making it required after two weeks without a flaky failure ("flaky tests are defects, not retries": Russ). Risk: KVM availability and minutes on this repository's runners; T2 checks both first.

## 9. The Test checklist subapp's new role (Anansi, Russ)

| Option | For | Against |
| :-- | :-- | :-- |
| **(a) Retire it; prompts in the PowerShell console** (recommended) | Nick is already at the mini PC with the phone on a cable. The phone under test is not also the test console, so screenshots and app state stay clean. No bridge or server channel to build | Nick reads prompts on the PC screen, not the phone |
| (b) Keep it as a validation console: the runner writes prompts to `uat_*` through PocketBase, and the subapp shows them | Prompts appear on the phone | Opening it changes the state under test, and every screenshot shows it. It needs a runner→server→phone channel (the subapp has `connect-src 'none'`), and it is more to build and maintain |
| (c) Keep it as it is, alongside the runner | Nothing to retire | Two sources of truth for results |

**Recommendation: (a).** Keep the subapp until T3 so P2-1 run 2 can fall back to it, then unpublish it and remove it from the built-ins in the next APK. Its `uat_*` collections stay on the server as history. ADR-022 #d.4 names it as the source of the UAT results, so T3 needs an amendment (provisional ADR-024, Arthur assigns): "the runner's `report.md`".

**Wording rules** (for `say:`, `ask:` and `expect.say` in every script; Anansi checks them, and the runner's lint enforces the mechanical ones):
1. **Plain English.** Write it the way you would say it to someone holding the phone. No API names, codes, file paths or standards in the step text. IDs live in the metadata.
2. **One action per step.** One verb. "Lock the phone." and "Wake the screen." are two steps.
3. **Say where to look.** "Look at the phone." or "Look at the PC." before every question.
4. **The expected result is one sentence.** It says what you should see, not why.
5. **Questions are yes/no, and "yes" means good.** "Is the message hidden?", not "Is the message visible?".
6. **Name things by what is on screen.** Use the button's label in quotes ("Send a test push"); never a test id.
7. **At most about 20 words per line.** Split anything longer.

Before and after (D10 S1-5):
- Before: "Hello → **Try a denied call**. Then Settings → Diagnostics → Error log, filter by `hello`. Expected: Hello shows 'Contacts call rejected: **SCOPE_DENIED**'. The log entry has app `hello`, method `device.contacts.list`, code `SCOPE_DENIED` and a time."
- After: nothing for Nick to do. The runner taps it, reads the log and reports: "Hello was stopped from reading your contacts, and Supra logged it." If he is asked at all: "Look at the phone. Does it say Hello was refused?"

## 10. Phased rollout

| Slice | What | Effort | Exit criteria | Risks |
| :-- | :-- | :-- | :-- | :-- |
| **T0 Spike** | Debug-only WebView debugging (D-3) with a Step 0 check that release stays off. `uat.ps1` plus a minimal runner: connect over USB, find the DevTools socket, drive the shell **and the Hello iframe**, `screencap`, logcat, one console prompt, a zip. Scripts: N-1, S1-7, S3-2 | 2–3 agent days; about 1 hour of Nick at the mini PC | On Nick's Pixel, from the mini PC, one command produces a zip with N-1 timings, S1-7 read **from inside the sandboxed iframe**, and the S3-2 lock-screen screenshot plus his answer. Also measured: the time from cable-in to first step | DevTools protocol versus WebView 158; opaque-origin frames not reachable; Pixel USB driver on Windows; Nick declines D-3. **If any fails, switch to the Maestro fallback** (+1 day) |
| **T1 Runner + P2-1 suite** | The full runner (preconditions, restore, prompts, redaction, `report.md` in the same shape as today's report). All 51 P2-1 rows as scripts. The reconciliation fixes UR-1 and UR-6 (Track S, a new APK). **D10 run 2** | About 1 sprint (5 agent days) | Nick runs P2-1 in **≤ 45 min with about 13 answers**. Every automated row has a screenshot and a log excerpt. Two runs of the same build give the same results (no flakes). D10 is filled from the bundle | The photo and document pickers change layout (fall back to a human tap); ntfy timing; Nick's time is still mostly waiting, so the runner shows progress |
| **T2 P2-2 suite + CI lane** | The 9 P2-2 rows (+ setup, put-back). The emulator job (§8), non-required. Server-backed CI rows only if D-6 option 2 is approved | About 1 sprint | P2-2 Pixel rows run through the runner; the CI job is green on 10 consecutive runs; its rows are marked "CI" in the suite | KVM and minutes on the runners; emulator flakiness; HTTPS to PocketBase in CI |
| **T3 Retire manual D10** | D10 generated from the bundle (Russ's template becomes "run summary + links"). Test checklist subapp unpublished. ADR-024 amends ADR-022 #d.4. P2-3's Weather checks written as scripts from the start | 2–3 agent days | P2-3 Pixel checks run only through the runner; no Markdown checklist remains for Nick | Weather rows depend on time of day (the 7 pm brief) and NWS alerts: scheduled waits or "not observed" results |

## 11. Security notes (Mara)

- **adb is full control of the phone.** USB is the default. Wireless debugging (Android 11+, pairing code and TLS) is used on the home Wi-Fi only, never over Tailscale and never exposed beyond the LAN. The runner's last step asks: "Turn off USB debugging on the phone now?" and on yes runs `adb shell settings put global adb_enabled 0`. That also ends wireless debugging. Revoke USB debugging authorisations on the phone if the mini PC is ever lost or rebuilt.
- **The mini PC's adb key** (`%USERPROFILE%\.android\adbkey`) is a credential. It stays in Nick's Windows profile, is never copied into the repo or a bundle, and is not backed up off-box.
- **WebView debugging (D-3)** goes in **debug builds only** (`BuildConfig.DEBUG`). Step 0 changes from "false everywhere" to "release is false". The DevTools socket is a local abstract socket, reachable only through adb, which already implies full control. The release APK is unchanged and stays checked. The threat model gets a row for it (Mara, at T0).
- **No secrets in scripts, suites, logs or bundles.** The PocketBase superuser credential is typed at the start of a run and held in memory (D-7). The ntfy topic is never read: pushes are triggered through Supra's own "Send a test push". Bundles are redaction-scanned (§6). CI uses no secrets for this lane.
- **The runner touches only Supra.** Install, force-stop, `pm grant/revoke` and data checks apply to `dev.superapp.shell` only. It never uninstalls Supra or runs `pm clear` (either would wipe the Keystore-held sign-in). It never drives another app's UI (Tailscale, ntfy, Chrome): those steps are Nick's. Read-only system queries are allowed (`dumpsys`, `pm list packages`, `settings get`). The device-wide settings it may change are listed and restored: dark mode (`cmd uimode`) and the USB debugging switch at the end. The lock-screen setting is read, never written.
- **Personal data.** Contact checks use two test contacts Nick creates once (one phone-only, one in the Google account), and searches use their names only. Screenshots of Today and Contacts can still show real data; the bundle stays on the mini PC, and Nick chooses what to attach.
- **Mini PC steps** are an allow-list (`tailscale down`, `tailscale up --unattended`, `tailscale serve status`, `Get-Service superapp-*`). No free-form command comes from a script.

## 12. Fit with the Phase 2 plan

P2-1 is not closed: D10 is FAIL after run 1 (reconciliation §E). P2-2 is built but its Pixel rows wait for P2-1 D10 PASS. P2-3 starts with Weather Pixel checks and needs M4 D10 PASS first (Sprint P2-3 Plan P1). Every remaining Phase 2 sprint has Pixel checks, so the automation pays back from P2-3 on.

Proposed order (it does not edit the approved plan; Janus records it as a scope change only if Nick approves D-1):

1. **Now:** "P2-1 S3" Track S fixes (UR-1 contacts, UR-6 share cancel; UR-3, UR-4 wording) **and T0 in parallel**.
2. **P2-1 D10 run 2 with the T1 runner**, then close P2-1 (D08, D11, D12 rollback test, D14 are still open as well).
3. **T2 before P2-3**: P2-2's Pixel rows run through the runner, and the CI lane lands.
4. **T3 inside P2-3**: Weather's checks are written as scripts from the start.

Net effect: P2-3 starts about one week later than if run 2 were manual, and every later Pixel check takes minutes of Nick's time instead of an afternoon.

## 13. Decisions for Nick (Qz)

| # | Question | Options | Qz recommendation | Cost of each |
| :-- | :-- | :-- | :-- | :-- |
| **D-1** | Adopt the semi-automated plan, and when? | (a) T0 now alongside the P2-1 S3 fixes; T1 is D10 run 2; T2 before P2-3; T3 within P2-3. (b) Finish P2-1 run 2 manually with the reworded rows, then start T0 before P2-3. (c) Defer to after Phase 2. (d) Don't build: keep the Test checklist and only reword it | **(a)** | (a) about 14–16 agent days over T0–T3 (estimate, including the UR-1 and UR-6 fixes); P2-3 starts about a week later. (b) one more long manual run of 26+ rows, then the same build cost. (c) every Pixel check in P2-3..P2-5 stays manual. (d) the same stalls as run 1 |
| **D-2** | Primary tool | (a) Playwright over the WebView DevTools socket + adb/UI Automator in one Node runner, started from PowerShell. (b) Maestro primary. (c) Appium. (d) adb + UI Automator only | **(a)**, with (b) as the fallback | (a) 1–2 days to set up; needs D-3. (b) 1 day; no app change; cannot read values not on screen or prompt without a wrapper. (c) 2–3 days, plus Chromedriver drift with each WebView update. (d) 0.5 day; brittle, no DOM access |
| **D-3** | Turn on WebView debugging in **debug builds only**? | (a) Yes: debug builds only, Step 0 asserts release stays off, a threat-model row. (b) No: use Maestro (accessibility only) | **(a)** | (a) a small native change in the next APK; a debug APK on a phone with USB debugging can be inspected (adb already gives full control). (b) no app change; weaker checks (no DOM, no exact values) and more brittle scripts |
| **D-4** | The Test checklist subapp | (a) Retire it after T3; prompts in the PowerShell console. (b) Turn it into a validation console fed through the server. (c) Keep it as is alongside the runner | **(a)** | (a) an ADR-022 #d.4 amendment, and the subapp is removed from the next APK. (b) about 3–4 more agent days, and the console sits on the device under test. (c) two result sources to reconcile |
| **D-5** | How the phone connects | (a) USB by default; wireless debugging on the home Wi-Fi only when needed, off after each run. (b) Wireless by default | **(a)** | (a) a cable at the mini PC; F-4 needs it anyway. (b) a pairing step each session; drops whenever Tailscale or Wi-Fi changes; a larger exposure window |
| **D-6** | CI emulator lane | (a) Add it in T2 as a non-required check; required after two weeks without flakes; server rows later via a debug-only test CA (Mara approves). (b) Required from day one. (c) Don't add it; Pixel only | **(a)** | (a) about 10–15 CI minutes per push (to measure in T2). (b) risks blocking merges on early flakes. (c) native bugs like UR-1 are found by Nick again |
| **D-7** | Credential for the server checks (S1-6, S3-6, S4-4, P2-2-7) | (a) Nick types the PocketBase superuser password at run start; held in memory only. (b) Store it in Windows Credential Manager on the mini PC. (c) No server checks: Nick looks in the admin UI | **(a)** | (a) one prompt per run. (b) no prompt, but a stored admin credential on the box. (c) four more manual looks per run |

Reconciliation decisions R-D1..R-D3 (lock screen, the P2-1 S3 fixes, run 2 with the runner) are in [UAT_Reconciliation_2026-12-06.md](p2-1/UAT_Reconciliation_2026-12-06.md) §F; R-D3 is the same question as D-1.

Coach Bill's notes on what this run teaches the flow are in the reconciliation, §G.

From: Qz (with Russ, Kumi Wai, Theo, Anansi, Mara)
