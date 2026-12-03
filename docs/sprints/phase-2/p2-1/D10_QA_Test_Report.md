[QA Lead / Test Strategist] - [Russ]
[[CONTEXT: core/personas/janus.md, project-profile.md]]
To: Janus (and Nick, who runs it)

## QA Test Report: Sprint P2-1, Pixel checks (Doc ID D10)

> Prepared by Claude acting as Russ, from the repository at `934c3b3` (`main`, PR #56) and the approved [Sprint P2-1 Plan](../Sprint_P2-1_Plan.md) (S2); rows N-3, F-2, F-3 and F-4 updated 2026-12-03 to what the P2-1 S1 fixes built (`58f849b`, `7b6a4cc`, `3a1608e`, `9d556c7`, `7befaad`; Q-1 and Q-2 closed in §E). **This is the checklist, not yet the result.** Nick runs it on the Pixel and the mini PC in one pass; Russ then fills §B, the Actual/PASS columns from Nick's notes and screenshots, and moves the numbers to the roadmap. Nothing below is claimed as passing (CORE-01).

### A. Context
| Field | Value |
| :-- | :-- |
| Project / Profile | [`project-profile.md`](../../../../project-profile.md) |
| Sprint | P2-1 Stabilise and release, slice S2 (Pixel checks and numbers) |
| Artifact under review | Debug APK `superapp-debug-apk` from the CI run of the merged **P2-1 S1** PR (fixes). PR # ☐ · SHA ☐ · CI run ☐ (Kumi Wai) |
| Features | SA-2026-004 M4 S1–S4 ([PRD](../../../features/SA-2026-004_Permissions_And_Device.md) §2.1, §6, §8); SA-2026-010 Refresh R1 exit and §9.1 numbers ([evaluation](../../../features/SA-2026-010_Supra_Refresh_Evaluation.md) §9.1 rows 6.1, 7.2, 7.3/8.1, 8.3, 11); P2-1 S1 fixes |
| Device | Pixel 10 Pro XL (owner's), WebView version ☐, Android version ☐ |
| Server | Mini PC: PocketBase 0.34.2 (`superapp-pocketbase`), ntfy 2.38.3 (`superapp-ntfy`), Tailscale Serve `:443` and `:8443`. Deployed hooks SHA ☐ |
| Evidence | Owner screenshots / screen recordings (list in §E) ☐ |

### B. Summary
**Final Status:** ☐ PASS / FAIL / BLOCKER (Russ, after Nick's run)
**Issues found:** ☐
**Numbers for the roadmap:** cold start ☐ ms · snapshot first paint ☐ ms · local write frame ☐ ms · time-to-exit ☐ s · offline state ☐ ms

### C. Learning & Preference Signal (populated by Janus after Nick's decision)
| Field | Value |
| :-- | :-- |
| Human_Preference_Rating | Pending Nick |
| Eval case | ☐ (only if NO or FAIL) |

---

### Before you start (about 10 minutes, once)

Do these first so the run needs no stops. Everything is in the order you'll meet it.

| # | Setup | How |
| :-- | :-- | :-- |
| 0.1 | Install the P2-1 S1 debug APK over the current one | Download `superapp-debug-apk` from the CI run in §A, then `adb install -r app-debug.apk` (runbook §2.4; debug builds share one key, so data is kept). Settings → Diagnostics → **Shell version** and **Bridge API** match the PR |
| 0.2 | Tailscale connected, Always-on VPN on | Runbook §2.3. You will turn it off briefly in F-3 |
| 0.3 | Apps on the phone | **Netflix** installed; **ntfy** installed from the Play Store, with battery set to *Unrestricted* (PRD §7 risk); Chrome, Photos, Files |
| 0.4 | Test files on the phone (sizes are **MiB**: 25 MB in the code is 25 × 1024 × 1024 = 26,214,400 bytes, so a "26 MB" file in decimal would still fit) | On any PC with the phone on `adb`, in PowerShell: `[IO.File]::WriteAllText("$PWD\supra-24mib.txt", ('a' * 25165824))` and `[IO.File]::WriteAllText("$PWD\supra-26mib.txt", ('a' * 27262976))`, then `adb push supra-24mib.txt /sdcard/Download/` and `adb push supra-26mib.txt /sdcard/Download/`. Also one PDF in Downloads and two photos in Photos |
| 0.5 | Something to clear on Today | At least one exception showing on Today: an overdue task of your own, or a person in *People to reach*. Needed for N-4. Also three open test tasks on Today (e.g. "Test write 1–3") to mark done in N-3 |
| 0.6 | Mini PC at hand | You'll need an **Administrator PowerShell at the console** (not over Tailscale/RDP: F-4 takes Tailscale down) and the admin UI at `http://127.0.0.1:8090/_/` |
| 0.7 | Note the current settings you'll change | Quiet hours (default 22:00–07:00), theme, Android location and contacts permission for Supra. Put them back at §Z |
| 0.8 | Where the bridge test app is | **Settings → Diagnostics → Bridge test apps → Hello**. Hello is the deprecated fixture kept for exactly these checks (ADR-012); it has buttons *Show capabilities*, *Try a denied call*, *Open netflix.com*, *Where am I?*, *Notify me*, *Pick and upload*, *Share* |

**How to record:** for each row put PASS or FAIL in the PASS/FAIL column and a screenshot name, a number or one line in Evidence. If something fails, note what you saw and carry on; Russ files it with an owner. Severity says how much a failure matters (Critical blocks the release, High blocks the sprint DoD, Medium/Low are filed as follow-ups).

---

### D. Findings / Test Cases

#### Part 1. Numbers and the R1 exit (SA-2026-010 §9.1; do these first, while the app is fresh)

Diagnostics → **Last start** reads: "Today shown at **X** ms (from snapshot); ready at **Y** ms". Both are measured from the WebView page start (`performance.now()`), so they exclude Android process and WebView start-up; N-1's `adb` figure covers the whole cold start.

| ID | Check · Standard | Steps | Expected | Sev | PASS/FAIL | Evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| N-1 | Cold start · §9.1 row 7.2 (spec: < 400 ms) | 1. Open Supra once and let Today load fully (this writes the Today snapshot). 2. Swipe Supra away from Recents, wait 10 s. 3. Tap the Supra icon. 4. When Today shows, Settings → Diagnostics → Last start: note **Y** ("ready at"). 5. Repeat 2–4 twice more (3 runs). 6. Optional, with `adb`: `adb shell am force-stop dev.superapp.shell` then `adb shell am start -W -n dev.superapp.shell/.MainActivity`; note **TotalTime** (3 runs) | Three "ready at" values and (optional) three TotalTime values recorded. Gate is that they are **recorded**; above 400 ms is filed as a Medium finding, not a sprint FAIL | Medium | | Y: ☐ / ☐ / ☐ ms · TotalTime: ☐ / ☐ / ☐ ms |
| N-2 | Snapshot first paint · §9.1 row 7.2 (R3 S2) | From the same three runs in N-1, note **X** ("Today shown at") | Each line says **"(from snapshot)"** and X is below Y. X recorded | Medium | | X: ☐ / ☐ / ☐ ms |
| N-3 | Local write frame time · §9.1 row 6.1 (one-frame write budget) | 1. On Today, mark a test task **done** (checkbox or swipe; setup 0.5). 2. Settings → Diagnostics → **Last write** reads "Done shown **W** ms after the tap (budget: one frame)"; note W. Before any Done since start it reads "Mark a task done on Today to measure". 3. Repeat with the other two test tasks (3 runs). Delete the test tasks after. Only if the row is missing from the APK (it should not be: added in `9d556c7`), fall back to Chrome → `chrome://inspect` → Supra's WebView → Performance, from the tap's input event to the frame where the task shows done, and say so in Evidence | Value recorded. Target is one frame: ≤ 8.3 ms at 120 Hz (≤ 16.7 ms at 60 Hz). Over target is recorded, not a release blocker (Medium) | Medium | | W: ☐ / ☐ / ☐ ms · method: Diagnostics ☐ |
| N-4 | R1 time-to-exit walkthrough · [Refresh Plan](../../refresh/Refresh_Plan.md) R1 exit | 1. Lock the phone with Supra in Recents and an exception on Today (setup 0.5). 2. Start a stopwatch or screen recording as you press the power button. 3. Unlock, open Supra, clear **one** exception (swipe your overdue task to done, or open the person and tap *Log touch*). 4. Lock the phone; stop. 5. Do it 3 times (needs 3 exceptions, or undo between runs) | Median of 3 runs **under 15 s**. No subapp opened to clear it | High | | ☐ / ☐ / ☐ s (median ☐) |

#### Part 2. M4 S1 Launch and control (SA-2026-004 §2.1, §3, §6, §8 S1)

| ID | Check · Standard | Steps | Expected | Sev | PASS/FAIL | Evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| S1-1 | Netflix launches from the launcher · AC 3 (manual on the Pixel), §4.3 | Apps tab → **Phone apps** (below Supra apps) → tap **Netflix** | Netflix opens in well under a second (§6: < 500 ms). Allowlisted apps that are not installed are **not** shown | High | | |
| S1-2 | Subapp launch with consent · §3 consent sheet, D2 | Hello → **Open netflix.com** | Consent sheet "Hello wants to …" appears at once (§6: < 100 ms) with Allow / Allow once / Deny. **Allow** → Netflix (or the browser) opens; Hello shows "Launch: opened" | High | | |
| S1-3 | Revoke ends the session · AC 2, KPI P2 | Settings → **Permissions** → Hello → on the apps-launch row tap **Revoke**. Go back to Hello (Diagnostics → Bridge test apps) → **Open netflix.com** | Row shows *Allowed* before revoke. After revoke, Hello's session has ended (it restarts when reopened) and the next tap **asks again** | High | | |
| S1-4 | Allow once is session-only · §4.1 | At the new consent sheet tap **Allow once**. Check Settings → Permissions → Hello. Close Hello (*Close app*), reopen it, tap **Open netflix.com** | Permissions centre shows **This session only**; after reopening Hello it asks again | Medium | | |
| S1-5 | Undeclared scope refused and logged · AC 1, KPI 3 | Hello → **Try a denied call**. Then Settings → Diagnostics → Error log, filter by `hello` | Hello shows "Contacts call rejected: **SCOPE_DENIED**". The log entry has app `hello`, method `device.contacts.list`, code `SCOPE_DENIED` and a time | High | | |
| S1-6 | Grants mirrored to the server · §4.1, T-45 | 1. Allow Hello's netflix.com launch (Allow, not once). 2. Mini PC admin UI → Collections → **grants**. 3. On the phone: Settings → Permissions → Hello → **Reset all**. 4. Refresh the grants list | Step 2: a row for this device, `hello`, `apps.launch`, decision allow, with a time. No row ever for an "Allow once". Step 4: Hello's rows are gone | Medium | | |
| S1-7 | Device capabilities · S1 `sys.capabilities` | Hello → **Show capabilities** | "Platform android", and the method list includes `launcher.open`, `device.location`, `device.contacts.list`, `notify.post`, `files.pick`, `files.upload`, `nav.share` | Low | | |

#### Part 3. M4 S2 Location and contacts (§8 S2; T-46, T-47)

| ID | Check · Standard | Steps | Expected | Sev | PASS/FAIL | Evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| S2-1 | Location fix, coarse · §2.2 S2, T-46 | If Supra already has Android location permission, first remove it: Android Settings → Apps → Supra → Permissions → Location → *Don't allow*. Then Hello → **Where am I?** → **Allow** → at the Android prompt choose *While using the app* | Supra's consent sheet comes **first**, the Android prompt **after** Allow, never before. Hello shows "Location: ‹lat›, ‹lon› (coarse)" with at most two decimals (0.01°) | High | | |
| S2-2 | Location refused · §2.2 S2 (denied → settings) | Android Settings → Apps → Supra → Location → *Don't allow*. Hello → **Where am I?** (twice if Android asks again) | Hello shows "Location rejected: **UNAVAILABLE**" (the shell maps a refused Android permission to `UNAVAILABLE` with the help text "Location is off for Supra in Android. Turn it on in Android Settings → Apps → Supra → Permissions → Location."; Hello prints only the code). Settings → Diagnostics → Error log shows the entry for `hello`, `device.location`. Restore *While using the app* after | Medium | | |
| S2-3 | Phone contacts read · §2.2 S2, T-47 | Contacts app → its Settings → **Import from your phone** → type at least 2 letters of a name you know is in your phone | Consent sheet first, then Android's contacts prompt. Matching phone contacts listed (never more than 200). **Nothing is added** until you tap Add on one. Don't add anything unless you want to | High | | |
| S2-4 | Contacts access leaves only counts in logs · T-47 | Settings → Diagnostics → bridge inspector / logs, filter by `contacts` | Entries show method and counts only; no names, numbers or emails | High | | |

#### Part 4. M4 S3 Notifications and ntfy (§8 S3; ADR-015; T-48)

| ID | Check · Standard | Steps | Expected | Sev | PASS/FAIL | Evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| S3-1 | Notification arrives; permission asked in context · §2.2 S3 | Hello → **Notify me** → Allow (consent). If Android asks for notification permission, Allow | Android's notification prompt (if it appears) comes at this first post, not at app start (if Supra already had it, write "already granted"). A notification **"Hello: Hello there"** arrives (app-name prefix). Tapping it opens Hello | High | | |
| S3-2 | Private on the lock screen · ADR-015 #5, T-48 | Lock the phone with the S3-1 notification still in the shade; wake the screen | With Android's lock-screen setting on *hide sensitive content*, the body text is hidden. Note your Android setting in Evidence | Medium | | |
| S3-3 | Quiet hours hold · ADR-015 | Settings → Notifications → set quiet hours **From** 5 minutes ago **Until** 30 minutes from now → **Send a test notification**. Then Hello → **Notify me** | Toast: "Quiet hours: the test notification will arrive at HH:MM" (the *Until* time) and nothing arrives now. Hello shows "Notify: **held for quiet hours**". Put quiet hours back (setup 0.7) | High | | |
| S3-4 | ntfy push arrives · D1, runbook §1.3 | Settings → Notifications → **Set up push** → **Copy address** → ntfy app: **+ → Subscribe to topic** → paste → Subscribe. Back in Supra → **Send a test push** | The address starts `https://<mini PC>.<tailnet>.ts.net:8443/`. A test push appears in ntfy within a few seconds | High | | |
| S3-5 | ntfy push with Supra closed · ADR-015 | Swipe Supra away. On the mini PC, wait for the next server push (or note when the 7 pm Weather brief or a warning arrives today) | The push arrives with Supra closed. If none is due during the run, write "not observed" (not a FAIL) | Medium | | |
| S3-6 | Server side healthy, no message text in logs · T-48 | Mini PC PowerShell: `Get-Service superapp-ntfy`; `tailscale serve status`; open PocketBase logs (admin UI → Logs) and search `notify.pushed` | Service **Running**; serve status lists port **8443**; `notify.pushed` entries show device and sent counts, **never** the message text | High | | |

#### Part 5. M4 S4 Share and files (§8 S4; T-49)

| ID | Check · Standard | Steps | Expected | Sev | PASS/FAIL | Evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| S4-1 | Share out · §2.2 S4 | Hello → **Share** → pick *Copy* (or any app, then back out without sending) | Android share sheet opens with "Shared from Supra"; Hello shows "Share: shared" | High | | |
| S4-2 | Share in: text · §2.2 S4 | Chrome → any page → Share → **Supra** | Supra opens a **Share to…** sheet: "Text: …" with the page title or link. At `934c3b3` **no installed subapp declares `share.receive`**, so the sheet correctly says "None of your apps accepts this yet." (see Q-3). **Cancel** closes it | High | | |
| S4-3 | Share in: image, several images, PDF · §2.2 S4 | Photos → one photo → Share → Supra. Then select two photos → Share → Supra. Files → a PDF → Share → Supra | Sheet says "1 file", then "2 files", then "1 file". Cancel each. Supra appears in Android's share sheet for all three | Medium | | |
| S4-4 | Pick, upload, read back · §2.2 S4, D4 | Hello → **Pick and upload** → Allow (files) → choose a photo from the picker. Then mini PC admin UI → **core_files** | Hello shows "File: ‹name›, ‹n› bytes, **read back intact**". In `core_files` a new row with `sourceApp` = `hello` | High | | |
| S4-5 | Short-lived share link · T-49 (links ~2 min) | Contacts → Settings → Export → **CSV** → in the share sheet choose *Copy*. Paste the link in Chrome on the phone at once; then again after 3 minutes | Toast "… saved to your Supra files and shared." The link downloads the CSV at once and **fails** after 3 minutes | Medium | | |

#### Part 6. P2-1 S1 fixes (Sprint P2-1 DoD)

| ID | Check · Standard | Steps | Expected | Sev | PASS/FAIL | Evidence |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| F-1 | `files.upload` accepts 24 MiB · DoD "accepts a 24 MB file" | Hello → **Pick and upload** → Downloads → `supra-24mib.txt` | "File: supra-24mib.txt, **25165824** bytes, read back intact" (may take several seconds). Before the fix this failed with `INVALID_PARAMS`, because the schema capped `dataBase64` at 20,000,000 characters | High | | time to result: ☐ s |
| F-2 | 26 MiB refused with a clear error · DoD "rejects a 26 MB file with a clear error" | Hello → **Pick and upload** → `supra-26mib.txt` | The shell shows a toast: "**That file is too big for Hello. Files are limited to 25 MB (26,214,400 bytes).**" The file is not read or uploaded, so Hello itself still shows "File: none picked" (expected: apps get only the files that fit; see Q-2). Nothing new in `core_files`. FAIL only if the toast is missing or a row appears | High | | |
| F-3 | Offline in < 1 s, **no VPN** · DoD "offline state in under 1 s"; §9.1 rows 7.3/8.1 | 1. Tailscale app → turn the VPN **off** (switch Always-on off first if Android won't let you). 2. Start a screen recording. 3. Swipe Supra away and open it. 4. Stop when the header shows **Offline**. 5. Also: with Supra open, go Home, come back after 10 s | The **Offline** indicator appears **within 1 s** of Today showing (count frames in the recording), both at start and on return. Diagnostics → Server reads "**Tailscale (VPN) is off**" (the shell sees no VPN interface and shows Offline without waiting for a probe). Sync centre shows the Tailscale hint. Turn Tailscale and Always-on back on | High | | start: ☐ ms · resume: ☐ ms |
| F-4 | Offline in < 1 s, **VPN up, mini PC unreachable** · same | 1. Phone: Tailscale **on**. 2. Mini PC, Administrator PowerShell **at the console**: `tailscale down`. 3. On the phone, screen-record a cold start of Supra as in F-3 | **Offline** within **1 s** of Today showing (the 700 ms first probe times out; a 4 s retry follows in the background). Diagnostics → Server reads "Server unreachable". Before the fix this took up to 4 s (`ServerClient.health`). Leave the mini PC down for F-5 | High | | ☐ ms |
| F-5 | Writes while offline are kept and sync · regression, AC-3.1 | With the mini PC still down: quick add "Offline test" on Today. Header shows **Pending (1)** or Offline. Mini PC: `tailscale up --unattended`. Wait up to 30 s | The item stays on Today throughout. After reconnect the header goes quiet (synced), Sync centre shows 0 pending and nothing in *Needs attention*. Delete "Offline test" | Critical | | |
| F-6 | Black status bar and margins on dark theme · §9.1 row 8.3 | Settings → Theme → **Dark**. Look at Today, Settings and an open subapp (Contacts). Then **Light**, then **System** with Android in dark mode | Dark: the status bar and the screen margins/system-bar areas are **pure black** with light icons; no coloured or grey strip; content does not draw under the status bar (D10 Sprint 1 R-13). Light: status bar is not black and its icons are dark. System follows Android | Medium | | screenshots: dark ☐ light ☐ |
| F-7 | Handshake still fast · regression, KPI 1 | Open Contacts, close it, open it again. Settings → Diagnostics → Apps → `contacts` Handshake | Under **500 ms** | High | | ☐ ms |

#### Z. Put things back

- Quiet hours, theme, location and contacts permissions as noted in setup 0.7.
- Tailscale on with Always-on VPN (phone) and `tailscale up --unattended` (mini PC), then `tailscale serve status` still shows `:443` and `:8443` (runbook §1).
- Delete the test files from Downloads; leave or delete Hello's uploaded files (they are owner-only).

---

### E. Open questions for the run (Russ)

| # | Question | Owner | Why it matters |
| :-- | :-- | :-- | :-- |
| Q-1 | ~~The **write-frame time** is not shown in Diagnostics at `934c3b3`.~~ **Closed 2026-12-03:** `9d556c7` adds a **Last write** row to Diagnostics (next to Last start): the time from tapping Done on Today to the first frame after the write is in the local database. N-3 reads it there; the DevTools trace is only a fallback if the row is missing | Jules | The plan says all three numbers come from Diagnostics |
| Q-2 | ~~A 26 MiB file never reaches `files.upload` through the picker, and Hello prints only "File: none picked".~~ **Closed 2026-12-03:** `58f849b` makes the shell tell the owner when the picker drops a file: toast "That file is too big for ‹app›. Files are limited to 25 MB (26,214,400 bytes)." The oversized file is not read; apps still receive only the files that fit (with a `skipped` count), so Hello's "none picked" is expected and the toast is the clear message F-2 checks | Jules, Qz | F-2 now passes on the toast, not on Hello's text |
| Q-3 | **Share in** can't be checked end to end on the phone: no installed subapp (Contacts, EatWell, Weather, Hello) declares `intents: [{ action: "share.receive" }]`, so the sheet always says "None of your apps accepts this yet." Delivery to an app is covered only by the e2e suite. Accept S4-2/S4-3 as written, or add the intent to Hello first? | Qz | PRD §8 S4 lists "share in and out" as a device check |
| Q-4 | N-1's "cold start" figure: Diagnostics measures from WebView page start; `am start -W` measures from process start. Which one goes in the roadmap against the 400 ms target? Russ will record both unless told otherwise | Qz | Avoids comparing different numbers later |

### F. Evidence list (filled after the run)

| File / link | Rows |
| :-- | :-- |
| ☐ | |

From: Russ
