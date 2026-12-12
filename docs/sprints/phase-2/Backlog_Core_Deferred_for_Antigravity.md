[Product Manager] - [Qz]

[[CONTEXT: core/personas/qz.md, project-profile.md]]

To: Antigravity (core, shell and server builds) · Cc: Janus (for Nick)

## Backlog: core, shell and server items deferred for Antigravity

- **Date:** 2026-12-12 · **Status:** Backlog (not scheduled into a sprint) · **Branch:** `ccr-c5552c86-lcrp33` (PR #115); CD-7..CD-14 on `ux-batch3`
- **Why this list exists:** on 2026-12-11 and 2026-12-12 Nick had subapp-only work done in Claude Code sessions while Antigravity was down. Each subapp shipped with an interim (Zero APK, ADR-009) and recorded the core, shell or server change it is waiting on as a blocker. Nick deferred those changes to Antigravity. This file collects them in one place so they can be ranked into a sprint.
- **Rules that still apply:** contracts first, then SDK, then the shell handler (AGENTS.md §3); native plugins only in `CapabilityBroker.ts`; any new server collection goes through the AGENTS.md §11 pre-flight checklist; a new network path or bridge method needs a threat row (Mara) before build. Nothing here is approved for build until Nick slots it into a sprint.
- **IDs:** `CD-n` (Core Deferred). The next free ID is `CD-15`.

### Summary

| ID | Title | Waiting subapp | Ships as | Source |
| :-- | :-- | :-- | :-- | :-- |
| CD-1 | Shell: launch a URL in a named Android app, with web fallback | EatWell | **APK** | PR #114; SA-2026-019 §4 (Addendum A, EW-17, §4.3) |
| CD-2 | Contracts: optional `upc` key on `GROCERY_ITEM` | Recipe Book, EatWell | **APK** (shell) | PR #115; SA-2026-016 §10.3; SA-2026-019 §4.3 |
| CD-3 | Bridge: read-only `familyLabels` in `app.getContext()` | Home Director | **APK** | PR #115; SA-2026-018 §7.4 |
| CD-4 | Bridge plus server: `files.importUrl({ url, accept })` | Home Director | **APK + server deploy** | PR #115; SA-2026-018 §7.6 |
| CD-5 | Server: `aerie_state` collection | The Aerie | **Server deploy only** (no APK) | PR #115; SA-2026-014 §18.2, §8.4 |
| CD-6 | Server: Aerie excerpts for aggregator and YouTube items | The Aerie | **Server deploy only** (no APK) | PR #115; SA-2026-014 §18.1 |
| CD-7 | Apps tab: remove the "On this phone" section | none (shell only) | **APK** | Nick 2026-12-12 #1 |
| CD-8 | Agenda: quick context on items, and guests ranked by context | Contacts | **APK + server deploy** | Nick 2026-12-12 #3; SA-2026-007 §18 |
| CD-9 | Event sheet: Prep time and Navigate on one row | none (shell only) | **APK** | Nick 2026-12-12 #4 |
| CD-10 | Leave-time alert rings as an Android alarm | none (shell + Android) | **APK** | Nick 2026-12-12 #5 |
| CD-11 | Agenda: remove FYI from People, use context instead | Contacts, Home Director | **APK** | Nick 2026-12-12 #6; SA-2026-007 §18 |
| CD-12 | Agenda: context first on the detail line, colour per context, candy-cane stripes | Contacts | **APK** | Nick 2026-12-12 #7 |
| CD-13 | Shell: the people palette and context colours in `tokens.css` | Home Director, Contacts | **APK** | Nick 2026-12-12 #8; SA-2026-018 §8 |
| CD-14 | Bridge: tell subapps the palette (Veridian) | all nine subapps | **APK** | Nick 2026-12-12 #9; SA-2026-015 §5 |

All fourteen: **owner Antigravity**, deferred by Nick on 2026-12-11/12. CD-7..CD-14 come from Nick's UX requests of 2026-12-12 (numbered #1..#9 below). #2 (Stride's Agenda item not moving) was fixed inside Stride 0.1.1 and needs no core work (SA-2026-012 §7).

---

### CD-1 Shell: launch a URL in a named Android app, with web fallback

- **Owner:** Antigravity · **Release:** APK (shell + Android manifest) · **Source:** PR #114; [SA-2026-019 §4](../../features/SA-2026-019_EatWell_v2.md) Addendum A (EW-17, §4.3)
- **Why:** EatWell's Shaw's grocery link opens the Shaw's website, not the Shaw's app. `apps/shell/src/launcher/external.ts` refuses `intent:` URLs by design (T-44) and the native side sends an https URL as a plain `ACTION_VIEW` with no package (`CapabilityBroker.launch` → `AppLauncher.openUrl`). Android only opens the app if it holds verified App Links for that `www.shaws.com` path, and on Nick's phone it does not.
- **Minimal change:** a new launch target `{ kind: 'url-in-package', url, package }` with the same https validation as today, which sets `Intent.setPackage(<package>)` and falls back to the plain URL when the app is missing or refuses it. Add `com.safeway.client.android.shaws` to `EXTERNAL_APPS` and to the manifest `<queries>`. If the app does not accept the search URL in an intent, open the app's home screen by package (same allowlist entry).
- **Waiting subapp and interim:** EatWell 1.1.x keeps the web link (`…shaws.com/shop/search-results.html?q=<UPC or name>`), which opens in the browser.
- **Acceptance:**
  1. With the Shaw's app installed, a Shaw's grocery link from EatWell opens the Shaw's app (on the search, or on its home screen if search by URL is not accepted).
  2. Without the app, the same link opens the website, as today.
  3. `intent:` URLs are still refused; a package not on the allowlist is refused; the URL passes the existing https checks (unit tests in the launcher).
  4. The manifest gains only the one `<queries>` package entry; no new permission.
- **Verification pending:** Nick's phone output of `adb shell am start -W -a android.intent.action.VIEW -d "https://www.shaws.com/shop/search-results.html?q=milk" com.safeway.client.android.shaws` and `adb shell pm get-app-links com.safeway.client.android.shaws`. These decide between "search URL in the app" and "app home screen" before build.

### CD-2 Contracts: optional `upc` key on `GROCERY_ITEM`

- **Owner:** Antigravity · **Release:** APK (the shell validates bus payloads) · **Source:** PR #115; [SA-2026-016 §10.3](../../features/SA-2026-016_Recipe_Book.md); [SA-2026-019 §4.3](../../features/SA-2026-019_EatWell_v2.md)
- **Why:** the shell refuses unknown keys on `recipes.groceries.send` items. `GROCERY_ITEM` in `packages/contracts/src/bus.ts` allows only `qty`, `unit`, `name`, `aisle`, so a product's UPC cannot travel as its own field.
- **Minimal change:** add an optional `upc` string key (digits only, 8 to 14) to `GROCERY_ITEM` in `packages/contracts/src/bus.ts`, then the SDK types, then the shell's payload check. Older payloads without `upc` stay valid.
- **Waiting subapps and interim:** Recipe Book 0.3.0 appends a `;upc:<digits>` tag to the item `name` (`groceryPayload`); EatWell 1.1.1 cuts it off (`splitUpcTag`) and stores it on the row's `source`. Once the key ships in an APK, both subapps switch to `upc` (EatWell keeps reading the tag for items already queued).
- **Acceptance:**
  1. A bus item with `upc: "818290011565"` passes the contract; a non-digit or over-long `upc` is refused; an item without `upc` passes as before (contract unit tests).
  2. An item with any other unknown key is still refused.
  3. After the subapp follow-up, Recipe Book sends `upc` with no tag in `name`, and EatWell's grocery row gets the UPC and its UPC store links (existing E2E in `recipes.spec.ts`, updated).

### CD-3 Bridge: read-only `familyLabels` in `app.getContext()`

- **Owner:** Antigravity · **Release:** APK (bridge result shape) · **Source:** PR #115; [SA-2026-018 §7.4](../../features/SA-2026-018_Home_Director.md)
- **Why:** the owner's custom family names (Kid 1 / Kid 2 renames) live in the shell-local pref `labels.v1` (`apps/shell/src/today/labels.ts`, `PREF_LABELS`). No bridge method exposes them, so subapps cannot show them. Agenda (core) already uses the names.
- **Minimal change:** add an optional, read-only `familyLabels` (the five family chips: You, Partner, Kid 1, Kid 2, Family, each with its display name) to the `app.getContext()` result in `packages/contracts/src/links.ts`, then the SDK, then the shell handler reading `labels.v1`. No new scope; no write path.
- **Waiting subapp and interim:** Home Director 0.3.0 already reads `familyLabels` when present. Until then it falls back to the default names You / Partner / Kid 1 / Kid 2 / Family. No subapp change is needed once the field ships.
- **Acceptance:**
  1. After renaming Kid 1 in Settings, Home Director's Who chips show the new name on the next open.
  2. With no renames, `familyLabels` holds the defaults (or is absent) and Home Director shows the defaults.
  3. Subapps cannot change the labels through the bridge (no new method or scope; contract test).

### CD-4 Bridge plus server: `files.importUrl({ url, accept })`

- **Owner:** Antigravity · **Release:** APK (bridge method) **and** server deploy (route) · **Source:** PR #115; [SA-2026-018 §7.6](../../features/SA-2026-018_Home_Director.md)
- **Why:** Home Director needs to download appliance manuals by URL. Subapps have `connect-src 'none'`, and the shell has no import-by-URL method.
- **Minimal change:** a `files.importUrl({ url, accept })` bridge method (contract, SDK, shell handler under `apps/shell/src/server/`) backed by a server route that fetches the file and hands it back like a picked file. Server route requirements:
  - https only, with an SSRF guard that reuses the T-55 egress approach (no loopback, RFC 1918, `100.64.0.0/10`, link-local or ULA; checked on redirects too). The T-55 redirect work is paused on the local branch `t55-redirect-wip`; finish or reuse it rather than writing a second guard.
  - a 25 MB size cap, enforced while streaming;
  - a content-type check against `accept` (for manuals, `application/pdf`);
  - the same consent as `files.write`.
- **Waiting subapp and interim:** Home Director 0.3.0's **Find it online** opens a web search for the model's manual; the owner downloads the PDF and then picks it with the existing file picker.
- **Acceptance:**
  1. An https PDF URL under 25 MB imports into Home Director's appliance manuals after the `files.write` consent.
  2. `http:`, IP literals, private or tailnet addresses and redirects to them are refused (server unit tests, including redirect cases).
  3. A file over 25 MB, or one whose content type is not in `accept`, is refused with a clear error and nothing is stored.
  4. A threat row (Mara) covers the new route before build.

### CD-5 Server: `aerie_state` collection

- **Owner:** Antigravity · **Release:** server deploy only, **no APK** · **Source:** PR #115; [SA-2026-014 §18.2](../../features/SA-2026-014_The_Aerie.md) (and §8.4, the R2 item already planned)
- **Why:** The Aerie's read and hidden state needs its own home. R2's `aerie_state` collection was already planned in SA-2026-014 §8.4.
- **Minimal change:** one PocketBase migration creating `aerie_state` with owner rules (owner-only list, view, create, update, delete), plus `aerie_state` in the Aerie manifest scope (`subapps/aerie/app.json`). Follow the AGENTS.md §11 pre-flight checklist (`FakeOpsServer` prefix; it is owner-written, so not `SERVER_DERIVED`).
- **Waiting subapp and interim:** The Aerie 0.2.0 stores read and hidden state in `aerie_settings.followed_bodies` as `{ "aerie_state": 1, "read": …, "hidden": … }` (approved by Nick 2026-12-12). It must be moved out before R2's followed boards use that field.
- **Acceptance:**
  1. The migration applies and rolls back cleanly in the PocketBase integration test; another owner cannot read or write the rows.
  2. After the Aerie follow-up, read and hidden state is written to `aerie_state`, existing state is moved from `followed_bodies`, and `followed_bodies` is cleared.
  3. R2 followed boards are not started until 2 is done.

### CD-6 Server: Aerie excerpts for aggregator and YouTube items

- **Owner:** Antigravity · **Release:** server deploy only, **no APK** · **Source:** PR #115; [SA-2026-014 §18.1](../../features/SA-2026-014_The_Aerie.md)
- **Why:** News (Google News) and YouTube items have no summary, so The Aerie opens the article directly instead of the item page. In `server/pb_hooks/lib/feed-core.js`, `normalizeItem` stores an empty `excerpt` for every aggregator item, and `parseFeed` never reads YouTube's `media:description` (YouTube Atom has no `summary`).
- **Minimal change:** in `normalizeItem`, keep a plain-text excerpt (≤ 280 characters) for aggregator items whose description is more than the headline and link list; in `parseFeed`, read `media:description` for YouTube entries. Excerpts stay plain text (no HTML).
- **Waiting subapp and interim:** The Aerie 0.2.0 already shows any excerpt it receives, with no app change. Until then News and YouTube taps open the article in the browser.
- **Acceptance:**
  1. `feed-core` unit tests: a Google News item whose description is only the headline and links still gets an empty excerpt; one with real text gets a plain-text excerpt ≤ 280 characters; a YouTube entry's `media:description` becomes its excerpt; HTML is stripped.
  2. After the server deploy, a YouTube item in The Aerie opens its item page with the summary.

### CD-7 Apps tab: remove the "On this phone" section

- **Owner:** Antigravity · **Release:** APK (shell UI) · **Source:** Nick 2026-12-12 #1: *remove the phone apps from the Apps tab; they're no longer needed.*
- **Why:** the Apps tab lists installed allowlisted phone apps under **On this phone**. The code is `apps/shell/src/ui/Apps.svelte`: the `phoneApps` state and `openPhoneApp()`, lines ~18–31, and the `<section aria-labelledby="phone-h">`, `data-testid="phone-apps"`, lines ~79–95. It is fed by `Shell.phoneApps()` and `Shell.openPhoneApp()` in `apps/shell/src/shell.ts`. This is shell UI, so a subapp cannot remove it.
- **Minimal change:** delete the section, its state and its `.tile.phone` styles from `Apps.svelte`; delete `Shell.phoneApps()` and `Shell.openPhoneApp()` if nothing else calls them. **Keep** `EXTERNAL_APPS` (`apps/shell/src/launcher/external.ts`) and the manifest `<queries>`, because subapps still launch phone apps through `apps.launch` (EatWell's store links, CD-1). No permission change.
- **Waiting subapp and interim:** none. The section stays until the next APK.
- **Acceptance:**
  1. The Apps tab shows only Supra subapps; there is no "On this phone" heading on a phone that has allowlisted apps installed.
  2. Subapp launches of phone apps (`apps.launch`) still work (existing launcher unit tests and E2E).
  3. axe is clean on the Apps tab in Light, Dark and Veridian.

### CD-8 Agenda: quick context on items, and guests ranked by context

- **Owner:** Antigravity · **Release:** APK (shell) **and** server deploy (projection) · **Source:** Nick 2026-12-12 #3; [SA-2026-007 §18](../../features/SA-2026-007_Contacts_CRM.md) (Contacts 0.12.0)
- **Why:** Nick wants quick context options on calendar items (Work, Personal, Family, Events) and guest suggestions ranked by that context, with others still allowed. The Agenda UI is core (`apps/shell/src/ui/today/QuickAdd.svelte`, `EventSheet.svelte`, `apps/shell/src/today/agenda.ts`). The guest picker reads `core_people` through `Shell.quickAddPeople()` (`apps/shell/src/shell.ts`). `core_people` is a server projection of `contacts_people` (`syncCorePerson()` in `server/pb_hooks/lib/contacts-core.js`, run by `server/pb_hooks/contacts.pb.js`) that never fills its `tags` field. Subapps cannot write `core_people`.
- **Minimal change:**
  1. **Server:** in `syncCorePerson()`, copy the `context/*` tags of the person's `contacts_entities` record into `core_people.tags` (`["context/work", …]`; `context/none` becomes `[]`). Add `onRecordAfterUpdateSuccess` for `contacts_entities` (person kind) that calls it with the person id, because today only `contacts_people` and contact-point writes trigger it. Decode `tags` with `getString` plus `JSON.parse` (AGENTS.md §11c). Add server unit tests in `server/tests/unit/`.
  2. **Shell, items:** a **Context** chip row (Work · Personal · Family · Events, several allowed) in QuickAdd and the Event sheet, below **For**. Store it on `core_agenda` as an additive optional select field `context` (`maxSelect: 4`, values `work`, `personal`, `family`, `events`) in a new migration; empty means none, so existing rows and subapp writers (Stride, Home Director, EatWell, Contacts projections) are unaffected. Phone-calendar items keep it in the local calendar settings, like CA-9 extras.
  3. **Shell, guests:** `quickAddPeople()` also returns each person's `contexts` (from `core_people.tags`). The **+ Add person** results use the same-context-first order of Contacts' `rankForContext()` (`subapps/contacts/src/model.ts`, unit-tested there): people in the item's context first under "Work people", then "Everyone else". Nobody is hidden.
- **Waiting subapp and interim:** Contacts 0.12.0 already stores and edits each person's context (one-tap chips on the card, suggested from network contexts). Until this ships, Agenda's picker is unranked as today, and items have no context.
- **Acceptance:**
  1. After setting Ava to Work in Contacts, her `core_people.tags` holds `context/work` within one sync (server unit and integration tests).
  2. On a Work item, **+ Add person** lists Work people first and still finds anyone else by name (E2E).
  3. Context chips on QuickAdd and the Event sheet save and reload; an item with no context behaves as today; axe is clean in Light, Dark and Veridian.
  4. The migration applies and rolls back cleanly; `core_agenda` writes from subapps without `context` still pass.

### CD-9 Event sheet: Prep time and Navigate on one row

- **Owner:** Antigravity · **Release:** APK (shell UI) · **Source:** Nick 2026-12-12 #4: *shrink the Navigate and Prep time buttons to fit one row.*
- **Why:** in the Event sheet's leave section (`apps/shell/src/ui/today/EventSheet.svelte`, `<section class="leave" data-testid="event-leave">`), `+ Add prep time` (`data-testid="leave-prep"`) and `Navigate to <place>` (`data-testid="leave-navigate"`) are both `.pill.wide` (`width: 100%`), so each takes a full row.
- **Minimal change:** put the two buttons in one `.leave-actions` flex row (`display: flex; gap: var(--space-2)`; each `flex: 1 1 0; min-width: 0`), both 48 px tall. Shorten the visible labels to **Prep** / **Prep 15 min** and **Navigate** with the compass glyph. The place stays in the accessible name (`aria-label="Navigate to …"`) and in the line above. The prep input still opens below the row. At 320 px or 200% text, the row may wrap to two lines. Labels are never cut off: use `text-overflow: ellipsis` only on the visible place, never on the accessible name.
- **Waiting subapp and interim:** none; two rows until the next APK.
- **Acceptance:**
  1. At 360 px, both buttons sit on one row with the same top, and each is at least 48 × 48 px (`leave.spec.ts` updated).
  2. Accessible names are unchanged ("Navigate to …", the prep button's expanded state); axe is clean; there is no horizontal scroll.

### CD-10 Leave-time alert rings as an Android alarm

- **Owner:** Antigravity · **Release:** APK (Android + shell) · **Source:** Nick 2026-12-12 #5: *the travel-time notification should launch an Android alarm instead of a passive notification.*
- **Why:** today `DepartureAlarmPlugin.kt` schedules `setExactAndAllowWhileIdle` (or inexact `setAndAllowWhileIdle` without exact-alarm access). When it fires, `DepartureAlarmReceiver.kt` posts one high-priority notification (channel `alerts` "Urgent alerts", `CATEGORY_REMINDER`) that is easy to miss. All of this is in `apps/shell/android/app/src/main/java/dev/superapp/shell/`; the web side is `apps/shell/src/notify/departure.ts` and `CapabilityBroker.departure`.
- **Minimal change:**
  1. Schedule with `AlarmManager.setAlarmClock(AlarmClockInfo(fireMs, openIntent), pi)`. It is exempt from Doze, never deferred, and shows the alarm icon. It still needs exact-alarm access, so keep the existing `SCHEDULE_EXACT_ALARM` path and its Settings notice. Do **not** add `USE_EXACT_ALARM` (Play policy reserves it for alarm and calendar apps; not needed).
  2. On fire, post on a new channel **Leave alarms** (`IMPORTANCE_HIGH`, sound = the default alarm ringtone with `AudioAttributes.USAGE_ALARM`, so it rings through silent mode and through Do Not Disturb when alarms are allowed, which is the DND default), with `CATEGORY_ALARM`, `FLAG_INSISTENT` (repeats until acted on), and `setFullScreenIntent(…, true)` to a new non-exported `LeaveAlarmActivity` (`showWhenLocked`, `turnScreenOn`) with **Dismiss**, **Snooze 5 min** and **Navigate**. Stop ringing after 60 s and keep the notification. Remove it at the event start, as today.
  3. **Permissions and full-screen intent:**
     - add `USE_FULL_SCREEN_INTENT`. On Android 14+ (API 34; targetSdk is 36) it is granted by default only to calling and alarm-clock apps. Check `NotificationManager.canUseFullScreenIntent()`, and if it is false, show a one-time notice like the exact-alarm one that opens `Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT`. Without it, the alarm still rings as a heads-up notification.
     - `VIBRATE` is needed only if the activity vibrates itself; the channel's vibration needs no permission.
     - `POST_NOTIFICATIONS` and `SCHEDULE_EXACT_ALARM` are already declared.
     - Add each permission with this feature only (AGENTS.md §10).
  4. **Privacy (T-89):** on a locked phone the activity shows only "Time to leave" (`KeyguardManager.isKeyguardLocked()`), the same as the notification's public version. The full title and place show after unlock.
  5. **Setting:** Settings → Notifications → **Leave alerts: Alarm (rings) · Notification (quiet)**, default **Alarm**, phone-local. Quiet hours do not hold a leave alarm; say so under the switch.
  6. A Mara threat row before build: a new activity on the lock screen and a new permission.
- **Waiting subapp and interim:** none. Until then the leave alert is the high-priority notification it is now.
- **Acceptance:**
  1. On the Pixel, a leave time 2 minutes ahead rings with the alarm sound while the phone is on silent, turns the screen on over the lock screen showing only "Time to leave", and Dismiss, Snooze 5 min and Navigate work (D10, manual).
  2. Without full-screen permission, it rings as a heads-up notification and Supra offers the settings page once.
  3. With **Notification (quiet)** chosen, behaviour is as today. Nothing fires at or after the event start (existing receiver rule).
  4. The Android lint and unit tests pass; the manifest gains only `USE_FULL_SCREEN_INTENT` (and `VIBRATE` if used).

### CD-11 Agenda: remove FYI from People, use context instead

- **Owner:** Antigravity · **Release:** APK (shell) · **Source:** Nick 2026-12-12 #6; [SA-2026-007 §18](../../features/SA-2026-007_Contacts_CRM.md)
- **Why:** FYI is not a Contacts concept. Contacts has no FYI circle, tag or field; its circles are Inner, Acolyte, Active, Warm, Network, Dormant (`subapps/contacts/src/model.ts` `CIRCLES`). It is Agenda's sixth category: `AgendaCategory` and `CATEGORIES` in `apps/shell/src/today/agenda.ts`, the **For** chips in `QuickAdd.svelte`, the Week **FYI** filter (`FILTERS`, `matchesFilter`), `catLabel()` in `apps/shell/src/today/labels.ts`, `--color-cat-fyi` in `tokens.css`, and `core_agenda.category` (`server/pb_migrations/1764720000_core_agenda_categories.js`). Separately, `commitment: 'fyi'` and the "FYI only (not a commitment)" switch mark passive items.
- **Minimal change (read-time mapping, no data loss, no migration):**
  1. Remove `fyi` from the **For** chips and the labels list.
  2. Read `category: 'fyi'` as no family owner plus `commitment: 'fyi'`. `isFyi()` already treats both as passive, so such items keep their passive style.
  3. Drop `cat:fyi` from the extras tag at read time.
  4. Replace the Week **FYI** filter with the CD-8 context filters (All · Work · Personal · Family · Events). Keep **FYI only (not a commitment)** as the commitment switch.
  5. Write nothing until the owner edits an item. On save, a mapped item is stored with `category: ''` and `commitment: 'fyi'`. The `fyi` select value stays in the schema so old rows and older APKs stay valid.
  6. Home Director already ignores `fyi` (`subapps/tasks/src/family.ts`), so it needs no change.
- **Waiting subapp and interim:** Contacts 0.12.0 provides the context per person. Until this ships, FYI stays in Agenda as today.
- **Acceptance:**
  1. An existing item with `category: 'fyi'` still shows as passive (hatched bar, "FYI" in the sheet's when-line), with no family chip pressed. Its stored record is unchanged until it is edited (unit tests in `agenda.test.ts`).
  2. QuickAdd has no FYI chip; the Week filter offers contexts; `labels.test.ts` no longer reserves the name "FYI".

### CD-12 Agenda: context first on the detail line, colour per context, candy-cane stripes

- **Owner:** Antigravity · **Release:** APK (shell) · **Source:** Nick 2026-12-12 #7
- **Why:** an Agenda row (`apps/shell/src/ui/today/Today.svelte`, the `<li class="item cat-…">` block with `.bar` and `.meta`; `Week.svelte` likewise) shows `time · source or categories · people` with a 4 px category bar. The FYI bar is hatched (`repeating-linear-gradient` at `.fyi .bar`). Context is not shown, and an item with several people or contexts shows only the primary colour.
- **Design proposal:**
  1. **Detail line:** the context comes first, as a small label: a 10 px swatch dot plus the word, in the context's ink colour and semibold. Then the time, then whose, then people. Example: `● Work · 9:00–10:00 · Nick + Kaylin · 👤 Rose`. Items with no context start with the time, as now.
  2. **Bar colour:** one colour (context, or else the primary person) gives a solid 4 px bar, as now. Two to four colours (all contexts, then all family categories, in `categoriesOf` order) give a 6 px **candy-cane** bar: `repeating-linear-gradient(135deg, c1 0 6px, c2 6px 12px, …)` over at most four colours. More than four are cut to four, and the line text lists them all. Passive (FYI and commitment) items keep the hatched pattern, built over the same colours.
  3. **Colours:** contexts default to Work **Blueberry**, Personal **Cherry Blossom**, Family **Pumpkin**, Events **Eucalyptus** (CD-13 values). **Settings → Calendar → Context colours** lets the owner pick each context's colour from the eleven Google Calendar colours. The choice is a phone-local pref (`contexts.v1`, like `labels.v1`) and is never sent anywhere.
  4. **Contrast:** bars and stripes use the **ink** variants, at least 3:1 against the card in every theme, so Banana and Sage stay visible in Light. Swatch dots use the vivid swatches. Colour is never the only cue: the words are always on the line. Stripes are `aria-hidden`; the row's accessible name already includes the words.
  5. Stripes are static (no animation), and Reduced Motion has nothing to stop.
- **Waiting subapp and interim:** Contacts 0.12.0 (context per person). Until CD-8 and CD-12 ship, rows look as today.
- **Acceptance:**
  1. A Work item shows "Work" first on its line, with a Blueberry dot.
  2. An item for Nick and Kaylin, or for Work and Family, shows a striped bar of exactly those colours. A single-colour item is solid.
  3. Each stripe colour is at least 3:1 on the card in Light, Dark and Veridian (unit test over the tokens); axe is clean; there is no horizontal scroll at 360 px.
  4. Changing a context colour in Settings repaints rows at once and survives a restart.

### CD-13 Shell: the people palette and context colours in `tokens.css`

- **Owner:** Antigravity · **Release:** APK (shell CSS) · **Source:** Nick 2026-12-12 #8; [SA-2026-018 §8](../../features/SA-2026-018_Home_Director.md)
- **Why:** the Agenda family colours are `--color-cat-you|partner|kid1|kid2|family|fyi` in `apps/shell/src/styles/tokens.css`, defined in the Obsidian `:root` block, the Veridian block, the light `@media` block and `:root[data-theme='light']`. They follow the theme's style (blue, rose, cyan, amber and green tints) but are not distinct enough, and they are not the Google Calendar colours Nick knows: Banana for Addy, Amethyst for Ryleigh, Peacock for Kaylin, Sage for Nick, orange for family.
- **Minimal change:**
  1. Replace the values with the people palette below. Add `--color-catfill-*` (the vivid swatch) and `--color-cat-on` (text on a swatch).
  2. Add `--color-ctx-work|personal|family|events` with fills.
  3. Remove `--color-cat-fyi` with CD-11.
  4. Extend the contrast unit test (`apps/shell/src/core/theme.test.ts`) to check every ink at least 4.5:1 on bg, surface and raised, and every swatch with its text at least 4.5:1.
  5. Map Partner to Kaylin (Peacock), Kid 1 to Ryleigh (Amethyst) and Kid 2 to Addy (Banana), as Nick confirmed on 2026-12-12. This matches Home Director 0.4.1.

  | Token | Google colour | Swatch | Ink Light | Ink Dark | Ink Veridian |
  | :-- | :-- | :-- | :-- | :-- | :-- |
  | `cat-you` (Nick) | Sage | `#33B679` | `#237C52` | `#33B679` | `#33B679` |
  | `cat-partner` (Kaylin) | Peacock | `#039BE5` | `#0274AC` | `#039BE5` | `#1AA4E7` |
  | `cat-kid1` (Ryleigh) | Amethyst | `#A26FB3` L · `#9E69AF` D · `#A472B5` V | `#8B5C9A` | `#A878B7` | `#B58DC2` |
  | `cat-kid2` (Addy) | Banana | `#F6BF26` | `#876915` | `#F6BF26` | `#F6BF26` |
  | `cat-family` | Pumpkin (orange) | `#EF6C00` | `#B35100` | `#EF6C00` | `#F17B19` |
  | `ctx-work` | Blueberry | `#3F51B5` L · `#6878C4` D · `#7280C8` V | `#3F51B5` | `#7985CB` | `#8E98D3` |
  | `ctx-personal` | Cherry Blossom | `#D81B60` L · `#DF3875` D · `#E24D84` V | `#D41A5E` | `#E3598B` | `#E876A0` |
  | `ctx-family` | Pumpkin | as `cat-family` | as `cat-family` | as `cat-family` | as `cat-family` |
  | `ctx-events` | Eucalyptus | `#009688` | `#007C71` | `#0A9A8D` | `#36ACA1` |

  `--color-cat-on`: `#111827` on Light swatches (white on Blueberry and Cherry Blossom), `#0B0E14` on Dark, `#1A1E17` on Veridian. Ratios were computed against the shell's surfaces: Light `#FFFFFF`, `#F5F7FA`, `#EEF1F6`; Dark `#0B0E14`, `#131822`, `#1C2333`; Veridian `#1A1E17`, `#252A23`, `#2F352C`. Every ink is at least 4.5:1, and every swatch is at least 4.5:1 with its text.
- **Waiting subapps and interim:** Home Director 0.4.1 already uses these values for its Who chips, and Contacts 0.12.0 for its context chips (each checked against its own surfaces by a unit test that reads the shipped CSS). Until this ships, Agenda keeps its current family colours, so Agenda and Home Director differ.
- **Acceptance:**
  1. Today, Week, QuickAdd and the Event sheet show the new colours in all three themes; `theme.test.ts` checks the ratios above.
  2. Home Director's Who chips and Agenda's **For** chips show the same colour for the same person.

### CD-14 Bridge: tell subapps the palette (Veridian)

- **Owner:** Antigravity · **Release:** APK (contract, SDK, shell) · **Source:** Nick 2026-12-12 #9; [SA-2026-015 §5](../../features/SA-2026-015_Veridian_Dark_Mode.md)
- **Why:** subapps paint Obsidian while the shell shows Veridian. `WelcomeMessage.theme` is `'light' | 'dark'` (`packages/contracts/src/envelope.ts:24`), and `Shell.effectiveTheme()` (`apps/shell/src/shell.ts`, "The bridge theme (V-5)") collapses Veridian, Obsidian and System-dark into `'dark'` through `isDarkTheme()` (`apps/shell/src/core/theme.ts`). This was the R1 decision V-5 / VR-4.
- **Minimal change:**
  1. Add an optional `palette: 'light' | 'dark' | 'veridian'` to `WelcomeMessage` and to the `app.getContext()` result (`packages/contracts/src/links.ts`), then the SDK types. Keep `theme: 'light' | 'dark'` unchanged for older subapps.
  2. In `welcomeFor`, set `palette: resolvePalette(choice, systemPrefersDark)` (the function already exists in `core/theme.ts`).
  3. Optional, same release: when the owner changes the theme while a subapp is open, reload the open subapp or send an `app.paletteChanged` event, so it repaints without a relaunch.
  4. Amend VR-4.
- **Waiting subapps and interim:** all nine subapps (Aerie 0.2.1, Contacts 0.12.0, EatWell 1.1.2, Hello 1.1.1, Recipe Book 0.3.1, Stride 0.1.1, Home Director 0.4.0, Test checklist 0.1.3, Weather 0.1.1) already read `palette` (or `theme: 'veridian'`) through `src/theme.ts` and carry a Veridian token block checked by axe. No subapp change is needed once this ships. Until then they paint Obsidian dark when Veridian is on.
- **Acceptance:**
  1. With Theme → Veridian, or System on a dark phone, every subapp's background is `#1A1E17` with cream text. With Dark it is Obsidian, with Light it is light (E2E: read the frame's `data-palette` and body colour).
  2. Older subapps that read only `theme` still get `'dark'` (contract test).
  3. No new scope; `palette` is read-only.

---

### Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 0.1 | 2026-12-12 | Created with CD-1..CD-6 at Nick's request (items deferred 2026-12-11/12). Qz. |
| 0.2 | 2026-12-12 | Added CD-7..CD-14 from Nick's UX requests of 2026-12-12 (branch `ux-batch3`): Apps tab phone apps, Agenda context and guest ranking (with the server projection), Prep/Navigate on one row, the leave alarm, FYI to context, the context-first detail line with candy-cane stripes, the people palette, and the palette over the bridge. The subapp parts shipped in Stride 0.1.1, Contacts 0.12.0, Home Director 0.4.0 and Veridian readiness in all subapps. Qz with Jules. |

From: Qz
