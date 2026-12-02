# Supra refresh: release plan (SA-2026-010, Option B)

- **Approved:** Nick, 2026-11-28 (Option B)
- **Starts after:** the current Contacts, Weather and EatWell work is completed
- **Gate:** ADR-012 and ADR-013 accepted (Nick, 2026-11-28); ADR-014 and ADR-015 accepted (2026-11-29)

Each release ends with a debug APK on the Pixel, green CI (unit, E2E + axe, PocketBase integration) and an on-device check.

## R1 "Clean field" (about 1–2 sprints): built 2026-11-28

Preview (dark Today, Stale opened, Week with filters, Quick add, light Today): [R1_Clean_Field_Preview.png](R1_Clean_Field_Preview.png).

| Item | Ref |
| :-- | :-- |
| Tokens v2.0.0 (dark-first, cobalt, contrast fixes) | ADR-012 #2 |
| Compact header; sync indicator only on fault; slim week strip | ADR-012 #1 |
| Four zones; Sync centre + Diagnostics moved to Settings | ADR-012 #1 |
| Open hours collapsed to one bar (`08:45–21:00 · 12 h 15 min open`); "Block 2h focus" split chip | Spec §4.2, §4.4 |
| People to reach: Aging pile (≤ 7 days overdue, incl. never-touched) and collapsed Stale pile (> 7 days); "First L." names, oldest first, collapse state | ADR-012 #1, #8 |
| Live tiles from glances (EatWell, Contacts N due) | ADR-012 #7 |
| Hello removed from launcher/dock/published set; kept as test fixture | ADR-012 #6 |
| Category + commitment fields; quick-add tags; filter chips on Week | ADR-013 #1 |
| Viewport containment, 48 dp targets, 130% font scale, Reduce motion | Spec §7.1, §9 |
| Cold-start measurement on device (baseline for R3) | I-9 (not done: needs the Pixel; runs with the R1 APK check) |

**Exit:** a time-to-exit walkthrough on the Pixel (unlock → clear one exception → lock) under 15 s, and no horizontal overflow at 360 px.

## R2 "One-tap resolution" (about 2 sprints): started 2026-11-29

Three slices, each a PR with an APK:

| Slice | Items | Ref | State |
| :-- | :-- | :-- | :-- |
| **S1** | Contact sheet from People to reach: **Message** hand-off on the preferred channel (Text, Call, WhatsApp, Signal, Email) and **Log touch** through the server route; swipe-to-resolve on your own tasks with a haptic tick, Undo, and the checkbox as the button alternative | ADR-012 #3, #4; spec §6.2; I-19 | Built 2026-11-29 |
| **S2** | Local suggested blocks (Accept / Dismiss); quick-add grammar (times, durations, `+Nm drive/prep`, calories, "call <name>") + context chips | ADR-012 #5; I-14 | Built 2026-11-30 |
| **S3** | Digest: News headlines (mini PC cron, max 2) and the Weather glance (published by Weather R1; Today already shows a tile for any server glance) | ADR-014 (Accepted 2026-11-29: owner-listed RSS, four Milford sources) | Built 2026-11-30 (news); Weather glance waits for Weather R1 |

### Build notes (S4)

- **Actions reach apps that are not running.** Before this, a notification action went only to an app already running; otherwise the tap just opened the app and the action was lost. The shell now queues the action (at most 5 per app), opens the app on its deep link, and delivers `notify.action` once the app is active.
- **Daily reach-out reminder** (shell-owned, opt-in in Settings → Notifications, default 10:00). It is one pending nudge naming whoever has waited longest ("Reach out to Ben O. · 12 days overdue · 3 more waiting"), re-aimed whenever Today's items change. Quiet hours apply.
  - **Logged it** logs a Message touch through the touch route (T-50); the person leaves the pile and the reminder moves on.
  - **Message** (or a tap) opens the contact sheet.
  - Turning it on asks Android's notification permission at that moment.
- **EatWell 0.5.1:** the meal reminder gains **Same as yesterday** (only when yesterday has that meal; it copies yesterday's entries to today) and **Skip**. Actions that arrive before the diary loads wait for it.
- Opening Android itself is unavoidable: a notification action launches Supra's activity. The fast start (S2) keeps that short.

### Build notes (S1.1)

- **Layout:** the shell's base styles make inputs and selects full width, so the checkbox grew into a large square and each calendar name was squeezed to one letter per line beside a full-width select. Each calendar is now a stacked block (name, account, then *Events are…*), with a normal checkbox.
- **Colours:** `DeviceCalendarPlugin.events` returns `DISPLAY_COLOR` (the event's own colour, else its calendar's). When a calendar shows more than one colour, Settings lists each one with *Same as calendar* or a category. Precedence: the event's own choice, then its colour's, then its calendar's.
- **Event sheet:** a tap on a calendar event opens it. It shows *Whose event* chips (stored per event id, last 300), the attendees (`attendees(eventId)`, read on open), and *Open in Calendar*. Attendees match contacts on email (the owner's own address is left out). Matched contacts get **Card** and **Log meeting** (touch route, kind Meeting, the event title as the note); others get **Add to Contacts**, which opens Contacts 0.4.3 at `/new?name=…&email=…`. If that email already belongs to a contact, Contacts opens their card instead.

### Build notes (S2)

- **Quick-add grammar** (`src/today/grammar.ts`, deterministic, local): day (`today`, `tomorrow`, weekday names), time (`3pm`, `3:30pm`, `15:30`, `noon`), length (`for 45m`, `for 1h30`), a buffer (`+15m drive`, `+10m prep`, saved as its own block ending when the item starts), category tags (`#partner`, `#kid1`, `#fyi`…), `remind me to …`, `focus 2h`, and `call / text / email <name>`, which links the task to the contact's card when the name matches exactly one person. The form fills in from what you type; a field you set by hand is never overwritten. Chips under the box show what was understood.
- **Context chips:** with the box empty, quick add offers *Call* for the two people who have waited longest, *Lunch* and *Focus 1 h*.
- **Names for "call …":** the owner's `core_people` list is read from the server when quick add opens and kept in memory for 10 minutes, never stored. Offline it falls back to the names on Today's reach-outs.
- **Suggested blocks** (`src/today/suggest.ts`, ADR-012 #5): at most two, in free time still ahead today. *Lunch* (30 min, 12:00–13:30) when EatWell is in use, and *Call ‹First L.›* (15 min, before 20:00) for whoever has waited longest. **Add** creates an ordinary shell item (the call is linked to the contact); **Not today** hides it until tomorrow (local preference `today.suggest.dismissed`). Nothing about suggestions is synced.
- **Not in S2:** calorie amounts in quick add (I-14). EatWell has no screen Supra can open with a prefilled entry yet; it follows with EatWell R2.

### Build notes (S1)

- **Contact sheet:** tapping a person in Aging or Stale opens a bottom sheet instead of Contacts. It reads the contact's `core_people` twin (phones, emails and the new `preferredChannel`, copied from Contacts by the projection). Hand-off buttons put the preferred channel first and open the phone's own app through the `launcher.open` allowlist (`sms:`, `tel:`, `mailto:`, `https://wa.me`, `https://signal.me`). The touch kind follows the hand-off (Call, Email, Message). "Open in Contacts" still opens the card.
- **Log touch:** `POST /api/sa/contacts/touch` (owner only, idempotent per opId, 60/hour) writes one interaction (`source: supra-today`) and `last_touch`; the existing projection then clears the reach-out, and Today refreshes. It needs the server; offline, the sheet says so and stays open. T-50.
- **Google Voice:** a "Google Voice" preference texts the Voice number with `sms:`. The ADR-007 targeted intent is not used because `launcher.open` allows no package-targeted intents; Android opens Voice when it is the default SMS app.
- **Swipe-to-resolve:** a right swipe past ~30% of the row (72–120 px) marks your own task or reminder done, with a haptic tick at the threshold and an Undo toast. Vertical drags scroll; drags from the 24 px screen edges are left to Android's back gesture; Reduce motion keeps the row still. Other apps' items do not swipe (the shell only completes its own items). Swipes on the horizontal people strip were left out because they fight its scrolling; the sheet is one tap.

## R3 "Zero-open" (about 2–3 sprints): started 2026-12-01

| Slice | Items | Ref | State |
| :-- | :-- | :-- | :-- |
| **S1** | Read-only phone calendars on Today and Week: in-repo CalendarProvider plugin, `READ_CALENDAR` asked from Settings, per-calendar category or hidden, declined hidden, tentative as FYI, tap opens the event in the calendar app | ADR-013 #2, §2.1; T-54 | Built 2026-12-01 |
| **S1.1** | After the phone check (Nick, 2026-12-01): Settings → Calendars layout fixed; categories per **event colour** within a calendar (a shared calendar colour-coded by person) and per **single event**; an event sheet on Today with attendees linked to Contacts (Open card, Log meeting, Add to Contacts → Contacts 0.4.3 prefilled form) | ADR-013 §2.1; T-54 | Built 2026-12-01 |
| **S2** | Cached Today snapshot painted on cold start (baseline ~3 s, D10 2026-11-29 #14) | I-9; T-57, T-58 | Built 2026-12-01 |
| **S3** | WorkManager unmetered background sync and subapp update checks | I-8, I-11; [ADR-016](../../adr/ADR-016_Background_Sync_Deferred.md) | **Deferred** (Nick, 2026-12-02); revisit triggers in ADR-016 §4 |
| **S4** | Actionable EatWell / Contacts nudges (channels, quiet hours and lock-screen policy exist since M4 S3) | ADR-015 | Built 2026-12-02 |

### Build notes (S2)

- **Found while measuring:** start-up waited for a sign-in round trip to the mini PC every time, and when the server was unreachable it showed **Setup** even though the phone held a valid session. Now the stored token and identity (`superapp.server.user`, secure storage) start the app at once, offline too. The server confirms the session in the background; only a 401/403/404 asks to sign in again. Installs from before this read the user id from the token once.
- **Snapshot:** after each live load, Today saves a small snapshot (today's and tomorrow's items, open older tasks and reach-outs, today's glances; ≤ 60 KB) in Keystore-backed secure storage, but only when it changed. At start, the app paints Today from it while boot runs, then live data replaces it. Phone calendar events are never in it. It is shown only on the day it was saved, and removed on sign-out or an expired session.
- **Today goes live** when the shell says so (`shell.live`, after boot or first sign-in), so a snapshot-painted Today never reads the database or server early.
- **Measure:** Diagnostics → *Last start* shows when Today was first drawn (and whether from the snapshot) and when boot finished; `shell.boot` logs each phase (prefs, bundles, sign-in) in ms since the page started. Android's own WebView start-up comes before this clock; compare the phone's ~3 s baseline by eye.

### Build notes (S1)

- `DeviceCalendarPlugin.kt` lists calendars and reads `CalendarContract.Instances` (recurrences expanded) for at most 62 days and 1500 events, only for the calendars shown. `open` hands one event to the calendar app.
- `src/calendar/device.ts` maps events to read-only agenda items (`source_app: calendar`); all-day events appear on each day they cover (up to two weeks). `src/calendar/service.ts` keeps the on/off switch and the category map (`calendars.v1`, a local preference) and reads two weeks back and four ahead of the day being viewed: when it changes, on resume and every 5 minutes.
- The events are merged into Today's items in memory (`TodayService.setDeviceItems`), so the timeline, free time, focus windows, suggestions and Week all see them. Shell actions (done, delete, swipe) never apply to them.
- Outlook arrives as a Google-synced calendar (ADR-013 §2.1), so it needs no extra code.
- The weather guard on phone calendars (W-3) comes with Weather R1.

## Later (separate ADRs)

Two-way calendar publishing (ADR-013 #3), travel/traffic and Navigate, home/lock-screen widgets, status-bar chip, on-device LLM parsing, FCM push.

## Build notes (R1)

- **Tokens v2.0.0:** dark-first. "System" still follows the phone's setting, and the light theme uses the same roles. Light-theme contacts amber was darkened to `#92400e` after the axe check failed on `#b45309` badges.
- **Hello:** deprecated subapps are hidden from Today and Apps (`src/host/deprecated.ts`) and opened from Settings → Diagnostics → Bridge test apps. The bridge E2E tests use that path.
- **Andon:** the sync indicator on Today renders only for Offline and Error. Synced and Pending stay hidden, and Sync centre is reached from Settings → System.
- **Live tiles:** EatWell shows "N kcal left" from its glance, Contacts shows "N due" from the reach piles, and any server glance from an app not installed here (Weather, News) gets its own tile.
- **Not in R1:** the swipe gestures and the Hello banner (R2 / deprecated), and the 2-line clamp on chips (titles are short).

## On-device fixes after R1 (Nick, 2026-11-28)

| Found on the Pixel | Cause | Fix |
| :-- | :-- | :-- |
| The page scrolled sideways and below the nav into blank space | Screen-reader-only labels in the people strip were absolutely positioned with no positioned parent and stretched the document; the content area could also grow past the screen | `.visually-hidden` pinned to its container's corner; page and shell never scroll, only the content area does (`min-height: 0`); E2E asserts the document cannot scroll |
| 375 contact cards were squeezed into an unreadable stack | A global `min-width: 0` on list items let carousel cards shrink | Rule limited to layout containers; cards keep their size; each pile shows 12 cards and a "+N more" card that opens Contacts |
| The week strip could not move to other weeks | No paging | Previous/next arrows and a horizontal swipe on the strip |
| Tapping a person opened Contacts' home screen | Deep links carried no route | The shell passes the link's route (`/person/<id>`) through `app.getContext()` on a cold start and an `app.navigate` event when Contacts is already open; Contacts 0.1.2 opens the card (person or entity id) |

## Retrospective

A retro note is added here at the end of each release (what moved time-to-exit, what didn't).
