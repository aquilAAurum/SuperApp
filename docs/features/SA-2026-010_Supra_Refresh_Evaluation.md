# Feature Name: Supra refresh (evaluation of the UI & Architecture Redesign Specification)

- **Feature ID:** SA-2026-010
- **Version:** 0.6   · **Status:** Approved   · **Date:** 2026-11-28
- **Owner(s):** Qz (product), Jane (design), Russ (shell/server), Priya (security)   · **T-Shirt Size:** XL (whole spec) / M (Option A)
- **Source:** *Supra Super App: UI & Architecture Redesign Specification* (11 pages, Nick, 2026-11-28)
- **Sequencing:** starts after the current Contacts, Weather and EatWell work is completed

This document checks the spec against how Supra is built today (`main` at db8030e), lists the issues that would come up, and offers three ways to implement it. **Nick's decisions (2026-11-28) are in §6.** Option B is approved. ADR-012 and ADR-013 were accepted by Nick on 2026-11-28. Build starts after the current Contacts, Weather and EatWell work.

## 1. Executive Summary

The spec's product direction fits what Today already does: one scroll, an agenda at the centre, people to reach, glance cards, and quick add. About 60% of it is a **visual and interaction refresh** that the current Svelte shell can absorb in one to two sprints with no architecture change.

The remaining 40% is written as if Supra were a **native Kotlin app** (Room, WorkManager, `Dispatchers.IO`, Baseline Profiles, R8, `TouchDelegate`, AICore). Supra is a Capacitor WebView shell with sandboxed subapps (ADR-002, ADR-003). Those items are still possible, but each one is a **native plugin** with its own security review, and a few would conflict with accepted ADRs.

It also assumes subapps that **do not exist yet**:
- **Hello** is a demo subapp, not a messaging app.
- **Local News** and **Calendar** have no code.
- **Family** categories (spouse, kids) need shared data between users, and PocketBase rules today are strictly owner-only.

**Recommendation:** Option B (§5), the refresh plus the Andon actions and device-calendar ingestion, delivered in three releases. Travel/traffic, widgets, the status-bar chip, family lanes and natural-language parsing go to a later phase, each behind its own ADR.

## 2. What already exists (the spec builds on these)

| Spec idea | Supra today | Gap |
| :-- | :-- | :-- |
| Single continuous scroll, no paging (§1) | Today is one scroll; *People to reach* is already a horizontal strip | None; keep |
| 4 zones (§1, §4) | Now card, People to reach, Agenda, Apps + Sync centre/Diagnostics buttons | Strip the buttons, restyle; see issue I-1 on zone count |
| Local-first optimistic writes (§6.1) | Encrypted SQLCipher mirror + outbox (ADR-004); writes apply locally, then sync with a 250 ms debounce | Measure the frame budget on-device; no rewrite needed |
| Live subapp tiles (§4.6) | `core_glances` cards projected on the server (ADR-011); EatWell intake already projected | Add Contacts "N due" and Weather glances; render tiles from glances |
| Subapp fault isolation, cached fallback (§7.2) | Subapps run in sandboxed iframes; Today never runs subapp code; glances are data | Already satisfied by design. Tiles read synced glances, so there is no 100 ms subapp call to time out |
| Health Connect (§8.2) | ADR-010 accepted: `device.health.*`, aggregates only, never stored on Today | Change tokens are a plugin change; see I-9 |
| Contacts cadence and touch log (§4.3) | Contacts subapp has "log a touch"; reach-out due dates projected into `core_agenda` | Bottom sheet on Today needs a shell → Contacts write path (I-4) |
| Settings holds system tools (§5) | Settings has server URL, health toggle and subapp versions; Sync centre and Diagnostics are separate screens | Move entry points only |
| Lock-screen privacy (§10.3) | No notifications yet (M4 backlog) | Design them private from the start |

## 3. Issues found

Severity: **High** means it blocks or conflicts with an accepted decision, **Med** needs a decision before build, and **Low** is a fix inside the work.

### Product and scope

- **I-1 (Med) The zone count is inconsistent.** §1 caps Today at four zones: Context Bar, Andon Queue, Agenda and Dock. §4 then numbers Zone 1 as Free Time, Zone 2 Andon, Zone 3 Agenda and Zone 4 News + Dock. On top of those sit a context bar, Hello banners and a Local News card, which makes five or six bands. *Proposal:* the header is chrome and does not count. The zones are (1) Now/Free time, (2) Exceptions (people + priority messages), (3) Agenda, (4) Digest + Dock.
- **I-2 (High) Hello is not a messaging app.** "Unread direct messages", "Message in Hello", "pinned contacts" and "0 unread" all assume a chat product. `subapps/hello` is the bridge demo. Android does not let a third-party app read SMS, Signal or WhatsApp threads, except through notification capture, which the spec itself defers to Phase 2. *Options:*
  - (a) Drop the Hello surfaces from this release.
  - (b) Make "Message" hand off to the contact's preferred channel. Contacts already routes channels (ADR-007), so this opens SMS, Signal or WhatsApp with the number filled in.
  - (c) Build Hello as a real messaging product, which is a separate feature.
  - *Recommend (b) now, and (c) only if wanted.*
- **I-3 (High) Local News and Weather have no subapp or data source.** The repo has no weather work yet. If Weather is being built elsewhere, its output should be a `core_glances` card (`app_id: weather`) so Today reads it like EatWell. The news card needs a source (RSS feeds or a news API) fetched **by the mini PC** on a cron and stored as glances. That keeps the phone's location and reading habits off third-party servers and makes the card work offline. It needs an ADR covering source choice, location precision (city level) and retention.
- **I-4 (Med) Inline actions write another app's data.** "Log Touchpoint" on Today writes a Contacts interaction. ADR-011 deliberately limits the shell to completing its **own** items (`assertAppOwns`). *Options:*
  - (a) The shell sends a typed intent over the bus and Contacts performs the write. This is cleanest but needs the M5 bus.
  - (b) Add a narrow, audited shell capability `contacts.logTouch` on the server: a hook validates and writes the interaction and the projection updates.
  - *Recommend (b) as an ADR-011 amendment, so it is not blocked on M5.*
- **I-5 (High) The family categories need shared data that does not exist.** Spouse, Kid 1, Kid 2 and Shared Family Events require either several users sharing calendars or one owner tagging items by person. Every collection is owner-only today, and opening that up is a security model change (Track F). *Recommend:* phase 1 uses **single owner + category tag**. Items carry a `category` (you / partner / kid1 / kid2 / family / fyi) chosen by the owner. That is enough for the colour channel and the filter chips. Real multi-user sharing gets its own ADR later.
- **I-6 (Med) Travel and traffic need a paid API and location.** "When to leave", prep-start traffic pulls and Navigate need a routing provider (e.g. Google Routes, which is billed), the device's location (`device.location` is declared but not built, M4), and the event's address. The API key must stay on the mini PC (as `core_integrations` already does for Claude), and the phone asks the server. Navigate is an external launch (`google.navigation:` intent, M4). *Recommend:* a later phase. Phase 1 can parse `+25m drive +10m prep` into a fixed lead-in with no traffic lookups.
- **I-7 (Low) The "27d+ overdue (5)" header hides real differences.** It works today only because every imported contact shares one date (seen on device 2026-11-28). With real data, counts differ. *Proposal:* header "People to reach · 5 overdue", oldest first, days shown only on the bottom sheet. Also decide how contacts with no logged touch count: overdue, or "not yet scheduled".

### Architecture and platform

- **I-8 (High) The native-only items are mapped onto a WebView app.** §6–§8 name Room, WorkManager, `Dispatchers.IO`, Baseline Profiles, R8 full-mode, `TouchDelegate` and AICore. In Supra:
  - **Room → already SQLCipher** through the Capacitor plugin (ADR-004). Keep it.
  - **WorkManager** for unmetered/battery-not-low subapp updates and background sync is valid, but it needs a small Kotlin plugin. Today, subapp updates are checked on app open and by hand (ADR-009); there is no 6-hour poll to replace.
  - **`Dispatchers.IO`, Baseline Profiles, R8** only affect native code. Supra's cold start is dominated by WebView start-up and JS bundle parsing.
  - **`TouchDelegate`** → CSS padding gets the same 48 dp hit area.
- **I-9 (Med) The 400 ms cold start is unlikely in a Capacitor shell.** WebView start-up alone is typically 300–600 ms on current Pixels. *Options:*
  - (a) Measure first (on-device trace) and set the budget from data.
  - (b) Paint a cached Today snapshot immediately from the mirror, which is perceived start-up.
  - (c) A native Today screen, which would be a rewrite and is not recommended.
  - *Recommend (a) + (b)*, with the release gate written as "first meaningful paint < 400 ms after the WebView is ready; total cold start measured and tracked".
- **I-10 (High) LWW conflicts with ADR-004.** §7.3 asks for **last-write-wins with monotonic timestamps** for discrete actions. ADR-004 uses version checks (`baseVersion`) and surfaces conflicts in Sync centre, so nothing is silently lost. Append-only ledgers for cumulative data (calories, water) already match how EatWell entries work: each log is its own record. *Recommend:* keep ADR-004. Allow LWW only for fields where losing an older value is harmless (e.g. a focus block's title), listed per field in an ADR-004 amendment.
- **I-11 (Med) Push-driven sync means FCM.** Waking the phone from the server needs Firebase Cloud Messaging, which means a Google project, a server key on the mini PC and a Google dependency. Today Supra uses PocketBase realtime (SSE) while the app is open, plus catch-up on open. *Options:*
  - (a) Keep realtime + catch-up, and add a WorkManager periodic sync on unmetered networks.
  - (b) Add FCM data messages (content-free pings only).
  - *Recommend (a)*. Choose (b) only if departure alerts must fire while the app has not been opened.
- **I-12 (Low) Protobuf/MessagePack is not worth it here.** Sync payloads are small JSON, and Tailscale Serve can gzip responses. Binary formats would add a schema toolchain to PocketBase's JS hooks and the bridge contracts (Ajv). *Recommend:* reject. Add response compression and measure bytes per sync instead.
- **I-13 (Med) Device-to-device migration conflicts with the encryption design.** The SQLCipher key lives in the Android Keystore, which is hardware-bound and does not transfer, so a copied database would not decrypt. The server is the source of truth, so migrating to a Pixel 11 is: install, sign in, sync. *Recommend:* drop the D2D item and keep `allowBackup` off for the mirror.
- **I-14 (Med) On-device natural-language parsing.** AICore (Gemini Nano) availability and its API are device- and version-gated. *Recommend:* v1 is a **deterministic grammar** covering times, durations, `+Nm drive/prep`, calorie amounts, "call/ping <name>" matched against Contacts, and quick chips. It is fully local and testable. An LLM fallback via AICore or the M6 Claude route can come later behind a setting.
- **I-15 (Med) Widgets and the status-bar chip are native surfaces showing private data.**
  - **Home/lock-screen widgets** need a Kotlin AppWidget (Glance) reading a small snapshot the shell writes. The snapshot is plaintext outside SQLCipher, so it must hold only what the widget shows, and lock-screen versions must redact.
  - The **status-bar chip** (dynamic small-icon bitmap on an ongoing notification) is feasible with `IconCompat.createWithBitmap`. It is opt-in and needs `POST_NOTIFICATIONS`.
  - Both are plugin work; schedule them after M4 notifications.
- **I-16 (Low) Calendar ingestion is easiest through Android's `CalendarProvider`.** It reads every calendar already synced to the phone (Google and Outlook accounts) with no OAuth and no server secrets. Microsoft Graph or the Google API would add tokens to the mini PC. *Recommend:* use `CalendarProvider`, read-only, with events kept only on-device: mirrored into the local store, never synced to the server. Write-back stays a later decision.

### Design system

Contrast was computed for the proposed palette (WCAG 2.1, normal text needs 4.5:1):

| Pair | Ratio | Verdict |
| :-- | :-- | :-- |
| text-primary `#F1F5F9` on card `#131822` | 16.2 | Pass |
| text-secondary `#94A3B8` on card | 6.9 | Pass |
| accent `#3B82F6` on card (text/links) | 4.8 | Pass |
| **white on accent `#3B82F6`** (active day pill, CTA, `+`) | **3.7** | **Fail for text**. Use `#2563EB` (about 5.2:1 with white) or dark text on `#3B82F6` (5.3:1) |
| health `#10B981` / contacts `#F59E0B` / cyan `#06B6D4` on card | 7.0 / 8.3 / 7.3 | Pass |
| **news/FYI violet `#8B5CF6` on card** | **4.2** | **Fail for text**, passes 3:1 for icons/bars. Lighten to about `#A78BFA` for text |
| rose `#F43F5E` on card | 4.8 | Pass |
| FYI text at 75% opacity: primary / secondary on canvas | 10.0 / 4.7 | Pass, but secondary is close to the 4.5:1 line |

- **I-17 (Med) Fix the two failing pairs above** before tokens v2 ships. The CI axe check would catch them anyway.
- **I-18 (Low) "Pure #000000 status bars".** The status bar sits over the WebView's safe-area inset; painting it black is a one-line native setting. The OLED saving is real but small, so keep it.
- **I-19 (Low) Motion.** Shared-element transitions of 200–250 ms and swipe-to-resolve must respect *Reduce motion*, and the swipe needs a visible button alternative for the axe/keyboard path. The spec's 24 px edge dead zone covers the system back gesture.

## 4. Spec items by fit

| Fit | Items |
| :-- | :-- |
| **Do as written** (shell only) | Compact header + silent sync indicator; slim week strip; tokens v2 (with I-17 fixes); translucent badges; settings relocation; collapse "Nothing planned" into one open-window bar; tabular numerals; 2-line clamp + "First L." names; intentional collapse / inbox-zero states; viewport containment (`overflow-x: clip`, contained carousel); 48 dp targets; 130% font scale |
| **Do with a small decision** | Bottom sheet "Log touch" (I-4); "Block 2h focus" split; suggestion blocks Accept/Dismiss (ADR-011 amendment: suggestions are local, not synced, until accepted); Contacts/Weather/News glances on live tiles (I-3); category tag + filter chips (I-5 phase 1); quick-add grammar + chips (I-14) |
| **Needs a native plugin + ADR** | Device calendars (I-16); notifications + channels + quiet hours (M4); WorkManager sync/updates (I-8, I-11); widgets (I-15); status-bar chip (I-15); haptics on swipe (plugin already installed) |
| **Needs external services + ADR** | Weather/News sources (I-3); routing/traffic + Navigate (I-6); FCM (I-11, optional) |
| **Recommend not doing** | Protobuf/MessagePack (I-12); D2D database transfer (I-13); blanket LWW (I-10); Baseline Profile/R8 as a start-up fix (I-9); native rewrite of Today |

## 5. Implementation options

### Option A: Visual refresh only (about 1–2 sprints, size M)
- **Scope:** everything in "Do as written". Live tiles cover only what glances already provide (EatWell), plus Contacts "N due", which the shell computes from `core_agenda`.
- **ADRs:** none new; tokens v2 recorded in the design brief.
- **Risk:** low. It changes no data model, permissions or network behaviour.
- **Leaves out:** inline actions, calendars, notifications, news.

### Option B (recommended): Refresh + Andon actions + device calendars (about 3 releases, size L)
- **R1 "Clean field"** = Option A, plus the I-17 colour fixes and the 27-day header fix (I-7).
- **R2 "One-tap resolution":**
  - Log touch bottom sheet (I-4b)
  - Message hand-off through the contact's preferred channel (I-2b)
  - Accept/Dismiss suggested blocks
  - Focus split chips
  - Quick-add grammar + context chips (I-14)
  - Category tag + filter chips (I-5 phase 1)
  - Weather + News glances fed by mini PC crons (I-3)
- **R3 "Zero-open":**
  - `CalendarProvider` read-only plugin (I-16)
  - M4 notifications: channels, quiet hours, private lock-screen versions, actionable EatWell/Contacts nudges
  - WorkManager unmetered sync (I-11a)
  - Cold-start measurement + snapshot paint (I-9)
- **ADRs:** ADR-012 Today v2 (zones, suggestions, shell write capability); ADR-013 External calendars (on-device only); ADR-014 Digest sources (weather/news on the mini PC); ADR-015 Notification policy; ADR-004 amendment (LWW fields).
- **Risk:** medium. New permissions (calendar, notifications) get consent sheets (ADR-010 pattern) and threat model entries.

### Option C: Full spec (multi-quarter, size XL)
- **Scope:** Option B plus travel/traffic and Navigate (I-6), widgets and the status-bar chip (I-15), multi-user family sharing (I-5 phase 2), FCM push (I-11b), on-device LLM parsing (I-14), and Hello as a real messaging app (I-2c).
- **ADRs:** five or more, including a security model change for sharing and a paid API.
- **Risk:** high. Three new external dependencies (routing API, FCM, possibly AICore), a plaintext widget snapshot, and cross-user data.

### Comparison

| | A | B | C |
| :-- | :-- | :-- | :-- |
| Time-to-exit gain (§North Star) | Moderate: less clutter | High: triage without opening subapps | Highest: zero-open widgets and alerts |
| New permissions | None | Calendar, notifications | + location, background, possibly FCM |
| External services | None | Weather/news feeds (from the mini PC) | + routing API, FCM |
| Accepted ADRs touched | None | ADR-011 (amend), ADR-004 (amend) | + owner-only security model |
| Reversible | Fully | Per release | Hard (sharing, paid API) |

## 6. Decisions (Nick, 2026-11-28)

| # | Question | Decision |
| :-- | :-- | :-- |
| 1 | Hello (I-2) | **Deprecate Hello.** It is removed from the launcher, the dock and Today. The bundle stays only as the bridge test fixture used by E2E handshake tests and is never published to phones. "Message" on a contact hands off to the contact's preferred channel (ADR-007). Recorded in ADR-012. |
| 2 | Weather and News (I-3) | **Confirmed.** Weather is built separately and publishes a `core_glances` card (`app_id: weather`). News is fetched on the mini PC and published the same way. Sources are chosen in ADR-014 (written for R2). |
| 3 | Family (I-5) | **Self-tagged categories first** (single owner tags each item), then **publish to a two-way calendar later**. Recorded in ADR-013. |
| 4 | Native-only items (I-8, I-9) | **OK.** Map them to WebView equivalents or plugins as in §3. Start-up is measured first, then a cached Today paints immediately. |
| 5 | Conflicts with accepted ADRs (I-10, I-13, I-4) | **No change to accepted decisions.** Keep ADR-004 conflict handling (no blanket LWW) and drop phone-to-phone DB transfer. The one change is the narrow shell "log touch" capability, recorded as an ADR-011 amendment in ADR-012. |
| 6 | Contrast fixes (I-17) | **Approved.** Filled controls use `#2563EB` with white text, and violet text uses about `#A78BFA`. Tokens v2.0.0 replace the green `#1f7a43`. |
| 7 | Option | **Option B**, in three releases (plan: `docs/sprints/refresh/Refresh_Plan.md`). |
| 8 | Contacts with no logged touch (I-7) | **Overdue.** They start in an **Aging** pile. Anything overdue for more than 7 days moves to a **Stale** pile. Rule in ADR-012 #8. |

## 7. Sequencing

Starts after the current Contacts, Weather and EatWell work is completed. Two dependencies on that work:
- Contacts' "log a touch" and cadence rules must be final before R2's bottom sheet.
- Weather's output format must be agreed (glance card) before R2's digest card.

R3 overlaps M4 (permissions and notifications) and should be planned together with it.

## 8. Alignment with the Weather & Sky PRD

Source: `aquilAAurum/weather` `docs/SA-2026-011_Weather_And_Sky.md` (v0.8, 2026-12-02; that repository is the PRD's source of truth, and the subapp will be built in this repo as `subapps/weather`). W-1 to W-6 were found against v0.6; W-7 to W-9 record Nick's decisions on v0.8. SuperApp branch `ccr-b6f4252b-diy5dh` holds a superseded v0.6 copy under the old ID and is not to be merged.

| # | Finding | Proposed resolution |
| :-- | :-- | :-- |
| W-1 | **Feature ID collision.** The Weather PRD uses SA-2026-009, which is Today home here. It also proposes "SA-2026-010 Agenda", which is this document's ID. | Weather is now **SA-2026-011** (PRD v0.7, `aquilAAurum/weather`). No separate Agenda PRD is needed (see W-2). |
| W-2 | The Weather PRD (§7.1) says no agenda exists and proposes `core_agenda_events`. Since then **`core_agenda` exists** (ADR-011). | The weather guard reads `core_agenda`. The fields it needs are added there: `location`, rounded `lat`/`lon`, `trip_to_lat`/`trip_to_lon`, and an `activity` hint (`outdoor`, `travel`, `indoor`, `unknown`). This is additive, through an ADR-011 amendment. |
| W-3 | **Calendar source conflict.** Weather O-3 had Google Calendar read on the server; ADR-013 #2 keeps device calendars on the phone. | **Decided (Nick, 2026-11-28): option (b).** Device calendars stay phone-only. Their weather conflicts are checked on the phone with the same rules; the server checks Supra items in `core_agenda` only. Weather PRD v0.7 §7.1, §7.5. |
| W-4 | Today needs a weather tile and digest (ADR-012 #7). The Weather PRD defines no `core_glances` output. | Weather's server refresh projects a `weather/now` glance (temperature, condition, active alert headline, source and time), the same as EatWell's intake projection. Added to Weather R1. |
| W-5 | Weather R1 depends on M4 (`device.location`, `notify.post`) and self-hosted ntfy, none of which are built. | **Decided (Nick, 2026-11-28): no Weather code until M4.** Build M4's location and notifications **before** Weather R1. ADR-015 (notification policy, Refresh R3) adopts ntfy and the Weather PRD's quiet hours and budget, so there is one policy for all apps. |
| W-6 | Weather says "same token set as EatWell" and puts outlier lists in Diagnostics. | Inherits tokens v2 (ADR-012 #2). Diagnostics is reached from Settings. No conflict. |
| W-7 | Weather's watches and other server notices share ADR-015 #4's one-per-app-per-3-h budget, so a watch could be suppressed by an earlier notice. | **Decided (Nick, 2026-12-02):** NWS warnings and watches are exempt from the budget (ADR-015 #4 amended). Quiet hours stay phone-only; Weather's server applies its own (`weather_settings`). |
| W-8 | ADR-012 #7 marks a glance stale only after its day, but weather is stale after 2 h. | **Decided (Nick, 2026-12-02):** Weather refreshes every 15 min, so the `weather/now` glance stays current; no freshness field on `core_glances`. |
| W-9 | No one can check device-calendar events against the weather: subapps cannot read device calendars, and Today runs no subapp code. | **Decided (Nick, 2026-12-02):** Weather publishes the forecast for today and tomorrow in 15-min slots with outdoor/drive verdicts in a new core collection `core_forecast`; Today matches Supra items and device-calendar events to the slots on the phone. Needs a `core_forecast` migration and an ADR-012 #7 amendment (Today reads `core_forecast` as well as `core_glances`), both with Weather R1. |

## 9. Re-check against revisions 0–7 of the spec, and what is left (2026-12-02)

Nick shared all eight drafts of the redesign specification (four to eleven pages; revisions 5 and 6 are identical). Revision 7 is the 11-page document this evaluation was written against, and it contains every item from the earlier drafts except two that it deliberately reversed: the **live time needle** on a timeline (revision 7 drops timeline bars on Today) and a **visible "Synced" pill** (revision 7 hides sync when healthy). Both reversals match what was built. **No new requirement** appears in the drafts, so §6's decisions stand.

### 9.1 Disposition of every revision 7 item

**Built** means on `main` as of PR #52. **Verify** means believed built but not yet confirmed on the Pixel. Items marked **P2-n** are scheduled in [`Phase_2_Plan.md`](../sprints/phase-2/Phase_2_Plan.md).

| Spec § | Item | Disposition |
| :-- | :-- | :-- |
| 1 | Continuous scroll, contained people carousel, four zones | Built (R1) |
| 2 | 5S: utilities moved to Settings, open hours collapsed, thumb-zone actions, fixed domain colours, "First L." names, one threshold header, standard tile anatomy, auto-surfacing and auto-collapse, pull-only news, neutral surfaces until a breach | Built (R1, R2) |
| 3 | Tokens (canvas, card, elevated, hairline, text, cobalt, domain hues), translucent badges | Built: tokens v2.0.0 with the I-17 contrast fixes |
| 3.1 | Two-channel encoding (category colour + subapp glyph; solid vs dashed for commitment vs FYI) | Built for self-tagged categories (ADR-013 #1); multi-person family data **Later** (I-5 phase 2) |
| 4.1 | 44 dp header, silent sync indicator, slim week strip | Built (R1); week paging added after the phone check |
| 4.2 | Free time card, *Block 2h focus* split | Built (R1) |
| 4.3 | People to reach, de-duplicated header, bottom sheet with Log touch and Message | Built (R1, R2 S1); Hello banner **dropped** (Hello deprecated, §6 #1) |
| 4.4 | Dense chronological stack, collapsed open window, suggested blocks with Accept/Dismiss, Week filter chips | Built (R1, R2 S2) |
| 4.4 | Week view **parallel lanes** for simultaneous commitments; FYI as top-of-hour strips | **Next**, after P2-5 (Nick, 2026-12-02, E-1; Week is a list today) |
| 4.5 | `+25m drive +10m prep` parsing | Built (R2 S2, saved as a buffer block) |
| 4.5 | Leave-by lead-in, preset chips, prep-start traffic pull, Navigate at departure | **P2-4** with **fixed** drive and prep times (Nick, 2026-12-02); no prep-start traffic pull |
| 4.6 | Capped news card (2 headlines), live tiles | Built (R2 S3); Weather tile built with Weather R1 (PR #55) |
| 5 | Five-slot dock, Settings relocation, inbox-zero collapse | Built (R1) |
| 6.1 | Local-first writes, exception-only sync telemetry | Built (ADR-004, R1); one-frame write budget **P2-1** (measure): Diagnostics → Last write shows the time from a Done tap to the next frame (built 2026-12-03); the number is recorded from the Pixel |
| 6.2 | Swipe-to-resolve with haptic tick | Built for own tasks (R2 S1); people strip uses the sheet instead (scroll conflict) |
| 6.2 | Tile → subapp shared-element transition (200–250 ms) | **Next**, after P2-5 (polish, E-1; Reduce motion respected) |
| 6.3 | Actionable notifications (Log, Mark reached, Snooze) | Built (R3 S4) |
| 6.3 | Home and lock-screen widgets | **P2-5** (E-1), needs ADR-021 (plaintext snapshot, I-15); refreshed from phone data only, so ADR-016 stays deferred (E-4) |
| 6.4 | Command bar grammar and context chips | Built (R2 S2) |
| 6.4 | "550 cal chicken & rice" → EatWell | **P2-2** (needs a prefilled EatWell route; cross-app `nav.open` is M5) |
| 6.5 | Collapse states, tabular numerals, line clamping | Built (R1) |
| 7.1 | Viewport lock, contained carousel, 24 px edge dead zones | Built (R1, R2 S1; E2E asserts no document scroll) |
| 7.2 | Subapp fault isolation and cached fallback | Satisfied by design (glances are data; ADR-011) |
| 7.2 | < 400 ms cold start; atomic updates on resume | Snapshot paint built (R3 S2); real numbers **P2-1** (Pixel trace); updates apply on next launch (ADR-009) |
| 7.3 | LWW merges | **Rejected** (§6 #5; ADR-004 kept); append-only ledgers already how EatWell logs |
| 7.3 / 8.1 | Reachability fast-fail (500 ms) and VPN pre-check | **P2-1, built 2026-12-03** (Pixel check pending): no network, or Tailscale off for a tailnet server, shows Offline without a probe (in-repo `NetworkPathPlugin.kt`, `ConnectivityManager`); otherwise a 700 ms first probe, then one 4 s probe after a timeout so a slow link recovers (`apps/shell/src/core/reachability.ts`) |
| 8.1 | WorkManager unmetered jobs, push wake-ups | **Deferred** (ADR-016); push is ntfy, not FCM (ADR-015) |
| 8.1 | 3 s write debounce, binary payloads | Not adopted: 250 ms debounce kept; Protobuf rejected (I-12) |
| 8.2 | Health Connect change tokens | **Later**: only worthwhile with session reads, which come with Stride R2 (deferred) |
| 8.3 | Pure black status bar and margins; no idle animations | **P2-1, built 2026-12-03** (Pixel check pending): token `--color-system-bars` (tokens v2.1.0) paints black behind the status bar, navigation bar and cutout margins on the dark theme; status-bar icons follow the shell's theme; night window background black for older WebViews. Only the consent sheet animates |
| 8.4 | Baseline Profiles/R8, D2D transfer | Not adopted (I-9, I-13); on-device LLM parsing **Later** |
| 9 | Type scale, 48 dp targets, 130% font scale, contrast floor | Built (R1) |
| 10.1 | Status-bar tray chip | **P2-5** (opt-in) |
| 10.2–10.3 | Interruption hierarchy, channels, contextual permission, quiet hours | Built (ADR-015, M4 S3); lock-screen redaction left to Android (ADR-015 #5); `setTimeoutAfter` for departure alerts with **P2-4** |
| 11 | Google/Outlook calendars | Built read-only via CalendarProvider (R3 S1); write-back **Later** (ADR-013 #3) |
| 11 | Subapp summary contracts | Done: `core_glances`, `core_agenda` (ADR-011) |
| 11 | Routing provider | **None for now**: fixed times (Nick, 2026-12-02); live traffic is a Later item |
| 11 | Release QA benchmarks (cold start, frame budget, overflow, cellular data) | Overflow automated; the rest **P2-1** |
| 11 | Cross-app notification capture with priority whitelist | **Later** (Phase 3), own ADR and threat model (reads every app's notifications) |

### 9.2 Related input: Stride

The same consultant supplied a DevOps handoff for a training subapp. It is turned into a PRD in [SA-2026-012](SA-2026-012_Stride.md), with its conflicts against Supra's contracts listed there (§9).

## Appendix: Change Log
- 0.7 (2026-12-03): §9.1 rows 6.1, 7.3/8.1 and 8.3 updated: P2-1 S1 fixes built (Jules); Pixel checks pending.
- 0.6 (2026-12-02): §9 re-check of spec revisions 0–7 (no new requirements) and disposition of every revision 7 item; Stride handoff routed to SA-2026-012.
- 0.1 (2026-11-28): first evaluation of the redesign spec against `main` at db8030e.
- 0.6 (2026-12-02): §8 source updated to Weather PRD v0.8 (SA-2026-011, `aquilAAurum/weather`); W-7 to W-9 decided.
- 0.5 (2026-11-28): W-3 decided (option b, phone-only calendars); Weather renumbered SA-2026-011; Weather coding held until M4.
- 0.4 (2026-11-28): §8 alignment with the Weather & Sky PRD (W-1..W-6).
- 0.3 (2026-11-28): never-touched contacts are overdue; Aging and Stale piles (ADR-012 #8).
- 0.2 (2026-11-28): Nick's decisions recorded; Option B approved; Hello deprecated; ADR-012 and ADR-013 drafted.
