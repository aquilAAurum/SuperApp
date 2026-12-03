[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (S1 and S2 build), Jane (Input Model Contract audit), Russ (traversal tests)

## Design Brief: M5 links and owner view, Sprint P2-2 (Doc ID D03)

> Prepared by Claude acting as Anansi (Core v4 persona, D03 producer per `core/governance/doc-registry.md`), from [SA-2026-005](../../../features/SA-2026-005_App_Manager_Bus.md) v0.2 (approved 2026-12-03) and the repository at `556c9b7`. Written after the build started (gate deviation, [Sprint P2-2 Plan](../Sprint_P2-2_Plan.md) §2 Scope changes). Nick has not reviewed it; Jane has not yet audited the Input Model Contract (`2_DESIGN` exit).

### A. Executive Summary & Goals

Two owner promises from the Profile's brand line, **One door, no surprises**: a link takes you to the right screen with the right thing filled in and never acts by itself; and the owner can see, undo and hand over what the apps are doing, from one calm place in Settings.

Success measures (SA-2026-005 §1.3): K3 quick add "550 cal chicken & rice" to logged in EatWell < 15 s; K4 inbound link to a usable screen < 2 s cold; K5 manual rollback in one tap; K2 zero writes from opening a link; K6 zero personal values in an exported bundle.

Surfaces in this brief:

| # | Surface | Slice | Where |
| :-- | :-- | :-- | :-- |
| 1 | App manager (list) | S2 | Settings → System → App manager |
| 2 | App detail (rollback, disable/enable) | S2 | App manager → app row |
| 3 | Notification inbox | S2 | Settings → System → Inbox; Today header button when unread |
| 4 | Export logs and share summary | S2 | Diagnostics → Export logs |
| 5 | Quick add calorie path | S1 | Today → + (Quick add sheet) |
| 6 | EatWell quick add sheet, opened prefilled | S1 | EatWell (subapp) |
| 7 | Link handling feedback and errors | S1 | Shell-wide (toasts) |

### B. Requirements / User Stories

#### Feature: SA-2026-005 S2 Owner view
* The owner opens Settings → App manager, sees each app's running version, where it came from and whether anything is wrong, and rolls a bad update back with one tap.
* The owner turns an app off (and on) without safe mode; the choice survives restarts.
* The owner finds every notification an app raised in the inbox, and one tap opens where it points.
* The owner exports logs to their own server and shares a short, redacted summary.
* Acceptance criteria: SA-2026-005 §4.2 (M5-20..M5-31). Russ maps them in [D09](D09_Test_Plan.md).

#### Feature: SA-2026-005 S1 Links (UI parts)
* Typing "550 cal chicken & rice" in quick add offers "Open in EatWell", which opens EatWell's Quick add calories sheet filled in; nothing is logged until the owner taps Add to diary.
* A `superapp://` link from Android, a notification or another app lands on its screen or says plainly why it cannot.
* Acceptance criteria: SA-2026-005 §4.1 (M5-05, M5-07, M5-13..M5-15 are the UI-facing ones).

### C. Design Artifacts & Contracts

#### C.1 Lo-fi wireframes

The PRD §6 wireframes stand; this brief fixes layout, entry points and copy.

```text
Settings (System section, changed)          1. App manager
┌──────────────────────────────────┐        ┌──────────────────────────────────┐
│ ← Settings                       │        │ ← App manager                    │
│ System                           │        │ [Safe mode banner, if on]        │
│  Sync centre         Synced    › │        │ [ Check for updates ]            │
│  Inbox               2 unread  › │        │ Updates pull on open and every 6h│
│  App manager     1 needs a look› │        │ ──────────────────────────────── │
│  Permissions         7 decided › │        │ Contacts  0.6.0 · published    › │
│  Diagnostics                   › │        │ EatWell   0.7.0 · published    › │
│ …                                │        │   ⚠ Last error 10:42             │
│ (old "Subapps" list and Check    │        │ Hello     1.1.0 · built-in     › │
│  for updates move to App manager)│        │ Weather   Off · 0.1.0 built-in › │
└──────────────────────────────────┘        └──────────────────────────────────┘

2. App detail                               3. Inbox
┌──────────────────────────────────┐        ┌──────────────────────────────────┐
│ ← EatWell                        │        │ ← Inbox             [Mark all read]│
│ State     Running                │        │ Today                            │
│ Running   0.7.0 · published      │        │ ● EatWell · 12:31                │
│ Built-in  0.6.1                  │        │   Lunch not logged yet           │
│ Previous  0.6.2                  │        │ ● Weather · 07:02                │
│ Size      412 KB                 │        │   Rain from 3 pm                 │
│ Needs SDK >=1.6 <2.0 · OK        │        │ Yesterday                        │
│ Last error  —                    │        │   Contacts · 18:05               │
│ Never offered again  0.6.3       │        │   Reach out to Ava               │
│ [ Roll back to 0.6.2 ]           │        │ Items are removed after 30 days. │
│ Checks your server first.        │        └──────────────────────────────────┘
│ [ Turn off ]                     │
│ Hidden from Apps; links refused. │        Today header (only when unread > 0)
└──────────────────────────────────┘        │ Wed 3 Dec  [Today] [● Inbox 2] [andon] │

4. Export logs                              5. Quick add, calories recognised
┌──────────────────────────────────┐        ┌──────────────────────────────────┐
│ ← Export logs                    │        │ Add to your agenda               │
│ Included                         │        │ What [550 cal chicken & rice   ] │
│  · Shell log (last 500 lines)    │        │ EatWell · 550 kcal               │
│  · Rejected calls (12)           │        │ [ Open in EatWell ]   (primary)  │
│  · Bridge inspector (200)        │        │ Type / Day / Time / For (as now) │
│  · Versions and app states       │        │ [ Cancel ] [ Add to agenda ]     │
│ Never included: tokens, web and  │        └──────────────────────────────────┘
│  app links, email addresses,     │
│  phone numbers, health values    │        6. EatWell, opened prefilled
│ [ Upload to my server ]          │        ┌──────────────────────────────────┐
│ Uploaded 10:44 · record ab12…    │        │ ← Quick add calories             │
│ [ Share summary ]                │        │ From Supra quick add. Check, then│
└──────────────────────────────────┘        │ tap Add to diary.                │
                                            │ Meal [Lunch ▾]  Calories [550]   │
                                            │ Description [chicken & rice]     │
                                            │ [ Add to diary ]                 │
                                            └──────────────────────────────────┘
```

Layout decisions:

- **Entry points.** App manager and Inbox are rows in Settings → System (the existing `navrow` pattern, next to Sync centre and Permissions). The Settings "Subapps" section is replaced by the App manager row; its list and "Check for updates" move into the App manager (E2E selectors `settings-subapps` and the button move with them). The inbox also gets a Today header button, **shown only while something is unread**, beside the sync andon: calm when nothing needs you, visible when something does (SA-U3).
- **Row value text.** Inbox row: "n unread" or "Nothing new". App manager row: "n apps", or "n needs a look" when any app has a last error, an unmet SDK range or is crashed.
- **App manager list.** One button per app (name, running version and source, state when not plain "ready"). Order: alphabetical by name, as the launcher. Second line only when there is something to say: "Last error hh:mm", "Off", "Needs a newer Supra". Bridge test apps (ADR-012) are listed after a "Bridge test apps" sub-heading, as in Diagnostics.
- **App detail.** A definition list (the Diagnostics `kv` pattern), then actions. "Roll back to x.y.z" appears only when a published previous version is kept (M5-22); otherwise the row "Previous" reads "None kept" and there is no button. "Turn off" / "Turn on" is the disable control (owner words, not "Disable"). Each action has a one-line explanation under it (`aria-describedby`).
- **Export.** One screen reached from a new "Export logs" button at the top of Diagnostics (after Back). "Share summary" appears only after a successful upload in this session.
- **Quick add.** When the grammar finds calories, a calorie block appears under the What field: the static chip "EatWell · 550 kcal" (plus "· lunch" when the text names a meal) and the primary button "Open in EatWell". The agenda fields stay as they are; the submit button reads "Add to agenda" and loses primary styling while the calorie block shows, so there is one primary action (M5-13, M5-15).
- **EatWell prefilled sheet.** The existing Quick add calories sheet (`subapps/eatwell/src/main.ts`, `quickSheet`), filled from the route: Meal (route value or `mealForHour`), Calories, Description. One source line above the fields, chosen by `openedBy`: `shell` → "From Supra quick add. Check, then tap Add to diary."; `android` or another app id → "Opened from a link. Check the values before adding." (T-68: the owner sees that someone else filled it).

#### C.2 Input Model Contract (touch primary; D-pad ready)

Every interactive element is a native `button`, `a`, `input`, `select` or `label`-associated control; focus order is DOM order; `:focus-visible { outline: var(--focus-ring) }` is never removed; every target is at least `--tap-target` (48 px). No hover-only UI. Unavailable actions use `aria-disabled="true"` (still focusable, so a D-pad or screen-reader user reaches the reason) rather than `disabled`, except where noted; activating one shows its reason as a toast.

| Screen | Focus on open | Focus order | Back / Escape |
| :-- | :-- | :-- | :-- |
| Settings (System section) | Unchanged | … Sync centre → **Inbox** → **App manager** → Permissions → Diagnostics … | Unchanged |
| Today header | Unchanged | Date → Today (when not today) → **Inbox button** (only when unread > 0) → sync andon (only when unhealthy) → week strip … | Unchanged |
| App manager | `h1` "App manager" (`tabindex="-1"`) | Back → Check for updates → each app row, top to bottom → bridge test app rows | Back → Settings; focus returns to the App manager row |
| App detail | `h1` (app name) | Back → Roll back to x.y.z (when shown) → Turn off / Turn on | Back → App manager; focus returns to that app's row |
| Inbox | `h1` "Inbox" | Back → Mark all read → rows newest first (each row one button; day headings are not focusable) | Back → where it was opened from (Settings row or Today header button) with focus on that control |
| Export logs | `h1` "Export logs" | Back → Upload to my server → Share summary (after upload) | Back → Diagnostics; focus returns to "Export logs" |
| Quick add (calories found) | What field (unchanged) | What → Open in EatWell → Type → Day → Time → For → FYI → (Length) → Cancel → Add to agenda | Back / scrim closes the sheet; nothing saved; focus returns to the + button |
| EatWell prefilled sheet | Sheet heading "Quick add calories" | Back (sheet ←) → Meal → Calories → Description → Add to diary | Sheet ← closes the sheet, nothing saved, EatWell's diary shows. Android Back closes EatWell and returns to the launcher, nothing saved (EatWell does not use `app.handleBack`; Q-1 (a), SA-U4) |
| Link toast | Not focused (live region) | A toast with an action ("Open Settings") is reachable after the page content, as today | Toast times out; no focus trap |

Notes for the build:
- After "Roll back", "Turn off" or "Turn on", the detail screen re-renders in place; keep focus on the same control position (the button that now reads the opposite action, or the "Previous" row's next control when the rollback button disappears), never on `body`.
- After "Mark all read", focus stays on the button, which becomes `aria-disabled`.
- After "Upload to my server" succeeds, move focus to "Share summary" (it is the next useful step) and announce the result in the toast region.
- "Open in EatWell" closes the quick add sheet only once the shell has accepted the open; on a refusal the sheet stays with focus on the button and a toast.
- In the inbox, each row's accessible name reads "Unread. EatWell, 12:31. Lunch not logged yet." (state, app, time, title, then body); the dot is `aria-hidden` and "Unread" is visually hidden text.

#### C.3 States

| Surface | Loading | Empty | Error (toast, SA-U2) | Offline / degraded |
| :-- | :-- | :-- | :-- | :-- |
| App manager | Renders from local state (< 300 ms); "Checking…" on the button while a check runs | "No apps installed yet." | Check failed: "Couldn't check for updates: <reason>" (existing) | Check for updates `aria-disabled`, reason "Needs your server" |
| App detail | — | — | Rollback refused: "Can't roll back: your server no longer lists 0.6.2" / "…your server's copy of 0.6.2 has changed" / "…0.6.2 is on the never-offered list" / "…the kept copy of 0.6.2 is damaged". Each refusal leaves everything as it was | Roll back `aria-disabled` with "Needs your server" (Q-3 (a)); Turn off / on works offline |
| Rollback in progress | Button text "Checking with your server…", `aria-busy`; other actions `aria-disabled` | — | — | — |
| Rollback done | — | — | Info toast: "EatWell rolled back to 0.6.2. 0.7.0 won't be offered again." If it was running: "EatWell was closed to roll it back." first | — |
| Turn off / on | — | — | Info toasts: "EatWell is off. It's hidden from Apps and links to it won't open." / "EatWell is on." | Works offline (local preference) |
| Safe mode on | Banner on App manager and App detail: "Safe mode is on, so every app is off. Turn it off in Settings." | — | — | Turn off / on still records the choice; it applies when safe mode ends |
| SDK range unmet | Detail row "Needs SDK >=1.7 <2.0 · this Supra has 1.6" with the warning icon and the words "Needs a newer Supra" (not colour alone) | — | — | — |
| Inbox | From the local mirror; "Loading…" (`role=status`) only if the mirror is not open yet | "Nothing yet. Apps' notifications appear here." | Row link refused: the link toast (C.4); the row is still marked read | Works offline; read marks sync later (no extra marker) |
| Export logs | "Uploading…" on the button, `aria-busy` | — | "Couldn't upload: <reason>. Nothing was shared." | Upload `aria-disabled`, "Needs your server" (M5-28) |
| Share summary | — | — | "Nothing on this phone can share text." (broker returned false) | Works offline once uploaded (text only) |
| Quick add calories | — | Calorie block absent when no calories are found | EatWell cannot open: "Open in EatWell" `aria-disabled` with the reason below it: "EatWell is off" / "EatWell isn't installed" / "Safe mode is on" (M5-15); "Add to agenda" still works | Works offline (opening EatWell is local) |
| EatWell prefilled sheet | — | A rejected value leaves its field empty with the hint "Enter calories" (no error on open, M5-14) | Existing EatWell errors on Add to diary | Existing pending behaviour |

#### C.4 Link handling: feedback and errors (S1, shell-wide)

Rule: **links only navigate**. Success is silent: the target screen is the feedback. A refusal is one toast, never a dialog, and is logged with caller, target, pattern and code, never parameter values (T-69).

| Situation | Code | What the owner sees | Copy |
| :-- | :-- | :-- | :-- |
| Inbound link opens | — | Target app on the route; no toast | — |
| Unknown app, undeclared path, bad value | `NOT_FOUND`, `INVALID_PARAMS` | Error toast; stays where they were | "Supra can't open that link." (M5-07) |
| Target off (turned off) | `UNAVAILABLE` | Error toast with action **Open App manager** | "<App> is off. Turn it on in App manager." |
| Safe mode on | `UNAVAILABLE` | Error toast with action **Open Settings** | "Safe mode is on, so apps can't open." |
| Same link again within 2 s | `RATE_LIMITED` | Nothing (the first one is already opening) | — |
| Signed out | — | Info toast; the link is dropped | "Sign in first, then open the link again." |
| Link arrives while Supra is starting | — | Opens once Today is shown; no toast | — |
| A subapp's `nav.open` refused | any | **No shell toast**: the calling app gets the error and shows its own message (design guide §7 rule) | — |
| Inbox row or notification link refused | any | Same toast as an inbound link | as above |
| `superapp://shell/…` not on the shell list | `NOT_FOUND` | Same as an unknown path | "Supra can't open that link." |
| Target crashes on open | — | Existing crash toast | Existing |

Back after a cross-app open closes the target and returns to the launcher (Q-1 (a)); no "back to <app>" affordance is drawn.

#### C.5 Share summary (text sent through Android's share sheet, Q-6 (a))

Plain text only, passed as `text` (and `title`), **never as `url`**. Built from already-redacted data (THREAT_MODEL T-73):

```text
Supra logs · 2026-12-03 10:44
Record: ab12cd34ef56gh7 (on my server)
Supra 0.x.y · bridge 1.6 · Android 16
Apps: contacts 0.6.0, eatwell 0.7.0 (error 10:42), weather 0.1.0 off
Log lines: 412 info · 31 warn · 6 error · rejected calls 12
Last errors:
 10:42 eatwell bundles.update_rejected: SHA-256 does not match the server record
 09:15 shell notify.reach_failed: [url] timed out
```

At most five last errors, each one line, ≤ 160 characters after redaction.

#### C.6 Tokens

All from `apps/shell/src/styles/tokens.css` (token set v2.1.0 at `556c9b7`; the Profile's SA-U1 still says v1.0.0, a Profile correction for Qz). Used: `--color-bg`, `--color-surface`, `--color-surface-raised`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-accent` (unread dot, primary buttons), `--color-accent-fill`, `--color-accent-text`, `--color-warning` (last error, SDK unmet: always with an icon and words), `--color-danger` (error toasts only; Roll back and Turn off are reversible and use the secondary button style), `--color-success`, `--color-focus`, `--focus-ring`, `--tap-target`, `--space-1…8`, `--radius-sm|md|lg|pill`, `--font-size-xs…xl`, `--weight-medium|semibold`, `--motion-duration` and `--motion-ease` (≤ 0.2 s; 0 under reduced motion), `--inset-*`, `--header-height`. EatWell keeps its own copied custom properties (design guide §5).

**No new tokens.** One new **glyph**, `inbox` (a tray outline on the existing 24-unit grid in `apps/shell/src/ui/Glyph.svelte`), for the Today header button; it carries a visible count, so it is not icon-only.

### D. Rationale & Constraints

- **App manager in Settings, not a tab.** It is an owner tool used rarely; Today stays the launcher. The inbox button on Today appears only with unread items, so the header stays calm (SA-U3 "fail visibly" without permanent noise).
- **One primary action in quick add.** When calories are found the owner almost always wants EatWell (K3 < 15 s); agenda stays one tap away (M5-15).
- **Source line on the prefilled sheet.** Cheap protection against a confused-deputy link (T-66, T-68): the owner sees who filled the values before tapping Add to diary.
- **`aria-disabled` over `disabled`.** Disabled buttons drop out of the D-pad path and hide their reason; the Profile is D-pad ready.
- **No confirmation dialogs.** Rollback and Turn off are one tap with a toast (PRD §7; `confirm()` is a lint error). Both are reversible: a newer version still installs after a rollback; Turn on restores.
- Constraints applied: SA-U1..U5, CORE-20..25, design guide §5 ("Links only navigate", 48 px, focus, reduced motion), PRD §7 and §8 (render < 300 ms with 500 inbox rows; WCAG 2.1 AA).
- **Departure from PRD §7 wording (for Jane):** the PRD lists "chips" in the quick add focus order; once text is typed the chips are static text announced through the live region, not controls, so they are not in the focus order. Starter chips (empty field) remain buttons, as today.

**Decision for Nick (A-1).** Manual rollback to the **built-in** copy when no published previous version is kept (first published update is bad but does not crash). (a) Not offered in P2-2: the button shows only when a published previous version exists, as the approved PRD reads (M5-22). (b) Offer "Roll back to built-in x.y.z": the built-in copy ships inside the signed APK, so it needs no server check and can work offline (THREAT_MODEL BR-3). **Recommendation: (b)**, because today's apps are on their first published versions and (a) leaves the owner no manual way back; cost: one more case in `updates.test.ts` and E2E, and Q-3's offline refusal would apply to published targets only. ~~Until Nick decides, build (a).~~ **Decided (Nick, 2026-12-03): (b)** (PRD v0.3 §12 Q-10). App detail then shows "Roll back to built-in x.y.z" only when no published previous version is kept and the built-in copy differs from the running version; it works offline and its note reads "Uses the copy built into Supra. Works offline."

Evidence: PRD `docs/features/SA-2026-005_App_Manager_Bus.md` v0.2; existing patterns in `apps/shell/src/ui/Settings.svelte` (`navrow`), `Diagnostics.svelte` (`kv`), `today/QuickAdd.svelte`, `Toasts.svelte` (one action per toast), `subapps/eatwell/src/main.ts` (`quickSheet`, `sheetHeader`, `mealSelect`); tokens `apps/shell/src/styles/tokens.css`.

From: Anansi
