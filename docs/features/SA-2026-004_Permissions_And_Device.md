# Feature Name: Permissions and device (M4)

- **Feature ID:** SA-2026-004
- **Version:** 0.2   · **Status:** Approved   · **Date:** 2026-11-28 (decisions 2026-11-29)
- **Owner(s):** Qz   · **T-Shirt Size:** L (four slices)
- **RICE:** R:1 | I:3 | C:80% | E:1.5 = 1.6
- **Unblocks:** Weather & Sky R1 (SA-2026-011: `device.location`, `notify.post`, ntfy), Supra refresh R3 (notifications, device calendars), ADR-012 #4 Message hand-off (external app launch)

## 1. Executive Summary
### 1.1 Problem
Subapps can't yet use the phone:
- no location, contacts, notifications, share, external app launch or file pick;
- the owner has no single place to see and revoke what each app may do;
- permission decisions live only on the phone.

### 1.2 Solution
Complete the capability map from the spec (§Permissions and native capabilities, v1 column):
- everything goes through the existing `CapabilityBroker` and consent sheet;
- a **Permissions centre** shows and revokes grants;
- grants are mirrored to the server's `grants` collection;
- **notifications** follow one policy (ADR-015): local notifications on the phone, plus self-hosted **ntfy** push from the mini PC;
- share in and out;
- **phone apps** (e.g. Netflix) launch from Supra.

### 1.3 KPIs
- P1: every capability call is either answered or refused with a logged code. Refusals are `SCOPE_DENIED`, `PERMISSION_DENIED` or `UNAVAILABLE`; 0 unhandled exceptions in Diagnostics over two weeks.
- P2: Permissions centre → revoke takes effect at once (the app's session ends) in 100% of tests.
- P3: Weather R1 can start with no further shell work.

### 1.4 Hypothesis
One consent sheet and one Permissions centre make the owner comfortable granting more capabilities, so subapps can replace single-purpose phone apps.

## 2. Functional Specification
### 2.1 Acceptance criteria (spec M4) → tests
| Criterion | Test |
| :-- | :-- |
| A subapp without `device.contacts.read` in its manifest gets `SCOPE_DENIED` | unit `permissions.test.ts` (exists); e2e `shell.spec.ts` "undeclared scopes are denied and logged" (exists); S2 adds the device-contacts path |
| Revoking a scope ends the session | e2e "revoking a permission in the Permissions centre ends the app's session" (S1) |
| Netflix launches from the launcher | unit `launcher.test.ts` (S1); e2e Phone apps row (web: logged, not launched); **manual on the Pixel** (D10) |

### 2.2 Slices (each a PR with a working APK)
| Slice | Scope | Needs |
| :-- | :-- | :-- |
| **S1 Launch and control** | `launcher.open` + **Phone apps** on the Apps tab (Netflix, and the apps Message hand-off needs); `device.info`, `device.battery`, `device.network`; **Permissions centre** (per app, per scope, revoke, "Allow once" shown as session-only); grants mirrored to the server `grants` collection; `sys.capabilities` reports what this device can do | `@capacitor/app-launcher`; `<queries>` entries |
| **S2 Location and contacts** (built 2026-11-29) | `device.location` (consent + `ACCESS_FINE/COARSE_LOCATION` asked in context; denied permanently → deep link to Android settings); `device.contacts.list` (read only, consent + `READ_CONTACTS`) | `@capacitor/geolocation`, `@capacitor-community/contacts` |
| **S3 Notifications** (ADR-015) (built 2026-11-29) | `notify.post` / `cancel` / `badge` via local notifications, with channels and quiet hours; `POST_NOTIFICATIONS` asked when the first notification-backed feature is turned on, never at cold start; lock-screen versions are redacted; **ntfy** on the mini PC for server-originated push (Weather warnings, 7 pm brief) | `@capacitor/local-notifications`; ntfy in `tools/install-windows.ps1` |
| **S4 Share and files** (built 2026-11-29) | `nav.share` (share out); share **in** (`SEND` intent → choose an app whose manifest declares the intent); `files.pick` (Android photo picker / SAF), `files.upload` to a new `core_files` collection, `files.getUrl` (short-lived file token) | `@capacitor/share`, `@capacitor/camera`; migration `core_files` |

### 2.3 Out of scope
Call log, SMS, usage stats, Drive API, background tasks / WorkManager (Refresh R3), device calendars (ADR-013 #2, Refresh R3).

## 3. UI/UX
- **Consent sheet** (exists): "‹App› wants to ‹action›", with Allow / Allow once / Deny. The Android permission is asked right after Allow, never before.
- **Permissions centre** (Settings → System → Permissions):
  - One row per app, each with its granted scopes and the decision (Allowed / This session only / Denied). The Android permission state is shown when relevant.
  - **Revoke** ends the app's session at once and the next call asks again. **Reset all for this app** clears every decision.
  - Health has a link to Health Connect.
- **Phone apps** (Apps tab, below Supra apps): tiles for installed phone apps from the allowlist (§4.3), e.g. Netflix. Missing apps are hidden. Tapping one launches it.
- **Notifications:** Settings → Notifications has channels and quiet hours (ADR-015). Phase S3.

## 4. Technical Overview
### 4.1 Grant flow (spec, unchanged)
`manifest declares X` → `user decided for this app` (consent sheet) → `Android runtime permission` (broker, asked in context) → store locally (`grants.v1` pref) **and mirror to the server `grants` collection** (`device`, `appId`, `scope`, `decision`, `decidedAt`; unique per device+app+scope). "Allow once" is never stored or mirrored.

### 4.2 Broker
Every native call stays in `apps/shell/src/native/CapabilityBroker.ts` (lint-enforced). Handlers in `bridge/device-handlers.ts` call broker ports, so the browser build answers `UNAVAILABLE` where the web has no equivalent.

### 4.3 External apps (`apps.launch`)
- Android 11+ package visibility means each launchable package must be listed in the manifest's `<queries>`.
- **Allowlist (S1):**

  | App | Package |
  | :-- | :-- |
  | Netflix | `com.netflix.mediaclient` |
  | YouTube | `com.google.android.youtube` |
  | Spotify | `com.spotify.music` |
  | Google Maps | `com.google.android.apps.maps` |
  | Gmail | `com.google.android.gm` |
  | Messages | `com.google.android.apps.messaging` |
  | Signal | `org.thoughtcrime.securesms` |
  | WhatsApp | `com.whatsapp` |
  | Phone | `com.google.android.dialer` |

- `launcher.open({ target })` accepts an allowlisted package id or a `https:` / `tel:` / `sms:` / `mailto:` / `geo:` URL. Anything else returns `INVALID_PARAMS`.
- `device` (cast to another device) waits for M5.

### 4.4 Data
- `grants` (exists, M1 migration): owner-only, mirrored from the phone.
- `core_files` (S4): file field with a 25 MB cap, owner-only, served with PocketBase file tokens.

### 4.5 Instrumentation
Every refusal is logged with app id, method and code (existing router). Logged events:
- `launcher.opened` with the target kind (package or scheme) and **no URL**;
- `grants.mirrored` and `grants.mirror_failed`.

## 5. Security & Privacy
- `THREAT_MODEL.md` §C.5 adds T-44 to T-49: launch abuse, grant mirror tampering, location precision, contacts exfiltration, notification spoofing / lock-screen leak, shared-in content.
- **Data inventory delta:**
  - grants on the server;
  - `core_files` (S4);
  - no location or contacts are stored by the shell. Apps store what they read only in their own collections.

## 6. Non-Functional
- A consent sheet appears within 100 ms of the call.
- `launcher.open` returns within 500 ms.
- The Permissions centre lists up to 50 apps × 20 scopes without jank.

## 7. RAID Log
| Type | Item | Owner |
| :-- | :-- | :-- |
| **Decided (Nick, 2026-11-29)** | D1: **ntfy is the single push path for everything** server → device. Nick asked for one option that scales across everything, and ntfy wins over Firebase on that:<br>• the same self-hosted service reaches Android, desktop and web (and iOS through the ntfy app), with no per-platform keys or Google project;<br>• it is UnifiedPush-compatible, so Supra can later receive pushes itself through a UnifiedPush connector with no server change;<br>• every app and every alert type uses the same `notify` hook library (ADR-015 #8). | Theo |
| **Decided (Nick, 2026-11-29)** | D2: the §4.3 allowlist is approved. It is only for outside phone apps (Netflix etc.). Supra subapps are not on it and keep opening inside Supra as now. Subapps may still call `launcher.open` with consent, limited to this list and the safe URL schemes | Qz |
| **Decided (Nick, 2026-11-29)** | D3: contacts plugin `@capacitor-community/contacts`, read-only use | Mara |
| **Decided (Nick, 2026-11-29)** | D4: `core_files` limit 25 MB per file, owner-only | Priya |
| Risk | Community contacts plugin lags Capacitor majors | Jules |
| Risk | ntfy delivery depends on the ntfy app staying allowed in the background (battery optimisation) | Theo |

## 8. Release & Operations
Each slice ships a debug APK and a D10 device check:
- S1: Netflix launches; a revoke ends the session.
- S2: location fix; contacts list.
- S3: a notification arrives, quiet hours hold, ntfy push arrives.
- S4: share in and out, photo pick.

## 10. Governance
- **Sign-off:** Qz, Anansi, Jane, Mara, Priya, Russ, Theo, Nick.
- **DoD:** §2.1 green in CI, plus manual D10 checks per slice.

## Appendix: Change Log
- 0.1 (2026-11-28): initial; slices S1–S4; decisions D1–D4 for Nick.
- 0.6 (2026-12-03): Sprint P2-1 fix built (Jules): the `files.upload` schema now holds a whole 25 MiB file (`dataBase64` up to 34,952,536 characters; it stopped at 20,000,000, about 15 MB). The limit lives once in `packages/contracts/src/files.ts` (26,214,400 bytes, the same as `core_files.file.maxSize`) and the schema, SDK and shell all use it. A larger upload is refused with "Files are limited to 25 MB (26,214,400 bytes)." (the SDK refuses it before sending). A picked file over the limit is no longer dropped silently: the app still gets only the files that fit, and the shell shows the owner the same message. Tests at the boundary: 24 MiB accepted, 26 MiB refused (contract, SDK, shell, E2E). Pixel check pending (D10).
- 0.5 (2026-11-29): S4 built.
  - **Bridge API 1.4:** adds `files.get`, because subapp images allow only `data:` and `blob:` sources, so a server link can't be displayed. SDK 1.4.0 adds `sa.files`, `sa.nav.share` and `sa.onShare`.
  - **Pick:** `files.pick` uses the shell's own file input, which opens Android's photo or document picker; up to 10 files, 25 MB each.
  - **Upload:** `files.upload` goes through the owner-only `POST /api/sa/files` into `core_files`, which gains a `name` field and a 25 MB limit. The shell stamps the calling app's id.
  - **Read back:** `files.get` and `files.getUrl` are limited to the app's own files; `getUrl` returns a short-lived token link.
  - **Share out:** `nav.share` opens Android's share sheet; https links only.
  - **Share in:** an Android SEND intent filter (text, images, PDF) feeds the in-repo `ShareInPlugin.kt`. The shell then shows "Share to…" with the apps that declare `share.receive` for every type in the share, and delivers `share.received` when the chosen app is active.
- 0.4 (2026-11-29): S3 built. Phone:
  - Bridge API 1.3: `notify.post` gains channel, id, actions (≤ 2) and `at`; new consent scope `notify.alerts`; SDK 1.3.0 `sa.notify`.
  - Policy: app-name prefix, quiet hours 22:00–07:00 (Settings), one new nudge per app per 3 h, private lock-screen visibility, deep links to the app's own screens only.
  - Android channels `alerts` / `nudges` / `briefs` / `status`; `POST_NOTIFICATIONS` asked at first post; taps open the deep link and actions reach the running app.

  Server: ntfy 2.38.3 as a Windows service on localhost, published on the tailnet at :8443; a per-device secret topic (`core_devices.ntfy_topic`, hidden); `lib/notify-core.js` `pushToOwner`; routes `/api/sa/notify/subscription` and `/api/sa/notify/test`.
- 0.3 (2026-11-29): S2 built: `device.location` (coarse 0.01° / ≥ 1 km unless `highAccuracy`; Android permission asked at use; Settings help text when off) and `device.contacts.list` (read-only; search by name, email or phone digits; query required above 500 contacts; ≤ 200 per call; counts-only logs).
- 0.2 (2026-11-29): D1–D4 decided by Nick (ntfy as the single push path; allowlist for outside apps only; contacts plugin; 25 MB); ADR-015 accepted.
