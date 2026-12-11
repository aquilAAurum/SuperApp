[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (S1, S2, S3, S4 build), Jane (Input Model Contract and token audit), Russ (traversal, axe and contrast tests)

## Design Brief: Leave on time, Veridian dark mode and EatWell grocery pills, Sprint P2-4 (Doc ID D03)

> Prepared by Claude acting as Anansi (Core v4.1 persona, D03 producer per `core/governance/doc-registry.md`), from the [Sprint P2-4 Plan](../Sprint_P2-4_Plan.md) (Approved 2026-12-07, items 3-6), [ADR-020](../../../adr/ADR-020_Leave_By_And_Departure_Alerts.md) (Proposed), [SA-2026-015](../../../features/SA-2026-015_Veridian_Dark_Mode.md) (`V-1..V-6`, `VR-1..VR-5`), [D09](D09_Test_Plan.md) (`P24-L1..L6`, `VR-1..VR-5`, `P24-G*`), `THREAT_MODEL.md` `T-88..T-91` and the repository at `bb7bf3a`. Nick has not reviewed it; Jane has not yet audited the Input Model Contract (`2_DESIGN` exit).
> Repo references (versioned): tokens `apps/shell/src/styles/tokens.css` (token set **v2.1.0**), `apps/shell/src/ui/today/{Today,EventSheet}.svelte`, `apps/shell/src/today/grammar.ts`, `apps/shell/src/launcher/external.ts`, `apps/shell/src/native/CapabilityBroker.ts`, `subapps/eatwell/src/main.ts` (`groceriesView`). Prior brief: [P2-3 D03](../p2-3/D03_Design_Brief.md); every global rule there (C.0) still applies and is not repeated except where this sprint adds to it.

### Overview and goals

Brand promise: **One door, no surprises.** The day tells you *when to leave*, nudges you at that moment without exposing where you are going, and looks calm at night.

| # | Surface | Slice | Where |
| :-- | :-- | :-- | :-- |
| 1 | Leave-by line and poor-drive verdict | S1 | Today → Agenda rows |
| 2 | Leave on time editor, preset chips, Navigate | S1, S2 | Today → tap an item → Event sheet |
| 3 | Departure alert (unlocked and lock screen), exact-alarm notice | S2 | Android notification; Settings → Notifications |
| 4 | Veridian theme tokens and Theme picker | S3 | Whole shell; Settings → Display |
| 5 | Grocery `Target` and `Shaw's` pills | S4 | EatWell → Groceries |

Success measures: the leave time reads in one scan and never clips at 360 px and 130% font scale (D09 `P24-L2`); a drive time is set in ≤ 2 taps from an agenda row (open sheet, tap a chip); Navigate is one tap from the alert (time-to-exit < 15 s, plan §4); no lock-screen text other than "Time to leave"; every token pair in Veridian passes (Section B, computed); axe-core clean in Light, Obsidian and Veridian; a grocery item opens a store search in one tap after first-use consent.

### Section A. S1 and S2: Leave on time

#### A.0 Requirements

* **S1.** I see, on any timed item that has a drive time, the exact minute to leave, and I can set or change that drive time in two taps on a phone-calendar event or a Supra item. A bad-weather drive says so in words. (`P24-L1..L3`)
* **S2.** At the leave time my phone tells me, even locked and asleep, without showing the place on the lock screen; one tap starts directions; the alert goes away by itself when the event starts. If exact timing is not allowed I am told, calmly, how late it may be. (`P24-L4..L6`)

Data contract (ADR-020 §2 #1-#3; display and edit rules only): `leave = start − driveMin − prepMin`; drive and prep are whole minutes `1–240`; phone-calendar values live on the phone only, so the editor says so; Supra items store the buffer with the item as they do today. Anything labelled with a leave time is labelled **"(fixed)"**: there is no live traffic.

#### A.1 Today row: leave-by line

Shown for a **timed** item (Supra or phone calendar) that has `driveMin + prepMin > 0` and whose start is still ahead. Hidden for all-day items, for items whose start has passed, and when no drive or prep time exists (row exactly as today). Rows keep `3rem | 3px bar | body`; the line is one more `<p class="leave num">` **inside the existing `.ititle` button** (same tap target, no new stop), placed **after the meta line and before the weather line**.

```text
 3:00 PM │▌ Pick up Maya
         │▌ 3:00–3:30 PM · ● Kid 1
         │▌ ⏱ Leave 2:35 · 25m drive (fixed)
         │▌ ⚠ Snow: allow extra time              (poor drive verdict, P2-3 line style)

 9:00 AM │▌ Dentist
         │▌ ⏱ Leave 8:20 · 25m drive + 15m prep (fixed)

 9:00 AM │▌ Dentist                                (now 8:31, past the leave time)
         │▌ ⏱ Leave now · 25m drive (fixed)         (accent weight, see below)
```

| Case | Line text | Style |
| :-- | :-- | :-- |
| Drive only | `Leave 2:35 · 25m drive (fixed)` | Glyph `--color-accent`; text `--color-text`, `--weight-semibold` |
| Drive and prep | `Leave 8:20 · 25m drive + 15m prep (fixed)` | Same |
| Prep only | `Leave 8:50 · 10m prep (fixed)` | Same |
| Duration ≥ 60 min | `1h 5m drive`, `2h drive` (never `65m`) | Same |
| Leave time reached, event not started | `Leave now · 25m drive (fixed)` replaces `Leave 2:35`; recalculated on the minute | Text `--color-accent`, glyph unchanged (colour is never the only cue: the word **now** changes) |
| Event started or ended | Line removed | — |
| Leave time before today's midnight (event 12:20 AM) | `Leave 11:55 PM · 25m drive (fixed)` (clock only; the row's day already tells which day) | Same |

Rules:
- **Time format** is the app's clock formatter (`fmtClock`) for the leave time; the AM/PM is dropped only when it matches the event's start period shown in the row's time column (so `Leave 2:35` under `3:00 PM`), and kept otherwise (`Leave 11:55 PM`).
- **Poor-weather drive verdict** (P2-3 §C.1 rule, unchanged data): when the item has a drive/prep buffer and `driveVerdict !== 'ok'`, the weather line is replaced by the verdict, now phrased `"<Condition>: allow extra time"` (≤ 36 chars; e.g. `Snow: allow extra time`, `Icy roads: allow extra time`, `Poor visibility: allow extra time`; unknown value → `Check the drive`). `warning` glyph always present; text `--color-text`, `--weight-semibold`; 3 px `--color-warning` left border (never warning-coloured text on a tint). The leave time is **never changed automatically** by a verdict: it stays fixed and the verdict only advises.
- **Layout:** `display: flex; gap: var(--space-1); align-items: flex-start`, glyph `flex: none`, text `min-width: 0; overflow-wrap: anywhere`, `--font-size-xs` (`--font-size-sm` is not used so the row stays compact), `line-height: var(--line-height-body)`. At 360 px and 130% the line wraps to two lines and the row grows; the time column and bar do not move. Row min-height 56 px as before.
- **Accessible name** appended to the `.ititle` button: `"Leave at 2:35 PM. 25 minute drive, fixed estimate."` / `"Leave now. 25 minute drive, fixed estimate."` and, when present, `"Drive warning: Snow, allow extra time."`. Glyphs `aria-hidden`.
- **Live update:** the line re-renders on the minute; no announcement (it is not an alert). The `Leave now` state is not announced either; the notification is the alert.
- New glyph: `drive` (24-unit grid, `Glyph.svelte`, outline, `aria-hidden`); Jules checks for an existing clock/route glyph first.

#### A.2 Event sheet: "Leave on time" section, presets and Navigate

Applies to **phone-calendar events** and **Supra items with a start time** (both open `EventSheet`). Inserted **after the Weather section and before "Whose event"**, as a `<section aria-labelledby="ev-leave-h">` with a visible `h3` "Leave on time".

```text
 Pick up Maya
 Wed 9 Dec · 3:00–3:30 PM
 ┌───────────────────────────────────────┐
 │ ☂ Snow, 70% chance · 28°              │   Weather (P2-3)
 │ ⚠ Drive: icy roads. Leave early.      │
 └───────────────────────────────────────┘
 Leave on time
 Drive time
 [ +10 ] [ +15 ] [ +25 ] [ +40 ]  [ Other… ]
 Leave 2:35 PM · 25 min drive (fixed)        ← live result, role="status"
 Saved on this phone only.                   ← phone-calendar events only
 [ Remove drive time ]                       ← only when set
 [ + Add prep time ]
 [ 🧭 Navigate to 12 Main St, Milford ]      ← only when the item has a location
 Whose event …
```

**Controls (DOM = focus order):**
1. **Preset chips**, `role="group" aria-label="Drive time"`. Four pills `+10`, `+15`, `+25`, `+40` (visible label) in a wrapping flex row, `gap: var(--space-2)`, each `min-height: var(--tap-target); min-width: var(--tap-target)`, `padding: 0 var(--space-4)`, `--radius-pill`, `--font-size-md`, secondary style (`--color-surface-raised` fill, `1px solid var(--color-border-control, var(--color-border))`). Chips **set** the drive time to that many minutes (they do not add), use `aria-pressed` for the current value, and the accessible name is `"Set drive time to 25 minutes"`. Each tap saves immediately (no Save button), updates the result line and the Today row at once and shows the toast `"Drive time 25 min. Leave 2:35."` with **Undo** (6 s) that restores the previous value.
2. **Other…** pill reveals, in place below the group, `<label for>` "Drive minutes" + `<input type="number" inputmode="numeric" min="1" max="240" step="1" enterkeyhint="done">` (48 px tall) and an **Add** button. Focus moves to the input when revealed; Enter or **Add** saves; Escape/Back collapses and returns focus to **Other…**. Out-of-range → inline `role="status"` text `"Enter 1 to 240 minutes."`, value not saved. An existing value that equals no preset (e.g. 18) shows as **Other: 18** pressed.
3. **Remove drive time** (secondary, `aria-label="Remove drive time and leave-by"`), visible only when a drive time exists. Toast `"Drive time removed."` with Undo. Removing also cancels the alert (ADR-020 #6).
4. **+ Add prep time** reveals a second input "Prep minutes" (same rules, no chips); when prep exists the button reads **Prep: 15 min** and opens the input. Prep is optional and shown only for events that have a start time.
5. **Navigate** (see A.2.2).

**Result line:** `<p role="status" class="num">` with the same wording as Today (`Leave 2:35 PM · 25 min drive (fixed)`, spelled `min` here because the sheet has room), polite, updated on every change. When nothing is set: `"Set a drive time to see when to leave."` (muted).

**Storage wording:** phone-calendar events show **"Saved on this phone only."** (muted, `--font-size-xs`) because the drive time is never synced and never written to the calendar (E-3); Supra items show nothing (they sync like any item).

**Inline edit on a Supra item without a start time:** the section is hidden (no start, no leave time) and no placeholder is shown.

##### A.2.1 Exact-timing notice in the sheet

When a drive time is first saved on a phone that has not allowed `SCHEDULE_EXACT_ALARM` and the owner has not declined: an inline panel (`<div role="note">`, `--color-surface-raised`, 1 px border) **below the result line**, **no modal, focus not moved**:

```text
 ┌──────────────────────────────────────┐
 │ For exact timing, allow Alarms &     │
 │ reminders for Supra.                 │
 │ [ Open settings ]   [ Not now ]      │
 └──────────────────────────────────────┘
```

- **Open settings** opens the system "Alarms & reminders" page; on return the panel re-checks `canScheduleExactAlarms()` and disappears if granted (toast `"Exact timing on."`). **Not now** hides the panel and remembers the choice; the drive time is still saved and the alert still works with the stated tolerance.
- After **Not now** (or when Android has revoked the permission later), a one-line **muted** note stays beside the result line instead of the panel: `"Alert may arrive up to 10 minutes late."` (`--color-text-muted`, with the `drive` glyph removed; words carry meaning). It is not repeated on every row of Today.

##### A.2.2 Navigate

- A full-width secondary button, `min-height: var(--tap-target)`, label `"Navigate to <location>"` (location single line, ellipsised at the **end** to fit, full text in the accessible name: `aria-label="Navigate to 12 Main Street, Milford MA"`), `compass` glyph `aria-hidden`. Placed **last in the Leave section**.
- **No location:** the button is `aria-disabled="true"` (focusable) with the reason as visible text under it, `"No place on this event."` Never hidden, so the control does not appear and disappear between events.
- **Behaviour:** calls `launcher.open` with the ADR-020 #10 target (`google.navigation:q=…`, fallback `geo:0,0?q=…`). Success is silent (Maps is the feedback). On refusal or no Maps: toast `"Couldn't open Maps."`; the sheet stays open and focus stays on the button. A location too long to fit the 128-character cap is shortened as ADR-020 specifies; the button label still shows the full location.
- First use shows the existing `apps.launch` consent, unchanged.
- The location string is shown only inside this unlocked sheet; it never appears in any notification (A.3).

#### A.3 Departure alert: notification anatomy

Posted on the **`alerts`** channel at the leave time (ADR-020 #4-#6). One per item; a repost replaces it. Quiet hours do not hold it. It carries no more than two actions.

**Unlocked (shade and heads-up):**

```text
┌────────────────────────────────────────────┐
│ ⏱ Supra · now                              │
│ Pick up Maya                               │   title = item title (≤ 80 chars)
│ Leave by 2:35 · 25m drive                  │   body (fixed time; true even if late)
│ [ Navigate ]  [ Open ]                      │
└────────────────────────────────────────────┘
```

**Locked (public version, `VISIBILITY_PRIVATE`):**

```text
┌────────────────────────────────────────────┐
│ ⏱ Supra · now                              │
│ Time to leave                              │   no body, no title, place, attendee or note
└────────────────────────────────────────────┘
```

| Aspect | Contract |
| :-- | :-- |
| Channel | `alerts` (high importance, ADR-015 #2): heads-up, sound and vibration per the owner's channel settings |
| Title / body (unlocked) | Item title, then `"Leave by 2:35 · 25m drive"`. With prep: `"Leave by 8:20 · 25m drive + 15m prep"`. Title truncated by the system; the plugin cuts it at 80 characters |
| Lock screen | Title **exactly** `Time to leave`, no body, no actions shown on the locked card; this holds whatever the phone's "sensitive content" setting is (ADR-020 #5, T-89) |
| Never present | Place or address, attendees, notes, weather text, health or contact names, in either version or in the notification extras |
| Small icon / colour | Supra's monochrome small icon; no theme colour is applied to the notification |
| Actions | **Navigate** (only when the item has a location; opens the shell on `superapp://today/leave/<key>?go=navigate`, which calls `launcher.open`; Android asks to unlock first) and **Open** (`superapp://today/leave/<key>`, opens the Event sheet). Labels are verbs, ≤ 12 characters |
| Tap on body | Same as **Open** |
| Expiry | Removes itself at the event's start time (`timeoutAfter`, T-89); never shown for an event that has already started |
| Replace / cancel | Editing the start time or drive time, hiding the calendar or deleting the item reschedules or cancels it; the same id replaces |
| If exact timing is off | Same alert, up to 10 minutes late; the body still reads the fixed `Leave by` time, so a late alert is still correct |

Copy rules: sentence case, no emoji, no exclamation marks, no `urgent`/`hurry`. The wording says what to do (`Leave by`), not how the owner is doing.

**Settings → Notifications addition** (inside the P2-3 Notifications sub-screen, after "Quiet hours"): a **Departure alerts** group.

```text
 Departure alerts
 Exact timing: On                         ← or "Off · may arrive up to 10 minutes late"
 [ Allow exact timing ]                   ← only when Off; opens the system page
 Departure alerts ignore quiet hours.     ← muted, one line
```

State is a word, never colour alone. The button is a native `button` ≥ 48 px. The hub summary for Notifications is unchanged.

#### A.4 Focus, keyboard and accessibility (S1, S2)

- **Event sheet focus on open:** still `h2#ev-h` (`tabindex="-1"`); the new section is **never** the default-focused control. Focus order inside the sheet: Weather (not a stop) → **Leave on time**: `+10` → `+15` → `+25` → `+40` → Other… (→ minutes input → Add, when revealed) → Remove drive time (when set) → Add prep time (→ prep input, when revealed) → exact-timing panel (**Open settings**, **Not now**, when shown) → **Navigate** → Whose event chips → … → Hide this calendar → Open in Calendar → Close.
- Arrow keys do not roam inside the chip group (plain buttons in a normal tab order, so D-pad Up/Down and Tab behave the same). Enter/Space activate. `aria-pressed` reflects the saved value.
- After tapping a chip, **focus stays on that chip**; the result line (`role="status"`) and the toast announce the change. After **Remove**, focus moves to **+10** (the first chip). After closing the sheet, focus returns to the agenda row that opened it (P2-3 rule).
- Android **Back** closes the topmost surface: revealed input → sheet. The exact-timing panel is not a surface.
- **Targets:** every new control ≥ 48 × 48 px; chips wrap at 130% (none truncates, none overlaps). `outline-offset` keeps the focus ring visible inside the scrolling sheet.
- **Not colour alone:** `Leave now` is a word change; poor verdicts carry the `warning` glyph and words; `aria-pressed` chips also change weight (`--weight-semibold`) and show a 2 px `--color-accent` underline-bar inside the pill, not only a fill change.
- **Reflow:** at 360 px wide and 130% font scale, the sheet scrolls vertically only (no horizontal scroll); the Navigate label ellipsises, its accessible name does not.
- **Reduced motion:** the panel appears/disappears without animation; the toast uses `--motion-duration` (0 s under reduced motion).
- **No `alert`/`confirm`/`prompt`;** every confirmation is a toast with Undo (SA-U2). No hover-only UI.
- **Screen reader:** the leave line is read as part of the row's accessible name; the notification title/body are plain text; the lock-screen version is `Time to leave` only.

#### A.5 States

| Surface | Loading | Empty | Error / refused | Degraded |
| :-- | :-- | :-- | :-- | :-- |
| Leave line (Today) | Absent until the local store is read (first paint without it, no layout jump: row min-height 56 px) | Absent when no drive/prep | Never an error row | Offline: works (all local) |
| Leave section (sheet) | Chips render immediately from local state | `"Set a drive time to see when to leave."` | Invalid minutes: `"Enter 1 to 240 minutes."`; save failure toast `"Couldn't save the drive time."` (value reverts) | Works offline; calendar events need calendar access already granted |
| Exact-timing panel | — | Absent when granted or declined | — | Declined/revoked: muted note `"Alert may arrive up to 10 minutes late."` |
| Navigate | — | Disabled with `"No place on this event."` | Toast `"Couldn't open Maps."` | Maps missing: falls back to `geo:` (a chooser may appear) |
| Departure alert | — | No alert for items without drive time | Notification permission off: no alert; the Notifications screen shows its existing permission prompt | Late delivery up to 10 minutes without exact timing |

#### A.6 Input Model Contract additions (touch primary; D-pad and keyboard ready)

| Surface | Focus on open | Focus order (DOM order) | Keys | Back / Escape |
| :-- | :-- | :-- | :-- | :-- |
| **Today row** | Unchanged | The leave and verdict lines are inside the row's title button, **not extra stops** | Enter/OK opens the Event sheet | Unchanged |
| **Event sheet, Leave on time** | `h2#ev-h` (unchanged) | +10 → +15 → +25 → +40 → Other… → (minutes input → Add) → Remove drive time → Add prep time → (prep input) → (exact-timing panel) → Navigate | Enter/Space on a chip saves; Enter in a number input saves; nothing saves on Tab alone | Back/Escape: collapse revealed input, then close sheet; focus returns to the agenda row |
| **Notifications sub-screen, Departure alerts** | Unchanged (sub-screen `h1`) | After Quiet hours: Allow exact timing (when shown) → next control | — | Back → hub (P2-3 rule) |

### Section B. S3: Veridian dark mode (`SA-2026-015`, `V-1..V-6`)

#### B.0 Approach

Veridian is a **forest-and-cream** dark theme: a deep green canvas (never `#000000`), warm cream text, **amber** as the one active/accent hue and **brushed copper** for filled controls. It is a token set only: `[data-theme='veridian']` in `tokens.css`, the same roles as Obsidian, **no new component styles**, plus one **additive** token (`--color-border-control`, B.4) so form-field outlines can reach 3:1. All values below were computed with the WCAG 2.1 formula (relative luminance, `(L1+0.05)/(L2+0.05)`); **Jules re-checks them with a unit test over the token file** (D09 `VR-3`). Every ratio is rounded down to two decimals.

Surfaces: `--color-bg` canvas `#1A1E17`, `--color-surface` card `#252A23`, `--color-surface-raised` `#2F352C`. Card against canvas is only 1.15:1 (raised against card 1.16:1), so **separation never relies on tint**: every card keeps its 1 px `--color-border` hairline (SA-2026-015 `V-3`).

**Fresh install and `System` → dark both resolve to Veridian** (`V-1`); `Dark (Obsidian)` keeps the existing set, unchanged.

#### B.1 Token table: `[data-theme='veridian']`

| Token | Veridian value | Role / note |
| :-- | :-- | :-- |
| `color-scheme` | `dark` | |
| `--color-bg` | `#1A1E17` | Canvas |
| `--color-surface` | `#252A23` | Card |
| `--color-surface-raised` | `#2F352C` | Sheets, chips, inputs, pills |
| `--color-border` | `#4A5245` | Hairline (decorative separator) |
| `--color-border-control` *(new, additive)* | `#78826E` | Outline of inputs, checkboxes, switches and unselected chips (≥ 3:1) |
| `--color-text` | `#E0E0D1` | Cream |
| `--color-text-muted` | `#A8AC9A` | Secondary text |
| `--color-system-bars` | `#1A1E17` | Behind status and navigation bars (`V-4`); Obsidian stays `#000000` |
| `--color-accent` | `#DAA520` | Amber: text, lines, now-needle, active/due |
| `--color-accent-fill` | `#C4803F` | Brushed copper: filled controls, FAB |
| `--color-accent-text` | `#1A1E17` | Dark canvas glyph/text **on** copper |
| `--color-accent-soft` | `rgb(218 165 32 / 0.12)` | Amber 12% tint |
| `--color-danger` | `#F28B82` | |
| `--color-success` | `#6FCF97` | |
| `--color-warning` | `#E8A33D` | Border and glyph only; words always `--color-text` |
| `--color-focus` | `#9CCBF2` | Pale blue focus ring (distinct from amber) |
| `--color-domain-health` | `#6FCF97` | |
| `--color-domain-contacts` | `#E58F7B` | **Coral** (was amber): `V-2` |
| `--color-domain-news` | `#B9A4F0` | Text-safe |
| `--color-domain-news-mark` | `#8F7AD6` | Bars and icons only |
| `--color-cat-you` | `#7DB4E8` | |
| `--color-cat-partner` | `#EE86A6` | Rose |
| `--color-cat-kid1` | `#4FC3C7` | |
| `--color-cat-kid2` | `#B4CB5E` | **Lime** (was amber): `V-2` |
| `--color-cat-family` | `#7FD39A` | |
| `--color-cat-fyi` | `#B9A4F0` | |
| `--color-kind-event` | `#7DB4E8` | |
| `--color-kind-task` | `#E8A33D` | |
| `--color-kind-focus` | `#58A584` | **The timeline / active-block green**, lightened from the brief's `#386956` (2.32:1 on card, fails) |
| `--color-kind-date` | `#F08DB5` | |
| `--color-kind-reminder` | `#B9A4F0` | |
| `--color-now` | `#DAA520` | Now-needle |
| `--shadow-raised`, `--shadow-card` | `none` | Unchanged; depth is border and tint, not shadow |

Everything not listed (spacing, radii, type, motion, `--badge-*`, `--tap-target`, insets) is inherited unchanged from `:root`. `:root[data-theme='light']` and `[data-theme='dark']` are untouched. The `:root:not([data-theme='dark'])` light `@media` rule must also exclude `veridian`.

#### B.2 Computed contrast: every pair

Ratios are of the **foreground colour on each background**. Requirements: text **≥ 4.5:1**; non-text (bars, icons, lines, control outlines, focus) **≥ 3:1**; "—" means the pair is not used. Passing values only; no pair fails.

**Text and accent roles**

| Foreground (token, value) | on canvas `#1A1E17` | on card `#252A23` | on raised `#2F352C` | Use / requirement |
| :-- | :-- | :-- | :-- | :-- |
| `--color-text` `#E0E0D1` | 12.68 | 10.98 | 9.45 | Body text ≥ 4.5 (AAA) ✓ |
| `--color-text-muted` `#A8AC9A` | 7.27 | 6.30 | 5.42 | Secondary text ≥ 4.5 ✓ |
| `--color-accent` `#DAA520` | 7.56 | 6.54 | 5.63 | Amber text and lines ≥ 4.5 ✓ |
| `--color-warning` `#E8A33D` | 7.84 | 6.79 | 5.84 | Glyph/border ≥ 3 ✓ (text is `--color-text`) |
| `--color-danger` `#F28B82` | 7.08 | 6.13 | 5.28 | Error text ≥ 4.5 ✓ |
| `--color-success` `#6FCF97` | 8.90 | 7.70 | 6.63 | ≥ 4.5 ✓ |
| `--color-focus` `#9CCBF2` | 9.85 | 8.53 | 7.34 | Focus ring ≥ 3 ✓ |

**Filled controls**

| Pair | Ratio | Requirement |
| :-- | :-- | :-- |
| `--color-accent-text` `#1A1E17` on `--color-accent-fill` `#C4803F` | **5.24** | Text on copper ≥ 4.5 ✓ |
| Cream `#E0E0D1` on `#C4803F` (rejected) | 2.42 | Fails: why `--color-accent-text` is dark |
| Brief's copper `#B87333` with dark `#1A1E17` text (rejected) | 4.46 | Fails 4.5 by 0.04: copper lightened to `#C4803F` |
| `--color-accent-fill` `#C4803F` vs canvas | 5.24 | Control boundary ≥ 3 ✓ |
| `--color-accent-fill` `#C4803F` vs card | 4.54 | ≥ 3 ✓ |
| `--color-accent-fill` `#C4803F` vs raised | 3.90 | ≥ 3 ✓ |
| `--color-accent` `#DAA520` text on `--color-accent-soft` over card (`#3B3923`) | 5.23 | ≥ 4.5 ✓ |
| `--color-text` on accent-soft over card | 8.77 | ✓ |
| `--color-text-muted` on accent-soft over card | 5.03 | ✓ |

**Lines, outlines and system bars (non-text, ≥ 3:1 unless decorative)**

| Pair | Ratio | Note |
| :-- | :-- | :-- |
| `--color-kind-focus` `#58A584` (timeline) vs card / canvas / raised | **4.97** / 5.74 / 4.28 | ≥ 3 ✓ (brief's `#386956` was 2.32 on card) |
| `--color-domain-news-mark` `#8F7AD6` vs canvas / card / raised | 4.77 / 4.13 / 3.55 | Bars/icons ≥ 3 ✓ |
| `--color-border-control` `#78826E` vs canvas / card / raised | 4.20 / 3.64 / **3.13** | Form outlines ≥ 3 ✓ |
| `--color-border` `#4A5245` vs canvas / card / raised | 2.08 / 1.80 / 1.55 | **Decorative** card hairline only; no control relies on it (WCAG 1.4.11 does not require it for non-interactive separators) |
| Card vs canvas `#252A23` / `#1A1E17` | 1.15 | Tint delta only; hairline carries the separation |
| Raised vs card `#2F352C` / `#252A23` | 1.16 | Same |
| Raised vs canvas | 1.34 | Same |
| White glyphs `#FFFFFF` on `--color-system-bars` `#1A1E17` | 16.91 | Light status/navigation icons ✓ |

**Domain and category hues (text and 8 px dots), plus 12% badge tint**

The badge rule (spec §3) fills 12% of the hue over the card and keeps **full-strength text**; the last column is the hue on its own badge fill.

| Token (value) | on canvas | on card | on raised | on its 12% badge over card |
| :-- | :-- | :-- | :-- | :-- |
| `--color-domain-health` `#6FCF97` | 8.90 | 7.70 | 6.63 | 5.97 |
| `--color-domain-contacts` `#E58F7B` | 6.88 | 5.96 | 5.13 | 4.86 |
| `--color-domain-news` `#B9A4F0` | 7.75 | 6.72 | 5.78 | 5.31 |
| `--color-cat-you` `#7DB4E8` | 7.70 | 6.67 | 5.74 | 5.27 |
| `--color-cat-partner` `#EE86A6` | 6.92 | 5.99 | 5.16 | 4.90 |
| `--color-cat-kid1` `#4FC3C7` | 8.02 | 6.95 | 5.98 | 5.54 |
| `--color-cat-kid2` `#B4CB5E` | 9.38 | 8.12 | 6.99 | 6.27 |
| `--color-cat-family` `#7FD39A` | 9.41 | 8.15 | 7.01 | 6.29 |
| `--color-cat-fyi` `#B9A4F0` | 7.75 | 6.72 | 5.78 | 5.31 |
| `--color-kind-event` `#7DB4E8` | 7.70 | 6.67 | 5.74 | — |
| `--color-kind-task` `#E8A33D` | 7.84 | 6.79 | 5.84 | — |
| `--color-kind-date` `#F08DB5` | 7.39 | 6.40 | 5.51 | — |
| `--color-kind-reminder` `#B9A4F0` | 7.75 | 6.72 | 5.78 | — |
| `--color-now` `#DAA520` | 7.56 | 6.54 | 5.63 | — |

All text pairs ≥ 4.5 ✓; all dot/line uses ≥ 3 ✓.

#### B.3 `V-2` colour-meaning collisions

Amber `#DAA520` is **the** Veridian accent (active, due, now-needle, links). In Obsidian, amber also meant Contacts and `kid2`; in Veridian those two move so no unrelated meaning shares the swatch:

| Meaning | Obsidian | Veridian | Hue (HSL °) | Distinguished from amber (43°) by |
| :-- | :-- | :-- | :-- | :-- |
| Accent / due / now | blue `#3B82F6` | amber `#DAA520` | 43 | — |
| Contacts domain, overdue outreach | amber `#F59E0B` | coral `#E58F7B` | 11 | 32° hue gap; the People strip always shows a person glyph and the name |
| `kid2` category | amber `#F59E0B` | lime `#B4CB5E` | 73 | 30° gap, much higher luminance; category is always the custom label text beside the dot |
| Warning | amber `#F59E0B` | `#E8A33D` | 36 | **Intentional near-match**: warning is only a glyph and 3 px border beside words, never a lone swatch |
| `kind-task` | amber | `#E8A33D` | 36 | Same rule: task rows always carry the `task` glyph and checkbox |

Rule for builders: **swatch alone never carries meaning** (C.0). Where two tokens are visually close (accent/warning/task), a glyph or word is always present. The 1.10:1 amber-to-coral and 1.24:1 amber-to-lime luminance deltas are why the hue shift, not luminance, is the cue; the shape and label rule backs it up. Jane audits this on the People strip, the Week legend and the Quick add "For" chips.

#### B.4 Form outlines: why `--color-border-control`

WCAG 1.4.11 asks for 3:1 on the visual boundary of an interactive control. The shared hairline `--color-border` is 1.80:1 on a card, so using it for inputs would fail. Veridian therefore adds one **additive** token, `--color-border-control` (`#78826E`, 3.13–4.20), used by `input`, `select`, `textarea`, checkbox and switch outlines and unselected chips. To avoid a change to Obsidian and Light, components read `var(--color-border-control, var(--color-border))`: where the token is undefined the old hairline still applies. **Jane decides** whether to define the token for Obsidian and Light in the same PR (their existing control outlines are about 1.3:1 and 1.4:1).

#### B.5 Depth and subtle texture (`V-3`, CSP-safe)

- **Allowed:** a barely-there paper grain on `--color-bg` only. Prefer **pure CSS** with no `url()`: two `radial-gradient`s at ≤ 4% alpha, or a repeating 1 px `linear-gradient`; a `url("data:image/svg+xml,…")` `feTurbulence` grain is allowed only if the shell CSP's `img-src` already permits `data:` (Jules checks `ADR-003` and the shell CSP before use). **Zero external fetches**, no `filter` or blur on scrolling content, no animation.
- **Never behind text-carrying cards:** cards (`--color-surface`, raised) stay flat, so measured text contrast is the one in B.2. Texture lives on the canvas only.
- **Contrast budget:** worst case, a 4% white lift on canvas gives `#232720`. Muted text is still 6.53:1, cream 11.39:1, amber 6.79:1 there, so B.2 holds with the texture on. Anything lighter than 4% needs a re-check.
- **Depth** comes from the hairline, the tint steps (canvas → card → raised) and 12% tints, not shadows (`--shadow-*` stay `none`). No glow on the amber accent.
- **Budget (`VR-5`):** the texture must not change cold-start or write-frame time beyond P2-1 noise; Jules measures with and without it and drops it if it costs more than the budget. `prefers-reduced-motion` has no effect on a static texture; transitions follow `V-6` (≤ 0.2 s via `--motion-duration`, `0s` when reduced).

#### B.6 System bars, Settings and subapps

- **System bars (`V-4`):** `--color-system-bars: #1A1E17` in Veridian, `#000000` in Obsidian Dark, `#F5F7FA` in Light. Status and navigation icons are **light** in both dark themes (16.91:1 on Veridian). The native bar colour must follow the theme change without a restart (the P2-1 mechanism).
- **Subapps (`V-5`):** the bridge envelope is unchanged: subapps receive `theme: 'dark'` under Veridian and keep their own Obsidian-style palette. R1 is **shell-only**; a subapp inside Veridian therefore shows its own dark colours. This is accepted and called out in the Theme helper text below.
- **Settings → Display → Theme** (stays inline on the hub, P2-3 §C.7). A native `<select>` (label "Theme", 48 px) with options in **exactly this order**:

  | # | Label | Value | Behaviour |
  | :-- | :-- | :-- | :-- |
  | 1 | `System (Veridian)` | `system` | Follows the phone: dark → Veridian, light → Light. **Default on a fresh install** |
  | 2 | `Veridian` | `veridian` | Always Veridian |
  | 3 | `Dark (Obsidian)` | `dark` | The existing slate-and-cobalt dark |
  | 4 | `Light` | `light` | |

  Helper line under the select (muted, `--font-size-xs`, `aria-describedby`): `"Apps you add keep their own dark colours."` The change applies at once, with no toast or restart; the select keeps focus. Existing owners who chose `System`, `Dark` or `Light` keep that choice (their `dark` stays Obsidian); only fresh installs and `System`-resolving-dark pick Veridian.
- **`color-scheme`** is `dark` for Veridian so native form controls and scrollbars match.

#### B.7 Input Model and accessibility for S3

- No new interactive surface; the Theme select is the only control. Focus ring `--focus-ring` (2 px `--color-focus`) is 8.53:1 on card, so it is visible on every Veridian surface; outline offset keeps it clear of the 1 px hairline.
- **Axe (`VR-2`)** runs Today, Week, QuickAdd, EventSheet, ContactSheet, Apps, Settings hub and every sub-screen in Veridian with `reducedMotion: 'reduce'` set **before** switching theme.
- **Not colour alone** is checked per B.3; selected Week day, unread dots and overdue chips already use words or glyphs and need no change.

### Section C. S4: EatWell grocery deep-link pills

#### C.0 Requirements

* **S4.** On the Groceries tab I tap **Target** or **Shaw's** beside any item and the store's app (or its website) opens already searching for that item. The first time, Supra asks once whether the app may open other apps. (`P24-G1`, `P24-G2`)

EatWell is a sandboxed subapp (design guide §5): it copies the tokens it needs and calls `launcher.open` only through `@superapp/sdk`; it needs `"apps.launch"` in its `app.json` optional scopes (plan item 6). Nothing else in the subapp changes.

#### C.1 Row layout

Current row: `li.grocery` = a checkbox-role button (box + name) and an icon `×` Remove. New row adds a second line holding the pills **below** the name, inside the `li`, so the checkbox button keeps its full-width tap target:

```text
┌───────────────────────────────────────────┐
│ [☐] 2 lb apples                       [×] │   checkbox button (≥ 48 px) · Remove
│     [ Target ↗ ]  [ Shaw's ↗ ]            │   pills row (indented under the name)
└───────────────────────────────────────────┘

At 360 px · 130% font scale:
┌───────────────────────────────────────────┐
│ [☐] 2 lb organic Honeycrisp           [×] │   name wraps to as many lines as needed
│     apples, bagged                        │
│     [ Target ↗ ]                          │   pills wrap; none truncates
│     [ Shaw's ↗ ]                          │
└───────────────────────────────────────────┘
```

- **DOM order = visual order = focus order:** checkbox button → **Target** → **Shaw's** → Remove (×). (The `×` stays last in the row so a mistaken Tab–Enter on the pills never removes an item.)
- Each pill is a native `<button type="button" class="store-pill">` (not a link: the open goes through the bridge). Label is **text plus a small `external` glyph** (`aria-hidden`): visible text exactly `Target` and `Shaw's` (use the plain apostrophe `'`, not a typographic one, so the visible text matches the `aria-label` exactly).
- **Size:** `min-height: 48px; min-width: 48px; padding: 0 var(--space-4)`; visual pill is a rounded rectangle (`--radius-pill`), `--font-size-sm`, weight `--weight-medium`. Hit area is the whole pill. Gap between pills `var(--space-2)` (≥ 8 px so adjacent targets satisfy 2.5.8). The pills row is `display: flex; flex-wrap: wrap; gap: var(--space-2)`, left-aligned under the item name with `padding-inline-start` equal to the checkbox column width.
- **Style:** secondary pill: fill `--color-surface-raised`, border `1px solid var(--color-border-control, var(--color-border))` (the subapp copies the Veridian-safe fallback: its own dark palette's equivalent), text `--color-text`, glyph `--color-text-muted`. **No store brand colours** (no Target red, no Shaw's blue): the app's palette stays one voice and avoids a colour-only cue; the **word** identifies the store.
- **Checked items (`.done`):** pills stay visible and enabled (the owner may want to re-search) but muted: text `--color-text-muted`. They are not hidden, so the layout does not change on check.
- **Accessible names:** `aria-label="Search <item> at Target"` and `aria-label="Search <item> at Shaw's"`, where `<item>` is the grocery's **name only** (e.g. `apples`, not `2 lb apples`). The visible text is shorter than the name, which is acceptable because the visible words (`Target`, `Shaw's`) appear inside the label (WCAG 2.5.3 Label in Name).
- **Reduced motion:** a pressed pill uses a 0.2 s background change via `--motion-duration`, instant under reduced motion; no ripple, no loader.

#### C.2 Behaviour

- Tap → `launcher.open` (via `@superapp/sdk`) with an `https:` target built from a **fixed template** (T-91, plan item 6): `https://www.target.com/s?searchTerm=<q>` and `https://www.shaws.com/shop/search-results.html?q=<q>`, with `<q>` = `encodeURIComponent` of the cleaned item **name**.
- **Privacy rule for `<q>` (T-91):** the name only. Quantities, units, notes, the aisle, the source ("from Tuesday's plan"), recipe or meal names, calories and any health field are never in the URL. A name that is empty after cleaning disables both pills (`aria-disabled="true"`, reason below). The name is cut at 100 characters (the item field's `maxLength`) and the whole URL stays under the 2048-character `https:` cap (API 1.7).
- Android opens the store's app when it has registered the link (App Links), else the browser. No Supra UI shows in between; success is silent.
- **Errors (toast, SA-U2):** a refusal or `UNAVAILABLE` → `"Couldn't open Target."` / `"Couldn't open Shaw's."`; the list and focus stay put on the pill. No retry loop.

#### C.3 First-use consent flow (`apps.launch`)

The first pill tap in this install triggers the shell's existing `apps.launch` consent (T-44, T-81), unchanged by this sprint:

```text
 EatWell wants to open other apps       ← shell dialog (existing copy and layout)
 [ Not now ]            [ Allow ]
```

- **Allow:** the pending launch continues automatically (the owner does not tap the pill again); the store opens.
- **Not now:** nothing opens; the pills remain, show a toast `"Open other apps is off for EatWell. Turn it on in Settings → Permissions."` once per session, and stay enabled so the owner can change their mind (tapping again re-asks if the grant is still undecided, or repeats the toast if denied).
- If the grant was **revoked** later, the same toast appears; the pills do not disappear.
- The consent appears in the shell, not in the subapp, so its own accessibility is the shell's (focus trapped, Back = Not now). Focus returns to the pill that was tapped when the dialog closes.
- **Before consent is granted the pills do nothing outward**: no request, no URL, nothing leaves the phone.

#### C.4 States and degraded cases

| Case | Behaviour |
| :-- | :-- |
| Empty list | Unchanged empty card; no pills |
| Item with a long name | Name wraps; pills wrap beneath; nothing truncates |
| Item just added, not yet synced | Pills work (local data only) |
| Offline | The launch still goes out to the OS; the store app/browser shows its own offline state; Supra shows no error (it cannot know) |
| Browser build / no bridge | The pills are `aria-disabled` with `"Open in the Supra app to search stores."` (visible text under the row, muted, first row only to avoid repetition, plus each pill's `aria-describedby` to it) |
| Name empty after cleaning | Pills `aria-disabled` with `"Add a name to search."` |

#### C.5 Input Model Contract (touch primary; D-pad and keyboard ready)

| Surface | Focus on open | Focus order (DOM order) | Keys | Back / Escape |
| :-- | :-- | :-- | :-- | :-- |
| **Groceries tab** | Unchanged | New-item field → Add → "Add this week's plan" → "Clear n checked" → per item: **checkbox button → Target → Shaw's → ×** | Enter/Space activate; Up/Down follow DOM order | Unchanged; the consent dialog's Back = Not now, focus returns to the tapped pill |

Checks (D09 `P24-G1`, `P24-G2`): 360 px at 130% shows no clipping or horizontal scroll; every pill ≥ 48 × 48 px; `aria-label`s are exact; the launched URL contains the item name only and is correctly encoded for `&`, `#`, `+`, quotes, accents and emoji; axe clean in Light, Obsidian and Veridian (the subapp receives `dark`).

### D. Rationale and constraints

- **Leave line inside the existing title button.** Same choice as the P2-3 weather line: one more line, not one more control, keeping the 56 px row, D-pad path and swipe zones unchanged. "(fixed)" is in the text because the number is an estimate the owner set, not live traffic (Q-4).
- **Chips set, not add.** `+25` looks like Quick add's `+25m drive`, but a stored drive time that grows on every tap would be wrong in a way the owner cannot easily see; tapping a chip twice must be a no-op.
- **Edit in the Event sheet, not on the row.** Two taps from Today, no new inline control on a dense row, and the same sheet already shows weather and the drive verdict.
- **Lock screen says "Time to leave" and nothing else.** Departure alerts are the first notification whose content (where and when) is sensitive; ADR-020 #5 and `T-89` make that independent of the phone's own setting. Navigate takes the place from the unlocked shell, never from the notification.
- **Late-but-true wording.** `Leave by 2:35` is a fixed fact, so an alert delivered up to 10 minutes late (no exact alarm) is still correct; "Leave now" would not be.
- **Veridian is tokens only, plus one additive token.** It keeps the same roles as Obsidian, so no component changes are needed, and the extra form-outline token is the minimum to meet 1.4.11 without disturbing the other themes. Copper was lightened rather than the glyph colour compromised because 4.46:1 misses the 4.5 floor.
- **Contacts and `kid2` move instead of amber.** Amber is the accent a user sees on every screen; it should mean "active/due" only. Hue (and the existing glyph/label rule), not luminance, carries the distinction, which is why B.3 states the rule explicitly.
- **Pills under the name, not beside it.** At 360 px and 130% a name plus two 48 px pills cannot share one line; a second line wraps predictably and keeps the checkbox target full-width.
- **No store colours.** One palette voice, no colour-only cue, no brand-colour contrast audit; the word names the store.
- Constraints applied: SA-U1..U5, SA-C2/C3, CORE-20..25, WCAG 2.1 AA (1.4.1, 1.4.3, 1.4.10, 1.4.11, 2.1.1, 2.4.3, 2.4.7, 2.5.3, 2.5.8, 4.1.3), THREAT_MODEL `T-44`, `T-75`, `T-81`, `T-88..T-91`, HB-SEC-04 (`textContent` only), HB-MOB-03 (permission with its feature).

**Open items for Jane / Nick / Jules (none block the build):**
1. *(Jane)* Define `--color-border-control` for Obsidian and Light too, or accept the fallback to the hairline there (B.4).
2. *(Jane)* Confirm that `kind-task` and `warning` sharing near-amber hues is acceptable with the glyph/word rule (B.3).
3. *(Nick)* Confirm the helper line "Apps you add keep their own dark colours." and that subapps stay Obsidian-style under Veridian in R1 (`V-5`).
4. *(Jules)* At build: verify that Capacitor Local Notifications cannot set a public version or timeout (ADR-020 #5), that the shell CSP allows `data:` images if the SVG grain is used (B.5), and which `drive`, `compass`, `external` glyphs already exist in `Glyph.svelte`.
5. *(Jules)* Confirm `parseLaunchTarget` accepts the dotted `google.navigation` scheme (its scheme regex is `[a-z]+` today; ADR-020 #10).

Evidence: [Sprint P2-4 Plan](../Sprint_P2-4_Plan.md) §2 items 3-6; [ADR-020](../../../adr/ADR-020_Leave_By_And_Departure_Alerts.md); [SA-2026-015](../../../features/SA-2026-015_Veridian_Dark_Mode.md); [D09](D09_Test_Plan.md); contrast ratios computed 2026-12-08 with the WCAG 2.1 relative-luminance formula; existing patterns in `Today.svelte`, `EventSheet.svelte`, `tokens.css` v2.1.0, `external.ts`, `CapabilityBroker.ts`, `subapps/eatwell/src/main.ts` (`groceriesView`); prior brief [P2-3 D03](../p2-3/D03_Design_Brief.md).

From: Anansi
