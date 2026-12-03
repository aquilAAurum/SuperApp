// Sprint P2-1 Pixel checks, every row of docs/sprints/phase-2/p2-1/D10_QA_Test_Report.md (setup,
// Parts 1–6, §Z put back) plus Nick's acceptance of the Sprint P2-1 exit criteria
// (docs/sprints/phase-2/Sprint_P2-1_Plan.md §5). Keep in step with D10: checklists.test.ts checks
// every D10 row id is here.
import type { Checklist } from '../model.ts';
import { ms, sec, section, shot, video } from './build.ts';

const setup = section('Before you start');
const p1 = section('Part 1 · Numbers and the R1 exit');
const p2 = section('Part 2 · Launch and control (M4 S1)');
const p3 = section('Part 3 · Location and contacts (M4 S2)');
const p4 = section('Part 4 · Notifications and ntfy (M4 S3)');
const p5 = section('Part 5 · Share and files (M4 S4)');
const p6 = section('Part 6 · P2-1 S1 fixes');
const z = section('Z · Put things back');
const uat = section('UAT · Sprint P2-1 exit (Nick)');

const HELLO = 'Hello open: Settings → Diagnostics → Bridge test apps → Hello (setup 0.8)';

export const P2_1: Checklist = {
  id: 'p2-1',
  label: 'P2-1',
  title: 'P2-1 Pixel checks',
  source: 'docs/sprints/phase-2/p2-1/D10_QA_Test_Report.md; Sprint_P2-1_Plan.md §5',
  order: 1,
  items: [
    setup('0.1', 'Install the P2-1 S1 debug APK over the current one', 'High', {
      pre: ['A computer with adb and the phone connected', 'The superapp-debug-apk artifact from the CI run of the merged P2-1 S1 PR'],
      steps: [
        'Download superapp-debug-apk from the CI run (D10 §A) and unzip it.',
        'In PowerShell: adb install -r app-debug.apk (debug builds share one key, so data is kept).',
        'Open Supra → Settings → Diagnostics.',
        'Type the PR, SHA and CI run into this checklist’s “Build under test”.',
      ],
      expected: 'Diagnostics shows Shell version and Bridge API matching the PR (Bridge API 1.5).',
      shots: [shot('Settings → Diagnostics with Shell version and Bridge API')],
    }),
    setup('0.2', 'Tailscale connected, Always-on VPN on', 'Medium', {
      pre: ['Runbook §2.3'],
      steps: ['Open the Tailscale app and connect.', 'Android Settings → Network → VPN → Tailscale: Always-on VPN on.'],
      expected: 'Tailscale shows Connected; Always-on is on. (You turn it off briefly in F-3.)',
      shots: [shot('Tailscale app showing Connected')],
    }),
    setup('0.3', 'Apps on the phone', 'Medium', {
      pre: ['Play Store signed in'],
      steps: ['Install Netflix.', 'Install ntfy from the Play Store.', 'Android Settings → Apps → ntfy → Battery: Unrestricted.', 'Check Chrome, Photos and Files are installed.'],
      expected: 'Netflix, ntfy (battery Unrestricted), Chrome, Photos and Files are installed.',
      shots: [shot('ntfy app info with Battery set to Unrestricted')],
    }),
    setup('0.4', 'Test files on the phone (24 MiB and 26 MiB)', 'High', {
      pre: ['A PC with the phone on adb', 'Sizes are MiB: 25 MB in the code is 26,214,400 bytes'],
      steps: [
        'In PowerShell: [IO.File]::WriteAllText("$PWD\\supra-24mib.txt", (\'a\' * 25165824))',
        'Then: [IO.File]::WriteAllText("$PWD\\supra-26mib.txt", (\'a\' * 27262976))',
        'adb push supra-24mib.txt /sdcard/Download/',
        'adb push supra-26mib.txt /sdcard/Download/',
        'Also put one PDF in Downloads and have two photos in Photos.',
      ],
      expected: 'Files → Downloads lists supra-24mib.txt, supra-26mib.txt and a PDF; Photos has at least two photos.',
      shots: [shot('Files → Downloads listing both test files and the PDF')],
    }),
    setup('0.5', 'Something to clear on Today', 'High', {
      pre: ['Supra signed in'],
      steps: ['Make sure Today shows at least one exception: an overdue task of your own, or a person in People to reach (needed for N-4).', 'Quick add three open test tasks: “Test write 1”, “Test write 2”, “Test write 3” (for N-3).'],
      expected: 'Today shows at least one exception and the three test tasks.',
      shots: [shot('Today with the exception and the three test tasks')],
    }),
    setup('0.6', 'Mini PC at hand', 'High', {
      pre: ['At the mini PC’s console (not over Tailscale/RDP: F-4 takes Tailscale down)'],
      steps: ['Open an Administrator PowerShell at the console.', 'Open the PocketBase admin UI at http://127.0.0.1:8090/_/ in a browser on the mini PC.'],
      expected: 'Administrator PowerShell and the admin UI are open on the mini PC.',
      shots: [shot('Mini PC: Administrator PowerShell and the PocketBase admin UI')],
    }),
    setup('0.7', 'Note the settings you will change', 'Medium', {
      pre: ['None'],
      steps: ['Note quiet hours (default 22:00–07:00), theme, and Android location and contacts permission for Supra in this item’s note.'],
      expected: 'Current values are in the note, to put back at Z-1.',
      shots: [shot('Settings → Notifications showing the current quiet hours')],
    }),
    setup('0.8', 'Find the bridge test app', 'Low', {
      pre: ['Supra signed in'],
      steps: ['Settings → Diagnostics → Bridge test apps → Hello.'],
      expected: 'Hello opens with buttons Show capabilities, Try a denied call, Open netflix.com, Where am I?, Notify me, Pick and upload, Share.',
      shots: [shot('Hello open with its buttons')],
    }),

    p1('N-1', 'Cold start', 'Medium', {
      standard: '§9.1 row 7.2 (spec: < 400 ms)',
      pre: ['Supra opened once with Today fully loaded (writes the Today snapshot)'],
      steps: [
        'Swipe Supra away from Recents, wait 10 s.',
        'Tap the Supra icon.',
        'When Today shows: Settings → Diagnostics → Last start; note Y (“ready at”).',
        'Repeat steps 1–3 twice more (3 runs).',
        'Optional, with adb: adb shell am force-stop dev.superapp.shell, then adb shell am start -W -n dev.superapp.shell/.MainActivity; note TotalTime (3 runs).',
      ],
      expected: 'Three “ready at” values (and optionally three TotalTime values) recorded. Above 400 ms is a Medium finding, not a sprint FAIL.',
      measures: [ms('ready', 'Ready at (Y)'), ms('total', 'adb TotalTime (optional)')],
      shots: [shot('Diagnostics → Last start after the third run')],
    }),
    p1('N-2', 'Snapshot first paint', 'Medium', {
      standard: '§9.1 row 7.2 (R3 S2)',
      pre: ['The three runs of N-1'],
      steps: ['From the same three runs, note X (“Today shown at”).'],
      expected: 'Each line says “(from snapshot)” and X is below Y. X recorded.',
      measures: [ms('shown', 'Today shown at (X)')],
      shots: [shot('Diagnostics → Last start with “(from snapshot)” visible')],
    }),
    p1('N-3', 'Local write frame time', 'Medium', {
      standard: '§9.1 row 6.1 (one-frame write budget)',
      pre: ['Three open test tasks on Today (setup 0.5)'],
      steps: [
        'On Today, mark a test task done (checkbox or swipe).',
        'Settings → Diagnostics → Last write reads “Done shown W ms after the tap (budget: one frame)”; note W.',
        'Repeat with the other two test tasks (3 runs), then delete the test tasks.',
        'Only if the Last write row is missing: Chrome → chrome://inspect → Performance trace from the tap to the done frame; say so in the note.',
      ],
      expected: 'W recorded. Target one frame: ≤ 8.3 ms at 120 Hz (≤ 16.7 ms at 60 Hz). Over target is recorded, not a release blocker.',
      measures: [ms('write', 'Done shown after the tap (W)')],
      shots: [shot('Diagnostics → Last write row')],
    }),
    p1('N-4', 'R1 time-to-exit walkthrough', 'High', {
      standard: 'Refresh Plan R1 exit',
      pre: ['Supra in Recents and an exception on Today (setup 0.5); three exceptions, or undo between runs'],
      steps: [
        'Lock the phone.',
        'Start a stopwatch or screen recording as you press the power button.',
        'Unlock, open Supra, clear one exception (swipe the overdue task done, or open the person and tap Log touch).',
        'Lock the phone; stop.',
        'Do it 3 times.',
      ],
      expected: 'Median of 3 runs under 15 s. No subapp opened to clear it.',
      measures: [sec('exit', 'Time to exit')],
      shots: [video('Screen recording of one run, power button to lock')],
    }),

    p2('S1-1', 'Netflix launches from the launcher', 'High', {
      standard: 'AC 3, §4.3',
      pre: ['Netflix installed (setup 0.3)'],
      steps: ['Apps tab → Phone apps (below Supra apps) → tap Netflix.'],
      expected: 'Netflix opens in well under a second (§6: < 500 ms). Allowlisted apps that are not installed are not shown.',
      shots: [shot('Apps tab → Phone apps list with Netflix')],
    }),
    p2('S1-2', 'Subapp launch with consent', 'High', {
      standard: '§3 consent sheet, D2',
      pre: [HELLO],
      steps: ['Hello → Open netflix.com.', 'On the consent sheet tap Allow.'],
      expected: 'Consent sheet “Hello wants to …” appears at once (< 100 ms) with Allow / Allow once / Deny. Allow → Netflix (or the browser) opens; Hello shows “Launch: opened”.',
      shots: [shot('The consent sheet “Hello wants to …”')],
    }),
    p2('S1-3', 'Revoke ends the session', 'High', {
      standard: 'AC 2, KPI P2',
      pre: ['S1-2 done (Allowed)'],
      steps: ['Settings → Permissions → Hello: note the apps-launch row shows Allowed.', 'Tap Revoke on that row.', 'Go back to Hello (Diagnostics → Bridge test apps) → Open netflix.com.'],
      expected: 'Allowed before revoke. After revoke Hello’s session has ended (it restarts when reopened) and the next tap asks again.',
      shots: [shot('Permissions → Hello showing Allowed before revoke', 'before'), shot('The consent sheet asking again after revoke', 'after')],
    }),
    p2('S1-4', 'Allow once is session-only', 'Medium', {
      standard: '§4.1',
      pre: ['The consent sheet from S1-3 open'],
      steps: ['Tap Allow once.', 'Check Settings → Permissions → Hello.', 'Close Hello (Close app), reopen it, tap Open netflix.com.'],
      expected: 'Permissions centre shows “This session only”; after reopening Hello it asks again.',
      shots: [shot('Permissions → Hello showing “This session only”')],
    }),
    p2('S1-5', 'Undeclared scope refused and logged', 'High', {
      standard: 'AC 1, KPI 3',
      pre: [HELLO],
      steps: ['Hello → Try a denied call.', 'Settings → Diagnostics → Error log, filter by hello.'],
      expected: 'Hello shows “Contacts call rejected: SCOPE_DENIED”. The log entry has app hello, method device.contacts.list, code SCOPE_DENIED and a time.',
      shots: [shot('Hello showing SCOPE_DENIED', 'hello'), shot('Error log entry for hello, device.contacts.list, SCOPE_DENIED', 'log')],
    }),
    p2('S1-6', 'Grants mirrored to the server', 'Medium', {
      standard: '§4.1, T-45',
      pre: ['Mini PC admin UI open (setup 0.6)'],
      steps: ['Allow Hello’s netflix.com launch (Allow, not once).', 'Mini PC admin UI → Collections → grants.', 'On the phone: Settings → Permissions → Hello → Reset all.', 'Refresh the grants list.'],
      expected: 'Step 2: a row for this device, hello, apps.launch, decision allow, with a time; never a row for an Allow once. Step 4: Hello’s rows are gone.',
      shots: [shot('Admin UI grants list with the hello apps.launch row', 'row'), shot('Admin UI grants list after Reset all (rows gone)', 'reset')],
    }),
    p2('S1-7', 'Device capabilities', 'Low', {
      standard: 'S1 sys.capabilities',
      pre: [HELLO],
      steps: ['Hello → Show capabilities.'],
      expected: '“Platform android”, and the method list includes launcher.open, device.location, device.contacts.list, notify.post, files.pick, files.upload, nav.share.',
      shots: [shot('Hello’s capabilities with platform and method list')],
    }),

    p3('S2-1', 'Location fix, coarse', 'High', {
      standard: '§2.2 S2, T-46',
      pre: [HELLO, 'If Supra already has Android location permission, remove it first: Android Settings → Apps → Supra → Permissions → Location → Don’t allow'],
      steps: ['Hello → Where am I?', 'Tap Allow on Supra’s consent sheet.', 'At the Android prompt choose While using the app.'],
      expected: 'Supra’s consent sheet comes first, the Android prompt after Allow, never before. Hello shows “Location: ‹lat›, ‹lon› (coarse)” with at most two decimals.',
      shots: [shot('Hello showing the coarse location with two decimals')],
    }),
    p3('S2-2', 'Location refused', 'Medium', {
      standard: '§2.2 S2 (denied → settings)',
      pre: [HELLO],
      steps: ['Android Settings → Apps → Supra → Location → Don’t allow.', 'Hello → Where am I? (twice if Android asks again).', 'Settings → Diagnostics → Error log.', 'Restore While using the app.'],
      expected: 'Hello shows “Location rejected: UNAVAILABLE”. The Error log has the entry for hello, device.location.',
      shots: [shot('Hello showing UNAVAILABLE', 'hello'), shot('Error log entry for hello, device.location', 'log')],
    }),
    p3('S2-3', 'Phone contacts read', 'High', {
      standard: '§2.2 S2, T-47',
      pre: ['Contacts app installed in Supra'],
      steps: ['Contacts → Settings → Import from your phone.', 'Allow on Supra’s consent sheet, then on Android’s contacts prompt.', 'Type at least 2 letters of a name you know is in your phone.', 'Don’t add anything unless you want to.'],
      expected: 'Consent sheet first, then Android’s prompt. Matching phone contacts listed (never more than 200). Nothing is added until you tap Add on one.',
      shots: [shot('Import from your phone with matching contacts listed')],
    }),
    p3('S2-4', 'Contacts access leaves only counts in logs', 'High', {
      standard: 'T-47',
      pre: ['S2-3 done'],
      steps: ['Settings → Diagnostics → bridge inspector / logs, filter by contacts.'],
      expected: 'Entries show method and counts only; no names, numbers or emails.',
      shots: [shot('Diagnostics filtered by contacts, showing counts only')],
    }),

    p4('S3-1', 'Notification arrives; permission asked in context', 'High', {
      standard: '§2.2 S3',
      pre: [HELLO],
      steps: ['Hello → Notify me → Allow (consent).', 'If Android asks for notification permission, Allow.', 'Tap the notification.'],
      expected: 'Android’s prompt (if any) comes at this first post, not at app start (if Supra already had it, write “already granted”). A notification “Hello: Hello there” arrives; tapping it opens Hello.',
      shots: [shot('Notification shade with “Hello: Hello there”')],
    }),
    p4('S3-2', 'Private on the lock screen', 'Medium', {
      standard: 'ADR-015 #5, T-48',
      pre: ['The S3-1 notification still in the shade'],
      steps: ['Lock the phone and wake the screen.', 'Note your Android lock-screen setting in the note.'],
      expected: 'With Android’s lock-screen setting on hide sensitive content, the body text is hidden.',
      shots: [shot('Lock screen with the Hello notification, body hidden')],
    }),
    p4('S3-3', 'Quiet hours hold', 'High', {
      standard: 'ADR-015',
      pre: ['Current quiet hours noted (setup 0.7)'],
      steps: ['Settings → Notifications → quiet hours From 5 minutes ago Until 30 minutes from now.', 'Send a test notification.', 'Hello → Notify me.', 'Put quiet hours back (setup 0.7).'],
      expected: 'Toast “Quiet hours: the test notification will arrive at HH:MM” (the Until time) and nothing arrives now. Hello shows “Notify: held for quiet hours”.',
      shots: [shot('The quiet-hours toast', 'toast'), shot('Hello showing “held for quiet hours”', 'hello')],
    }),
    p4('S3-4', 'ntfy push arrives', 'High', {
      standard: 'D1, runbook §1.3',
      pre: ['ntfy installed (setup 0.3)'],
      steps: ['Settings → Notifications → Set up push → Copy address.', 'ntfy app: + → Subscribe to topic → paste → Subscribe.', 'Back in Supra → Send a test push.'],
      expected: 'The address starts https://<mini PC>.<tailnet>.ts.net:8443/. A test push appears in ntfy within a few seconds.',
      shots: [shot('ntfy showing the test push')],
    }),
    p4('S3-5', 'ntfy push with Supra closed', 'Medium', {
      standard: 'ADR-015',
      pre: ['S3-4 done'],
      steps: ['Swipe Supra away.', 'Wait for the next server push (or note when the 7 pm Weather brief or a warning arrives today).'],
      expected: 'The push arrives with Supra closed. If none is due during the run, mark N/A and write “not observed” (not a FAIL).',
      shots: [shot('The push in the shade with Supra not in Recents')],
    }),
    p4('S3-6', 'Server side healthy, no message text in logs', 'High', {
      standard: 'T-48',
      pre: ['Mini PC PowerShell and admin UI (setup 0.6)'],
      steps: ['Mini PC PowerShell: Get-Service superapp-ntfy', 'tailscale serve status', 'Admin UI → Logs, search notify.pushed.'],
      expected: 'Service Running; serve status lists port 8443; notify.pushed entries show device and sent counts, never the message text.',
      shots: [shot('PowerShell with Get-Service and tailscale serve status', 'ps'), shot('Admin UI logs with notify.pushed entries', 'logs')],
    }),

    p5('S4-1', 'Share out', 'High', {
      standard: '§2.2 S4',
      pre: [HELLO],
      steps: ['Hello → Share.', 'Pick Copy (or any app, then back out without sending).'],
      expected: 'Android share sheet opens with “Shared from Supra”; Hello shows “Share: shared”.',
      shots: [shot('Android share sheet with “Shared from Supra”')],
    }),
    p5('S4-2', 'Share in: text', 'High', {
      standard: '§2.2 S4',
      pre: ['Chrome installed'],
      steps: ['Chrome → any page → Share → Supra.', 'Read the sheet, then tap Cancel.'],
      expected: 'Supra opens a Share to… sheet: “Text: …” with the page title or link. With no app declaring share.receive it says “None of your apps accepts this yet.” Cancel closes it.',
      shots: [shot('Supra’s Share to… sheet with the text')],
    }),
    p5('S4-3', 'Share in: image, several images, PDF', 'Medium', {
      standard: '§2.2 S4',
      pre: ['Two photos and a PDF (setup 0.4)'],
      steps: ['Photos → one photo → Share → Supra; Cancel.', 'Select two photos → Share → Supra; Cancel.', 'Files → a PDF → Share → Supra; Cancel.'],
      expected: 'Sheet says “1 file”, then “2 files”, then “1 file”. Supra appears in Android’s share sheet for all three.',
      shots: [shot('Sheet saying “1 file” (photo)', 'photo'), shot('Sheet saying “2 files”', 'photos'), shot('Sheet saying “1 file” (PDF)', 'pdf')],
    }),
    p5('S4-4', 'Pick, upload, read back', 'High', {
      standard: '§2.2 S4, D4',
      pre: [HELLO, 'Mini PC admin UI open'],
      steps: ['Hello → Pick and upload → Allow (files).', 'Choose a photo from the picker.', 'Mini PC admin UI → core_files.'],
      expected: 'Hello shows “File: ‹name›, ‹n› bytes, read back intact”. In core_files a new row with sourceApp = hello.',
      shots: [shot('Hello showing “read back intact”', 'hello'), shot('Admin UI core_files row with sourceApp hello', 'server')],
    }),
    p5('S4-5', 'Short-lived share link', 'Medium', {
      standard: 'T-49 (links ~2 min)',
      pre: ['Contacts app installed'],
      steps: ['Contacts → Settings → Export → CSV.', 'In the share sheet choose Copy.', 'Paste the link in Chrome on the phone at once.', 'Paste it again after 3 minutes.'],
      expected: 'Toast “… saved to your Supra files and shared.” The link downloads the CSV at once and fails after 3 minutes.',
      shots: [shot('The “saved to your Supra files and shared” toast', 'toast'), shot('Chrome failing on the link after 3 minutes', 'expired')],
    }),

    p6('F-1', 'files.upload accepts 24 MiB', 'High', {
      standard: 'DoD “accepts a 24 MB file”',
      pre: [HELLO, 'supra-24mib.txt in Downloads (setup 0.4)'],
      steps: ['Hello → Pick and upload → Downloads → supra-24mib.txt.', 'Time it from the pick to the result.'],
      expected: '“File: supra-24mib.txt, 25165824 bytes, read back intact” (may take several seconds).',
      measures: [sec('time', 'Time to result', 1)],
      shots: [shot('Hello showing 25165824 bytes, read back intact')],
    }),
    p6('F-2', '26 MiB refused with a clear error', 'High', {
      standard: 'DoD “rejects a 26 MB file with a clear error”',
      pre: [HELLO, 'supra-26mib.txt in Downloads (setup 0.4)'],
      steps: ['Hello → Pick and upload → supra-26mib.txt.', 'Check core_files in the admin UI.'],
      expected: 'Toast “That file is too big for Hello. Files are limited to 25 MB (26,214,400 bytes).” Hello still shows “File: none picked” (expected). Nothing new in core_files. FAIL only if the toast is missing or a row appears.',
      shots: [shot('The “too big” toast over Hello')],
    }),
    p6('F-3', 'Offline in < 1 s, no VPN', 'High', {
      standard: 'DoD “offline state in under 1 s”; §9.1 rows 7.3/8.1',
      pre: ['Tailscale and Always-on currently on (setup 0.2)'],
      steps: [
        'Tailscale app → turn the VPN off (switch Always-on off first if Android won’t let you).',
        'Start a screen recording.',
        'Swipe Supra away and open it.',
        'Stop when the header shows Offline.',
        'Also: with Supra open, go Home, come back after 10 s.',
        'Check Diagnostics → Server and the Sync centre.',
        'Turn Tailscale and Always-on back on.',
      ],
      expected: 'Offline appears within 1 s of Today showing (count frames), at start and on return. Diagnostics → Server reads “Tailscale (VPN) is off”. Sync centre shows the Tailscale hint.',
      measures: [ms('start', 'Offline after Today shows (start)', 1), ms('resume', 'Offline after Today shows (resume)', 1)],
      shots: [video('Screen recording of the cold start until Offline'), shot('Diagnostics → Server reading “Tailscale (VPN) is off”', 'server')],
    }),
    p6('F-4', 'Offline in < 1 s, VPN up, mini PC unreachable', 'High', {
      standard: 'DoD “offline state in under 1 s”',
      pre: ['Administrator PowerShell at the mini PC console (setup 0.6)'],
      steps: ['Phone: Tailscale on.', 'Mini PC, Administrator PowerShell at the console: tailscale down', 'On the phone, screen-record a cold start of Supra as in F-3.', 'Leave the mini PC down for F-5.'],
      expected: 'Offline within 1 s of Today showing (700 ms first probe times out; a 4 s retry follows in the background). Diagnostics → Server reads “Server unreachable”.',
      measures: [ms('offline', 'Offline after Today shows', 1)],
      shots: [video('Screen recording of the cold start until Offline'), shot('Diagnostics → Server reading “Server unreachable”', 'server')],
    }),
    p6('F-5', 'Writes while offline are kept and sync', 'Critical', {
      standard: 'Regression, AC-3.1',
      pre: ['Mini PC still down from F-4'],
      steps: ['Quick add “Offline test” on Today.', 'Check the header shows Pending (1) or Offline.', 'Mini PC: tailscale up --unattended', 'Wait up to 30 s.', 'Open the Sync centre.', 'Delete “Offline test”.'],
      expected: 'The item stays on Today throughout. After reconnect the header goes quiet (synced), the Sync centre shows 0 pending and nothing in Needs attention.',
      shots: [shot('Today with “Offline test” and Pending (1) or Offline', 'pending'), shot('Sync centre with 0 pending after reconnect', 'synced')],
    }),
    p6('F-6', 'Black status bar and margins on the dark theme', 'Medium', {
      standard: '§9.1 row 8.3',
      pre: ['Current theme noted (setup 0.7)'],
      steps: ['Settings → Theme → Dark. Look at Today, Settings and an open subapp (Contacts).', 'Settings → Theme → Light.', 'Settings → Theme → System with Android in dark mode.'],
      expected: 'Dark: status bar and margins pure black with light icons; no coloured or grey strip; content does not draw under the status bar. Light: status bar not black, icons dark. System follows Android.',
      shots: [shot('Today on the dark theme with the status bar', 'dark'), shot('Today on the light theme with the status bar', 'light'), shot('Today on System with Android dark', 'system')],
    }),
    p6('F-7', 'Handshake still fast', 'High', {
      standard: 'Regression, KPI 1',
      pre: ['Contacts installed'],
      steps: ['Open Contacts, close it, open it again.', 'Settings → Diagnostics → Apps → contacts: Handshake.'],
      expected: 'Under 500 ms.',
      measures: [ms('handshake', 'Contacts handshake', 1)],
      shots: [shot('Diagnostics → Apps → contacts with the handshake time')],
    }),

    z('Z-1', 'Put back quiet hours, theme and permissions', 'Medium', {
      pre: ['Values noted in setup 0.7'],
      steps: ['Settings → Notifications: quiet hours as noted.', 'Settings → Theme as noted.', 'Android Settings → Apps → Supra → Permissions: location and contacts as noted.'],
      expected: 'Every setting matches the note in 0.7.',
      shots: [shot('Settings → Notifications with the original quiet hours')],
    }),
    z('Z-2', 'Tailscale back on, phone and mini PC', 'High', {
      pre: ['Runbook §1'],
      steps: ['Phone: Tailscale on with Always-on VPN.', 'Mini PC: tailscale up --unattended', 'Mini PC: tailscale serve status'],
      expected: 'Serve status still shows :443 and :8443; the phone’s header is back to Synced.',
      shots: [shot('Mini PC: tailscale serve status showing :443 and :8443')],
    }),
    z('Z-3', 'Remove the test files', 'Low', {
      pre: ['None'],
      steps: ['Delete supra-24mib.txt and supra-26mib.txt from Downloads.', 'Leave or delete Hello’s uploaded files (they are owner-only).'],
      expected: 'Downloads no longer has the test files.',
      shots: [shot('Files → Downloads without the test files')],
    }),

    uat('UAT-1', 'Accept: v0.1.0 tagged from main with D12, SBOM and provenance', 'High', {
      standard: 'Sprint P2-1 DoD, Functionality 1',
      pre: ['Theo’s D12 Release Record and the release CI run'],
      steps: ['Open the v0.1.0 release on GitHub.', 'Check the SBOM and provenance assets are attached.', 'Check D12 is complete.', 'Mark PASS to accept, FAIL to reject (say why in the note).'],
      expected: 'Release v0.1.0 exists from main with SBOM and provenance; D12 complete.',
      shots: [shot('The v0.1.0 release page with its assets')],
    }),
    uat('UAT-2', 'Accept: M4 D10 PASS on the Pixel (or failures filed with owners)', 'High', {
      standard: 'Sprint P2-1 DoD, Functionality 2',
      pre: ['Parts 1–6 above done'],
      steps: ['Open this checklist’s Report.', 'Check every Critical and High item passed, or its failure is filed as an issue with an owner.', 'Mark PASS to accept.'],
      expected: 'No unfiled Critical or High failure.',
      shots: [shot('This app’s Report summary for P2-1')],
    }),
    uat('UAT-3', 'Accept: R1 exit under 15 s; cold start, first paint and write frame recorded', 'High', {
      standard: 'Sprint P2-1 DoD, Functionality 3',
      pre: ['N-1..N-4 done'],
      steps: ['Check N-4’s median is under 15 s.', 'Check N-1, N-2 and N-3 have numbers.', 'After reconciliation, check the roadmap shows them.', 'Mark PASS to accept.'],
      expected: 'N-4 median < 15 s; the three numbers recorded in the roadmap.',
      shots: [shot('The checklist list showing N-1..N-4 with their results')],
    }),
    uat('UAT-4', 'Accept: files.upload takes 24 MB and refuses 26 MB clearly', 'High', {
      standard: 'Sprint P2-1 DoD, Functionality 4',
      pre: ['F-1 and F-2 done'],
      steps: ['Check F-1 and F-2 passed.', 'Mark PASS to accept.'],
      expected: 'F-1 and F-2 PASS.',
      shots: [shot('F-2’s too-big toast (same as P2-1_F-2.png is fine)')],
    }),
    uat('UAT-5', 'Accept: offline state in under 1 s with the mini PC unreachable', 'High', {
      standard: 'Sprint P2-1 DoD, Functionality 5',
      pre: ['F-3 and F-4 done'],
      steps: ['Check F-3 and F-4 passed with values under 1,000 ms.', 'Mark PASS to accept.'],
      expected: 'F-3 and F-4 PASS, under 1 s.',
      shots: [shot('Diagnostics → Server after F-4 (same as P2-1_F-4_server.png is fine)')],
    }),
    uat('UAT-6', 'Accept: SA-2026-005 PRD meets the Definition of Ready', 'Medium', {
      standard: 'Sprint P2-1 DoD, Functionality 6',
      pre: ['docs/features/SA-2026-005_App_Manager_Bus.md'],
      steps: ['Open the PRD header and §12 Decisions.', 'Mark PASS to accept.'],
      expected: 'PRD approved (2026-12-03) with Q-1..Q-9 decided.',
      shots: [shot('SA-2026-005 header showing Approved')],
    }),
    uat('UAT-7', 'Accept: required checks green on main; D08 and D10 PASS', 'High', {
      standard: 'Sprint P2-1 DoD, Quality',
      pre: ['The merged P2-1 PR'],
      steps: ['Open the latest main CI run on GitHub.', 'Check every required check is green and D08 and D10 say PASS.', 'Mark PASS to accept.'],
      expected: 'All required checks green on main; D08 and D10 PASS.',
      shots: [shot('GitHub Actions run on main with all checks green')],
    }),
  ],
};
