[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (Slices A-D build), Jane (Input Model Contract and token audit), Russ (traversal, axe and contrast tests)

## Design Brief: Supra Calendar Adds & Edits, Sprint P2-5b (Doc ID D03)

> Prepared by Claude acting as Anansi (Core v4.1 persona, D03 producer per `core/governance/doc-registry.md`), from [SA-2026-017](../../../features/SA-2026-017_Calendar_Adds_Edits.md) (`CA-1..CA-20`, Approved 2026-12-08), the [Sprint P2-5b Plan](../Sprint_P2-5b_Plan.md), [D09](D09_Test_Plan.md) and `THREAT_MODEL.md` `T-107`, `T-108`, at repository `0bf3372`. Nick has not reviewed it; Jane has not yet audited the Input Model Contract (`2_DESIGN` exit).
> Repo references (versioned): tokens `apps/shell/src/styles/tokens.css` (token set **v2.2.0**, Veridian included), `apps/shell/src/ui/today/{Today,EventSheet,QuickAdd,ContactSheet}.svelte`, `apps/shell/src/ui/Glyph.svelte`, `apps/shell/src/today/{agenda,leave,forecast,grammar}.ts`. Prior briefs: [P2-4 D03](../p2-4/D03_Design_Brief.md) (leave-by line, Veridian token table and computed contrast in its §B.2, `--color-border-control`), [P2-5 D03](../p2-5/D03_Design_Brief.md) (Model C health flag glyphs and words). Every global rule there still applies and is not repeated except where this sprint adds to it.

### Overview and goals

Brand promise (unchanged): **One door, no surprises.** Today reads like a physical day: travel is blocked time, meals are quiet anchors, days slide like cards, nothing important hides, and the people you are about to meet stop nagging you.

| # | Surface | Slice | Items |
| :-- | :-- | :-- | :-- |
| 1 | Drive segments, meal slots, 12h clock, day slide | B (+A for `CA-2`) | `CA-1..CA-4` |
| 2 | Eye toggle, in-place collapse, Apps Launcher zone | B | `CA-5..CA-7` |
| 3 | Multi-person chips, "+ Add person", expandable contact card, Reach-Out, Stale placement, Scheduled health | C | `CA-9, CA-10, CA-14, CA-14c` |
| 4 | Precipitation, severe weather, astronomical markers, Weather Settings toggles | D | `CA-17..CA-20` |

Slice A items (`CA-8, CA-11, CA-13, CA-15, CA-16`) remove or fix things and add no surface; the design consequences are noted in §0.3. `CA-12` is background logging; its only visible surface is the 1-tap *"Log meeting for N contacts"* button (§C.7).

Success measures: a drive segment is told apart from an event without colour (D09 `CA-1`); no mixed 24h/12h text anywhere; a hidden calendar keeps its list position; every hide control is the same 48 px eye; a person who is already booked this week never appears as overdue; every new line wraps (never clips) at 360 px and 130% font scale; axe-core clean in Light, Obsidian and Veridian.

### Section 0. Global rules for this sprint

#### 0.1 Token-only, with one proposed addition

All values reference `apps/shell/src/styles/tokens.css`. No raw hex, px colours or ad-hoc shadows in components.

**Proposed new tokens (additive; token set bump v2.2.0 → v2.3.0, Jane to approve):**

| Token | `:root` value | Reduced motion | Why |
| :-- | :-- | :-- | :-- |
| `--motion-duration-slide` | `0.18s` | `0s` (in the existing `prefers-reduced-motion: reduce` block) | `CA-4` and `CA-6` specify exactly `180 ms`; the existing `--motion-duration` is `0.2s` and is **not** changed |
| `--motion-ease-slide` | `cubic-bezier(0.22, 1, 0.36, 1)` | n/a | `CA-4` easing; existing `--motion-ease` is `cubic-bezier(0.2, 0, 0, 1)` |
| `--color-drive-fill` | alias of `var(--color-surface-raised)` | n/a | Names the drive-segment fill so a theme can change it later without touching components |

No new colour values are introduced; every colour role below is an existing token, so the contrast figures already computed for Veridian (P2-4 D03 §B.2) and the Light/Obsidian sets apply. Jules re-runs the token-file contrast unit test (`VR-3`) over every pair this brief uses (§F.2).

Existing tokens used: `--color-bg`, `--color-surface`, `--color-surface-raised`, `--color-border`, `--color-border-control` (fallback `--color-border`), `--color-text`, `--color-text-muted`, `--color-accent`, `--color-accent-soft`, `--color-warning`, `--color-danger`, `--color-success`, `--color-focus` / `--focus-ring`, `--color-kind-*`, `--color-domain-contacts`, `--color-cat-*`, `--tap-target` (48 px), `--space-*`, `--radius-*`, `--font-size-*`, `--weight-*`, `--motion-duration`, `--motion-ease`, `--badge-fill`, `--badge-border`.

#### 0.2 Cross-cutting rules

- **Colour is never the only cue.** Every new state carries a glyph and a word (P2-4 §B.3 rule). Never put coloured text on a coloured tint; text is `--color-text` or `--color-text-muted`, and only glyphs and 3 px left borders take status tokens.
- **Targets:** every new interactive control ≥ 48 × 48 px with ≥ 8 px to a neighbour (WCAG 2.5.8). Anything shown inside an agenda row that is not its own control is **not** an extra tab stop (same rule as the P2-4 leave line).
- **Reduced motion:** all transitions in this sprint use `--motion-duration-slide` or `--motion-duration`, both `0s` under `prefers-reduced-motion: reduce`. No transform, no opacity fade, no height animation remains: state changes are instant.
- **No `alert` / `confirm` / `prompt`.** Confirmation is a toast with Undo (SA-U2). Errors are non-blocking toasts. No hover-only UI.
- **Text rendering:** `textContent` only for every string derived from calendars, contacts, weather feeds or NOAA (HB-SEC-04, `T-108`). Event, alert and contact text is never interpreted as markup.
- **Glyphs:** new glyphs go in `Glyph.svelte` (24-unit grid, outline, `aria-hidden`). Jules checks for existing ones first: `eye`, `eye-off` (`CA-5` names them), plus new/maybe-existing `drive`, `meal`, `rain`, `snow`, `storm-warning`, `star`, `aurora`, `chevron-down`, `building`. Where a glyph does not exist the word still carries the meaning.
- **Times** everywhere use the single 12-hour formatter from `CA-2` (§A.4).

#### 0.3 Slice A: design consequences (no new surface)

| Item | Design rule |
| :-- | :-- |
| `CA-2` | One 12h format; see §A.4 |
| `CA-8` | `uat` Test Checklist disappears from Today, Apps launcher and Settings **without leaving a gap**: the Apps grid reflows, no empty tile, no empty Settings row, no orphaned `h3` |
| `CA-11` | Owner never appears in attendee lists, matched-contact rows or pill counts (`Nick + Andy`, not `Nick + Nick`) |
| `CA-13` | Matched attendee shows name, email/status line and the open-contact action only; no provenance string |
| `CA-15` | Weather lines end at the condition (`Rain, 60% · 41°`), no ` · as of 2:10 PM`; EventSheet weather heading has no timestamp. A stale forecast is simply not shown (existing freshness logic), never labelled with a time |
| `CA-16` | Aerie archive renders grouped by day: `Today`, `Yesterday`, then weekday + date; a day group is never rendered empty |

### Section A. Slice B: Drive blocking, meal slots, 12h time and day transitions (`CA-1..CA-4`)

#### A.1 Drive time as a blocked segment (`CA-1`)

A drive buffer (`LeaveDriveStore` or event drive buffer, ≥ 1 min) before a **timed** event whose start is still ahead (or in progress) becomes its own chronological agenda row **directly above** the event. It replaces nothing: the event row is unchanged, and the P2-4 leave-by line stays on the event row (it tells *when to leave*; the Drive row tells *what time is spent*).

```text
 2:10 PM │▌ Drive to Dentist                        ← Drive segment (blocked)
         │▌ 2:10 PM – 2:35 PM · 25m (fixed)
 2:35 PM │▌ Dentist                                  ← event row, as today
         │▌ 2:35–3:30 PM · ● You
         │▌ ⏱ Leave 2:10 · 25m drive (fixed)
```

The leave time is `start − drive − prep`: the event starts at 2:35 PM with a 25m drive, so the Drive segment is exactly `2:10 PM – 2:35 PM`, matching the spec's `2:10 PM – 2:35 PM · Drive to Dentist (25m fixed)`.

**Anatomy (`<li class="drive">`):**

| Part | Spec |
| :-- | :-- |
| Time column | `3rem`, the segment's **start** (`2:10 PM`), `--font-size-sm`, tabular nums (same column as every row) |
| Bar | 3 px, **dashed** (repeating-linear-gradient, 4 px dash / 3 px gap) in `--color-text-muted`; events keep their solid kind-colour bar, so the pattern, not the hue, distinguishes blocked travel (not colour alone) |
| Body fill | `--color-drive-fill` (`--color-surface-raised`) with `1px` `--color-border`, `--radius-md`; flat, no shadow |
| Glyph | `drive`, `aria-hidden`, `--color-text-muted` |
| Title | `Drive to <event title>` (≤ 36 chars then ellipsised at the **end**; full title is in the accessible name) in `--color-text`, `--weight-medium`, `--font-size-md` |
| Meta line | `2:10 PM – 2:35 PM · 25m (fixed)` with `--color-text-muted`, `--font-size-xs`. Durations ≥ 60 min read `1h 5m`, never `65m`. Always carries `(fixed)`: there is no live traffic |
| Prep | When prep exists, the segment starts at `start − drive − prep`: `Get ready + drive to Dentist`, `8:20 AM – 9:00 AM · 15m prep + 25m drive (fixed)` |
| Height | Compact: min-height 40 px, **not** proportional to duration (a 3-hour drive is not a 3-hour block on screen). This is deliberate: density guard |
| Tap | Whole row is one button (≥ 48 px hit area via padding) that opens the **event's** EventSheet at the Leave on time section (P2-4 A.2). One tab stop; the Drive row is **not** repeated as a second stop on the event row |

**Rules:**

- **Free time:** the segment window is deducted from `freeTime` and `focusWindow`; a free-time block never overlaps it (D09 `CA-1`). The free-time row that precedes a drive segment ends at the segment start, so the agenda never shows `Free 1:00–3:00` above a `2:10` drive.
- **Overlap:** if the drive window overlaps the *previous* event, the previous event wins and the Drive row shows a warning line `⚠ Overlaps Standup` (glyph `warning`, text `--color-text`, 3 px `--color-warning` left border; never warning-coloured text). The drive time is **not** changed automatically.
- **Past / started:** a Drive row is removed once the event starts (same rule as the leave line). When the leave time is reached and the event has not started, the meta line reads `Leave now · until 2:35 PM` (word change, `--weight-semibold`).
- **All-day items and items with no drive/prep:** no segment.
- **Back-to-back drives** (two events each with a drive that touch): rows stack in time order; no merging.
- **Accessible name:** `"Drive to Dentist, 2:10 PM to 2:35 PM, 25 minutes, fixed estimate. Opens event."`.
- **Week view / Week strip:** no Drive rows (day-level overview only).

States: loading: absent until the drive store is read (rows have a 40 px min-height so nothing jumps); empty: no row; error: never an error row; offline: fully local, works.

#### A.2 Meal slots (`CA-3`)

Three fixed anchors rendered chronologically with every other agenda row: **Breakfast `7:00 AM`**, **Lunch `12:00 PM`**, **Dinner `6:00 PM`**. Each is **compact, one line** (min-height 48 px so it is itself a 48 px target; text never wraps unless 130% forces it).

```text
 7:00 AM │· Breakfast ✓ Oatmeal                    Logged   (check glyph, --color-success)
12:00 PM │· Lunch · Log or plan                    Suggested (muted, no meal planned or logged)
 6:00 PM │· Dinner · Lemon Herb Salmon             Planned
```

| State | Condition | Text | Glyph | Tap |
| :-- | :-- | :-- | :-- | :-- |
| **Planned** | `eatwell_plan` has an item for that date and meal (via the `core_agenda` / `core_meals` hook) | `Dinner · Lemon Herb Salmon` (title `--color-text`, `--weight-medium`) | `meal` `--color-text-muted` | Opens EatWell Plan for that meal |
| **Logged** | `eatwell_entries` has an entry for that date and meal | `Breakfast ✓ Oatmeal` | `check` in `--color-success`; the visible `✓` and the word `Logged` in the accessible name carry the state | Opens EatWell Log for that entry |
| **Suggested** | Neither exists | `Lunch · Log or plan` (whole line `--color-text-muted`) | `meal` muted | `superapp://eatwell/add?meal=lunch` |

Rules:
- **One row per meal, ever** (density guard): planned and Suggested are never both shown. **Logged beats Planned** (what happened wins over what was intended); Planned beats Suggested.
- The slot sits at its nominal time; if an event starts at the same minute the event sorts first. Meal slots are **non-blocking**: they never reduce `freeTime`.
- A Suggested slot whose time has passed by more than 3 hours (e.g. Breakfast at 11 AM) stays but stays muted; it is **never** coloured warning or labelled `Missed` (no guilt language).
- Text uses the item name only; calories, macros and any health field are never shown on Today (existing EatWell privacy posture; Today is glanceable and may be seen by others).
- Long names ellipsise at the end; the accessible name has the whole text: `"Dinner at 6:00 PM, planned: Lemon Herb Salmon. Opens EatWell."` / `"Breakfast at 7:00 AM, logged: Oatmeal."` / `"Lunch at 12:00 PM. Log or plan. Opens EatWell."`.
- **Settings:** none this sprint (meal times are fixed by spec). EatWell not installed or disabled: no meal rows at all (never a dead tap).
- States: loading: absent until the projection arrives (no skeleton; no layout jump because rows insert chronologically on first paint of the projection and the list has no scroll anchor change above the now-line); empty: Suggested row; error: projection failure shows Suggested rows only and logs, never an error row; offline: uses last projection.

#### A.3 Card-slide day transitions (`CA-4`)

Changing the day (swipe, Prev/Next buttons, week-strip tap) slides the agenda as a card:

- Moving **forward** (to a later day): old card exits `translateX(0 → -100%)`, new card enters `translateX(100% → 0)`. Moving **back** reverses direction. A week-strip jump of several days uses the direction of travel.
- Duration `var(--motion-duration-slide)` (`180 ms`), easing `var(--motion-ease-slide)` (`cubic-bezier(0.22, 1, 0.36, 1)`). **Transform only** (compositor-friendly); no opacity fade, no height animation.
- **Reduced motion:** `--motion-duration-slide` is `0s`; the swap is instant, direction classes still apply but have no visual effect.
- Swipe follows the finger (drag distance) and commits past 30% of the width or a fast flick; otherwise it springs back with the same duration/easing. Vertical scroll wins when the gesture is mostly vertical (≥ 1.5:1 vertical:horizontal over the first 12 px). Controlled edge: a day cannot be dragged past the supported range; it springs back.
- While a transition runs, focus and the screen reader are not disturbed: the incoming card gets `aria-hidden` removed and the outgoing one is removed from the tab order as soon as the transition starts (`inert`). After it ends, focus moves to the day heading (`h2`, `tabindex="-1"`) **only** when the change was triggered by a keyboard or D-pad control; a touch swipe leaves focus where it is (nothing to restore).
- The date heading is a polite live region (`aria-live="polite"`, text `Wed 9 Dec`) so day changes are announced once.
- Visible Prev/Next controls remain (48 × 48 px) so the gesture is never the only way (WCAG 2.5.1).
- The sticky now-line does **not** slide; the day body, including the severe-weather banner (§D.2), does.

#### A.4 Unified 12h timestamps (`CA-2`)

| Rule | Spec |
| :-- | :-- |
| Format | `h:mm AM/PM`, no leading zero: `7:00 AM`, `12:00 PM`, `2:35 PM`, `6:00 PM`; midnight `12:00 AM`; separators from the clock formatter |
| Range | `2:10 PM – 2:35 PM` (en dash, spaces) when the AM/PM differs; `2:10–2:35 PM` only where P2-3/P2-4 already abbreviates (the row's meta line). Never mix |
| Where | Today rows, Week, EventSheet, QuickAdd time fields' display, Departure alert **body** (`Leave by 2:35 PM · 25m drive`), Drive/Meal/Weather rows in this brief |
| Leave line | P2-4 A.1 AM/PM-dropping rule is superseded: `Leave 2:35 PM` always shows the period, so the line reads the same under any time column and never collides with the unified format |
| Screen reader | `"2:35 PM"` read as written; `aria-label`s use the same string |
| Forbidden | `14:00`, `14:35`, `1400`, `2.35 pm` anywhere on screen. A check test (D09 `CA-2`) scans rendered text |

### Section B. Slice B: Visibility and layout (`CA-5..CA-7`)

#### B.1 Eye hide toggle, standardized at 48 px (`CA-5`)

One component, three places: Today (hide a calendar/item from the day), EventSheet (hide this calendar), Settings → Calendars. It replaces every hide slider/switch.

```text
 ┌────┐
 │ 👁 │  visible   (glyph `eye`)      aria-pressed="false"  aria-label="Hide Family"
 └────┘
 ┌────┐
 │ ⊘👁 │  hidden    (glyph `eye-off`)  aria-pressed="true"   aria-label="Show Family"
 └────┘
```

| Aspect | Spec |
| :-- | :-- |
| Element | native `<button type="button" class="eye">` |
| Size | `min-width: var(--tap-target); min-height: var(--tap-target)` (48 × 48 px); glyph 24 px centred; ≥ 8 px gap to the neighbouring control |
| Glyph | `eye` when shown, `eye-off` when hidden; `aria-hidden`. The slashed eye is a **shape** change, so state is not colour alone |
| Colours | Shown: glyph `--color-text`; Hidden: glyph `--color-text-muted`. Background transparent; focus ring `--focus-ring` with `outline-offset: 2px` so the ring is visible inside the row |
| Semantics | `aria-pressed` is `true` when the thing is **hidden**; `aria-label` is `"Hide <name>"` when shown and `"Show <name>"` when hidden (the label describes the action, per `CA-5`). `<name>` is the calendar / category name only |
| Feedback | Instant visual swap. Toast `"Family hidden."` / `"Family shown."` with **Undo** (6 s) on Today and EventSheet; on Settings the in-place collapse (B.2) is the feedback and no toast is shown |
| EventSheet | Replaces the "Hide this calendar" button text control; row label `Hide <name>` is gone, the eye sits at the end of the calendar-name row. Hiding closes nothing; sheet stays open, the eye flips |
| Today | Appears on the section header of a calendar group in the agenda **only** where a hide control exists today (no new clutter); in a compact row it is **not** a second tab stop of the row button: it is its own control at the end of the group header |
| Settings → Calendars | One per calendar row, right edge (§B.2) |
| Veridian | Glyph `--color-text` 10.98:1 on card; muted 6.30:1; focus 8.53:1 (P2-4 §B.2) |

#### B.2 In-place calendar collapse (`CA-6`)

Settings → Calendars lists every device and Supra calendar. Hiding one **never re-sorts or moves** the list.

```text
 Visible row (min-height 56 px)               Hidden row (collapsed, min-height 48 px)
 ┌────────────────────────────────────┐        ┌────────────────────────────────────┐
 │ ● Family            3 events   [ 👁 ] │   →    │ Family · Hidden               [ ⊘👁 ] │
 └────────────────────────────────────┘        └────────────────────────────────────┘
```

- **Collapse** (visible → hidden): the row shrinks **in place** to a single muted line: `<name> · Hidden` in `--color-text-muted`, `--font-size-sm`; colour dot and secondary text (`3 events`, account address) are removed; the eye-off button stays at the right edge. Min-height drops to the 48 px target (never below it).
- **Expand** (hidden → visible): reverses it.
- **Zero re-sort:** the row keeps its list index. No "hidden" group at the bottom, no jump, no scroll offset change (scroll anchoring preserved by keeping the row's top edge fixed).
- **Transition:** height and opacity of the secondary content use `var(--motion-duration-slide)` (`180 ms`), `var(--motion-ease-slide)`; `0s` under reduced motion (instant swap). No other row moves except by the natural height delta of the collapsing row.
- **Focus:** after toggle, **focus stays on the eye button** (it is the same element in the same position); nothing else receives focus.
- **Live announcement:** `role="status"` region politely says `"Family hidden"` / `"Family shown"`.
- **Accessible name of the row** (the row is a plain list item; the eye is the only control): `"Family, hidden"` or `"Family, 3 events, shown"`.
- **Hidden also at 360 px / 130%:** the name wraps to two lines before the eye; the eye never wraps or shrinks.
- Hidden-calendar semantics are unchanged from today: hidden items disappear from Today, Week, free-time math and departure alerts (P2-4 A.3 "hiding the calendar cancels it").

#### B.3 Dedicated Apps Launcher zone (`CA-7`)

Today's Apps tiles move into a bounded zone that reads as a separate object from the chronological agenda and from the footer (News, Stale contacts, §C.5).

```text
 …agenda rows…
 ┌─ Apps ─────────────────────────────────┐   ← section.launcher
 │ [EatWell] [Contacts] [Aerie] [Weather]  │   tiles
 │ [Calendar] [Notes]  …                   │
 └─────────────────────────────────────────┘
 ── News ─────────────────────────────────   ← footer, §C.5
 ── Stale contacts ───────────────────────
```

| Aspect | Spec |
| :-- | :-- |
| Element | `<section class="launcher" aria-labelledby="launcher-h">` with a visible `<h2 id="launcher-h">Apps</h2>` (landmark heading; Russ asserts it, D09 `CA-7`) |
| Container | `--color-surface-raised` fill, `1px solid var(--color-border)`, `--radius-lg`, `padding: var(--space-3)`, `margin-block: var(--space-4)`; flat (no shadow); a subtle raised container as the spec says. Because raised-vs-canvas is only ~1.3:1 in Veridian, the **hairline and the header** carry the boundary, not the tint (P2-4 §B.2) |
| Header | `h2`, `--font-size-md`, `--weight-semibold`, `--color-text`; left aligned; no trailing icons |
| Tiles | Existing tile component, grid `repeat(auto-fill, minmax(88px, 1fr))`, `gap: var(--space-2)`; tile target ≥ 48 px (existing 88 px tile); label wraps, never ellipsises |
| Position | After the agenda and before News and Stale contacts; **never interleaved** with agenda rows; not sticky |
| Empty (no apps) | Section is omitted entirely (no empty box, no heading) |
| Deprecated | `uat` (`CA-8`) is filtered out before layout so the grid never has a gap |
| Focus order | Agenda rows → … → Apps heading (not a stop) → tiles in DOM order (row-major) → News → Stale contacts |
| Accessible | Landmark: `section` with a name, so a screen reader jumps to it; tiles read their app name only |

### Section C. Slice C: Contacts sync and expandable quick card (`CA-9..CA-14`, `CA-14c`)

#### C.1 Multi-person selection (`CA-9`)

In QuickAdd ("For") and EventSheet ("Whose event"), the existing single-person chips become **multi-select** chips. Same visual language as today; only selection semantics change.

```text
 For   [ ● You ] [ ● Kaylin ✓ ] [ ● Andy ✓ ] [ ● Family ]  [ + Add person ]
```

- Chip = native `<button type="button" aria-pressed>`, `min-height: var(--tap-target)`, `--radius-pill`, `--font-size-md`, `gap: var(--space-2)`, wrapping row.
- **Selected** chip: `--color-accent-soft` fill, 2 px `--color-accent` bottom bar inside the pill, `--weight-semibold`, a leading `✓` glyph (`check`, `aria-hidden`). **Unselected:** `--color-surface-raised`, `1px` `--color-border-control` (fallback `--color-border`), `--weight-regular`. Selection is therefore shape (check + bar + weight), not tint alone.
- Tapping toggles; **at least one** person stays selected (the last selected chip is `aria-disabled` while alone, with the muted helper `"Pick at least one."` read through `aria-describedby`; it is not hidden). The first chip tapped keeps `You` unselected behaviour unchanged from today when only one existed.
- Additional person/category ids store alongside the primary one (spec: cleanly); the **first selected** is the primary and drives the left-bar colour on the Today row.
- **Combined pill on Today and EventSheet:** one pill per person joined by a plain `+`, e.g. `● Nick + ● Kaylin`; each person keeps their `--color-cat-*` dot. At ≥ 3 people the pill collapses to `● Nick + 2` with the full list in the accessible name (`"Nick, Kaylin and Andy"`); never truncates mid-name. Text is `--color-text`; dots take the category token (a swatch alone never carries meaning: names are always present).
- **Accessible name of the group:** `role="group" aria-label="For"`; each chip `aria-label` is the name and `aria-pressed` reflects state.
- **Veridian:** unchanged hue rules from P2-4 §B.3 (Contacts coral, kid2 lime) apply to the dots.

#### C.2 "+ Add person" from Contacts (`CA-10`)

A pill-style button at the end of the chip row in **QuickAdd** and **EventSheet** opens a lightweight picker over `core_people` (Contacts).

```text
 ┌ Add person ──────────────────────────────────┐   ← bottom-sheet over the current sheet
 │ [ Search people             ]  (48 px field)  │
 │ ▸ Dana Whitfield · CFO, Northwind Capital     │   rows, 56 px
 │ ▸ Andy Lowe · Dad                              │
 │ …                                              │
 │ No matches. [ Create "Da" in Contacts ]        │   empty state
 └────────────────────────────────────────────────┘
```

| Aspect | Spec |
| :-- | :-- |
| Trigger | `<button type="button" class="chip add">` labelled `+ Add person`, `aria-haspopup="dialog"`, 48 px, secondary style, last in the chip row. Accessible name `"Add person from Contacts"` |
| Surface | Bottom sheet **over** QuickAdd/EventSheet (not full screen), `role="dialog" aria-modal="true" aria-labelledby`, focus trapped, `--color-surface-raised`, `--radius-lg` top corners. Android Back / Escape closes it and returns focus to the trigger |
| Focus on open | The **search input** (`<label>` `Search people`, `type="search"`, `enterkeyhint="search"`, 48 px) |
| Search | Local only, as-you-type over `core_people` name, org and email (case- and accent-insensitive); debounce 150 ms; no network. Matches show name (`--color-text`, `--weight-medium`), `Role · Org` (`--color-text-muted`, `--font-size-sm`), and a Model C health flag only in the expandable card (§C.3), **not** here, to keep rows calm |
| Row | `<button>` ≥ 56 px; selecting adds the person as an attendee/linked person, closes the picker, toasts `"Added Dana Whitfield."` with **Undo**; focus returns to the new person's chip. Already-linked people show `Added` (muted, `aria-disabled`) and cannot be added twice |
| Self | The owner (all own addresses, `CA-11`) is never offered |
| Empty | `"No people match."`; with a non-empty query a secondary `Create "<query>" in Contacts` opens Contacts' new-person flow via the existing deep link; empty list on a fresh install: `"No contacts yet. Add people in Contacts."` |
| Loading | Contacts already local; no spinner. If the projection is still opening: `"Loading people…"` (`role="status"`, muted) |
| Error | Non-blocking toast `"Couldn't load Contacts."`; the sheet closes cleanly, focus returns to the trigger |
| Limit | Selecting beyond the attendee soft cap is allowed; invites to > 12 matched contacts are handled by `CA-12`'s manual button (§C.7) |
| Veridian | All text and outlines use the already-computed pairs (text 10.98:1 and muted 6.30:1 on card; field outline `--color-border-control` 3.13–4.20:1) |

#### C.3 Expandable contact quick card (`CA-14a`)

The Today contact quick-action (`ContactSheet.svelte`) gains an **expandable detail block**. Collapsed by default so the sheet stays a quick action.

```text
 Collapsed                                          Expanded
 ┌──────────────────────────────────┐               ┌──────────────────────────────────┐
 │ Dana Whitfield  ▸                │               │ Dana Whitfield  ↗                │ ← name = link to full card
 │ ◐ Cooling · 12d ago              │               │ ◐ Cooling · check in soon        │
 │ [ Call ] [ Text ] [ Email ]  ... │               │ ▾ Details                        │
 └──────────────────────────────────┘               │   Position   CFO                 │
                                                    │   Company    Northwind Capital ↗ │ ← link to org card
                                                    │   Last touch 12 days ago · Call  │
                                                    │   Health     ◐ Cooling           │
                                                    │ [ Call ] [ Text ] [ Email ] ...  │
                                                    └──────────────────────────────────┘
```

| Part | Spec |
| :-- | :-- |
| Disclosure | A `<button type="button" aria-expanded aria-controls>` labelled `Details` with `chevron-down` (rotates 180° with `--motion-duration`, instant under reduced motion), 48 px target. Collapsed by default; **remembers open state for the session only** |
| Name | The person's name is a link-styled button (`--color-text`, underline, `--weight-semibold`) with an `external`/`arrow-up-right` glyph; activates `superapp://contacts/person/<id>` (full Contact card). Min-height 48 px; it is the sheet's first tab stop after the heading |
| Position | `Position` row: job title or `Not set` (muted) |
| Company | `Company` row: company name as a link-styled button (underline, same style as the name) → `superapp://contacts/org/<id>` (Organization card). `Not set` is plain muted text, **not** a link. A person with no linked organisation never shows a dead link |
| Last touchpoint | `12 days ago · Call` (kind from `contacts_interactions`), absolute date on tap-hold is not required; `Never` → `Never contacted` (muted) |
| Model C health | The P2-5 D03 flag: glyph + word (`Strong`, `Cooling`, `At Risk`, `Unscheduled`) with `--color-text` word and status-token glyph; and the CA-14c `Scheduled` state (§C.6) |
| Layout | Definition list (`<dl>`), two columns (`label` `--color-text-muted` `--font-size-sm`, `value` `--color-text`), wrapping at 360 px/130% to label-above-value; nothing ellipsised |
| Row height | Detail rows min 40 px; links 48 px hit area via padding |
| Accessible name | Sheet heading `h2` = name; disclosure `"Details, collapsed"`/`"Details, expanded"`; links `"Open Dana Whitfield's contact card"`, `"Open Northwind Capital in Contacts"` |
| Focus on open | `h2` (`tabindex="-1"`), as in current ContactSheet; expanding moves no focus |
| Offline / error | All local; if the org id does not resolve (deleted org): company renders as plain text; tapping a link whose target is gone shows toast `"That card isn't available."` |

Focus order (DOM): `h2` (programmatic) → Name link → Details disclosure → (when expanded) Company link → action buttons in current order (Call, Text, Email, …) → Close.

#### C.4 Restored Reach-Out prompt (`CA-14b`, first half)

The suggested **People to reach** prompt returns to Today as a calm single-card prompt, not a list of nags.

```text
 People to reach
 ┌──────────────────────────────────────┐
 │ Dana Whitfield · ◐ Cooling · 12d ago │  one line per person, max 3 shown
 │ Priya Nair · ▲! At Risk · 41d ago    │
 │ [ See all 6 ]                         │
 └──────────────────────────────────────┘
```

- Placed **where it was before it was removed** (after the agenda, before the Apps Launcher), as `<section aria-labelledby>` with an `h2` `People to reach`. Not shown when empty (no empty box).
- Max 3 rows ranked by Model C health ratio (worst first), then recency. **Never** includes anyone with a scheduled meeting (CA-14c, §C.6), `Dormant` circle people, or `no_reach_out`.
- Each row is one button (≥ 56 px) that opens the contact quick card (§C.3); accessible name `"Dana Whitfield, Cooling, last contact 12 days ago. Opens contact."`. `See all N` opens the Contacts People list filtered to the same set.
- Copy is neutral (`People to reach`, no `Overdue!`, no red banners). Health glyph + word follow P2-5 D03; only the glyph is status-coloured.
- Dismiss: none (it is a prompt, not a notification); it changes by itself when contacts are touched.

#### C.5 Stale contacts placement (`CA-14b`, second half)

Stale contacts move **below the calendar**, alongside the **News** section, as part of one footer zone so the top of Today is only the agenda.

```text
 agenda … → People to reach → Apps launcher → ── footer zone ──
                                               News               (existing)
                                               Stale contacts     (moved here)
```

- Order inside the footer zone: **News → Stale contacts** (News first; both are "catch up", neither urgent). On wide layouts they may sit side by side only if each keeps ≥ 320 px width; the phone layout is a single column.
- Each is its own `<section aria-labelledby>` with an `h2` (`News`, `Stale contacts`); both collapsible with a `<details>`-style 48 px summary, **open by default** (same as today). Stale contacts is a summary + up to 5 rows (≥ 56 px each) + `See all N`, never an infinite list.
- Stale rows exclude any contact with a **scheduled meeting** (§C.6). Reaching zero hides the section entirely.
- Top agenda region contains no Stale or People-to-reach rows other than the short §C.4 prompt (which is deliberately small and only when non-empty).

#### C.6 Scheduled-Meeting Health Upgrade (`CA-14c`)

A contact with an **upcoming, non-declined, non-cancelled meeting** (`startMs > nowMs`, matched through `matchAttendees` or the event's person links, including multi-person `CA-9` links) leaves the Stale / overdue list and shows a **`Scheduled · <day/time>`** health badge in place of its Model C flag.

| Aspect | Spec |
| :-- | :-- |
| Badge | Pill (`--color-surface` fill, `1px` `--color-border`, `--radius-pill`), glyph `calendar` or `check-circle` in `--color-success` (on track), word label `Scheduled · Thu 2:30 PM` in `--color-text`, `--weight-medium`, `--font-size-sm`. **Text is never status-coloured.** Visible in the quick card header, the Contact card header (P2-5 D03 A.1 flag position) and the People list row (replacing the flag, same line) |
| Day/time format | Same day: `Scheduled · Today 2:30 PM`; tomorrow: `Scheduled · Tomorrow 9:00 AM`; within 6 days: `Scheduled · Thu 2:30 PM`; later: `Scheduled · 21 Dec 2:30 PM`. 12h per `CA-2`; the day word is a word, not a date-only string |
| Multiple meetings | The **soonest** non-declined future meeting is shown; the badge never lists several |
| Stale / People-to-reach | Removed from both sets as soon as the meeting is detected; they re-enter only via cancellation (below) or via the normal Model C decay after a real touch |
| `last_touch` | **Never overwritten.** The upgrade is a presentation overlay; the card still shows `Last touch 12 days ago` truthfully (§C.3), so cancelling restores the true health with no data repair |
| Cancel / decline | If the meeting is cancelled, deleted, hidden (calendar hidden, `CA-5`) or the contact declines, the badge disappears and the person returns to the correct Model C flag and to Stale/People-to-reach **on the next render**; no toast |
| Past | `startMs ≤ nowMs` while the meeting is in progress: badge reads `In meeting` (same pill, `--color-text`, glyph `calendar`) until `end`; no Stale re-entry during the meeting |
| After the meeting | When `end` passes, `CA-12` auto-logs the touch (`kind: 'Meeting'`, dedupe key `meeting:<eventId>:<YYYY-MM-DD>:<personId>`), `last_touch` updates, and the badge falls back to the Model C flag (now `Strong`). **No gap:** the overlay stays until the logged touch exists (or 10 minutes after `end` if logging is skipped by the `CA-12` rules, then it reverts quietly) |
| > 12 attendees | Large invites do not auto-log (`CA-12`); the badge still applies while the meeting is upcoming and reverts after `end` unless the owner uses the 1-tap *"Log meeting for N contacts"* (§C.7) |
| Accessible name | Row/badge: `"Scheduled: Thursday 2:30 PM. Meeting upcoming."` replaces the health phrase; the full row name keeps the rest: `"Dana Whitfield, CFO at Northwind Capital. Scheduled: Thursday 2:30 PM. Last contact 12 days ago."` |
| Colour contrast | Same as other badges: text `--color-text` on `--color-surface` (Veridian 10.98:1) |

#### C.7 Meeting logging surfaces (`CA-12`, `CA-13`)

- **Auto-log:** no UI. Optionally a single toast the first time it happens per day: none (anti-noise); the touch just appears in the contact timeline as `Meeting · <title>`.
- **Large invite (> 12 matched contacts):** in the EventSheet attendee section, after the list, a secondary button (48 px) `Log meeting for N contacts`. One tap logs them all with the same dedupe key and toasts `"Logged meeting for 14 contacts."` with **Undo** (6 s); focus stays on the button, which becomes `aria-disabled` `Meeting logged` afterwards. Shown only after the meeting `end` and never for declined/cancelled events.
- **Attendee row** (`CA-13`): name (`--color-text`), `email · status` (muted), and an `Open contact` icon-or-text action (48 px). No provenance string.

#### C.8 States (Slice C)

| Surface | Loading | Empty | Error | Offline |
| :-- | :-- | :-- | :-- | :-- |
| Multi-person chips | Local, immediate | Only `You` shown | Save failure toast `"Couldn't save people."` and values revert | Works (local) |
| + Add person | `"Loading people…"` | `"No people match."` / `"No contacts yet."` | Toast `"Couldn't load Contacts."` | Works (local projection) |
| Quick card | Immediate from local contacts | `Not set` / `Never contacted` placeholders | Toast `"That card isn't available."` | Works |
| People to reach | Absent until computed | Section omitted | Never an error row | Works |
| Stale contacts | Absent until computed | Section omitted | Never an error row | Works |
| Scheduled badge | Absent until events load | Falls back to Model C flag | Never an error | Works (local events) |

### Section D. Slice D: Weather and environmental events (`CA-17..CA-20`)

All Slice D items are **calm, non-blocking agenda entries**. They never deduct from `freeTime` / `focusWindow`, never post notifications (this sprint), never change another row's position except by chronological insertion. Visual language: **lighter than events and meals** (no filled card, no time-column bar colour) so a weather line is a marker, not an appointment.

#### D.1 Precipitation Start markers (`CA-17`)

```text
 3:15 PM │· ☂ Rain starts (70%)
 6:30 PM │· ❄ Snow starts
```

| Part | Spec |
| :-- | :-- |
| Row | `<li class="wx-marker">`, one line, min-height 48 px (it is its own tap target), no card fill, no border; a 1 px dotted `--color-border` bar in the bar column (dotted ≠ the dashed Drive bar ≠ the solid event bar) |
| Time column | Forecasted onset (`3:15 PM`, nearest 15-min slot), same column as every row, `--font-size-sm` |
| Glyph | `rain` / `snow` / `sleet` / `mix` (24-unit outline, `aria-hidden`), `--color-text-muted`; the **word** names the type (`Rain`, `Snow`, `Sleet`, `Mixed precipitation`) |
| Text | `<Type> starts` plus ` (70%)` when probability is known; `--color-text`, `--weight-regular`, `--font-size-md`. Percent is rounded to the nearest 10 |
| Trigger | dry → precipitation onset in the day's 15-minute `core_forecast` slots, probability ≥ 40% or measurable precip, debounced ≥ 90 min (D09 `CA-17`). At most one marker per distinct onset |
| Tap | Opens `superapp://weather/` (the Weather subapp). `aria-label="Rain starts at 3:15 PM, 70 percent. Opens Weather."` |
| Non-blocking | The marker occupies no time range; it sits at its start minute between rows (ties: after events, before meals) |
| Past | A marker whose time has passed is rendered muted (`--color-text-muted`, no change in layout) until the day rolls over; never removed mid-day |
| Not shown | When the forecast is stale or missing (existing freshness logic, no timestamp shown); when the category is hidden in Weather Settings (§D.4); on days outside the forecast horizon |

#### D.2 Severe Weather banner and week-strip marker (`CA-18`)

Mirrors NWS `weather_alerts` read-only for the shell. Covered types: Hurricane, Blizzard, Winter Storm, Nor'easter, Severe Thunderstorm, Tornado, Flood, High Wind (including Warning/Watch/Advisory levels as shown by the source).

**Day-View banner** (top of the day body, above the first agenda row; it belongs to the day, so it slides with the day body in the card transition, while only the sticky now-line stays put):

```text
 ┌──────────────────────────────────────────┐
 │ ⚠ Winter Storm Warning                   │  3 px --color-warning left border
 │ Until Wed 9 PM · Tap for details         │
 └──────────────────────────────────────────┘
```

| Part | Spec |
| :-- | :-- |
| Element | `<a>`-like button `<button class="wx-banner" role="link">` opening `superapp://weather/`; one tab stop; min-height 56 px |
| Look | `--color-surface-raised` fill, `1px` `--color-border`, **3 px `--color-warning` left border** (decorative emphasis; never warning-coloured text), `--radius-md`; glyph `storm-warning` in `--color-warning` (≥ 3:1: Veridian 6.79:1 on card, P2-4 §B.2) |
| Text | Title (`--color-text`, `--weight-semibold`, `--font-size-md`): the NWS event name as authored, sanitised, ≤ 60 chars; second line (`--color-text-muted`, `--font-size-sm`): `Until Wed 9:00 PM` (12h, `CA-2`) when an end time exists, else `Active today`. The banner does **not** reproduce NWS body text (privacy and density); `Tap for details` is spoken but not rendered |
| Multiple | One banner per day showing the **highest-severity** alert; extra alerts add `+2 more` right-aligned (muted). Warning outranks Watch outranks Advisory |
| Days covered | Any day the alert's effective window touches, past/ongoing/forecast |
| Role | **Not** a live region and not `role="alert"` (no interruption); accessible name `"Severe weather: Winter Storm Warning, until Wednesday 9 PM. Opens Weather."` |
| Persistence | Not dismissable (it is information, not a notification); disappears when the alert expires or the toggle (§D.4) is off |

**Week-strip day marker:** a subtle indicator on any covered day in the Week strip: a small **filled triangle-with-bang** glyph (`storm-warning`, 12 px) placed top-right of the day cell, `--color-warning`, with the day cell's accessible name extended: `"Wed 9, severe weather alert."`. The cell remains one 48 px target; the glyph is `aria-hidden` (the cell name carries it). Shape + position carry it; no colour-only dot, so it is distinct from the existing event dots and unread dots.

#### D.3 Astronomical and environmental markers (`CA-19`)

```text
 (all-day) │· ✦ Perseid Meteor Shower Peak
 9:00 PM   │· ✦ Possible Northern Lights (Kp 6)
```

| Part | Spec |
| :-- | :-- |
| Row | Same lightweight marker style as §D.1 (dotted bar, no card, 48 px tap target) |
| Glyph | `star` for ephemeris events (meteor shower, eclipse, solstice, equinox), `aurora` for Northern Lights; `--color-text-muted`, `aria-hidden` |
| Text | Event name exactly as the offline ephemeris names it: `Perseid Meteor Shower Peak`, `Total Lunar Eclipse`, `Winter Solstice`. Northern Lights: `Possible Northern Lights (Kp 6)` where `Kp` is the integer predicted index, **shown only for Kp ≥ 5** |
| Time | Ephemeris events with a known peak time show it (`2:00 AM`) and sort there; others are **all-day** and pinned at the top of the day (below the Severe banner, above the first timed row). Northern Lights use the SWPC forecast hour (`9:00 PM`), 12h |
| Ephemeris | Offline, deterministic, 2026–2030, no network; if the date is outside the table nothing renders |
| SWPC (`T-108`) | Fixed host `services.swpc.noaa.gov`, no key, no PII, ≤ 256 KB body: only the validated integer Kp reaches the UI. Fetch failure shows **no row and no error** (the feature is an enhancement, not a dependency). Text from the feed is never rendered; only a locally formatted number |
| Tap | Ephemeris: opens `superapp://weather/` (same destination as the other markers, per the PRD's weather surface); no external link is opened in this sprint |
| Not shown | Category hidden in Weather Settings; below Kp 5; past all-day events after the day ends |
| Accessible name | `"Possible Northern Lights, Kp 6, around 9:00 PM. Opens Weather."` |

#### D.4 Weather Settings: granular visibility (`CA-20`)

Weather Settings gets a **Today agenda** group with three independent toggles. They persist to phone-local `weather.agenda.v1 = { precipStarts, severeWeather, astroEvents }`, all default `true`; nothing syncs.

```text
 Show on Today's agenda
 ┌──────────────────────────────────────────┐
 │ Precipitation starts              [ 👁 ] │   aria-pressed="false" (shown)
 │ Severe weather alerts             [ 👁 ] │
 │ Astronomical & environmental events [ ⊘👁 ]│   aria-pressed="true"  (hidden)
 └──────────────────────────────────────────┘
```

| Aspect | Spec |
| :-- | :-- |
| Rows | Three `<li>` rows, label (visible text) on the left, the standardized §B.1 eye button on the right; row min-height 56 px; label wraps at 130% (`Astronomical & environmental events` takes two lines, the eye never shrinks) |
| Labels (exact) | `Precipitation starts`, `Severe weather alerts`, `Astronomical & environmental events` |
| Eye semantics | Exactly §B.1 / `CA-5`: 48 px, `aria-pressed="true"` when **hidden**, `aria-label` `"Hide precipitation starts"` / `"Show precipitation starts"`, `"Hide severe weather alerts"` / `"Show severe weather alerts"`, `"Hide astronomical and environmental events"` / `"Show astronomical and environmental events"`. A hidden row's label turns `--color-text-muted` and appends ` · Hidden` (same in-place pattern as §B.2, but **no** collapse height change: these rows are one line already) |
| Effect | Immediate; Today re-renders without the category. No toast (the eye state is the feedback); `role="status"` politely says `"Precipitation starts hidden."` |
| Hiding Severe | Allowed, but the row shows a one-line muted note `"You won't see severe weather alerts on Today."` when hidden, so the owner knows what they chose. The note is plain text, not a warning |
| Independence | Each toggle affects only its category; the three never cascade |
| Defaults | All three shown on fresh install and after clearing data |
| Veridian / Obsidian / Light | Glyph `--color-text` shown, `--color-text-muted` hidden; focus `--focus-ring` 8.53:1 on Veridian card |

#### D.5 States (Slice D)

| Surface | Loading | Empty | Error | Degraded |
| :-- | :-- | :-- | :-- | :-- |
| Precip markers | Absent until forecast is read (no layout jump; rows insert chronologically) | No marker when there is no onset | Never an error row | Stale forecast: no markers (no timestamp shown) |
| Severe banner / strip marker | Absent until alerts are read | No banner | Never an error row; stale alerts older than their expiry vanish | Offline: last mirrored alerts until expiry |
| Astro markers | Ephemeris is synchronous (offline) | None on most days | SWPC failure: silently no aurora row | Offline: ephemeris still works |
| Weather Settings toggles | Immediate (local) | n/a | Save failure toast `"Couldn't save weather settings."` and the eye reverts | Works offline |

### Section E. Input Model and accessibility contract (touch primary; keyboard, screen reader and D-pad ready)

#### E.1 Focus order (DOM order = visual order = focus order)

| Surface | Focus on open | Focus order | Keys | Back / Escape |
| :-- | :-- | :-- | :-- | :-- |
| **Today day body** | Unchanged (day heading `h2`, `tabindex="-1"`, only after keyboard/D-pad day change) | Prev day → date heading (not a stop) → Next day → Severe banner (when present) → all-day Astro markers → agenda rows in time order, **each row one stop** (Drive row, Meal row, Weather/Astro marker, event row; the leave line, weather line and badges inside a row are not stops) → People to reach rows (+ See all) → Apps heading (not a stop) → Apps tiles (row-major) → News (summary, then its rows) → Stale contacts (summary, then rows, See all) | Enter/OK/Space activate; Up/Down/Tab follow DOM order | Back leaves Today as today |
| **Week strip** | Unchanged | Day cells left → right, each cell **one** stop (marker is `aria-hidden`, announced in the cell name) | Left/Right and Tab both move; Enter selects | — |
| **QuickAdd / EventSheet, For + people** | Unchanged (QuickAdd title field; EventSheet `h2#ev-h`) | … → For chips in DOM order → `+ Add person` → rest of the form (leave section per P2-4 A.4, etc.) → Hide calendar eye → Close | Enter/Space toggles a chip; chips are plain buttons (no roving arrow keys, so Tab and D-pad behave the same) | Back closes the topmost surface: Add-person picker → sheet |
| **Add-person picker** | Search input | Search → result rows (Up/Down/Tab) → Close | Enter selects the row; typing filters | Back/Escape closes, focus → `+ Add person` |
| **ContactSheet (expandable)** | `h2` (programmatic) | Name link → Details disclosure → (expanded: Company link) → actions in current order → Close | Enter/Space toggles/activates | Back closes; focus returns to the opener |
| **Settings → Calendars** | Unchanged (sub-screen `h1`) | Per calendar row in list order: eye button only (one stop per row) → next row | Enter/Space toggles | Back → hub |
| **Settings → Weather → Today agenda** | Unchanged | Precipitation starts eye → Severe weather alerts eye → Astronomical & environmental events eye → next control | Enter/Space toggles | Back → hub |

Focus is **always visible**: `--focus-ring` (`2px solid var(--color-focus)`) with `outline-offset: 2px` on every new control, including the dashed Drive row, the dotted markers, the eye buttons and the banner. Focus ring contrast: Veridian 8.53:1 on card, 9.85:1 on canvas, 7.34:1 on raised.

#### E.2 Target size and reflow

- Every new control (Drive row, Meal row, marker rows, eye buttons, Add person, chips, disclosure, links, banner, picker rows) is ≥ 48 × 48 px with ≥ 8 px gaps (WCAG 2.5.8). Where the visual is smaller (weather glyph), the hit area is padded to 48 px.
- At **360 px wide and 130% font scale** (D09): no horizontal scroll; text wraps rather than clips; rows grow (min-heights are minimums, not fixed heights); the time column and bar do not move; the eye button never shrinks; chips wrap; the severe banner's second line wraps.
- Android system **200% text** (large) must not truncate a name that has no ellipsis rule; ellipsis is used only where this brief says so (Drive title, Meal item, with the full text in the accessible name).

#### E.3 WCAG 2.1 AA checklist

| Criterion | How it is met |
| :-- | :-- |
| 1.4.1 Use of colour | Drive = dashed bar + `Drive` word + glyph; Meal state = ✓ and words; hidden = eye-off glyph + `Hidden` word; selected chip = check + bar + weight; Scheduled = `Scheduled ·` word; Severe = banner words + week-strip glyph shape |
| 1.4.3 Contrast (text 4.5:1) | Text is only `--color-text` / `--color-text-muted`; Veridian computed: 12.68 / 10.98 / 9.45 and 7.27 / 6.30 / 5.42 on canvas / card / raised (P2-4 §B.2); Light and Obsidian pairs are covered by the token unit test `VR-3`, which Jules extends to include `--color-drive-fill` and the muted-on-raised pair |
| 1.4.10 Reflow | 360 px / 130%, no horizontal scroll |
| 1.4.11 Non-text contrast (3:1) | Eye glyphs, warning border/glyph, dashed bar (`--color-text-muted` ≥ 5.42 raised Veridian), focus ring, control outlines (`--color-border-control`); card hairline is decorative separation only |
| 2.1.1 Keyboard / 2.4.3 Focus order | §E.1; no keyboard trap (picker is a dialog with Escape) |
| 2.4.7 Focus visible | §E.1 |
| 2.5.1 Pointer gestures | Day swipe has Prev/Next buttons |
| 2.5.3 Label in name | Visible `Hide Family` ↔ `aria-label` `Hide Family`; `Details` ↔ `Details, collapsed`; week-cell and banner names contain their visible words |
| 2.5.8 Target size | 48 px, §E.2 |
| 2.3.3 / reduced motion | `--motion-duration-slide`, `--motion-duration` = `0s` under `prefers-reduced-motion: reduce`; no motion is the only cue |
| 4.1.2 Name, role, value | Native `button`, `aria-pressed`, `aria-expanded`, `aria-controls`, `role="status"` for state changes; no `aria-hidden` on focusable elements |
| 4.1.3 Status messages | Polite live regions for day change, hide/show, added person, logged meeting; **no** `role="alert"` for weather (nothing here interrupts) |

#### E.4 Themes: Light, Obsidian, Veridian

- All new surfaces use only existing roles; therefore **no per-theme rule** is added. Rendering must be verified in the three themes with `reducedMotion: 'reduce'` set **before** the theme is switched (D09 `CA-5/CA-6`, `CA-14`, `CA-20` axe runs).
- **Veridian specifics:** raised-vs-canvas is 1.34:1 and card-vs-canvas 1.15:1, so the Launcher, Drive row and banner are bounded by the **1 px hairline** and by header text, never by tint (P2-4 §B.2). Amber (`--color-accent`) is the only active hue; the weather and drive rows use **no amber text** so they never read as `due`. Coral Contacts and lime `kid2` keep their Veridian assignments (P2-4 §B.3), and category dots in multi-person pills always sit beside names.
- **Obsidian:** unchanged; `--color-border-control` falls back to `--color-border` unless Jane decides otherwise (P2-4 open item 1). The chip outline therefore has the existing weaker contrast there; selected-state shape cues compensate (bar + check + weight).
- **Light:** the dashed Drive bar and dotted markers use `--color-text-muted` / `--color-border`; no Light-specific override.
- **Subapps** (EatWell, Weather, Contacts) keep their own palette (P2-4 §B.6); the Today surfaces in this brief are shell-only.

### F. Rationale, constraints and handoff

#### F.1 Rationale

- **Drive is a compact row, not a proportional block.** A true-duration block would make a 3-hour drive dominate Today; the dashed bar, the word and the time range carry the meaning and the density guard holds.
- **Meal slots are one line and one per meal.** Planned, Logged and Suggested are mutually exclusive so Today never doubles up, and logging beats planning so what happened is what is shown. Suggested is muted and never guilt-coloured.
- **Horizontal card slide, transform only.** Direction teaches the model (forward = left), the single transform is cheap on the compositor, and `0s` under reduced motion removes all motion without changing layout.
- **One eye control everywhere.** A switch implies a *setting*; an eye implies *visibility* and survives the in-place collapse, which only works because the same button stays in the same position.
- **In-place collapse over re-sort.** A list that rearranges under the thumb breaks target memory; collapsing to a line keeps the order and still reduces visual weight.
- **Launcher as its own zone.** Tiles are navigation, not time; a bounded container + heading stops them reading as agenda rows.
- **Scheduled is an overlay, not a data change.** `last_touch` stays truthful, so cancellation requires no repair and `CA-12` hands off naturally.
- **Weather markers are lighter than events.** They are information, not appointments: no card, no blocking, no notification, one tap to Weather.
- **Severe weather is a banner, not an alert.** It is persistent and prominent for the day but non-interrupting; the owner already gets NWS alerts through the OS.
- **No NWS/SWPC text rendered.** Only locally formatted names and integers reach the screen (`T-108`), so feed content cannot inject UI or markup.
- Constraints applied: SA-U1..U5, SA-C2/C3, CORE-20..25, WCAG 2.1 AA (1.4.1, 1.4.3, 1.4.10, 1.4.11, 2.1.1, 2.3.3, 2.4.3, 2.4.7, 2.5.1, 2.5.3, 2.5.8, 4.1.2, 4.1.3), THREAT_MODEL `T-107` (auto-log noise/dedupe), `T-108` (NOAA SWPC fixed host, size cap), HB-SEC-04 (`textContent` only).

#### F.2 Test hooks for Russ and Jules

| D09 ID | Design hook |
| :-- | :-- |
| `CA-1` | `li.drive` exists directly before its event row; focus/free-time math excludes the window |
| `CA-2` | Scan rendered text: regex `\b\d{1,2}:\d{2}\b(?! ?[AP]M)` finds nothing on Today, Week, EventSheet, QuickAdd, notifications body |
| `CA-3` | One `li.meal` per meal; states `data-state="planned|logged|suggested"`; tap targets match §A.2 |
| `CA-4` | `data-dir="forward|back"` on the day body; computed `transition-duration` is `0.18s`, `0s` under reduced motion |
| `CA-5 / CA-6` | `button.eye[aria-pressed]` size ≥ 48 × 48; list index and `getBoundingClientRect().top` of siblings unchanged after hide |
| `CA-7` | `section.launcher` has an `h2` named `Apps` and a distinct boundary (border + fill) |
| `CA-9 / CA-10` | chip `aria-pressed`; combined pill text; picker focus and Escape behaviour |
| `CA-12` | Large-invite button appears only after `end` and for > 12 matched contacts |
| `CA-14 / CA-14c` | `dl` rows present; Company link `href` / handler `superapp://contacts/org/<id>`; name link → `superapp://contacts/person/<id>`; `Scheduled · <day time>` badge removes the person from Stale and People to reach; `last_touch` unchanged; axe clean |
| `CA-17..CA-20` | Markers `li.wx-marker`, banner `button.wx-banner`, week-cell `aria-label` suffix, settings eye `aria-label`s exact; `weather.agenda.v1` toggles each category independently; axe clean in Light, Obsidian, Veridian |

#### F.3 Open items for Jane / Nick / Jules (none block the build)

1. *(Jane)* Approve token set **v2.3.0**: `--motion-duration-slide` (`0.18s` / `0s`), `--motion-ease-slide`, `--color-drive-fill` (alias). Alternative: reuse `--motion-duration` (`0.2s`) and accept 20 ms drift from the spec.
2. *(Jane)* Define `--color-border-control` for Obsidian and Light so chip and picker outlines reach 3:1 there too (carry-over from P2-4 open item 1).
3. *(Nick)* Confirm Stale contacts sit **below** News in the footer zone (this brief), not above it; and that the small People to reach prompt (max 3 rows) is acceptable above the Launcher.
4. *(Nick)* Confirm that a meeting-in-progress shows `In meeting` instead of `Scheduled` (§C.6), and the 10-minute fall-back if `CA-12` skips logging.
5. *(Jules)* Check which of `drive`, `meal`, `rain`, `snow`, `sleet`, `storm-warning`, `star`, `aurora`, `chevron-down`, `building`, `calendar` already exist in `Glyph.svelte` before adding.
6. *(Jules)* Confirm `superapp://contacts/org/<id>` and `superapp://weather/` route in `apps/shell/src/launcher/external.ts` / deep-link handlers.
7. *(Jules)* The Week strip's severe-weather glyph requires the cell's `aria-label` to be extended; verify no existing label is overwritten by marker logic.

Evidence: [SA-2026-017](../../../features/SA-2026-017_Calendar_Adds_Edits.md) (`CA-1..CA-20`); [Sprint P2-5b Plan](../Sprint_P2-5b_Plan.md); [D09](D09_Test_Plan.md); [P2-4 D03](../p2-4/D03_Design_Brief.md) §B (Veridian tokens and computed contrast, ratios reused unchanged, not recomputed); [P2-5 D03](../p2-5/D03_Design_Brief.md) §A.1 (Model C health flag); `apps/shell/src/styles/tokens.css` v2.2.0 (existing `--motion-duration` `0.2s`, `--tap-target` 48 px); existing patterns in `Today.svelte`, `EventSheet.svelte`, `ContactSheet.svelte`, `Glyph.svelte`.

From: Anansi
