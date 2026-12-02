---
id: ADR-015
title: One notification policy for Supra (local notifications, ntfy push, channels, quiet hours, privacy)
status: Accepted
date: 2026-11-28
decided_by: nick
supersedes: []
---

# ADR-015: Notification policy

Accepted by Nick on 2026-11-29, with D1 decided at the same time: ntfy is the single push path for every app and device, because it scales across platforms with no per-platform keys and is UnifiedPush-compatible.

Sources:
- SA-2026-004 (M4, slice S3);
- SA-2026-010 §10 of the redesign spec (interrupt rules);
- Weather & Sky PRD v0.7 §6.4 (budget, quiet hours) and O-6 (ntfy approved by Nick).

## 1. Context
Several apps will notify: Weather warnings and the 7 pm brief, EatWell check-ins, Contacts reach-outs, Today focus and departure prompts. Without one policy each app would invent its own channels, timing and lock-screen behaviour. Supra also has no Google push (no Firebase by design), so server-originated alerts need another path.

## 2. Decisions
| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **Two delivery paths.** **Local notifications** (`notify.post`, Capacitor Local Notifications) for anything the phone knows about. **ntfy** (self-hosted on the mini PC, reached over Tailscale) for anything only the server knows while the phone sleeps, such as NWS warnings and the 7 pm brief. No Firebase. | Keeps Google out of the loop. ntfy is a small single binary that the Weather PRD already planned for. |
| 2 | **Channels** (Android notification channels, created by the shell):<br>• `alerts` (high importance): only time-critical items such as departure-time alerts and NWS warnings<br>• `nudges` (default): actionable prompts such as EatWell check-ins and reach-outs<br>• `briefs` (low): the 7 pm brief and digests<br>• `status` (min): silent<br>An app chooses the channel with `notify.post({ channel })`. `alerts` needs a per-app grant (consent copy "send you urgent alerts"). | The owner can tune each stream in Android settings without muting urgent alerts (spec §10.3). |
| 3 | **Quiet hours**, default 22:00–07:00, set in Settings → Notifications. During quiet hours `nudges` and `briefs` are held until the end of quiet hours (`schedule.at`). Only `alerts` interrupt. | Spec §10.2 strict exception cap; Weather §6.4. |
| 4 | **Budget:** at most one notification per app per channel per 3 hours for `nudges`. A repost with the same `id` replaces the earlier one instead of stacking. Refusals return `RATE_LIMITED` and are logged. | Few, earned notifications. |
| 5 | **Lock-screen privacy:** every notification is `VISIBILITY_PRIVATE` with a public version ("‹App›: new update"), so health, contacts and calendar details show only after unlock. | Spec §10.3. | **Device result (D10 2026-11-29):** Android shows a private notification in full when the phone's lock-screen setting allows sensitive content, and the notification plugin sets no public version. **Nick decided to leave it as is**: the phone's own lock-screen setting governs. Revisit with an in-repo notification poster if lock-screen redaction becomes required.
| 6 | **Permission in context:** `POST_NOTIFICATIONS` is requested the first time the owner turns on a notification-backed feature, after a one-line rationale. It is never requested at cold start. | Spec §10.3. |
| 7 | **Actions and deep links:** a notification may carry up to 2 inline actions and one `superapp://` deep link. Tapping opens the shell, which routes the link (SA-2026-010 route plumbing). Actions call back into the owning app only while it can run, otherwise they open it. | Spec §10.2: actionable only. |
| 8 | **ntfy specifics:**<br>• one secret topic per device, generated at enrolment and stored on the device record;<br>• messages carry a title, a short body and a `superapp://` click URL, never personal details beyond what a lock screen may show;<br>• the server rate-limits as in #4;<br>• the owner installs the ntfy app and subscribes from Settings → Notifications ("Copy subscription"). | Delivery while Supra is closed, without Firebase. |

**Amendment (Nick, 2026-12-02; SA-2026-010 W-7):** NWS warnings and watches from Weather are exempt from the #4 budget, so a watch is never suppressed by an earlier notice. Warnings already use `alerts`; watches stay on `nudges` and are pushed by the server. The exemption is implemented in `server/pb_hooks/lib/notify-core.js` with Weather R1.

## 3. Consequences

- Refresh R3 S4 (2026-12-02): actions for an app that is not running are queued, the app is opened on its deep link, and `notify.action` is delivered once it is active. The shell posts one opt-in nudge of its own (daily reach-out reminder) under the same rules (nudges channel, quiet hours, app-name prefix).
- **Contracts:** `notify.post` gains optional `channel`, `id`, `actions` (≤ 2) and `at` (scheduled), as an additive API minor.
- **Shell:** channel setup at boot (native), a quiet-hours scheduler, and a budget store. Settings → Notifications gets channels, quiet hours and the ntfy subscription.
- **Server:**
  - ntfy is added to `tools/install-windows.ps1` as an NSSM service, bound to localhost and reached through Tailscale Serve;
  - a `notify` hook library posts to ntfy with retry;
  - Weather uses it for warnings and the brief.
- **Threat model:** T-48 (notification spoofing and lock-screen leak).
