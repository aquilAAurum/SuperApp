---
id: ADR-016
title: Background sync deferred (Refresh R3 S3); revisit triggers
status: Accepted
date: 2026-12-02
decided_by: nick
supersedes: []
---

# ADR-016: Background sync deferred

Source: SA-2026-010 I-8, I-11; Refresh plan R3 S3. Nick, 2026-12-02: "A it is. But long term we need to revisit."

## 1. Context

Supra's sync engine (outbox, mirror, conflicts; ADR-004) is JavaScript running in the WebView, which exists only while the app is open. Android's WorkManager can wake native code in the background but cannot run that engine. What Supra already has:
- PocketBase realtime while the app is open, plus catch-up on open and resume (M3);
- instant start from the Today snapshot, and starting offline with the stored session (R3 S2);
- server-side alerts (weather warnings, the 7 pm brief) delivered by ntfy whether or not the app is open (ADR-015).

## 2. Options considered

| Option | What it does | Cost |
| :-- | :-- | :-- |
| **A. Defer (chosen)** | Keep realtime + catch-up + snapshot + ntfy | None now |
| B. Background refresh | A WorkManager job every 1–3 h on unmetered Wi-Fi with battery not low: refresh the Today snapshot read-only from the server and post a silent "Updates ready" notice for new subapp versions. Offline writes still wait until the app opens | Medium. Native code uses the session token from Keystore storage (needs a threat-model entry) |
| C. Full native sync | Re-implement outbox push and mirror pull in Kotlin | High. Two implementations of the sync and conflict rules to keep identical |

## 3. Decision

**A.** No background sync for now. The R3 S3 slice is closed as deferred.

## 4. Revisit when any of these holds

1. Today is often stale on open: the D10 check or daily use shows a noticeable jump from snapshot to live data, or *Last start* shows long sync catch-up.
2. Writes made offline sit unsent for long because the app is not reopened (Sync centre shows queued changes older than a day).
3. A feature needs the phone to act without being opened: phone-side departure alerts, calendar-based weather warnings on device calendars (SA-2026-010 W-3, the server cannot see them), or widgets (I-15).
4. Subapp updates are routinely missed because the app is not opened on Wi-Fi.

On revisit, start from option B (read-only refresh), and reconsider C only if offline writes must leave the phone unattended.

## 5. Consequences

- No new permission, plugin or background work. The Refresh plan marks R3 S3 *Deferred* with these triggers; the roadmap lists ADR-016 as a revisit item.
- R3 continues with S4 (actionable EatWell / Contacts nudges).
