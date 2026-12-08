[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (S1, S3, S4 build), Jane (Input Model Contract and token audit), Russ (traversal, axe and contrast tests)

## Design Brief: Glanceable & Recipe Book R1, Sprint P2-6 (Doc ID D03)

> Prepared by Claude acting as Anansi (Core v4.1 persona, D03 producer), from [SA-2026-016](../../../features/SA-2026-016_Recipe_Book.md) (Approved 2026-12-08, `RB-Q1..RB-Q6` locked), the [Sprint P2-6 Plan](../Sprint_P2-6_Plan.md), [ADR-021](../../../adr/ADR-021_Glanceable_Widget_And_Status_Chip.md) (Proposed), [D09](D09_Test_Plan.md) (`P26-G1..G4`, `RB-1..RB-10`), [D18](D18_Privacy_Compliance.md) (Priya: Confirmed) and `T-96..T-103` ([D04](D04_Threat_Model_Delta.md)). Nick has not reviewed it; Jane has not yet audited the Input Model Contract (`2_DESIGN` exit).
> Repo references (versioned, base `4ade3af`): `apps/shell/src/styles/tokens.css` (token set **v2.2.0**, last changed `3c1854b`), [`docs/subapp-design-guide.md`](../../../subapp-design-guide.md), `subapps/eatwell/` (existing `parseIngredient()`, `triggers.ts`, `gut.ts`, Plan and Groceries screens), [P2-5 D03](../p2-5/D03_Design_Brief.md) (global rules this brief inherits).

### Overview and goals

Brand promise: **One door, no surprises.** The next block is visible without opening Supra, and only ever as much as is safe on a locked phone. The Recipe Book is a calm kitchen tool: import, check, cook, host, send to EatWell, with no surprises about what is safe to eat.

| # | Surface | Slice | Where |
| :-- | :-- | :-- | :-- |
| A1 | 4×1 / 4×2 "Next" home-screen widget | S1 | Android launcher (native, outside the WebView) |
| A2 | Status-bar chip toggle and lock-screen redaction | S1 | Shell Settings, Android notification shade and lock screen |
| B1 | Library, search, Course / Dietary filters | S3 | `recipes` home |
| B2 | Cook View (scaler, checkable ingredients, flags, swap hints, timestamp chips, disclaimer) | S3 | Recipe detail |
| B3 | Draft Review sheet (Web / YouTube / Copy-Paste) | S3 | Import flow, `share.receive` |
| B4 | Gathering Event Planner (Confirmed vs Maybe board, Guest Dietary Cautions, conflict matrix) | S4 | Events |
| B5 | Send to EatWell Menu / Grocery review modal | S4 | Recipe and Event action bars |
| B6 | EatWell unified recipe + food directory picker | S4 | `eatwell` Plan and Add-Food |

Success measures: from the home screen the next block and leave-by are readable in ≤ 1 glance and ≤ 0 taps (P26-G4); a locked phone shows only `"Leave 2:35"` or `"Next at 3:00"` (P26-G3); every flagged ingredient is identified by shape + word, never colour (RB-4); a gathering's uncovered guest is visible in the summary strip without scrolling (RB-5); every Recipe Book screen is axe-clean in Light, Obsidian Dark and Veridian at 360 px / 130% font (RB-10).

### C.0 Global rules (apply to every section)

* **Tokens only; no new tokens; no token-version bump (stays v2.2.0).**
  * *Shell surfaces (A2 Settings, native widget/chip colours)* reference `apps/shell/src/styles/tokens.css` by role: `--color-bg --color-surface --color-surface-raised --color-border --color-border-control --color-text --color-text-muted --color-accent --color-accent-fill --color-accent-text --color-danger --color-success --color-warning --color-focus --space-* --radius-* --font-size-* --tap-target --focus-ring`.
  * *The `recipes` subapp* cannot import `tokens.css` (design guide §5), so it declares a **local `:root` block** in `subapps/recipes/index.html` whose values mirror the shell tokens in the table below (same pattern as `subapps/contacts`). Local names: `--bg --surface --raised --border --border-control --text --muted --accent --accent-fill --accent-text --danger --warning --success --focus --tap (48px) --r (12px)`. **No hex literal appears anywhere else in CSS.** Resolve theme by `ctx.theme` (`light`/`dark`) plus the shell's Veridian variant: the shell passes `dark`, and the subapp uses the Veridian block as its default dark (matching shell `:root:not([data-theme])`) unless the owner chose Obsidian, in which case the shell's `data-theme='dark'` value is mirrored (Jules: confirm what `ctx.theme` carries for Veridian vs Obsidian; if only `light`/`dark` arrives, ship Obsidian-compatible dark values, which also pass, see contrast table, and file the gap).
  * *Native widget/chip* cannot read CSS; the Kotlin resources (`res/values{,-night}/colors.xml`) copy the same hex values from the table, with a comment citing `tokens.css v2.2.0`. A Step-0-style test is **not** required; Jane audits by diff against this table.
* **Zero `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `{@html}`** (lint error, AGENTS.md #8). Build with `el()` / `textContent` / `createElementNS`. All recipe titles, ingredient text, step text, guest names, notes, source authors and import payloads are **untrusted text** and are rendered as text only: no Markdown to HTML, no autolinking, no inline images from import payloads.
* **Colour is never the only cue.** Every status = glyph (shape) + word + token colour. Glyphs are inline SVG, `aria-hidden="true"`, 16 px, `stroke: currentColor`, `fill: none`; the word carries the accessible name. Glyph vocabulary (fixed across Library, Cook View, Event board, EatWell picker):

| State | Glyph (shape) | Word | Colour role (glyph only) |
| :-- | :-- | :-- | :-- |
| Safe / Low FODMAP / Flare-safe | circle with check | `Safe`, `Low FODMAP`, `Flare-safe` | `--success` |
| Caution / FODMAP Caution / Gas risk medium | triangle with `!` | `Caution`, `FODMAP Caution`, `Gas: medium` | `--warning` |
| Conflict / High FODMAP / Allergen present | octagon with `×` | `Conflict`, `High FODMAP`, `Contains Milk` | `--danger` |
| Info / Swap hint / Override note | circle with `i` | `Swap idea`, `Your note` | `--accent` |
| Pending sync | clock | `pending` | `--muted` |

* **Contrast (computed from `tokens.css` v2.2.0 values, WCAG 2.1 AA; ≥ 4.5:1 text, ≥ 3:1 glyphs, focus rings and control boundaries).** Ratios are text-token on the named surface:

| Token (text / glyph) | Light bg / surface / raised | Obsidian bg / surface / raised | Veridian bg / surface / raised |
| :-- | :-- | :-- | :-- |
| `--text` | 16.63 / 17.85 / 15.77 | 17.63 / 16.23 / 14.33 | 12.68 / 10.98 / 9.45 |
| `--muted` | 7.06 / 7.58 / 6.69 | 7.53 / 6.93 / 6.12 | 7.27 / 6.30 / 5.42 |
| `--accent` | 6.24 / 6.70 / 5.92 | 5.25 / 4.83 / **4.27** | 7.56 / 6.54 / 5.63 |
| `--danger` | 6.03 / 6.47 / 5.71 | 6.98 / 6.43 / 5.68 | 7.08 / 6.13 / 5.28 |
| `--warning` | 4.68 / 5.02 / **4.44** | 8.99 / 8.28 / 7.31 | 7.84 / 6.79 / 5.84 |
| `--success` | 5.11 / 5.48 / 4.84 | 7.61 / 7.01 / 6.19 | 8.90 / 7.70 / 6.63 |
| `--focus` (ring, ≥ 3:1) | 6.24 / 6.70 / 5.92 | 7.60 / 6.99 / 6.18 | 9.85 / 8.53 / 7.34 |
| `--accent-text` on `--accent-fill` | 5.17 | 5.17 | 5.24 |

  Two cells fail 4.5:1 (bold above): **`--warning` text on Light `--raised` (4.44)** and **`--accent` text on Obsidian `--raised` (4.27)**. Rules that follow: (1) coloured status **text** is only ever placed on `--surface` or `--bg`; on `--raised` (sheets, chips-in-card, selected rows) the word is `--text` and only the glyph takes the status colour (glyphs need only 3:1, all pass); (2) never put coloured text on a coloured tint; badges are `--surface` fill + `--text` label + coloured glyph. Veridian control outline `--color-border-control` `#78826e` is 3.13:1 on raised and 3.64:1 on surface (≥ 3:1, WCAG 1.4.11); in Light and Obsidian, where that token is not defined, a control boundary must be carried by a visible label/glyph plus the 3 px focus ring, because `--border` alone is decoration (< 3:1). Jules reproduces this table in `subapps/recipes/src/contrast.test.ts` (Russ: assert every pair above).
* **Targets:** every tappable control `min-height: var(--tap)` (48 px) and ≥ 48 px wide (hit area via padding is fine), ≥ 8 px gap between neighbours. Badges inside a row or card are **not** separate tab stops; the row/card is the one target (details in C.1).
* **Reflow:** `min-width: 0; overflow-wrap: anywhere` on every text child, `flex-wrap: wrap` on every cluster, `rem`/`ch`-based sizes for text, no fixed px widths for text. Zero horizontal scroll at 360 px viewport with root font 130%. The only permitted horizontal scroller is none: filter pills **wrap** (B1.2), the Event board stacks.
* **Reduced motion:** transitions ≤ 150 ms, opacity/transform only, removed under `@media (prefers-reduced-motion: reduce)`. Undo toasts and sheets appear without slide under reduced motion.
* **States for every new surface:** loading (`aria-busy="true"` + `Loading…` text, never spinner-only), empty (one calm sentence + one action), error (**non-blocking** toast, `role="status"`, never a modal, never `alert()`), offline/degraded (cached content stays; a `.notice` line reads `Offline: showing saved data`; URL import shows `Needs your Mini PC: paste text works offline`).
* **Honest pending.** Records with `pending: true` show the clock glyph + `pending`. `sa.data.onSyncFailed` shows a toast: `A change needs attention. Open the Sync centre.`
* **Links only navigate.** Deep links (`/recipe/:id`, `/import?url`, `/events`, `/events/:id`) and `share.receive` may open a screen or prefill the import field; they **never** import, save, send, launch or call a consent scope by themselves. The owner taps **Import** / **Save** / **Send**.
* **Copy tone:** plain, no exclamation marks, no medical claims ("flags ingredients", never "safe for you").

---

### Section A. S1: Glanceable (widget and status-bar chip)

#### A.0 Requirements

* **A.0.1** I see my next block, and when to leave, from the home screen without opening Supra. (`P26-G2`, `P26-G4`)
* **A.0.2** If I opt in, a status-bar chip shows the same, and a **locked** phone reveals only a time. (`P26-G3`, `T-97`)
* **A.0.3** Content is limited to the four-field snapshot `{ nextTitle (≤ 60), timeLabel, leaveBy?, updatedAt }` (ADR-021 #1, `T-96`). **No layout below adds a field.** No notes, location, attendees, contact names, health or nutrition data, ever, on any widget size.

#### A.1 Widget anatomy (native, `SupraNextWidgetProvider.kt`)

Two sizes of the **same** widget (one provider, `minWidth` 4 cells; `minHeight` 1 cell, `resizeMode="vertical"` up to 2 cells). The 4×1 is the default drop size (ADR-021 #5); the 4×2 is the same four fields at larger type, for owners who resize it. It carries **no** extra data and no second block (ADR-021 §4 "Revisit": more than one block is out of scope). Rounded corner radius follows the launcher (`android:background` with `@android:dimen/system_app_widget_background_radius`, fallback `--radius-lg` 16 dp).

**4×1 (≈ 320×72 dp)**

```text
┌────────────────────────────────────────────────┐
│ ▍ Dentist: Dr. Rao                             │  line 1: nextTitle, 16 sp, 1 line, ellipsize end
│ ▍ Leave 2:35 · starts 3:00 PM                  │  line 2: leave-by badge + timeLabel, 14 sp
└────────────────────────────────────────────────┘
  ▍ = 4 dp left edge in --color-accent (decorative; carries no meaning)
```

**4×2 (≈ 320×160 dp)**

```text
┌────────────────────────────────────────────────┐
│ NEXT                          updated 2:12 PM  │  eyebrow 12 sp muted · updatedAt as clock only
│                                                │
│ Dentist: Dr. Rao                               │  nextTitle, 22 sp, up to 2 lines
│                                                │
│ ⏱ Leave 2:35            Starts 3:00 PM         │  leave-by 20 sp semibold · timeLabel 16 sp
└────────────────────────────────────────────────┘
```

| Rule | Spec |
| :-- | :-- |
| Leave-by | Shown only when `leaveBy` is present **and** still in the future. Text `Leave 2:35` with a clock glyph (shape + word). When absent, line 2 is `Starts 3:00 PM` alone. The leave-by is **never** colour-coded as urgent; wording stays neutral. |
| Time strings | Pre-formatted by the shell (`timeLabel`, `leaveBy`); the provider does **no** parsing of any other data. `updatedAt` renders as a clock (`2:12 PM`) in the 4×2 only. |
| Typography | `sp` units so system font scale applies; title wraps to 2 lines in 4×2, ellipsizes at 1 line in 4×1; at 130% font the 4×1 drops line 2's `· starts …` segment before it clips (leave-by is the higher-priority fact). |
| Tap | Whole widget is **one** 48 dp+ target: opens Supra Today via the app launch intent (`superapp://shell/`). No per-item deep link, no id, no inner buttons (ADR-021 #5, T-75 posture). |
| Content description | One string: `Next: <nextTitle>. Leave at 2:35. Starts at 3:00 PM. Opens Supra.` (omit absent parts). TalkBack reads the widget as a single button. |
| Surface and colour | Opaque card colour from the table below (no transparency; legible on any wallpaper). Text `--color-text`, secondary `--color-text-muted`, leave-by glyph and left bar `--color-accent`. `colors.xml` (light) and `values-night/colors.xml` (dark) mirror `tokens.css v2.2.0`: **Light** = bg `#ffffff` (surface), text `#0f172a`, muted `#475569`, accent `#1d4ed8`; **Dark/Veridian** = surface `#252a23`, text `#e0e0d1`, muted `#a8ac9a`, accent `#daa520`. Veridian is used for night mode because it is the shell's default dark (V-1); an owner who picked Obsidian sees Veridian on the widget (native widgets cannot read the shell's chosen theme without adding a stored field, and adding one is **out of scope**: it would be a fifth snapshot key, `T-96`). Contrast: Light text 17.85 / muted 7.58 / accent 6.70; Veridian text 10.98 / muted 6.30 / accent 6.54, all on the widget card colour. |
| Dark with launcher themes (Material You) | Do not use dynamic colour for text; keep the table values so contrast is as audited. |
| Reduced motion | No animation; the widget has none. |

**States**

| State | 4×1 | 4×2 |
| :-- | :-- | :-- |
| Normal | as above | as above |
| **Empty** (no upcoming block, or stored block already started) | Line 1 `Nothing next`; line 2 `Open Supra to plan your day` | Eyebrow `NEXT`; title `Nothing next`; line `Open Supra to plan your day` |
| **Signed out / snapshot wiped** | Same as Empty (never shows an error or an old title; the snapshot is cleared on `Shell.signOut()`) | same |
| **Stale** (`updatedAt` older than 24 h and block not yet started) | Shown as normal; the 4×2 `updated …` clock lets the owner judge. No "stale" error. The limit (ADR-021 #4: server-side changes appear after next app open) is a documented tolerance. | same |
| Loading | none (reads local snapshot synchronously; initial layout `Nothing next`) | same |
| Error / offline | not applicable: no network (E-4). | same |

Widget picker: label `Supra: Next`, description `Your next block and when to leave. Nothing else.`, preview image is a static drawable of the 4×1 with sample text.

#### A.2 Status-bar chip: Settings toggle (shell, `Settings.svelte`)

Placed in Settings → **Display** group (with Theme) *or* Notifications group; recommended **Notifications** since it is a notification (Jules/Jane confirm with the Settings layout; the label and behaviour below do not change).

```text
Notifications
┌──────────────────────────────────────────────────────┐
│ Show next block in status bar              [ ○── ]   │  switch, default OFF
│ Shows your next block's title when unlocked.         │  helper, muted
│ On a locked phone it shows only a time, such as      │
│ "Leave 2:35" or "Next at 3:00".                      │
└──────────────────────────────────────────────────────┘
```

| Aspect | Spec |
| :-- | :-- |
| Control | `role="switch"`, `aria-checked`, native `<button>` or the existing Settings toggle component (reuse; do not invent a new one). Whole row is the 48 px+ target; label is the accessible name (`<label for>` / `aria-labelledby`); helper is `aria-describedby`. |
| Default | **Off**, stored phone-locally (ADR-021 #6). Never default-on. |
| Off → On | Posts the chip immediately with the current snapshot. If `POST_NOTIFICATIONS` is not granted, the switch flips back to Off and a **non-blocking** line under it reads `Allow notifications for Supra in Android settings to show the chip.` with a `Open settings` button (existing ADR-015 #6 path); no modal. |
| On → Off | Removes the chip at once; toast `Status bar chip off` (`role="status"`). |
| Empty (On, no upcoming block) | No chip is posted (nothing to show); helper appends muted `Nothing next right now.` |
| Focus order (Settings group) | Group heading → switch row → (if shown) `Open settings` button → next group. Focus ring `var(--focus-ring)`; 3:1 verified (C.0). |
| Colour | No status colour; switch state is conveyed by thumb position **and** the words `On` / `Off` rendered in the switch's visible text (not colour alone). |

#### A.3 Lock-screen redaction anatomy (status chip, `status` channel, `VISIBILITY_PRIVATE`)

One ongoing notification, stable id, replaced (not stacked) on refresh, no action buttons, tap opens Today (ADR-021 #6, #7).

```text
UNLOCKED (shade, full version)                LOCKED (public version)
┌────────────────────────────────────┐        ┌────────────────────────────────────┐
│ ▣ Supra · now                      │        │ ▣ Supra                            │
│ Dentist: Dr. Rao                   │        │ Leave 2:35                         │  or "Next at 3:00"
│ Leave 2:35 · starts 3:00 PM        │        └────────────────────────────────────┘
└────────────────────────────────────┘
   small icon: monochrome Supra glyph (status-bar, 24 dp, white-on-transparent)
```

| Element | Unlocked | Locked (`setPublicVersion`) |
| :-- | :-- | :-- |
| Title | `nextTitle` (≤ 60, plain text) | **none**; public title is the app name `Supra` only |
| Text | `Leave 2:35 · starts 3:00 PM` (or `Starts 3:00 PM`) | exactly **`Leave 2:35`** when `leaveBy` exists, else exactly **`Next at 3:00`** (no AM/PM suffix ambiguity needed; the 12-hour clock matches `timeLabel`) |
| Place / attendees / notes | never | never |
| Extras / intent data | no title, no id (ADR-021 #7) | same |
| Channel | `status` (low importance, no sound, no vibration, not held by quiet hours, not counted in `nudges`) | same |
| Lifetime | `setTimeoutAfter(start − now)` clears at event start; cleared on toggle off, sign-out, clear local data | same |
| Accessibility | Notification text is the TalkBack string; content is never conveyed by icon colour. Small icon is a fixed monochrome glyph (status bar tints it). | same |

**Redaction rule for copy:** the public string is built from `leaveBy`/`timeLabel` **only**. A unit test (`status-chip.test.ts`, `P26-G3`) asserts the public text matches `/^(Leave|Next at) \d{1,2}:\d{2}$/` and contains no character from `nextTitle`.

#### A.4 Input Model Contract: Section A

Primary input: **touch** (Android launcher / notification shade); the Settings screen additionally supports keyboard/TalkBack and later D-pad.

| Surface | Focus / traversal order | Notes |
| :-- | :-- | :-- |
| Widget (4×1, 4×2) | 1 stop: the whole widget → opens Today | TalkBack reads the single content description (A.1). No nested controls. |
| Chip (unlocked) | 1 stop: the notification body → opens Today | No action buttons by design. |
| Chip (locked) | 1 stop: public body → unlocks then opens Today | Reveals nothing beyond the redacted string. |
| Settings toggle | heading → `Show next block in status bar` switch → (`Open settings` when shown) | Space/Enter/tap toggles; Back returns to Settings list. |

Acceptance (design): widget and chip text pass contrast (A.1 table); no colour-only information; widget tap target ≥ 48 dp; TalkBack announces a single sensible phrase; Pixel D10 `P26-G4` locked-phone check shows no title or place.

---

### Section B. `recipes` (Recipe Book R1)

#### B.0 Requirements and information architecture

* **B.0.1** I find a recipe fast (search, Course, Dietary filters) and trust the flags (RB-4).
* **B.0.2** Cooking is calm: big text, tap to check ingredients, scale servings, jump to a YouTube step (RB-3, `launcher.open`).
* **B.0.3** Every import (Web, YouTube, Paste) is **proposed, then confirmed**: it lands in an editable Draft Review, never auto-saves (SA-2026-016 principle 2).
* **B.0.4** I host a gathering: Confirmed vs Maybe by course, per-guest cautions, and a coverage check; then send to EatWell with one reviewed tap (RB-5, RB-6, RB-7).
* **B.0.5** In EatWell, my recipes sit beside foods in one picker, offline (RB-8).

App shell inside the iframe: header (title via `sa.app.setTitle('Recipe Book')` ≤ 80 chars) · content · bottom tab bar `Recipes | Events` (two tabs, each 48 px+). `+ Add` is a header-level button on Library. Android Back is handled by the shell (`handleBack`): closes the open sheet, then pops screen, then exits.

```text
Library ──tap row──▶ Recipe (Cook View) ──Edit──▶ Edit form
   │                        │──Send to Menu / Send to Groceries──▶ Review modal (B5)
   │                        └──Add to Event──▶ Event picker sheet
   └──+ Add──▶ Add sheet ──▶ Draft Review (B3) ──Save──▶ Recipe
Events ──▶ Event (Board) ──▶ Cautions / Conflict matrix · Send actions (B5)
```

#### B1. Library and filters

```text
┌───────────────────────────────────────────┐
│ Recipe Book                      [ + Add ]│  header
│ [ 🔍 Search recipes, ingredients, tags ]  │  <input type="search">, labelled "Search recipes"
│ Course   [Breakfast][Lunch][Dinner]       │  filter group 1 (toggle buttons, wrap)
│          [Side][Appetizer][Dessert]…      │
│ Dietary  [Favorites][Low FODMAP]          │  filter group 2
│          [Flare-safe][My avoid list clear]│
│          [No Milk][No Egg]… ▾ Top 9       │  Top 9 opens a checkbox sheet
│ Tags     [Weeknight][Grill][Make-ahead]   │  from existing tags
├───────────────────────────────────────────┤
│ 24 recipes · filtered by Dinner, Low FODMAP  [Clear filters]
│ ┌───────────────────────────────────────┐ │
│ │ Lemon chicken & rice        ★ Favorite│ │  one row = one button (one tab stop)
│ │ Dinner · 4 servings · 45 min          │ │
│ │ ⊙ Low FODMAP  △ Contains Milk        │ │  badge strip (non-interactive)
│ └───────────────────────────────────────┘ │
```

| Aspect | Spec |
| :-- | :-- |
| Search | `<input type="search">` with visible `<label>` (visually hidden is allowed only if a visible placeholder-independent label exists; use a visible label `Search`). Debounced 150 ms local filter over `title`, ingredient names, tags. Clear (`×`) button 48 px with `aria-label="Clear search"`. |
| Filter pills | Real `<button aria-pressed>` elements, 48 px tall, wrap onto new lines (no horizontal scroll). Pressed state = filled `--accent-fill`/`--accent-text` **plus** a leading check glyph and the existing label (not colour alone). Groups are `role="group"` with a visible group label (`Course`, `Dietary`). Course is single-select-or-none; Dietary pills combine with AND; `Favorites` is a toggle. |
| Dietary-safe semantics | `Low FODMAP` = recipe summary is `Low FODMAP`; `Flare-safe` = flag true; `My avoid list clear` = no ingredient matches `core_dietary_profile.avoid_ids`; `No <Allergen>` = excludes that Top-9 allergen. Pills describe **ingredient scan**, not safety (see B2.6 disclaimer link in the filter header: `About flags`). |
| Result line | `role="status"` `aria-live="polite"`: `24 recipes`, `3 recipes · Dinner, Low FODMAP`. `Clear filters` button appears when any filter is on. |
| Row | One `<button>`; line 1 title (+ `★ Favorite` word with star glyph when favourite); line 2 course · servings · total time; line 3 badge strip: worst-FODMAP badge + up to 3 allergen badges + `+N` text; full list in Cook View. `pending` clock when unsynced. Order: Favorites first, then A–Z (stable); sort control not in R1. |
| Loading | `aria-busy="true"`, `Loading recipes…`. |
| Empty (no recipes) | `No recipes yet.` + primary `Add your first recipe` (opens Add sheet) + helper `Paste text works offline.` |
| Empty (filters) | `No recipes match.` + `Clear filters`. |
| Error | Toast `Could not load recipes. Try again.`; list keeps last data. |
| Offline | `.notice`: `Offline: showing saved data`. URL import entries in Add sheet are disabled with reason text; Paste stays enabled (RB-3). |

**Add sheet (`+ Add`)**: modal bottom sheet (focus trapped, `role="dialog"`, `aria-labelledby`, Esc/Back closes, focus returns to `+ Add`). Options as 48 px+ rows: `Web page URL`, `YouTube URL`, `Paste text`, `Write from scratch`. URL options reveal one `<input type="url">` (`inputmode="url"`, label `Link`) and an `Import` button; invalid scheme/host shows an inline `role="alert"` message (`Use a https:// link`, or `That is not a YouTube link`) and **does not** submit. While importing: `Fetching… (uses your Mini PC)` with `aria-busy`; Cancel button. Result opens Draft Review (B3).

#### B2. Cook View (Recipe detail)

```text
┌───────────────────────────────────────────┐
│ ← Recipes                       ★  ⋯ Edit │
│ Lemon chicken & rice                      │  h1
│ Source: example.com ↗  (launcher.open)    │  link-button; YouTube shows channel + ▶
│ Dinner · Prep 15 · Cook 30 · 4 servings   │
│ ⊙ Low FODMAP  ⊙ Flare-safe  Gas: low      │  FODMAP + Allergen badge strip
│ △ Contains Milk  ✕ Contains Wheat / Gluten│
│ [ About these flags ]                     │  opens info sheet (B2.6)
├───────────────────────────────────────────┤
│ Servings  [ ½× ][ 1× ][ 2× ]  [−] 4 [+]   │  B2.1
├───────────────────────────────────────────┤
│ Ingredients (2 of 9 checked)              │  B2.2
│ ☐ 1½ cups basmati rice                    │
│ ☐ 2 cloves garlic                         │
│    ✕ High FODMAP · Fructans · Garlic      │  inline flag line (shape + words)
│    ⓘ Swap idea: garlic-infused oil        │
│ ☑ ~~1 lemon, zested~~                     │
├───────────────────────────────────────────┤
│ Steps                                     │  B2.3
│ 1  Heat the oil…            [▶ 0:42]      │  timestamp chip
│ 2  Add the rice…            [▶ 2:15]      │
├───────────────────────────────────────────┤
│ Nutrition per serving (optional)          │  collapsed <details>
│ [Send to Menu] [Send to Groceries]        │  action bar (sticky bottom)
│ [Add to Event] [Edit]                     │
└───────────────────────────────────────────┘
```

**B2.1 Serving scaler.** `½×`, `1×`, `2×` are a radio-style group (`role="radiogroup"`, each a `<button role="radio" aria-checked>`), plus a stepper (`−` / numeric `<input inputmode="numeric">` / `+`, each 48 px, label `Servings`). Recalculates all quantities live; output uses clean fractions (`1½ cups`, `¾ tsp`), never `1.5000001`; a quantity that cannot be cleanly expressed rounds to the nearest ⅛ and shows `about`. Announce changes through a visually-hidden `aria-live="polite"` line (`Scaled to 8 servings`). Scaling affects display and sends (B5); it does **not** edit the saved recipe. Range 1–99 servings; invalid input shows inline `role="alert"` `Enter 1 to 99` and keeps the last valid value. Unitless/unparseable ingredient lines scale only their leading number or stay as written (never silently dropped).

**B2.2 Ingredients (checkable).**
* Each ingredient is one `<li>` containing a `<label>` wrapping a real `<input type="checkbox">` (≥ 48 px row); checked state = checkbox + strike-through + text `checked` is not needed (the checkbox state is announced). The heading reads `Ingredients (2 of 9 checked)` as `aria-live="polite"`. Check state is **session-only** (in memory; survives scaling; `Reset checks` button), never persisted, never synced.
* **Inline flag line** under a flagged ingredient (not a separate tab stop; it is part of the label's accessible description via `aria-describedby`): glyph + words, e.g. `High FODMAP · Fructans · Garlic`, `Contains Milk`, `Caution · Polyols`. Matched trigger names come from `@superapp/nutrition`; a line may carry both a FODMAP and an allergen flag (two lines, same pattern).
* **Swap hint** line: `Swap idea: garlic-infused oil` with the info glyph, always prefixed `Swap idea` and always secondary to the flag; never presented as a guarantee of safety. Hints come from the shared engine (garlic → garlic-infused oil, onion → green onion tops / chives, wheat pasta → rice pasta, milk → lactose-free or almond milk).
* **Personal avoid-list match** (`core_dietary_profile`): flag line `On your avoid list` with the danger glyph; text is `--text` on `--surface`.
* **Recipe-level override note** (`dietary_notes`): shown as `Your note: Made with garlic-infused oil & GF pasta, tested OK` with the info glyph, **adjacent to, never replacing,** the badges and ingredient flags. **Allergen badges cannot be dismissed or hidden by a note** (D18 §2).
* Group headings (`group` field, e.g. `For the sauce`) render as `<h3>`; checkboxes inside a `role="group"` named by that heading.

**B2.3 Steps and timestamp chips.** Ordered list (`<ol>`), step text at ≥ 18 px equivalent (`1.125rem`) for kitchen reading; line-height 1.5. **Tap-to-highlight active step:** the step is a `<button>` (48 px+) wrapping the text with `aria-current="step"` on the active one; highlighted = `--raised` fill + 4 px left bar in `--accent` **plus** the visible word `Now` at start of the step label (not colour alone). Highlight is in-memory only. **Timestamp chip** (YouTube-sourced steps with `timestamp_s`): a separate `<button>` after the step button, label `Watch 0:42` with a play glyph, 48 px tall, accessible name `Watch step 1 at 0:42 on YouTube`. It calls `launcher.open` with the validated `https://youtu.be/<id>?t=<int>` link (ID regex and host already enforced server-side and by `launcher.open`; the UI never builds a URL from free text). If `apps.launch` is not granted, the first tap shows the shell's consent sheet; if denied the chip becomes disabled text `Watch 0:42 (needs permission)` (graceful, not hidden). Chips appear only when `source_kind === 'youtube'` and a valid `timestamp_s` exists.

**B2.4 Source attribution.** `Source: <host or channel> ↗` is a button calling `launcher.open` for the `source_url` (only `https:` is ever stored). Displayed host is the parsed hostname, text-only. If `source_kind` is `paste` or `manual`, no link: `Source: pasted text` / `Source: written by you`.

**B2.5 Action bar (sticky bottom, wraps to 2 rows at 360 px / 130%).** Order: `Send to Menu (EatWell)` · `Send to Groceries (EatWell)` · `Add to Event` · `Edit`. Buttons 48 px+, labels never truncated (they wrap); the first two are visually secondary `--raised`, `Edit` too; none is "danger". Menu/Groceries open the review modal in B5 (nothing is sent by the first tap). If `bus.emit`/`nav.open` capability is `NOT_IMPLEMENTED`, those buttons are hidden and replaced by muted `Sending to EatWell needs the latest Supra update.` (feature-detect via `sa.sys.capabilities()`). `Edit` opens the same form as Draft Review without the source banner.

**B2.6 Dietary Flags info sheet and Priya D18 disclaimer.** Opened by `About these flags` (Cook View), `About flags` (Library), the `i` in a Guest Dietary Cautions header (B4.3) and the Draft Review flag panel. Modal sheet, focus trapped, Esc/Back closes. Content (the first paragraph is **mandatory verbatim**, D18 §2, `T-103`):

> **Ingredient-scanning help only, not medical advice. Cannot detect cross-contamination, 'may contain' statements, or unlabelled packaged sub-ingredients.**

followed by the legend (every glyph + word from C.0), the five Monash FODMAP families (Fructans, GOS, Lactose, Excess fructose, Polyols), the US Top-9 list (Milk / Dairy, Egg, Peanut, Tree nuts, Soy, Wheat / Gluten, Fish, Shellfish, Sesame), and: `Swap ideas are cooking hints, not guarantees.` The disclaimer is also shown as a single muted line (`Ingredient-scanning help only, not medical advice.` + `Details`) directly under the badge strip on Cook View and above the Cautions list on the Event Planner, so it is on-screen at the point of reliance, not only behind a link. Contrast on `--surface`: `--muted` ≥ 6.30:1 in every theme.

**B2.7 States.** Loading `Loading recipe…` · NOT_FOUND `This recipe was deleted.` + `Back to recipes` · Offline: fully usable (saved recipes are offline, RB-3); `.notice` only when a send needs the server · `pending` clock on header when unsynced · **Keep screen awake** honours `recipes_settings.keep_screen_awake` (a switch in Library `⋯` menu: `Keep screen on while cooking`, default off).

#### B3. Draft Review sheet (Web / YouTube / Copy-Paste)

One screen for all three channels. Full-screen sheet (not a small dialog, as it holds a long form), `role="dialog"`, opens from the Add sheet, `share.receive` (`text/plain`) or the `/import?url` deep link (which **only prefills** the link field; the owner taps `Import`).

```text
┌───────────────────────────────────────────┐
│ ✕ Discard           Review recipe   [Save]│  Save is the single primary action
│ ⓘ Imported from example.com (web).        │  source banner: channel + parser tier
│   Check the details, then save.           │  "Structured data" / "Page text"
├───────────────────────────────────────────┤
│ Title *            [ Lemon chicken & rice ]│
│ Servings * [ 4 ]  Prep min [15] Cook min [30]│
│ Course     [ Dinner ▾ ]                    │
│ Tags       [ Weeknight ✕ ] [ + ]           │
├───────────────────────────────────────────┤
│ Ingredients (9)                            │
│ ┌ [1½] [cup ▾] [basmati rice____] [Remove]│  one row = qty / unit / name / note
│ │  ✕ High FODMAP · Fructans · Garlic live │  live flag line, updates as you type
│ └ [ + Add ingredient ]    [ Paste more ]   │
├───────────────────────────────────────────┤
│ Steps (6)    [↑][↓] reorder · [Remove]     │
│  1 [Heat the oil…________] ▶ 0:42 [edit t] │  timestamp field only for YouTube
│  [ + Add step ]                            │
├───────────────────────────────────────────┤
│ Flags summary: Low FODMAP · Contains Milk  │  live, from @superapp/nutrition
│ Ingredient-scanning help only…  [Details]  │
│ Your note (optional) [_________________ ]  │  dietary_notes (never hides allergens)
└───────────────────────────────────────────┘
```

| Aspect | Spec |
| :-- | :-- |
| Fields | Native `<input>`/`<select>`/`<textarea>` each with a visible `<label>` (required fields marked with the word `required` in the label, not only `*`). Title ≤ 120, ingredient name ≤ 120, step ≤ 500 (match migration limits; Jules confirms against `recipes_items` schema). |
| Source banner | Web: `Imported from <host> · Structured data` (JSON-LD/Microdata) or `· Page text, check carefully` (heuristic tier). YouTube: `Imported from YouTube · <channel> · From description` or `· From captions, check carefully`. Paste: `Pasted text · parsed on this phone`. Wording is informational, not an error; the lower-confidence tiers use the info glyph and an extra line `Some lines may be wrong.` |
| Row editing | Ingredient rows are a `<fieldset>` with a visually-hidden `<legend>` `Ingredient 3`. Remove / reorder buttons are 48 px with `aria-label="Remove ingredient 3: basmati rice"`. Reorder is by `↑`/`↓` buttons (no drag-only interaction). `Paste more` re-runs the offline parser on a textarea and **appends** rows (no replace without confirm). |
| Live flags | Each ingredient row shows its flag line (same wording as B2.2) debounced 150 ms; the summary recomputes. Empty flag lines render nothing (no "all clear" text, to avoid implying safety). |
| Timestamps | For `source_kind='youtube'`, steps with `timestamp_s` show a read-only `▶ 0:42` and an `Edit time` text field (`m:ss`, validated: ≥ 0, ≤ video duration when known). Invalid time → inline `role="alert"`, link not built. |
| Save | Disabled until Title is non-empty and ≥ 1 ingredient **or** ≥ 1 step; the disabled reason is stated in text next to the button (`Add a title and at least one ingredient or step`). Save writes via `sa.data.create`; success toast `Saved to Recipe Book` + `Open recipe`; the sheet closes and focus lands on the new recipe heading. |
| Discard | If the form is dirty: an inline confirmation row inside the sheet (`Discard changes?` `Keep editing` / `Discard`), not `confirm()`; Esc/Back triggers the same row. |
| Draft persistence | Draft is **in memory only** (no storage in the sandbox); if the app is backgrounded and destroyed, the draft is lost: the Add sheet states this once (`Drafts are not kept if you close the app.`). Paste text survives in the clipboard on the owner's side. |

**States**

| State | Behaviour |
| :-- | :-- |
| Loading (URL) | Sheet shows `Fetching… (uses your Mini PC)` with `aria-busy`, `Cancel`. |
| Error: unreachable / offline | Non-blocking toast + inline line: `Could not reach your Mini PC. Paste the recipe text instead; it works offline.` with a `Paste text` button that moves focus into the paste textarea. |
| Error: refused URL (SSRF/host) | Inline `role="alert"`: `That link cannot be imported.` No technical reason (no host details) displayed. |
| Error: nothing found | `No recipe found on that page. Try pasting the text.`; offers an empty manual form. |
| Partial result | Draft opens with whatever parsed; missing sections show a muted `Nothing found: add one` row. |
| Empty paste | `Paste or type the recipe, then tap Parse.` |
| Offline | URL tabs disabled with reason text; Paste tab and `Write from scratch` stay enabled. |
| Share receive | The shared `text/plain` is classified client-side: a lone `https://` link → prefilled URL field (owner taps `Import`); anything else → prefilled paste textarea. Never auto-parses/saves. |

#### B4. Gathering Event Planner

Tab `Events`. List of gatherings (title, date, headcount, `status` word), `+ New gathering`. Event screen is a single scrolling page with a sticky Summary strip, then the board. **At 360 px the board is one column; Confirmed and Maybe are stacked sections grouped by course, never side-by-side.** On tablet (`formFactor === 'tablet'`, ≥ 720 px) the two sections may sit in two columns; the DOM and focus order are identical.

```text
┌───────────────────────────────────────────┐
│ ← Events                          [ Edit ]│
│ Thanksgiving 2026 · Thu Nov 26 · 14 guests│
│ Summary                                   │  sticky-collapsible <details open>
│  Confirmed 6 · Maybe 4                    │
│  Planned servings 18 of 14 guests  ⊙ ok   │
│  Coverage: ✕ Aunt Sarah has 0 safe Mains  │  Dietary Coverage Check
├───────────────────────────────────────────┤
│ Guest dietary cautions (3)   ⓘ  [ Manage ]│  B4.3
├───────────────────────────────────────────┤
│ Confirmed (6)                             │  heading level 2
│ Main                                      │  course = heading level 3
│  ┌ Roast turkey  ·  2× · 16 servings ────┐│  dish card
│  │ Host · ⊙ Safe for 12 of 14             ││
│  │ ✕ Conflict: Aunt Sarah (Gluten) —      ││
│  │   stuffing breadcrumbs                 ││
│  │ [ Move to Maybe ] [ ⋯ ]                ││
│  └────────────────────────────────────────┘│
│ Side … Dessert …                           │
│ [ + Add dish ▾  Recipe | Idea ]            │
├───────────────────────────────────────────┤
│ Maybe (4)                                 │
│ Dessert                                   │
│  ┌ Mom's apple pie (idea) · Mom brings ──┐│
│  │ △ Caution: Tree nuts?  (your tag)      ││
│  │ [ Move to Confirmed ] [ ⋯ ]            ││
│  └────────────────────────────────────────┘│
├───────────────────────────────────────────┤
│ [ Send confirmed menu to EatWell ]        │  B5
│ [ Send confirmed ingredients to Groceries]│
└───────────────────────────────────────────┘
```

**B4.1 Gathering record (create/edit form).** Fields: `Name` (required), `Date` (`<input type="date">`), `Headcount` (integer 1–200, `inputmode="numeric"`, default blank = coverage checks that need headcount show `Set headcount`), `Notes`, optional `Link to a calendar event` (`core.agenda.write`/`core_agenda` picker, hidden when the scope is not granted), `Status` (`Planning` / `Finalized` / `Archived` select). Labels visible; errors inline `role="alert"`; save disabled with stated reason.

**B4.2 Course grouping and the Confirmed vs Maybe board.**
* Two top-level sections: **`Confirmed`** and **`Maybe`** (h2, each with count). Courses are h3: `Appetizer, Main, Side, Salad, Bread, Dessert, Drink, Other` (only non-empty courses render; an empty section shows `Nothing confirmed yet.` / `No ideas yet.` + `Add dish`).
* **Dish card** = one `<article>` with `aria-labelledby` = title; contents: title; type word `Recipe` or `Idea`; servings (`2× · 16 servings`, linked recipes only; free-text ideas have no servings); `Host` or guest name (`Mom brings it`); the per-guest safety line (B4.3) and flags; notes (text-only). The title is a button that opens the recipe (linked) or the idea editor; **the card is not itself a button** (it holds multiple actions). Tab stops per card: title · `Move to Maybe`/`Move to Confirmed` · `⋯` overflow (Edit servings, Who's bringing it, Edit notes/tags, Move up/Move down within course, Remove).
* **Promote / Demote:** a single labelled button (`Move to Confirmed` / `Move to Maybe`), 48 px+, on every card, **no drag-and-drop required** (drag may exist as an enhancement for pointer users; it is never the only way). After the move, a 6-second **Undo toast** (`role="status"`): `Moved "Roast turkey" to Confirmed.  [Undo]`; Undo button is a real 48 px button, the toast persists for 6 s and pauses while it holds focus; reduced-motion: no slide. Focus after promote moves to the same dish in its new section (or to the next card if the section collapsed); screen reader announcement via the toast's live region.
* **Idea cards:** free-text title (≤ 120), optional `Who's bringing it` (`Host` default or free-text name ≤ 60), notes, manual flag tags (`Add a caution tag`: Top-9 + sensitivities as toggles, glyph + word). Manual tags are labelled `Your tag` so they are distinguishable from engine-derived flags.
* **Linked recipe cards:** `Add dish → Recipe` opens a picker (the Library list with the same search/filters, single select, 48 px rows), then a servings stepper (`Servings` default = recipe yield × headcount ratio suggestion shown as text `Suggested: 16`, **suggestion only**, owner confirms).
* **Sort:** within a course by `sort_order`; `Move up` / `Move down` in the overflow menu (keyboard/TalkBack friendly).
* **Gathering Summary strip:** `Confirmed N · Maybe M` per section and per course on expand; `Planned servings X of <headcount> guests` with glyph+word (`ok` = ≥ headcount, `Short by N` caution); **Dietary Coverage Check** line per restricted guest with 0 safe Mains: glyph + `Aunt Sarah has 0 safe Mains` (danger glyph, `--text` word). A coverage line is also an `aria-live="polite"` change when the Board changes.

**B4.3 Guest Dietary Cautions and the conflict matrix.**
* **Guests list** (collapsible section, header `Guest dietary cautions (3)` + info button → B2.6 sheet with the D18 disclaimer **repeated at the top of the section** in muted text): each guest row = name + restriction chips (glyph + word, e.g. `Gluten`, `Tree nuts`, `Low FODMAP`). `Manage` opens a guests sheet: add guest by free-text (`Name`, ≤ 60) or, if `core.people.read` is granted, `Pick from contacts` (names only; no phone/email is requested or shown); restrictions are a checkbox group of Top-9, FODMAP-sensitive, Onion, Garlic, Spicy, Caffeine, Alcohol (labels = words; checked also shows a check glyph). Max 40 guests; guests sync with the event record. Guest names and restrictions are sensitive: never logged, never put in toasts' `sa.sys.log` text (D18, SA-2026-016 §5).
* **Per-dish line** (on each card): worst state wins and is stated first: `Conflict` / `Caution` / `Safe for all`, followed by `for N of M guests`. Expanding the card's `Details` (a `<details>` per card) names guest + restriction + triggering ingredient: `Aunt Sarah (Gluten): breadcrumbs`. Free-text ideas with no tags read `Not checked (idea)` with the info glyph: never `Safe`.
* **Conflict matrix** (button in the Cautions header: `View matrix`): a table (`<table>`, real `<th scope>`), rows = **dishes** (Confirmed first, then Maybe), columns = **guests with ≥ 1 restriction**. Each cell shows glyph + word (`Safe`, `Caution`, `Conflict`, or `Not checked`), never colour alone. At 360 px the table **does not scroll horizontally**: it re-flows into a per-guest list (`<section>` per guest, each listing dishes with their cell words) using a container query / `@media (max-width: 40rem)`; `<table>` is retained from 40 rem up. Cell `Conflict` and `Caution` expose the triggering ingredient in the cell text on the list layout and via `aria-describedby` on the table layout. Opened as a sheet; Esc/Back closes; focus returns to `View matrix`.
* **Coverage logic is advisory:** the matrix and strip say `flagged by ingredient scan`; they never say `safe to serve`.
* **Who brings the dish:** dishes marked `Guest bringing` are still checked against guests but shown with muted `Guest brings` text; they are excluded from grocery export by default (B5.2).

**B4.4 States.** Loading `Loading gathering…` · Empty events `No gatherings yet.` + `New gathering` · Offline: fully editable (local-first; `pending` clocks); coverage and flags are local computations; send actions need no server at emit time (durable bus queues, B5.3) · Error toast `Could not save that change. It will retry.` · Sync conflict: toast `A change needs attention. Open the Sync centre.` · `finalized`/`archived` events show a banner `This gathering is finalized.` and keep editing allowed (the status is a label, not a lock, in R1).

#### B5. Send to EatWell: Menu and Grocery review modals

Triggered from Cook View (single recipe) and the Event screen (Confirmed menu). **Nothing is emitted by the first tap.** Both open a review modal; the final primary button is the only action that calls `bus.emit`.

**B5.1 Send to Menu (`recipes.menu.send`)**

```text
┌───────────────────────────────────────────┐
│ Send to EatWell Menu                   ✕  │
│ Date   [ 2026-11-26 ]   Meal [ Dinner ▾ ] │
│ Items (4)                                 │
│  ☑ Roast turkey · 16 servings             │
│  ☑ Cranberry sauce · 10 servings          │
│ …                                          │
│ [ Cancel ]                 [ Send to Menu ]│
└───────────────────────────────────────────┘
```
* Event: date defaults to the event date; Meal defaults to `recipes_settings.default_target_meal`. Items = Confirmed **linked recipes** only (free-text ideas are listed in a muted `Not sent (ideas have no recipe): Mom's apple pie` line, never silently dropped). Each row is a checkbox + the scaled servings stepper. Single recipe: one row, today's date default.
* Primary `Send to Menu` is disabled with stated reason if no row is checked. On success: toast `Sent to EatWell Menu.  [Open EatWell]` where `Open EatWell` calls `nav.open('superapp://eatwell/plan')` only on tap (consent-free but never automatic).
* A duplicate send for the same content is allowed (the owner may intend it) but a second tap within the modal is blocked while `aria-busy` (one `transferId` per modal open; EatWell dedupes by `transferId`).

**B5.2 Send to Grocery List (`recipes.groceries.send`): review modal (`RB-Q4`)**

```text
┌───────────────────────────────────────────┐
│ Send to EatWell Groceries              ✕  │
│ 23 items from 6 Confirmed host dishes     │
│ Guest-brought dishes are not included.    │
│                                           │
│ Confirmed host dishes                     │
│ ☑ Roast turkey (8 items)         [ show ▾]│
│ ☑ Mashed potatoes (5 items)               │
│ Maybe (not included by default)           │
│ ☐ Apple pie (6 items)                     │
│ Pantry staples on hand                    │
│ ☐ Salt  ☐ Olive oil  ☐ All-purpose flour  │  items to leave out, unticked = send
│ [ Cancel ]            [ Send 23 items ]   │
└───────────────────────────────────────────┘
```
* Defaults per `RB-Q4`: **Confirmed host dishes** checked; `Guest bringing` dishes excluded and listed in a muted note; `Maybe` dishes shown **unchecked** with a checkbox to add; a `Pantry staples on hand` group (items matching a built-in staples list, e.g. salt, pepper, oil, flour, sugar, water) are listed with **`Leave out`** checkboxes **unchecked by default** so nothing is silently removed (the owner opts to leave items out). Each dish row expands (`show ▾`, a `<details>`) to its merged ingredient lines (text only) so the owner can untick single lines.
* Merge duplicates (same name + compatible unit) is previewed in the line text (`2½ cups flour (from 2 dishes)`); incompatible units stay separate. Cap shown: `Max 200 items per send` - if exceeded the button is disabled with a stated reason and a `Split by dish` suggestion (matches the bus's 200-item guard, SA-2026-016 §5).
* Primary label shows the live count (`Send 23 items`); disabled at 0. Success toast `Sent 23 items to EatWell Groceries.  [Open EatWell]` (`nav.open('superapp://eatwell/groceries')` on tap). `Target` and `Shaw's` pills then appear in EatWell as usual (RB-7).
* Single-recipe send uses the same modal with one dish row (scaled by the current scaler value, shown).

**B5.3 Durable delivery states.** Because the bus is durable (`core_events`), a send **succeeds locally when queued**. Toast says `Sent to EatWell` when accepted by the bridge; if the phone is offline the toast says `Queued. Will reach EatWell when you are back online.` with the clock glyph. The modal never shows technical IDs. Errors: `bus.emit` `SCOPE_DENIED`/`NOT_IMPLEMENTED` → inline `Sending to EatWell is not available on this version.` and the buttons stay hidden thereafter; payload too large (> 64 KB) → `That is too much to send at once. Send fewer dishes.` (disable Send).

**B5.4 Focus order (modals).** Dialog title (focus lands here via `tabindex="-1"`) → `✕` close → date/meal fields (menu) or dish rows (groceries) top to bottom → `Cancel` → primary `Send…`. The `✕` sits top-right through layout, not CSS `order:` reordering, so DOM order equals visual reading order. Esc/Back = Cancel; focus returns to the invoking button.

#### B6. EatWell unified recipe + food directory picker (`eatwell` 0.9.0)

EatWell's Plan and Add-Food pickers list three sources in one search: **Recipes** (`core_recipes`), **Foods** (`eatwell_foods` and the shared favorites/custom foods) and **USDA SR28** reference foods. EatWell keeps its existing look (its own subapp token block); this brief specifies only the new picker pattern.

```text
┌───────────────────────────────────────────┐
│ Add to Tuesday dinner                  ✕  │
│ [ 🔍 Search foods and recipes ]           │
│ Show  [ All ][ Recipes ][ Foods ]         │  source filter, radio group, "All" default
│       [ Reference (USDA) ]                │
├───────────────────────────────────────────┤
│ Lemon chicken & rice        RECIPE ▪      │  source word + shape tag
│ 4 servings · 520 kcal/serving · ⊙ Low FODMAP│
│ Greek yogurt                FOOD          │
│ 100 g · 59 kcal · △ Contains Milk         │
│ Chicken breast, raw         USDA          │
│ …                                         │
│ ─ Recipe Book recipes are edited in Recipe Book. [Edit in Recipe Book] ─
└───────────────────────────────────────────┘
```

| Aspect | Spec |
| :-- | :-- |
| Source tag | Each row carries a **text tag** `RECIPE`, `FOOD`, `USDA` plus a distinct small shape (book, apple, database) so the source is never colour-only; tag is `--muted` text 12 px+ (`--font-size-xs`) with 6.30:1+ on `--surface`. |
| Row | One `<button>` (48 px+, one tab stop). Line 1 name + tag; line 2 serving/portion · nutrition summary when present · the **same** FODMAP/Allergen badge (glyph + word) from `@superapp/nutrition`, so Recipe Book and EatWell never disagree (RB-4). Recipes with no nutrition show `No nutrition recorded`; adding them still logs a plan item. |
| Selecting a recipe | Opens a servings stepper (default 1 serving; B2.1 control), then `Add`. For the Plan it creates the `eatwell_plan` item; for Log it logs per-serving nutrition × servings. Nothing writes to `recipes_*` (EatWell has read-only `core.recipes.read`). |
| Order | Favorites first; then match relevance; groups are not split by source unless the `Show` filter is applied, so a recipe is findable by typing its name without choosing a source. Keep EatWell's existing keyboard/tab behaviour. |
| Offline | Works from the phone mirror (RB-8). If `core_recipes` is not yet mirrored: the Recipes tag filter shows `Recipes are not on this phone yet. Open Recipe Book once to sync.` (muted, with `Open Recipe Book` button → `nav.open('superapp://recipes/')`), the other sources work. |
| Legacy `eatwell_recipes` | Banner `Move your saved recipes to Recipe Book` (`Move recipes` 48 px button, 1 tap, idempotent) until migrated (RB-9, `RB-Q2`); afterwards legacy recipe rows are read-only with `Edit in Recipe Book` (`nav.open('superapp://recipes/recipe/<id>')`). Result toast: `Moved 12 recipes. Nothing was duplicated.` / `Already moved.` |
| Incoming events (EatWell side) | When a durable `recipes.menu.send` / `recipes.groceries.send` arrives: non-blocking toast `Added 4 items from Recipe Book.` with `View`; duplicates are silently ignored (dedupe by `transferId`), no error shown. |
| States | Loading `Searching…` (`aria-busy`) · Empty `No matches.` + `Add custom food` · Error toast, list keeps data. |

#### B7. Input Model Contract: Section B (focus / navigation order)

Primary input: **touch**; every flow is also complete with keyboard and TalkBack (a TV remote is not a P2-6 target; the tab order below is the D-pad-ready order). Order is DOM order; `tabindex` is never positive.

| Screen | Focus / traversal order (top → bottom, left → right) |
| :-- | :-- |
| **Library** | `Recipe Book` heading → `+ Add` → `Search` field → (`Clear search` if text) → Course pills (in listed order) → Dietary pills → `Top 9` → Tag pills → `Clear filters` (if shown) → `About flags` → recipe rows (one stop each, in list order) → tab bar `Recipes`, `Events`. |
| **Add sheet** (dialog) | Dialog title → `Web page URL` → `YouTube URL` → `Paste text` → `Write from scratch` → (revealed `Link` field → `Import` → `Cancel`) → close `✕`; Esc/Back closes and focus returns to `+ Add`. |
| **Cook View** | `← Recipes` → `Favorite` → `Edit`/`⋯` → source link → `About these flags` → serving radios `½×`,`1×`,`2×` → `−` → servings field → `+` → `Reset checks` → each ingredient checkbox (one stop each; flag/swap text is read as its description, not a stop) → each step button then its timestamp chip (`Watch m:ss`) → `Nutrition` disclosure → action bar: `Send to Menu`, `Send to Groceries`, `Add to Event`, `Edit`. |
| **Dietary Flags info sheet** | Title → body (scrollable region, focusable `tabindex="0"` with label) → `Close`. |
| **Draft Review** | `Discard` → `Save` → source banner (not a stop) → Title → Servings → Prep → Cook → Course → Tags (each tag's `Remove`, then `+`) → per ingredient row: Qty → Unit → Name → Note → `Remove` → `↑` → `↓` (rows in order) → `+ Add ingredient` → `Paste more` → per step: Text → (`Edit time`) → `Remove` → `↑` → `↓` → `+ Add step` → `Details` (flags) → Your note → (bottom) `Save`. |
| **Events list** | Heading → `+ New gathering` → each gathering row → tab bar. |
| **Event screen** | `← Events` → `Edit` → Summary disclosure → `Manage guests`/`View matrix` (Cautions header) → **Confirmed**: per course in order, per dish: title → `Move to Maybe` → `⋯` → `Details` → `+ Add dish` → **Maybe**: same → `Send confirmed menu to EatWell` → `Send confirmed ingredients to Groceries`. After Promote/Demote, focus goes to the moved dish's title in its new section; after Undo, back to the original position. |
| **Guests sheet** | Title → `Add guest` name field → `Pick from contacts` (if scope) → `Add` → per guest: `Name` → restriction checkboxes → `Remove` → `Done`. |
| **Conflict matrix sheet** | Title → (table: header row not a stop; cells with an expandable reason are not stops, reason text is read inline) → `Close`. Wide layout: native table navigation; narrow layout: per-guest headings (`h3`) are the TalkBack landmarks. |
| **Send to Menu / Groceries modals** | B5.4. |
| **EatWell picker** | `✕` → Search → source filter radios → result rows (one stop each) → `Edit in Recipe Book` (footer, when relevant). |
| **Toasts** | `role="status"` (polite), never take focus; the `Undo` / `Open EatWell` button inside is reachable by Tab **while the toast is shown**, placed last in DOM so it does not interrupt the flow. |

Focus visibility: `:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px }` on every interactive element, never `outline: none` without replacement; focus rings are ≥ 3:1 against bg, surface and raised in all three themes (C.0 table: min 5.92). Sheets/dialogs trap focus, restore focus to the opener on close, and set `inert`/`aria-hidden` on the background content.

---

### Section C. Input Model & Accessibility Contract

#### C.1 Rules, in one place

| # | Rule | Applies to | Verified by |
| :-- | :-- | :-- | :-- |
| C1 | **Focus order** is DOM order, listed per screen in A.4 and B7; every interactive element has a place in it; no positive `tabindex`; dialogs trap and restore focus; Back/Esc closes the topmost layer. | Shell Settings, all `recipes` screens, EatWell picker | Russ: Playwright Tab-traversal assertions per screen (D09 RB-10) |
| C2 | **Targets ≥ 48 px** (CSS) / 48 dp (native) tall and wide, ≥ 8 px gap. Pills, steppers, checkboxes (the whole 48 px row is the target, the box may be smaller visually), toggles, `✕`, timestamp chips, `Undo`. Badges and flag lines are **not** targets and never sit where a mis-tap would trigger an action. | All | `boundingBox` ≥ 48 assertions for `button, a, [role=switch], [role=radio], label` |
| C3 | **Non-colour-only badges:** every FODMAP / allergen / safe / caution / conflict / pending / source / pressed / checked state = shape glyph + word (glyph table in C.0). Colour is an enhancement. Greyscale screenshot test must remain understandable. | Library, Cook View, Draft Review, Event board, matrix, EatWell picker, widget (leave-by clock glyph + word) | axe `color-contrast`; Russ: visual audit in forced greyscale |
| C4 | **WCAG 2.1 AA contrast in Light and Dark** (Obsidian *and* Veridian): ratios in the C.0 table; two documented failing cells have enforced placement rules (status text only on `--surface`/`--bg`; on `--raised` the word is `--text`). Control boundaries ≥ 3:1 (Veridian `--color-border-control`; Light/Obsidian rely on label + focus ring, never a bare border). | All | `contrast.test.ts` (C.0 table pairs) + axe in Light, Obsidian, Veridian |
| C5 | **Reflow:** zero horizontal scroll at **360 px** width and **130% font scale**; text wraps (`overflow-wrap: anywhere`), clusters wrap, the conflict matrix becomes a per-guest list, the Event board is one column, the action bar wraps to two rows; no text is clipped by a fixed height (use `min-height`). | All `recipes` screens, EatWell picker, Settings row | Playwright at 360×800 with root font 130%: `document.documentElement.scrollWidth <= clientWidth` (RB-10) |
| C6 | **Zero `innerHTML`** (also `outerHTML`, `insertAdjacentHTML`, `{@html}`), no `alert/confirm/prompt`, no inline event-handler attributes from data. Imported and user text goes through `textContent`. | All `recipes` and `eatwell` changes | ESLint (CI), AGENTS.md #8; unit test that a recipe title containing `<img src=x onerror=…>` renders as literal text |
| C7 | **Reduced motion:** all motion removed/≤ 0s under `prefers-reduced-motion: reduce`; Playwright runs with `reducedMotion: 'reduce'` (D09 RB-10). | All | Playwright project setting |
| C8 | **Semantics:** one `h1` per screen; headings in order; landmarks; every input has a visible `<label>`; groups use `fieldset/legend` or `role="group"` with a name; live regions are `role="status"` (polite) for results, toasts and counts and `role="alert"` for inline validation errors only; icons are `aria-hidden`; `lang` from `ctx.locale`; numbers and dates via `Intl.*`. | All | axe-core (`wcag2a`, `wcag2aa`, `wcag21aa` tags) with zero violations |
| C9 | **Failure states are non-blocking:** error toasts, never modals; every offline/degraded state keeps the saved data usable and states what still works. | All | E2E offline cases (RB-3, RB-6, RB-7) |
| C10 | **Disclaimer presence (Priya / D18 / `T-103`):** the verbatim sentence in B2.6 appears in the Dietary Flags info sheet, the Guest Dietary Cautions header, and (short form) on Cook View; recipe-level notes never remove an allergen badge. | Cook View, Event Planner, Draft Review, Library info | E2E text assertion (`recipes.spec.ts`) |
| C11 | **Widget/chip privacy is part of design, not a styling choice:** only the four snapshot fields appear; locked chip text matches `/^(Leave|Next at) \d{1,2}:\d{2}$/`. | Section A | `snapshot.test.ts`, `status-chip.test.ts`, Pixel D10 (`P26-G1`, `G3`, `G4`) |

#### C.2 Acceptance checklist for Jules / Russ / Jane

* [ ] Local token block in `subapps/recipes/index.html` mirrors `tokens.css v2.2.0` values (Light, Obsidian, Veridian); **no new tokens, no version bump**; no stray hex literals elsewhere (Jane: diff).
* [ ] Kotlin `colors.xml` / `values-night/colors.xml` for the widget match the A.1 table; widget carries only the four snapshot fields.
* [ ] Status text only on `--surface`/`--bg`; on `--raised`, words are `--text` (the two documented failing cells never occur).
* [ ] Every screen in B7 traversable by Tab/TalkBack in the stated order; dialogs trap and restore focus.
* [ ] All badges/states have glyph + word; greyscale check passes.
* [ ] 360 px / 130% font: no horizontal scroll on Library, Cook View, Draft Review, Event screen, matrix (list form), both send modals, EatWell picker.
* [ ] Priya disclaimer verbatim in the three places (C10); allergen badges survive override notes.
* [ ] Sends are two-step (review modal), durable, and say `Queued` when offline; `NOT_IMPLEMENTED`/`SCOPE_DENIED` hide features instead of failing.
* [ ] Draft Review never auto-saves; deep links and `share.receive` only prefill.
* [ ] No `innerHTML`/`alert`; hostile strings render as text.

#### C.3 Open questions for Jules / Jane (design stays valid for any answer)

1. **Theme signal to subapps:** the welcome carries `theme: 'light' | 'dark'` only. Does the shell expose whether dark means Veridian or Obsidian? If not, `recipes`/`eatwell` ship Veridian dark by default (shell default, V-1) or Obsidian-compatible values; both pass the C.0 table. (Jane to decide; not a token change.)
2. **Widget dark theme for Obsidian owners:** the widget uses Veridian for night mode without adding a snapshot field (A.1). If Nick wants the widget to follow the owner's chosen dark theme, that needs an ADR-021 amendment (a fifth stored key) and a `T-96` re-review.
3. **4×2 size:** ADR-021 #5 specifies "one 4×1 (resizable) widget." This brief treats the 4×2 as the same widget resized (no new data), so it fits ADR-021 as written; Arthur to confirm wording.
4. **Settings placement** of the chip toggle (Display vs Notifications): recommended Notifications; either is acceptable.
5. **Pantry-staples list** (B5.2): a small built-in list lives in `@superapp/nutrition` or the subapp (Jules decides); R3 replaces it with a pantry profile.
