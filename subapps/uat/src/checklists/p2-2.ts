// Sprint P2-2 Pixel checks: every Pixel row of docs/sprints/phase-2/p2-2/D09_Test_Plan.md §E
// (P2-2-1..P2-2-9), the setup D09 §A and §E name, a put-back section, and Nick's acceptance of the
// Sprint P2-2 exit criteria (docs/sprints/phase-2/Sprint_P2-2_Plan.md §5). Keep in step with D09 §E:
// checklists.test.ts checks every row id is here.
import type { Checklist } from '../model.ts';
import { ms, sec, section, shot } from './build.ts';

const setup = section('Before you start');
const rows = section('Part 7 · Links and owner view (SA-2026-005)');
const z = section('Z · Put things back');
const uat = section('UAT · Sprint P2-2 exit (Nick)');

export const P2_2: Checklist = {
  id: 'p2-2',
  label: 'P2-2',
  title: 'P2-2 Pixel checks',
  source: 'docs/sprints/phase-2/p2-2/D09_Test_Plan.md §E; Sprint_P2-2_Plan.md §5',
  order: 2,
  items: [
    setup('0.1', 'P2-1 checks are PASS (gate P1)', 'High', {
      pre: ['The P2-1 checklist in this app'],
      steps: ['Open the P2-1 checklist’s Report.', 'Check it is PASS (all Critical and High rows pass or are filed).', 'If not, mark this BLOCKED and stop: the P2-2 rows run only after P2-1 D10 PASS.'],
      expected: 'P2-1 D10 is PASS.',
      shots: [shot('The P2-1 Report summary')],
    }),
    setup('0.2', 'Install the P2-2 debug APK', 'High', {
      pre: ['The superapp-debug-apk artifact from the CI run of the merged S1 + S2 PR', 'A computer with adb'],
      steps: ['Download and unzip superapp-debug-apk.', 'adb install -r app-debug.apk', 'Supra → Settings → Diagnostics.', 'Type the PR, SHA and CI run into “Build under test”.'],
      expected: 'Diagnostics shows the new Shell version and Bridge API 1.6.',
      shots: [shot('Settings → Diagnostics with Shell version and Bridge API 1.6')],
    }),
    setup('0.3', 'Server migration deployed', 'High', {
      pre: ['Mini PC checkout on main after the merge; Administrator PowerShell', 'SA-2026-005 §13 step 1'],
      steps: ['git switch main; git pull --ff-only', 'powershell -ExecutionPolicy Bypass -File tools\\deploy-server.ps1', 'Admin UI → Collections: core_notifications has the inbox fields and diagnostics exists.'],
      expected: 'deploy.done logged; the inbox and diagnostics collections are there.',
      shots: [shot('PowerShell showing deploy.done')],
    }),
    setup('0.4', 'Two published versions of one app (for P2-2-6)', 'Medium', {
      pre: ['The subapp-publish mitigation lifted (P2-1 D10 PASS)'],
      steps: ['Settings → App manager.', 'Find an app whose detail offers “Roll back to x.y.z”.', 'If none has a kept version, mark P2-2-6 BLOCKED and say so here.'],
      expected: 'At least one app shows a rollback target.',
      shots: [shot('App manager detail showing “Roll back to x.y.z”')],
    }),
    setup('0.5', 'Tools for links and keyboard', 'Medium', {
      pre: ['None'],
      steps: ['Have adb on a computer, or ntfy on the mini PC, to send superapp:// links.', 'Pair a Bluetooth keyboard (or use adb shell input keyevent) for P2-2-8.', 'Note the current settings: safe mode off, every app on, Tailscale on.'],
      expected: 'A way to send links and to drive focus by keyboard is ready; current settings noted.',
      shots: [shot('Settings with Safe mode off')],
    }),

    rows('P2-2-1', 'Inbound link from another app, cold and warm', 'High', {
      standard: 'M5-07, K4',
      pre: ['P2-2 APK installed (0.2)', 'A contact id: Contacts → a person; id from Diagnostics → Bridge inspector or the server'],
      steps: [
        'Swipe Supra away.',
        'Send superapp://contacts/person/<id>: an ntfy test push with that click URL (runbook ntfy section), or adb shell am start -a android.intent.action.VIEW -d "superapp://contacts/person/<id>"',
        'Tap the push. Stopwatch from tap to the card usable.',
        'Repeat with Supra in Recents (Contacts suspended).',
        'Three runs each.',
      ],
      expected: 'The contact card opens (no other screen first). Cold median < 2 s; warm median < 500 ms. Diagnostics error log has no entry.',
      measures: [sec('cold', 'Cold'), ms('warm', 'Warm')],
      shots: [shot('The contact card opened from the link')],
    }),
    rows('P2-2-2', 'Undeclared link refused', 'High', {
      standard: 'M5-07, T-66',
      pre: ['As P2-2-1'],
      steps: ['Send superapp://contacts/secret/1 as in P2-2-1.', 'Send superapp://nosuchapp/ the same way.', 'Settings → Diagnostics: find nav.refused.'],
      expected: 'Toast “Supra can’t open that link.”; nothing opens; Diagnostics shows nav.refused with target and code, no link text.',
      shots: [shot('The “Supra can’t open that link.” toast', 'toast'), shot('Diagnostics with nav.refused and no link text', 'log')],
    }),
    rows('P2-2-3', 'Quick add calories → EatWell', 'High', {
      standard: 'M5-13, K3',
      pre: ['EatWell installed and on'],
      steps: ['Today → +.', 'Type 550 cal chicken & rice.', 'Tap Open in EatWell.', 'Check Meal, Calories 550, Description “chicken & rice”, and that nothing is in the diary or the Sync centre outbox yet.', 'Tap Add to diary. Stopwatch from step 1 to the diary showing the entry.', 'Three runs; delete the entries after.'],
      expected: 'Chip “EatWell · 550 kcal”; sheet prefilled with the source line “From Supra quick add…”; before Add nothing is in the diary or the outbox; median < 15 s.',
      measures: [sec('time', 'Quick add to logged')],
      shots: [shot('EatWell’s sheet prefilled from quick add, before Add to diary')],
    }),
    rows('P2-2-4', 'Links refused in safe mode and for a turned-off app', 'High', {
      standard: 'M5-05, M5-23',
      pre: ['As P2-2-1'],
      steps: ['Settings → Safe mode on; repeat P2-2-1 steps 2–3.', 'Safe mode off; App manager → Contacts → Turn off; repeat.', 'Restart Supra; check Contacts is still off and hidden in Apps.', 'App manager → Contacts → Turn on.'],
      expected: '1: toast “Safe mode is on, so apps can’t open.” 2: toast “Contacts is off. Turn it on in App manager.” Nothing opens in either. 3: still off after restart. 4: back on Apps.',
      shots: [shot('The safe mode toast', 'safe'), shot('The “Contacts is off” toast', 'off')],
    }),
    rows('P2-2-5', 'Inbox from a real notification', 'Medium', {
      standard: 'M5-24, M5-25',
      pre: ['EatWell (or Hello) can post a notification (an app’s own reminder, not Settings → Send a test notification)'],
      steps: ['Let EatWell (or Hello) post a notification.', 'Check the Today header shows the Inbox button with 1.', 'Tap the Android notification.', 'Open Inbox; tap the row.'],
      expected: 'The row exists with app, title, time; after the tap it is read and the header button is gone; tapping the row opens the same screen; the inbox opens without a visible wait.',
      shots: [shot('Today header with the Inbox button showing 1', 'header'), shot('Inbox with the row read', 'inbox')],
    }),
    rows('P2-2-6', 'Manual rollback on the phone', 'High', {
      standard: 'M5-21, M5-22, K5',
      pre: ['Two published versions of one app (0.4)'],
      steps: ['App manager → the app → Roll back to x.y.z.', 'Open the app; check its version (title or Diagnostics).', 'Turn Tailscale off; try Roll back on another app with a kept version.'],
      expected: '1: one tap; the toast names both versions. 2: runs x.y.z. 3: Roll back explains “Needs your server” and nothing changes.',
      shots: [shot('The rollback toast naming both versions', 'toast'), shot('Roll back showing “Needs your server”', 'offline')],
    }),
    rows('P2-2-7', 'Log export and share', 'High', {
      standard: 'M5-28, M5-30, T-73',
      pre: ['Mini PC admin UI open'],
      steps: ['Diagnostics → Export logs → Upload to my server.', 'Share summary → a notes app or an email draft to yourself (do not send).', 'Read the text.', 'Mini PC admin UI: open the diagnostics record, download the zip, search it for your server host name, @, superapp:// and a known contact’s number.'],
      expected: 'One record created; shared text matches D03 §C.5; no host name, URL, email, phone number or token in the text or the zip (search returns nothing).',
      shots: [shot('The shared summary text', 'text'), shot('Admin UI diagnostics record', 'server')],
    }),
    rows('P2-2-8', 'Input model on the phone', 'Medium', {
      standard: 'D03 §C.2',
      pre: ['Bluetooth keyboard (or adb shell input keyevent 19–23, 66, 4)'],
      steps: ['Traverse Settings System rows, App manager, App detail, Inbox, Export logs, quick add with calories, EatWell prefilled sheet.', 'Then TalkBack once over the inbox and App detail.'],
      expected: 'Order matches D03 §C.2; focus always visible; focus returns to the opener on Back; unavailable buttons are reachable and announce their reason.',
      shots: [shot('App detail with a visible focus ring')],
    }),
    rows('P2-2-9', 'No new permission', 'Medium', {
      standard: 'M5-09',
      pre: ['The P2-1 permission list (P2-1 run)'],
      steps: ['Android Settings → Apps → Supra → Permissions.', 'Compare with the P2-1 list.'],
      expected: 'Same list as P2-1.',
      shots: [shot('Android Settings → Apps → Supra → Permissions')],
    }),

    z('Z-1', 'Safe mode off; every app on', 'Medium', {
      pre: ['Settings noted in 0.5'],
      steps: ['Settings → Safe mode off.', 'App manager: turn on any app turned off in P2-2-4.'],
      expected: 'Safe mode off; every app on and in Apps.',
      shots: [shot('App manager with every app on')],
    }),
    z('Z-2', 'Tailscale back on', 'High', {
      pre: ['None'],
      steps: ['Phone: Tailscale on with Always-on VPN.'],
      expected: 'The header is back to Synced.',
      shots: [shot('Today header showing Synced')],
    }),
    z('Z-3', 'Remove test entries', 'Low', {
      pre: ['None'],
      steps: ['Delete the P2-2-3 diary entries in EatWell.', 'Mark the test notifications read or leave them (they are removed after 30 days).'],
      expected: 'No test entries left in the diary.',
      shots: [shot('EatWell diary without the test entries')],
    }),

    uat('UAT-1', 'Accept: “550 cal chicken & rice” opens EatWell prefilled; nothing logged until Add', 'High', {
      standard: 'Sprint P2-2 DoD, Functionality 1',
      pre: ['P2-2-3 done'],
      steps: ['Check P2-2-3 passed.', 'Mark PASS to accept, FAIL to reject (say why in the note).'],
      expected: 'P2-2-3 PASS.',
      shots: [shot('P2-2-3’s prefilled sheet (same as P2-2_P2-2-3.png is fine)')],
    }),
    uat('UAT-2', 'Accept: a superapp://contacts/person/<id> link from another app opens the card; an undeclared path is refused and logged', 'High', {
      standard: 'Sprint P2-2 DoD, Functionality 2',
      pre: ['P2-2-1 and P2-2-2 done'],
      steps: ['Check P2-2-1 and P2-2-2 passed.', 'Mark PASS to accept.'],
      expected: 'P2-2-1 and P2-2-2 PASS.',
      shots: [shot('The contact card opened from a link (same as P2-2_P2-2-1.png is fine)')],
    }),
    uat('UAT-3', 'Accept: a published update can be rolled back by hand and the app reopens on it', 'High', {
      standard: 'Sprint P2-2 DoD, Functionality 3',
      pre: ['P2-2-6 done (or BLOCKED with the reason)'],
      steps: ['Check P2-2-6.', 'Mark PASS to accept, BLOCKED if P2-2-6 could not run.'],
      expected: 'P2-2-6 PASS.',
      shots: [shot('The rollback toast (same as P2-2_P2-2-6_toast.png is fine)')],
    }),
    uat('UAT-4', 'Accept: every subapp notification appears in the inbox with a working link', 'High', {
      standard: 'Sprint P2-2 DoD, Functionality 4',
      pre: ['P2-2-5 done'],
      steps: ['Check P2-2-5 passed.', 'Mark PASS to accept.'],
      expected: 'P2-2-5 PASS.',
      shots: [shot('The inbox row (same as P2-2_P2-2-5_inbox.png is fine)')],
    }),
    uat('UAT-5', 'Accept: log export makes one diagnostics record and can be shared; no token, password or full URL in it', 'High', {
      standard: 'Sprint P2-2 DoD, Functionality 5',
      pre: ['P2-2-7 done'],
      steps: ['Check P2-2-7 passed.', 'Mark PASS to accept.'],
      expected: 'P2-2-7 PASS.',
      shots: [shot('The shared summary (same as P2-2_P2-2-7_text.png is fine)')],
    }),
    uat('UAT-6', 'Accept: required checks green on main; D08 by another reviewer; D10 PASS on the Pixel', 'High', {
      standard: 'Sprint P2-2 DoD, Quality',
      pre: ['The merged P2-2 PR'],
      steps: ['Open the latest main CI run on GitHub; check every required check is green.', 'Check D08 is by a reviewer other than the author and D10 says PASS.', 'Mark PASS to accept.'],
      expected: 'All required checks green on main; D08 independent; D10 PASS.',
      shots: [shot('GitHub Actions run on main with all checks green')],
    }),
  ],
};
