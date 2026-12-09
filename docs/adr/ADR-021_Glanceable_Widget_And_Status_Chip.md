---
id: ADR-021
title: Glanceable home-screen widget and opt-in status-bar chip (ADR-016 revisit outcome)
status: Proposed
date: 2026-12-08
decided_by: nick
supersedes: []
---

# ADR-021: Glanceable home-screen widget and opt-in status-bar chip

Applies ADR-015 (#5 lock-screen privacy, `status` channel) and ADR-020 (leave-by math, lock-screen redaction posture); records the outcome of the ADR-016 revisit (trigger 3, "widgets"). Source: the approved [Sprint P2-6 Plan](../sprints/phase-2/Sprint_P2-6_Plan.md) slice S1 (Nick, 2026-12-07/08) with decision `E-4` (no background sync). Drafted by Claude acting as Arthur; **awaiting acceptance by Nick**. Nothing here supersedes an ADR: ADR-015, ADR-016 and ADR-020 stay Accepted unchanged. Threat rows: `T-96`, `T-97` ([D04](../sprints/phase-2/p2-6/D04_Threat_Model_Delta.md)). Privacy: [D18](../sprints/phase-2/p2-6/D18_Privacy_Compliance.md) §1 item 1 (Priya: Approved). Test plan: D09 `P26-G1..G4`.

## 1. Context

Today answers "what is next" only after the app opens. The sprint goal is to show the next block on the Android home screen and, if the owner opts in, as a status-bar chip. Three constraints shape the design:

- **A widget runs outside the WebView.** It is native code (`AppWidgetProvider`) and cannot read the SQLCipher store or the sync mirror. Anything it shows must be copied to a place it can read, which is plaintext SharedPreferences (T-96).
- **No background sync (ADR-016, `E-4`).** The widget must be fed from data the phone already holds. ADR-016 trigger 3 names widgets as a reason to revisit; this ADR records that revisit and its outcome (§2 #4).
- **Lock screens are public (ADR-015 #5, ADR-020 #5).** An ongoing chip is visible all day, so its locked-phone text must be less revealing than a normal notification.

## 2. Decisions

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **Minimal plaintext snapshot outside SQLCipher.** One record, written by the shell (`apps/shell/src/today/snapshot.ts`) to a dedicated Android SharedPreferences file read by `SupraNextWidgetProvider.kt` and the chip: `{ nextTitle, timeLabel, leaveBy?, updatedAt }`. `nextTitle` is plain text, control and bidi characters stripped, cut to **≤ 60** characters. `timeLabel` is a formatted clock string (`"3:00 PM"`); `leaveBy` is the ADR-020 leave-by clock string and is present only when the item has one; `updatedAt` is epoch milliseconds. It describes **only the single next upcoming block**. It holds **zero** notes, locations, attendees, contacts, health or nutrition data, and no item id. The writer uses an **allowlist** of these four keys, so a new field fails a test rather than leaking by default. | T-96 and D18: the smallest payload that satisfies "glance", kept off SQLCipher only because native code cannot open it. |
| 2 | **Lifecycle and exposure limits.** The snapshot is overwritten on every refresh (#3), **cleared when no block is due** (an empty record, so the widget shows "Nothing next"), and **wiped on `Shell.signOut()`** and by the existing "clear local data" action. `android:allowBackup="false"` stays enforced (HB-DATA-02, Step 0 check), so the file is excluded from cloud backup and device transfer. The file is app-private (`MODE_PRIVATE`); no `FileProvider`, no export, no `exported="true"` component other than the widget receiver the platform requires. The snapshot is never logged (counts and timestamps only). | Bounds the plaintext to one record that disappears with the session. A rooted-storage dump yields one title and a time, no more. |
| 3 | **Phone-only refresh.** The snapshot and widget refresh on exactly three triggers: (a) **an agenda write or change** (Today recomputes the next block; the shell rewrites the snapshot and calls `AppWidgetManager` update), (b) **app resume**, and (c) **Android's own widget tick, every 30 minutes** (`updatePeriodMillis = 1800000`), where the provider re-reads the stored snapshot and re-renders relative text locally; the tick **does no network or sync work** and only re-reads local data. When the stored next block has already started, the provider shows the empty state instead of stale content. Nothing refreshes from the server while the app is closed. | The three triggers cover the phone's own data and need no background JS (E-4). A 30-minute tick is Android's practical floor for `updatePeriodMillis`; a stale label is bounded by it and by `updatedAt`. |
| 4 | **ADR-016 revisit outcome: background sync stays deferred.** Trigger 3 (widgets) is **considered and not acted on**. Option B (WorkManager read-only refresh) is **not** adopted, because the widget only needs the next block, and the phone already knows it whenever the owner has opened the app since the last agenda change. Consequence stated plainly: an event added on another device, or by a server process, **appears on the widget only after the next app open** (the same limit ADR-020 #9 states for departure alerts). ADR-016 stays Accepted; its revisit list is unchanged except that trigger 3 now points here. **Re-open** if Nick reports a missed event because the widget was stale, or if D10 shows the 30-minute tick is not enough. | Honours `E-4`: no native use of the session token, no new threat-model entry for background network access. The limit is a documented tolerance, not a silent gap. |
| 5 | **Widget content and tap.** One 4×1 (resizable) widget. Line 1: `nextTitle`. Line 2: `timeLabel`, with `"Leave 2:35"` replacing it when `leaveBy` is present and still in the future. A tap opens the shell (Today) through the app's own launch intent; the widget carries no per-item deep link and no id, so it cannot be steered to another app (T-75 posture). Light and dark themes follow the system; text sizes honour font scaling; the widget has a content description for TalkBack. | Smallest surface; nothing in the widget can be abused as a launcher. |
| 6 | **Opt-in status-bar chip (off by default).** A Settings → Display/Notifications toggle ("Show next block in status bar") starts **off** and is stored phone-locally. When on, the shell posts one **ongoing** notification, stable id, on the existing **`status`** channel (ADR-015; low importance, no sound, no vibration, not held by quiet hours because it never interrupts). It is **not** counted in the `nudges` budget (#4 of ADR-015) and carries no action buttons. A tap opens Today. Turning the toggle off, signing out, or clearing local data removes it. | Chip is a convenience, so it is opt-in. The `status` channel is already defined for ongoing, non-interrupting state. |
| 7 | **Chip lock-screen redaction (T-97).** The chip is `NotificationCompat.VISIBILITY_PRIVATE` **with a public version** whose entire text is **`"Leave 2:35"`** (when `leaveBy` exists) **or `"Next at 3:00"`** (otherwise). The public version holds no event title, place or attendee. The unlocked version may show `nextTitle` and `timeLabel`. The chip **auto-clears when the event starts** (`setTimeoutAfter(start − now)`), and is replaced, not stacked, on each refresh. Posting uses the same in-repo Android plugin pattern as ADR-020 #5 (`setPublicVersion` and `setTimeoutAfter` are not exposed by Capacitor Local Notifications); Jules confirms at build and reuses `DepartureAlarm` helpers where they fit. Notification extras hold no title. | Same posture as departure alerts: a locked phone shows only a time, whatever the phone's "sensitive content" setting is. |
| 8 | **No new permission or data flow.** The widget and chip add no `<uses-permission>` (the widget receiver and `POST_NOTIFICATIONS`, already requested in context per ADR-015 #6, are all that is needed). No server collection, endpoint, sync op or network call is added. The Step 0 manifest allowlist changes only for the widget `<receiver>` and its `appwidget-provider` XML, in the same P2-6 change as the feature (AGENTS.md rule 10). | D18 verdict "Approved" depends on the data inventory staying this small. |

## 3. Options considered

| Option | Verdict |
| :-- | :-- |
| **A. Plaintext 4-field snapshot, phone-only refresh, opt-in redacted chip (chosen)** | Meets the glance goal with the least data and no background work. |
| B. Share the SQLCipher store with the widget | Rejected: needs the database key in native code outside the Keystore flow; far larger blast radius than four strings. |
| C. WorkManager background refresh (ADR-016 option B) | Rejected for now (§2 #4): new threat surface (native session token) for a case the phone's own data already covers. |
| D. Snapshot with full agenda items (location, notes) for richer widget | Rejected (T-96): plaintext addresses and notes outside SQLCipher. |
| E. Chip on by default | Rejected: an always-on notification is a preference, and a leak surface, the owner has not asked for. |
| F. Chip with `VISIBILITY_PRIVATE` and no public version | Rejected: Android then shows a generic "contents hidden" at best and the phone's setting at worst (ADR-020 §1 finding, D10 2026-11-29). |
| G. Chip using `alerts` channel | Rejected: `alerts` is for time-critical interruptions (ADR-015). |

## 4. Consequences

- **Shell and Android:** `snapshot.ts` (pure, unit-tested field allowlist, 60-char cut, control stripping, sign-out wipe), a `CapabilityBroker` port for snapshot write and widget refresh, `SupraNextWidgetProvider.kt` with its `appwidget-provider` XML, and a status-chip poster. The widget and chip ship in the **P2-6 combined APK** (RB-Q5), never before.
- **Tests:** `snapshot.test.ts` (`P26-G1` allowlist, `P26-G2` sign-out wipe and empty state), `status-chip.test.ts` (`P26-G3` public-version text and auto-clear), Pixel D10 `P26-G4` (locked-phone chip shows only `"Leave 2:35"` or `"Next at 3:00"`; widget after reboot). Step 0 asserts `allowBackup="false"` and the manifest allowlist.
- **Docs:** `THREAT_MODEL.md` `T-96`, `T-97` close with those tests (promoted from D04); ADR-016 revisit trigger 3 gains a pointer to this ADR.
- **Known limits:** the widget lags server-side changes until the app opens (§2 #4); the widget's relative text is at most 30 minutes old between ticks; the plaintext snapshot exists on the device until sign-out.
- **Revisit** if a stale widget causes a missed event (re-open ADR-016 option B), or if the owner wants more than one block on the widget.
