[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (S2, S2b, S4 build), Jane (Input Model Contract and token audit), Russ (traversal and axe tests)

## Design Brief: Weather indicator, Today and Settings polish, The Aerie R1, Sprint P2-3 (Doc ID D03)

> Prepared by Claude acting as Anansi (Core v4.1 persona, D03 producer per `core/governance/doc-registry.md`), from the [Sprint P2-3 Plan](../Sprint_P2-3_Plan.md) (Approved 2026-12-07, items 3, 5, 8), [D09](D09_Test_Plan.md) (`P23-W*`, `P23-U1..U9`, `AE-11..18`, `P23-I3`), [SA-2026-014](../../../features/SA-2026-014_The_Aerie.md) Appendix B and the repository at `a16bc90`. Nick has not reviewed it; Jane has not yet audited the Input Model Contract (`2_DESIGN` exit).
> Repo references (versioned): tokens `apps/shell/src/styles/tokens.css` (token set **v2.1.0**; the Profile's SA-U1 still says v1.0.0, a Profile correction for Qz), `apps/shell/src/ui/today/{Today,Week,ContactSheet,EventSheet}.svelte`, `apps/shell/src/ui/{Settings,CalendarSettings,DigestSettings}.svelte`, `apps/shell/src/ui/swipe.ts`.

### A. Executive Summary & Goals

Brand promise: **One door, no surprises.** Today answers "what is next, who needs me, will the weather get in the way" in one scan; Settings becomes a short, predictable hub instead of one long scroll; The Aerie gives every older Digest/Milford item a calm, offline home.

| # | Surface | Slice | Where |
| :-- | :-- | :-- | :-- |
| 1 | Weather indicator on agenda rows | S2 | Today → Agenda (today, tomorrow) |
| 2 | Weather line + drive verdict in Event sheet | S2 | Today → tap an event |
| 3 | Today zone order, name chips, people indicator | S2b #1, #2, #5 | Today |
| 4 | Swipeable days + fade transitions | S2b #4 | Today, Week |
| 5 | Contact sheet: Schedule reach-out | S2b #3 | Today → People to reach → person |
| 6 | Editable family labels | S2b #6 | Settings → Calendars & Labels |
| 7 | Show/Hide calendar switch, Hide from Event sheet | S2b #7 | Settings → Calendars & Labels; Event sheet |
| 8 | Settings hub and sub-screens | S2b #8 | Settings |
| 9 | The Aerie R1 and `I-3` long-link open | S4 | Apps → Aerie; Item sheet |

Success measures: no name, indicator or row ever clips or overlaps at 360 px wide and 130% font scale (D09 `P23-U2`, `P23-W3`); every sub-screen reachable in ≤ 2 taps from Settings; a long Google News link opens in one tap (`P23-I3`); axe-core clean in dark and light.

### B. Requirements / User Stories

* **S2.** I see at a glance, next to each timed item today and tomorrow, whether rain or a bad drive affects it. Nothing shows when there is no forecast for it. (`P23-W3..W5`)
* **S2b.** (1) Agenda comes first, then people. (2) I read whole names. (3) I schedule a reach-out from the person's sheet in one tap. (4) I swipe between days; it fades, never jumps. (5) I see who an event involves. (6) I name my kids and partner. (7) I hide a calendar with one tap. (8) Settings is a menu of a few clear rows. (`P23-U1..U9`)
* **S4.** I open Aerie, browse Town, News and Meetings by day offline, and open any story, however long its link. (`AE-11..18`, `P23-I3`)

### C. Design Artifacts & Contracts

#### C.0 Global rules (apply to every surface below)

- Every interactive element is a native `button`, `a`, `input`, `select`, `textarea` or `label`-associated control. **Focus order is DOM order.** `:focus-visible { outline: var(--focus-ring) }` is never removed or clipped by `overflow` (add `outline-offset: -2px` inside scrollers).
- Every target is ≥ `--tap-target` (48 px) tall **and** wide (visual size may be smaller, with padding to reach 48 px). Where an existing control is 32 or 40 px (e.g. `.today-btn`, `.link`, `.sgadd`), this brief does not require changing it unless the control is new or touched.
- Meaning is never colour alone: every state pairs colour with an icon or words.
- No hover-only UI. Unavailable actions use `aria-disabled="true"` (still focusable) with the reason shown as text or a toast (D03 P2-2 §C.2).
- **130% font scale:** all text uses `rem` tokens; rows grow in height, never truncate meaning. Single-line text that may overflow uses the rules in C.2.2; multi-line text uses `line-clamp: 2` with the full text in the accessible name. Layout must hold at **360 px** viewport width.
- **Motion:** all transitions use `var(--motion-duration)` (0.2 s) and `var(--motion-ease)`; the token is `0s` under `prefers-reduced-motion: reduce` (tokens.css), and the day transition also drops its translate (C.4). Nothing animates continuously.
- Feedback is a Toast in the `aria-live` region (SA-U2). No `alert/confirm/prompt`.
- Android Back closes the topmost surface (SA-U4): sheet → sub-screen → hub → launcher.

#### C.1 S2: Weather indicator (Today and Event sheet)

**Data rules (display only; matching is Jules's, `P23-W6`):** shown for **timed** items whose day is today or tomorrow and that match a forecast slot. **Not shown** for all-day items, days beyond tomorrow, or when no slot matches (the row is then exactly as today: no placeholder, no gap).

**Today agenda row** (adds one line; the row stays `3rem | 3px bar | body`):

```text
 3:00 PM │▌ Soccer practice                      (title, ≤ 2 lines)
         │▌ 3:00–4:30 PM · Kid 1      (existing meta line)
         │▌ ☂ Rain 70% · 52°                     (new weather line)

 5:30 PM │▌ Pick up Maya  (+25m drive)
         │▌ ⚠ Icy roads: allow extra time        (verdict replaces outdoor line)

 3:00 PM │▌ Dentist
         │▌ ☂ Rain 70% · 52° · as of 2:15        (stale > 3 h)
```

| Case | Line text | Glyph | Colour |
| :-- | :-- | :-- | :-- |
| Outdoor condition (default) | `"<Condition> <pop>% · <temp>°"`, e.g. `Rain 70% · 52°`. Drop `"<pop>%"` when pop < 20 (`Clear · 61°`) | Condition glyph (sun, cloud, rain, snow, wind, storm; 16 px, `aria-hidden`) | Text `--color-text-muted`; glyph `--color-domain-news` (text-safe in both themes) |
| Drive buffer and `driveVerdict !== 'ok'` | Verdict words **replace** the outdoor line: `"Slippery roads: allow extra time"` / `"Poor visibility: allow extra time"` (Jules maps each verdict value to ≤ 36 chars of owner words; unknown value → `"Check the drive"`) | `warning` glyph (always present) | Text `--color-text` weight `--weight-semibold`; glyph and 1 px left border `--color-warning` (never warning-coloured text on a tint: 3.97:1 in light, see Today `.banner` comment) |
| Drive buffer and verdict `ok` | Normal outdoor line | Condition glyph | As default |
| Stale (`issued_at` > 3 h) | Same text plus `" · as of 2:15"` using `fmtClock` of `issued_at` | Condition glyph | `--color-text-muted`; no warning colour (stale is information, not danger) |
| Stale and drive verdict not ok | Verdict line **plus** `" · as of 2:15"` on the same line (wraps to a second line at 130%) | `warning` | As verdict |
| Loading (forecast not yet matched) | Nothing (matching runs after the first paint, `P23-W7`); the line appears without moving the row's time or bar (row min-height 56 px absorbs it) | — | — |

Layout rules:
- The weather line is a `<p class="wx num">` inside the existing `.ititle` button (same tap target; **not** a separate control), font `--font-size-xs`, `line-height: var(--line-height-body)`, `display: flex; gap: var(--space-1); align-items: flex-start`, glyph `flex: none`, text `min-width: 0; overflow-wrap: anywhere`. At 130% the line wraps to two lines; the row grows; the time column and bar do not move.
- Accessible name: the `.ititle` button reads `"<title>. <time range>. <whose>. Weather: Rain 70%, 52 degrees."` or `"Drive warning: Slippery roads, allow extra time."`, and `"Forecast as of 2:15."` when stale. The glyph is `aria-hidden`; the `warning` glyph is `aria-hidden` because the words carry the meaning.
- Not added to Week (deferred by plan §2).

**Event sheet** (`EventSheet.svelte`; the same indicator, fuller). Inserted after the `when` line, before "Whose event":

```text
 Soccer practice
 Wed 9 Dec · 3:00–4:30 PM
 ┌────────────────────────────────────┐
 │ ☂  Rain, 70% chance · 52°          │   Weather section (read-only, not a control)
 │ Forecast as of 2:15 (stale only)   │
 │ ⚠ Drive: slippery roads. Leave     │   only when driveVerdict ≠ ok and item has a buffer
 │   about 25 min early.              │
 └────────────────────────────────────┘
 Whose event …
```

- A `<section aria-labelledby="ev-wx-h">` with a visually hidden `<h3 id="ev-wx-h">Weather</h3>`; card surface `--color-surface-raised`, `--radius-md`, `1px solid var(--color-border)`, padding `--space-3`. Full condition words (not the compact form), temperature, chance of precipitation.
- Drive verdict block: `--color-warning` 3 px left border, `warning` glyph, text `--color-text`, label word **"Drive:"** first. Shown whenever `driveVerdict !== 'ok'` and the item has a drive buffer; with `ok` the card shows a single muted line "Drive: no problems expected".
- Not focusable (no controls). Reached by screen reader in reading order. Absent entirely under the same "no slot" rules.

#### C.2 S2b: Today layout and names

##### C.2.1 Zone order (item 1)

Exact DOM order on **today** (`plan.isToday`), top to bottom; DOM order = visual order = focus order:

1. Header (title/date, Today button when not today, Inbox button when unread, sync andon when unhealthy)
2. Week strip nav
3. Safe-mode banner (only when on)
4. **Now card**
5. **Agenda** (`#agenda-h`; All-day chips, Suggested, timeline)
6. **People to reach** (`#reach-h`)
7. **Still open** (`#att-h`; only when non-empty)
8. **Local news** (only when headlines exist)
9. **Apps dock**

On other days: Header → Week strip → Now card → Agenda → Local news is not shown → Apps dock (People to reach and Still open remain today-only, as now). `P23-U1` asserts `#agenda-h` top < `#reach-h` top.

##### C.2.2 People to reach: full and abbreviated names (item 2)

Chip geometry (replaces fixed 76 px): `.person { width: auto; min-width: 76px; max-width: 120px }` in the existing sideways strip, avatar 40 px unchanged, name below the avatar, centred, **single line**. Chip height ≥ 48 px (existing 40 px avatar + padding already exceeds it).

Deterministic name rule (a pure function `chipName(full, fits)` in `today/people.ts`; Jules unit-tests the cases in `people.test.ts`). Names are parsed on whitespace; **first** = first token, **last** = last token, middle tokens ignored for display. Candidates are tried in this order and the **first that fits** the chip's inner width at the current font scale is used:

| Step | Form | Example (`Alexandra Montgomery-Smith`) | Single name `Madonna` |
| :-- | :-- | :-- | :-- |
| 1 | `First Last` | Alexandra Montgomery-Smith | Madonna |
| 2 | `First L.` | Alexandra M. | (same) |
| 3 | `F. Last` | A. Montgomery-Smith | (same) |
| 4 | `F. L.` | A. M. | (same) |
| 5 | Truncate step 2 with an ellipsis | Alexandr… | Madonn… |

Notes: step 3 is tried only if step 2 does not fit, so an unusually short first name with a long last name still reads `Al M.`; hyphenated and apostrophed names are one token and never split; step 5 is the only form that truncates and **always** keeps the full name in the accessible name and as `title`. "Fits" is measured with `scrollWidth <= clientWidth` after render (`P23-U2`); do not guess from character counts. The visually hidden status text (`: Reach out to Alexandra Montgomery-Smith, 3 days overdue`) already carries the full name for screen readers and stays.
- Chip text uses `white-space: nowrap; overflow: hidden; text-overflow: clip` on the name; the **chip itself** never clips its focus ring (`outline-offset: -2px`).
- The "+N more" chip keeps `76px`.
- The strip remains the only sideways scroller (spec §7.1); content stays clear of the 24 px `--edge-dead-zone`.

##### C.2.3 People indicator on agenda events (item 5)

A new inline **meta chips row** is appended to the existing meta line, inside the same `.ititle` button (no new tap target; the row opens the Event sheet or the item's app as today):

```text
 3:00 PM │▌ Soccer practice
         │▌ 3:00–4:30 PM · ● Kid 1  · 👤 3      ← category chip + people count
         │▌ ☂ Rain 70% · 52°
 4:00 PM │▌ Lunch with Ava
         │▌ 4:00 PM · ● You · 👤 Ava            ← one linked person → name
```

- **Category chip:** a 8 px dot (`--cat` of the item's category class, from `--color-cat-*`) followed by the **custom label** (C.5). Shown for every category **except** `you` on phone-calendar items (as now: `you` shows the source name instead). Dot is `aria-hidden`; the label is the text, so category is never colour alone.
- **People indicator:** person glyph (14 px, `aria-hidden`) plus: the **name** when exactly one person (a Supra item linking a `person` via `personIdOf`, or one attendee), otherwise the **count** (`👤 3`). Shown when a calendar event has attendees (excluding the owner) or a Supra item links a person. Attendee names are **never** persisted: the count/name is read on the phone when the row renders and held in memory only (T-54). Rows that cannot cheaply resolve attendees show nothing rather than a placeholder.
- Accessible name appended: `"With Ava."` / `"With 3 people."`.
- Layout: `display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-2)`, `--font-size-xs`, `--color-text-muted`; wraps at 130%. The time and bar columns never shift.
- Tapping still opens the Event sheet (calendar) or the linked app; the **Event sheet** shows the full attendee list with Card / Log meeting (existing).

#### C.3 S2b: ContactSheet Log + Schedule reach-out (item 3)

Wireframe (bottom sheet, `max-height: 85%`, scrolls inside):

```text
┌──────────────────────────────────┐
│            ───                   │
│ (AM)  Alexandra Montgomery-Smith │
│       3 days overdue             │
│ ── Reach out ─────────────────── │
│ [ 📞 Call · preferred   555-0100 ]│
│ [ ✉  Email              a@b.com ]│
│ ── Log a touch ───────────────── │  (existing form, unchanged)
│ ( Call )( Message )( Email )…    │
│ Note (optional) [______________] │
│ ── Schedule reach-out ────────── │  (new)
│ Remind me to reach out:          │
│ [Today] [Tomorrow] [In 3 days]   │
│ [Next week] [Pick date…]         │
│ [Open in Contacts]  [Close][Log] │
└──────────────────────────────────┘
```

- **Section order** (DOM = focus order): drag handle (decorative) → heading → **Reach out** hand-offs (existing) → **Log a touch** fieldset (kind buttons → note → submit area) → **Schedule reach-out** → footer actions (**Open in Contacts**, **Close**, **Log <kind>**). Rationale: the hand-off then log flow stays first; the new section is additive and can be skipped; the primary submit stays last as today.
  - Because the existing form wraps the submit button, **Schedule reach-out** is a sibling `<section aria-labelledby="cs-sched-h">` placed **between the form's note field and its action row**: implement by moving the actions row out of the form and tying the submit with the `form` attribute (`<button type="submit" form="cs-touch">`), or by keeping the form closed above the Schedule section and the action row below it. Either way the visual and DOM order is as drawn, and **Enter in the note field must not schedule anything**.
- **Quick buttons:** `role="group" aria-label="Remind me to reach out"`, a wrapping flex row, `gap: var(--space-2)`; each is a pill button, `min-height: var(--tap-target)`, `min-width: 48px`, `padding: 0 var(--space-4)`, `--radius-pill`, `--font-size-md`, secondary style (`--color-surface-raised` fill, `--color-border`). Labels: **Today**, **Tomorrow**, **In 3 days**, **Next week** (next Monday), **Pick date…**. At 130% they wrap to extra rows; none truncates.
  - Each pill's accessible name includes the date: `"Tomorrow, Wed 9 Dec"`; the visible label is unchanged.
  - **Today** is always available (a reminder for today is a valid ask); the item carries today's date and no time (all-day), so it appears in today's Agenda **all-day chips**.
- **Pick date…:** opens a native `<input type="date">` revealed in place below the pills (label "Reach out on", `min` = today, 48 px tall) with an **Add** button; focus moves to the input when revealed. Escape/Back collapses it and returns focus to **Pick date…**.
- **Behaviour:** tapping a pill creates one `core_agenda` item (kind `reminder`, title `Reach out to <full name>`, linked to the `person`, all-day on the chosen date, `source_app: 'shell'`, one `opId` per tap guarded like the existing touch `opId`), shows the toast **`"Reach-out for Alexandra set for Tomorrow."`** with an **Undo** action (deletes the item), and **closes the sheet**. Double-tap is ignored while `saving` (`aria-busy` on the group). On failure: error toast, sheet stays open, focus stays on the pill.
- **Back / Escape / scrim:** closes the sheet with nothing saved from a half-filled form; focus returns to the person chip that opened it (store the opener before open; fall back to the People to reach heading if the chip is gone because the entry resolved).
- **Focus on open:** the sheet heading `h2#cs-h` (`tabindex="-1"`). Focus is trapped in the sheet while open (`aria-modal`); Tab wraps.

#### C.4 S2b: Swipeable days and fade transitions (item 4)

**Gesture arbitration.** Three horizontal gestures exist; precedence, highest first:

| # | Gesture | Where it applies | Notes |
| :-- | :-- | :-- | :-- |
| 1 | Item swipe-to-resolve (`swipeResolve`) | Rows with `.swipeable` (open tasks and reminders of your own) | Unchanged. Wins on those rows; the day swipe ignores any gesture that starts inside them |
| 2 | Horizontal scroll | `People to reach` strips (`.strip`, `overflow-x: auto`) | Native scroll; the day swipe ignores any gesture that starts inside `.strip` |
| 3 | Week-strip swipe | The 7-day `ol` in the week nav | Unchanged: pages the week ±7 days |
| 4 | **Day swipe (new)** | The `.zones` container (Now card, Agenda, Local news, Apps dock, empty space) | Steps the day ±1 |

Implementation contract (a small action `daySwipe` in `ui/swipe.ts` beside `swipeResolve`; Jules's code, specified here):
- Listen with Pointer Events on `.zones`; container has `touch-action: pan-y` so vertical scroll stays native.
- **Ignore** a gesture when `pointerdown` starts inside `.strip`, `.swipeable`, `input`, `select`, `textarea`, the week-nav `ol`, an open sheet, or within `--edge-dead-zone` (24 px) of either screen edge (system back gesture, spec §7.1).
- **Direction lock:** after 12 px of movement decide once: horizontal if `|dx| > 2 × |dy|`, otherwise vertical (then never day-swipe for this gesture). 
- **Threshold:** commit when `|dx| ≥ 64 px` (or velocity ≥ 0.5 px/ms and `|dx| ≥ 32`), otherwise cancel with no change. Left swipe → **next** day (+1); right swipe → **previous** day (−1). `pointercancel` cancels.
- A day swipe never writes data and has no on-screen handle, so there is an equal alternative for every swipe: week-strip day buttons, the Today button, and **keyboard Left/Right** (below).

**Keyboard / D-pad.** Keep the day-strip buttons (`aria-pressed`) and add: when focus is on any element inside `.week` (strip or its prev/next buttons), **Left/Right** moves to the previous/next **day** (roving, updating `aria-pressed` and focus to that day's button); **Alt+Left/Right** or **PageUp/PageDown** pages the week. Inside text inputs and the People strip, arrow keys keep their native behaviour. Day change by any method announces the new date in a polite live region (`"Wednesday 9 December, 4 items"`).

**Transition.** On a day change, `.zones` content plays a short **cross-fade with a 12 px translate in the swipe direction**: outgoing content fades to `opacity: 0` and incoming fades from 0 to 1 while translating from `±12px` to 0, total **`var(--motion-duration)` (0.2 s)** with `var(--motion-ease)`; the incoming day's data is already rendered (no spinner). Interrupting with another swipe snaps to the latest day. Week paging (Week screen prev/next, Today's week-nav arrows or week swipe) uses the same fade without translate (opacity only), 0.2 s.
- **`prefers-reduced-motion: reduce`:** the duration token resolves to `0s`, the translate is removed (`transform: none`), and the swap is instant. The `P23-U5` test asserts a 0 ms duration under `reducedMotion: 'reduce'`.
- Focus after a day change: stays on the control the user used (day strip) or, after a swipe, **does not move** (the container is not focus-managed); the live region carries the news.

#### C.5 S2b: Editable family labels (item 6)

Labels apply to the six existing category values; the **internal keys** (`you`, `partner`, `kid1`, `kid2`, `family`; `fyi` stays fixed) never change and are what is stored in `core_agenda.category` and the calendar settings.

- **Defaults** (current `CATEGORIES` labels): You, Partner, Kid 1, Kid 2, Family. FYI is not editable (it is a commitment level in the picker, not a person).
- **Storage:** a phone-local preference (Capacitor Preferences, like the calendar choices): `{ you?: string, partner?: string, kid1?: string, kid2?: string, family?: string }`; empty = default. Non-sensitive but personal: never logged (counts only), never sent to the server.
- **Editor** lives in the Calendars & Labels sub-screen (C.7): a section **"Names"** with a one-line explanation "These names show on Today, Week, Quick add and Calendars." Five rows, each: visible `<label for>` with the default name ("Partner"), a text `<input type="text" maxlength="20" autocomplete="off" enterkeyhint="done">` (48 px tall) prefilled with the current name, and a live counter `"6 / 20"` (`aria-live="off"`; `aria-describedby`). A cat-coloured 8 px dot beside the label (decorative). Save on change/blur with the toast `"Names saved."` (debounced, one toast per burst); **Reset to defaults** is a secondary button below the list that restores all five and toasts `"Names reset."`.
- **Validation:** trim; collapse inner whitespace; 1–20 chars; an empty value reverts to the default (no error); reject only control characters. Two categories may not share the same (case-insensitive) name: show an inline `role="status"` message under the field `"Already used by Kid 1."` and keep the previous value. Names render with `textContent` only (HB-SEC-04).
- **Where reflected (D09 `P23-U7`):** Today agenda meta line and the category chip (C.2.3); Week row category word; Quick add "For" chips; Event sheet "Whose event" chips and its toasts; Calendar sub-screen category selects. A `catLabel(c)` helper reads the store; **no component hard-codes** "Kid 1" any more.
- **Long names** (20 chars at 130%) wrap in chips (`overflow-wrap: anywhere`); Event sheet chips become 48 px tall pills that wrap to multiple lines.

#### C.6 S2b: Easy calendar hiding (item 7)

**CalendarSettings (inside Calendars & Labels):** each phone calendar is a card row:

```text
┌──────────────────────────────────────┐
│ Family                     [  ●─── ] │  ← name + Show/Hide switch (48 px)
│ nick@example.com           Shown     │
│ Events are  [ Kid 1        ▾ ]       │  ← only when shown
│ (By event colour pickers, as now)    │  ← only when shown
├──────────────────────────────────────┤
│ Birthdays                  [ ───○  ] │
│ Hidden                               │  ← pickers collapsed
└──────────────────────────────────────┘
```

- The switch is a real `<input type="checkbox" role="switch">` with the calendar name as its label (`aria-label="Show Family on Today and Week"`), visual track ≥ 48 × 32 px with an expanded 48 px hit area, placed **beside the calendar name** in the same row, right-aligned. State text **"Shown" / "Hidden"** sits under the track (never colour alone).
- The existing `Hidden` option in the category `<select>` is **removed from the UI** (hiding is the switch) but the stored value `hidden` stays valid for compatibility. Toggling **off** stores `hidden` **and remembers the prior category** (and per-colour choices) in a `previous` field; toggling **on** restores it (default `you` if none). Toast: `"Family hidden."` / `"Family shown as Kid 1."`.
- Hidden calendars **collapse** the "Events are" select and the colour pickers (`hidden` attribute; they leave the focus order). Hidden calendar rows sort after shown ones **only visually grouped by a subheading** "Hidden (2)" (DOM order matches), so toggling moves the row; after a toggle **focus stays on the same switch** (re-focus by calendar id after the re-render) and a polite live message announces the move.
- The master "Show phone calendars on Today and Week" switch stays at the top of the sub-screen; when off, the list and names section remain (labels apply even without calendars).

**Event sheet:** a secondary button **"Hide this calendar"** in a new `Calendar` row under "Who's invited" (shows the calendar name: `"Calendar: Family"`), 48 px tall. Tapping it sets the calendar hidden (same store call as the switch), closes the sheet and shows the toast **`"Family hidden."`** with an **Undo** action that restores the previous setting (category and colour choices). The button is `aria-disabled` with the reason `"Can't tell which calendar this is"` when the event has no calendar id. Placement: after the attendees and before the "Open in Calendar" action; it is **never the first or default-focused control** (the sheet still opens on its heading `h2#ev-h`, `tabindex="-1"`).

#### C.7 S2b: Settings hub and sub-screens (item 8)

**Hub (`Settings.svelte`).** A single scannable column of grouped navigation rows. Each row is the existing `navrow` pattern, enlarged: a `button` (≥ 48 px, ≥ 56 px at ≥ 130% via `min-height`), label (left, `--font-size-lg`), **one-line live summary** (`--font-size-xs`, `--color-text-muted`, ellipsised to one line with full text in `aria-describedby`/accessible name), and a trailing chevron glyph (`aria-hidden`).

```text
┌──────────────────────────────────┐
│ ← Settings                       │
│ Your Supra                       │
│  Calendars & Labels         ›    │
│    3 shown · Kid 1, Kid 2        │
│  Local news & Digest        ›    │
│    5 sources · 5 working         │
│  Notifications              ›    │
│    Push on · Quiet 22:00–07:00   │
│ Display                          │
│  Theme            [ System   ▾ ] │  inline controls kept on the hub
│  [x] Show steps and active kcal  │
│  [ ] Safe mode                   │
│ Apps & System                    │
│  App manager                ›    │
│    1 needs a look                │
│  Sync centre                ›    │
│    Synced                        │
│  Permissions                ›    │
│    7 decided                     │
│  Diagnostics                ›    │
│  Server & Account           ›    │
│    https://pc.tail1234.ts.net    │
└──────────────────────────────────┘
```

- **Groups** (each an `h2` and a `ul` of rows, in this DOM order): **Your Supra** (Calendars & Labels, Local news & Digest, Notifications); **Display** (Theme select, "Show steps…" checkbox, Safe mode checkbox: kept inline on the hub because each is a single control, not a screen); **Apps & System** (App manager, Sync centre, Permissions, Diagnostics, Server & Account). The existing **Inbox** row stays in Apps & System directly after App manager (unchanged contract from D03 P2-2, with its "n unread" value); Today's inbox button is unaffected.
- **Live summaries (data and copy):**

| Row | Summary | Notes |
| :-- | :-- | :-- |
| Calendars & Labels | `"3 shown · Kid 1, Kid 2"` = shown calendar count, then up to two **custom** non-default labels (names the owner has edited), else `"3 shown"`; `"Off"` when phone calendars are off; `"Not available here"` in a browser | Uses the editable labels |
| Local news & Digest | `"5 sources · 5 working"`; with a failing source `"5 sources · 1 failing"` (word, not colour) | From `digest_sources` status |
| Notifications | `"Push on · Quiet 22:00–07:00"`; `"Push off · Quiet 22:00–07:00"` when ntfy isn't set up | |
| App manager | `"n apps"` / `"n needs a look"` (existing) | |
| Sync centre | Existing label: `Synced`, `Pending (n)`, `Offline`, `Error` (+ existing state colour **and** word) | |
| Permissions | `"n decided"` (existing) | |
| Diagnostics | none | |
| Server & Account | The server host only (no scheme/token): `pc.tail1234.ts.net`, or `"Not configured"` | |

- **Opening a sub-screen:** the shell shows the sub-screen in the same Settings surface (one `view` state in `Settings.svelte`; existing screens Sync, Diagnostics, Permissions, App manager, Inbox already follow this through `onNavigate`; the three new in-Settings screens use the same mechanism). Focus moves to the sub-screen's **`h1`** (`tabindex="-1"`).
- **Back:** the sub-screen's `←` Back button (48 px, `aria-label="Back to Settings"`) **and Android Back** return to the hub (SA-U4: topmost surface first), restoring **focus to the row that opened it** (store the opener key; the row is looked up by `data-nav`, then focused after render) and the hub's **scroll position**. From the hub, Back goes to the launcher (existing). Deep entries (Today's inbox/andon buttons) still land directly on their sub-screen; Back from there returns to **where they came from** (Today), as in P2-2 §C.2.
- Header on sub-screens: `← <Title>` using the existing `.bar` pattern; the sub-screen heading is the `h1` (the hub's own `h1` "Settings" is replaced while a sub-screen is shown, so the page always has exactly one `h1`).

**Sub-screens:**

| Sub-screen | Contents (DOM order) | Source today |
| :-- | :-- | :-- |
| **Calendars & Labels** (`h1` "Calendars & Labels") | Back → Show phone calendars switch + note → permission warning (`role="alert"`, when denied) → **Calendars** list (C.6) → **Names** editor (C.5) with Reset to defaults → hint "Tap an event on Today to change just that one." | `CalendarSettings.svelte` + new labels section |
| **Local news & Digest** (`h1` "Local news & Digest") | Back → existing `DigestSettings` content unchanged | `DigestSettings.svelte` |
| **Notifications** (`h1` "Notifications") | Back → quiet hours (from/until) → Send a test notification → Daily reach-out reminder → **Push from your server** (Set up push / Copy address / Send a test push) | existing "Notifications" and ntfy sections |
| **App manager, Sync centre, Permissions, Diagnostics, Inbox** | Unchanged screens and contracts (D03 P2-2 §C.2) | existing |
| **Server & Account** (`h1` "Server & Account") | Back → **Server** (URL, `data-testid="settings-server"`) → Signed in as (email) → **Sign out** button → **About** (`~Supra~ shell <version>`) | existing Server and About sections |

- Sign out keeps its current behaviour (toast then sign-in screen); no confirm dialog (lint). It is the **last** actionable control on its screen and is not focused on open.
- **States:** a sub-screen opens from local state (< 300 ms); where it needs the server (digest sources, ntfy subscription) it shows its existing loading and error text. Hub summaries render with the last known value immediately and update in place (never a spinner on the hub); an unavailable summary shows `"…"` hidden from screen readers rather than "undefined".

#### C.8 S4: The Aerie R1 and `I-3` long-link open

**Confirmation.** `SA-2026-014` Appendix B (v0.4, approved 2026-12-06) stands as the contract for surfaces, focus order and states: Home (tabs **Town / News / Meetings**, active alert banner, day-grouped list), Item sheet, Sources and settings, with `app.setTitle("The Aerie")` and Back via `app.handleBack`. This brief **confirms it** and makes four changes/clarifications for build:

1. **Launcher label** is **Aerie** (plan item 8); in-app title and headings say **"The Aerie"**.
2. **Tokens** use the **v2.1.0** names in `tokens.css` (Appendix B cites v1.0.0): `--color-bg`, `--color-surface`, `--color-surface-raised`, `--color-text`, `--color-text-muted`, `--color-border`, `--color-focus`, `--color-accent`, `--color-warning`, `--color-domain-news` (source names, section accent text), `--color-domain-news-mark` (bars and icons only), `--motion-duration`. The subapp runs in a sandboxed iframe so it **copies** the custom properties it needs (design guide §5, as EatWell does); no new tokens.
3. **Home layout detail** (Appendix B.2 order unchanged): section buttons fill the row as three equal 48 px segments with `aria-pressed`; the alert banner (when active) sits between them and the list; the list is **grouped by day** with non-focusable day headings (`Today`, `Yesterday`, `Mon 7 Dec`) as `h2`; each item is **one button** with title (2-line clamp), then a meta line "`Source · 2:15 PM`" (source in `--color-domain-news`, bold), min height 56 px; **Sources and settings** is the last control. Alert banner: word **"TOWN ALERT"** plus title, `--color-warning` 3 px left border and glyph, text `--color-text`.
4. **Offline/stale/empty/failing** states exactly as Appendix B.3 (copy preserved), plus: `loading` text honours reduced motion; list changes never animate beyond `--motion-duration`.

**Item sheet and `I-3` long-link open** (replaces the "Share link" fallback rule in B.2 for modern shells):

```text
┌──────────────────────────────────┐
│ Milford Board of Selectmen       │  h2 (tabindex -1, focus on open)
│ Town · 2:15 PM · Tue 8 Dec       │
│ Agenda posted for Thursday …     │  excerpt (≤ 280 chars, plain text)
│ [ Open at miltownhall.gov    ↗ ] │  primary
│ Also in: Google News (R2)        │
│ [ Back ]                         │
└──────────────────────────────────┘
```

- **Primary button label** is `"Open at <host>"` for a native source, where `<host>` is the link's hostname in plain text (punycode shown as `xn--…`, `T-81`; hostname ellipsised in the middle only if > 28 chars, full host in the accessible name), and **`"Open via Google News"`** when the link host is `news.google.com`. A trailing external-link glyph (`aria-hidden`).
- **Behaviour:** the button calls `launcher.open({ target: <https url> })` **directly** for any `https:` link **up to 2048 characters** on a shell reporting **API 1.7 or newer** (from the handshake's `api` value; the `I-3` contract change raises the cap from 128 to 2048 for `https:` only, other schemes keep 128, disallowed schemes stay refused: `P23-I3`, `T-44`, `T-81`). No intermediate dialog. Success is silent (the browser is the feedback).
- **Fallback:** only on a shell **older than 1.7** (the long URL would be refused) the primary button becomes **"Share link"** (`launcher.share`/the existing share path with the URL as `text`), with the helper line "This version of Supra can't open long links directly." Links ≤ 128 chars open directly on every shell version. Links > 2048 chars are not stored at ingest; if one still arrives the button is `aria-disabled` with `"This link is too long to open."` (still focusable).
- **Errors (toast, SA-U2):** a refusal from the shell → `"Couldn't open that link."` with no retry loop; the sheet stays open and focus stays on the button. Rate-limit or `UNAVAILABLE` use the same copy.
- **Focus order:** heading → primary Open/Share button → Also in links (R2; absent in R1) → Back. Back closes the sheet and returns focus to the item that opened it (Appendix B.2). Android Back via `app.handleBack` closes the sheet, then the Home's open section state, then the app.

**Sources and settings** is unchanged from Appendix B.2: heading → three section checkboxes → alert push radios (Off / Quiet nudge) → one row per source (name, status words, **Hide** checkbox, each ≥ 48 px) → **Done**; Back or Done returns to Home with focus on **Sources and settings**; choices save on change with the toast `"Saved."`.

#### C.9 Input Model Contract (touch primary; D-pad and keyboard ready)

| Screen / surface | Focus on open | Focus order (DOM order) | Keys | Back / Escape |
| :-- | :-- | :-- | :-- | :-- |
| **Today** | Unchanged (heading `h1` date) | Header: Today → Inbox (if unread) → Sync andon (if unhealthy) → Week: Prev week → 7 days → Next week → Now card actions → **Agenda**: Add → All-day chips → Suggested (Add, Not today) → each timeline row (checkbox then title button; the weather and people lines are **inside** the title button, not extra stops) → **People to reach** chips (Aging, Stale toggle, Stale chips, "+N more") → **Still open** rows → Local news → Apps dock tiles | Enter/OK activates; **Left/Right** on the week strip changes the day; Alt+Left/Right, PageUp/PageDown change the week; Up/Down follow DOM order | Android Back leaves Today to the launcher as today |
| **Today after a day change** | Focus **not moved** (stays on the day button or wherever it was); polite live region announces the date | Same as above | — | — |
| **Contact sheet** | `h2#cs-h` (`tabindex="-1"`), focus trapped | Handle (not focusable) → hand-off buttons → kind buttons → note → **Schedule reach-out** quick pills (Today → Tomorrow → In 3 days → Next week → Pick date…) → (date input → Add, when revealed) → Open in Contacts → Close → Log <kind> | Enter on a pill schedules; Enter in the note does **not** | Back/Escape/scrim closes; focus returns to the person chip |
| **Event sheet** | `h2#ev-h` (`tabindex="-1"`) | Weather section (not a stop) → Whose event chips → "Use the calendar's colour rule again" (if shown) → attendees' Card / Log meeting → **Hide this calendar** → Open in Calendar → Close | — | Back/Escape closes; focus returns to the agenda row that opened it |
| **Settings hub** | Unchanged on first open; on return from a sub-screen, the **opening row** | Back → Calendars & Labels → Local news & Digest → Notifications → Theme → Steps checkbox → Safe mode → App manager → Inbox → Sync centre → Permissions → Diagnostics → Server & Account | Up/Down by DOM order; Enter opens | Back → launcher (existing) |
| **Sub-screen** (Calendars & Labels, Local news & Digest, Notifications, Server & Account) | The sub-screen **`h1`** (`tabindex="-1"`) | Back → contents in the order of C.7 | — | **Back button or Android Back → hub; focus restored to the row that opened it and the hub's scroll position kept** |
| **Calendars & Labels** | `h1` | Back → master switch → calendar rows (per row: switch → "Events are" select → colour selects when shown) → Names inputs (You, Partner, Kid 1, Kid 2, Family) → Reset to defaults | Space toggles switches | as above |
| **Aerie Home** | Heading (`h1` "The Aerie") | Appendix B.2: Town → News → Meetings → alert banner (if active) → items → Sources and settings | Left/Right along sections; Up/Down through items | Back with nothing open closes the app (shell) |
| **Aerie Item sheet** | Heading (`tabindex="-1"`) | Open at <host> / Share link → Also in (R2) → Back | — | Back closes the sheet; focus returns to the item |
| **Aerie Sources and settings** | Heading | Appendix B.2 | — | Back/Done → Home; focus on Sources and settings |

Notes for the build:
- After any toggle (calendar switch, Reset), focus stays on the activated control. After a sheet closes, focus returns to its opener; if the opener no longer exists (a reach-out resolved), focus goes to the section heading that contained it.
- The week strip arrow-key behaviour is the **only** new key handling on Today; it must not trap Tab.
- D-pad parity: every swipe has a button/key equivalent (C.4), every sheet is closable by Back, and nothing requires hover or long-press.

#### C.10 States

| Surface | Loading | Empty | Error (toast, SA-U2) | Offline / degraded |
| :-- | :-- | :-- | :-- | :-- |
| Weather line (Today) | Absent until matched (after first paint) | Absent (all-day, > tomorrow, no slot) | Absent (never an error row) | Stale > 3 h: `"as of 2:15"`; the whole line absent if no mirror data |
| Weather card (Event sheet) | Absent until matched | Absent | — | Same as the row, plus `"Forecast as of 2:15"` |
| Drive verdict | — | — | Words + `warning` glyph (not colour alone) | Shown from the mirrored slot; stale label applies |
| People to reach | Existing | `"All relationships current"` (existing) | — | Existing |
| Name chip | — | — | — | Abbreviation steps C.2.2; full name always in the accessible name |
| People indicator | Absent until attendees are read on the phone | Absent | — | Calendar items only exist when phone calendars are on |
| Schedule reach-out | `aria-busy` on the group while writing | — | `"Could not set the reminder."`; sheet stays open | Works offline: item goes to the outbox like any `core_agenda` write; toast text unchanged |
| Day swipe | Next day renders from the mirror immediately | Day with nothing: existing "Your day is open" / "n items · … free" | — | Works offline |
| Labels editor | — | Empty field → default name restored | `"Already used by Kid 1."` (inline status) | Local only; works offline |
| Calendar switch | — | `"No phone calendars found."` when the list is empty | `"Calendar access is off for Supra…"` (existing) | Local only |
| Hide this calendar | — | — | `aria-disabled` with `"Can't tell which calendar this is"` | Local only; Undo toast 6 s |
| Settings hub summary | Last known value; `"…"` hidden from AT while unknown | `"Off"` / `"Not configured"` / `"Not available here"` | — | Digest and ntfy summaries show last known; Sync row shows `Offline` with the word |
| Sub-screen | From local state | Per screen | Existing per-screen toasts | Server-dependent controls `aria-disabled` with `"Needs your server"` |
| Aerie Home | `"Loading from your phone…"` (≤ 1 s, no animation under reduced motion) | `"Nothing new in Town this week."` + last check date | Settings write: `"Not saved: …"` in `role="status"` | Header `"Offline · updated 3 h ago"`; lists readable |
| Aerie source failing | — | — | Status word `"failing since Tue"` in Sources | — |
| Aerie long link | — | — | `"Couldn't open that link."`; `"This link is too long to open."` (disabled) | Opens locally; no server needed |

#### C.11 Tokens

All values come from `apps/shell/src/styles/tokens.css` (**v2.1.0**, `a16bc90`); hard-coded values are not allowed outside that file. Used:

- **Surfaces and text:** `--color-bg`, `--color-surface`, `--color-surface-raised`, `--color-border`, `--color-text`, `--color-text-muted`.
- **Accent and focus:** `--color-accent`, `--color-accent-fill`, `--color-accent-text`, `--color-accent-soft`, `--color-focus`, `--focus-ring`.
- **Status:** `--color-warning` (drive verdict border and glyph; Aerie alert), `--color-danger` (error toasts only), `--color-success`. Warning is **never** used as text on its own tint (light-theme contrast), only for borders and glyphs, paired with `--color-text` words.
- **Domains:** `--color-domain-news` (weather glyph and Aerie source names: text-safe 6.6:1 dark), `--color-domain-news-mark` (bars and icons only), `--color-domain-contacts` (People to reach avatars, as now).
- **Categories:** `--color-cat-you|partner|kid1|kid2|family|fyi` (the chip dot and left bar; the **label text** is `--color-text-muted`, not the category colour).
- **Space/shape/type:** `--space-1…8`, `--radius-sm|md|lg|pill`, `--font-size-xs…2xl`, `--line-height-body`, `--weight-medium|semibold|bold`, `--header-height`, `--tap-target` (48 px), `--edge-dead-zone` (24 px), `--badge-fill`, `--badge-border`.
- **Motion:** `--motion-duration` (0.2 s; 0 under reduced motion) and `--motion-ease` for all transitions in C.4, C.6 and the Settings sub-screen change.
- **Insets:** `--inset-*` for sheets and Settings sub-screen headers.

**New tokens: none.** **New glyphs** (24-unit grid, `apps/shell/src/ui/Glyph.svelte`, outline style, `aria-hidden`): `sun`, `cloud`, `rain`, `snow`, `wind`, `storm` (weather conditions), `warning` (if not already present), `user` (people indicator), `external` (open-link arrow). The Weather subapp's own glyphs may be reused if they already exist; Jules should check before drawing new ones. Each carries visible text, so none is icon-only.

### D. Rationale & Constraints

- **Weather inside the existing title button.** One more line, not one more control: keeps the 56 px row, the D-pad path and the swipe zones unchanged, and avoids a tap target that competes with opening the event.
- **Verdict replaces the outdoor line** (Plan item 3) so there is a single, unmissable message on a risky drive; the warning glyph plus words satisfies "never colour alone".
- **Agenda before People.** Nick's request; Agenda is the day's spine and People are the exceptions after it. The People strip still scrolls sideways alone.
- **Measured name fitting, not character counts.** Fonts, scale and locale vary; `scrollWidth <= clientWidth` is the deterministic check D09 can assert.
- **Day swipe on `.zones` only, with a strict direction lock.** The week-strip swipe, People strip scroll and item swipe-to-resolve already own horizontal motion; carving those out (and the edge dead zone) means no existing gesture changes meaning. Keyboard/D-pad and day buttons give a non-gesture path (WCAG 2.5.1).
- **Switch for hiding, remembered category.** Toggling should be reversible without re-deciding; the select's `Hidden` option is hidden from the UI to avoid two ways to do one thing.
- **Hub with two-line rows, not accordions.** Matches the multi-step choice made by Nick (2026-12-07), keeps each screen short at 130%, and makes focus return deterministic. Single-control items (Theme, Steps, Safe mode) stay inline because a sub-screen for one switch costs more taps than it saves.
- **Aerie keeps Appendix B.** Only token names (v2.1.0) and the `I-3` button behaviour changed; the focus order and states there remain the contract.
- Constraints applied: SA-U1..U5, SA-C2/C3 (subapps import only `@superapp/sdk`; no network in Aerie), CORE-20..25, WCAG 2.1 AA (1.4.3, 1.4.10 reflow at 360 px/130%, 2.1.1, 2.4.3, 2.4.7, 2.5.1, 2.5.8, 4.1.3), THREAT_MODEL `T-44`, `T-54`, `T-59`, `T-78..T-86`, HB-SEC-04 (`textContent` only).

**Open items for Jane / Nick (none block the build):**
1. *(Jane)* Confirm that the 32 px `.today-btn` / `.link` / `.andon` targets left untouched are acceptable until a follow-up (they predate this sprint); the new controls in this brief are all ≥ 48 px.
2. *(Nick)* "Next week" is Monday of next week; say if you'd prefer "in 7 days".
3. *(Jules)* Verify at build time which condition and `warning` glyphs already exist; propose additions in the PR if not.

Evidence: [Sprint P2-3 Plan](../Sprint_P2-3_Plan.md) §2 items 3, 5, 8; [D09](D09_Test_Plan.md); `docs/features/SA-2026-014_The_Aerie.md` Appendix B; existing patterns in `Today.svelte` (zones, `.strip`, `.ititle`, `swipeResolve`), `ContactSheet.svelte`, `EventSheet.svelte`, `CalendarSettings.svelte`, `Settings.svelte` (`navrow`), `Week.svelte`; tokens `apps/shell/src/styles/tokens.css`; prior brief [P2-2 D03](../p2-2/D03_Design_Brief.md) for the Input Model Contract pattern.

From: Anansi
