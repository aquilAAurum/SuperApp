[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (S1, S2, S3, S4 build), Jane (Input Model Contract and token audit), Russ (traversal, axe and contrast tests)

## Design Brief: Contacts v2 Redesign, Sprint P2-5 (Doc ID D03)

> Prepared by Claude acting as Anansi (Core v4.1 persona, D03 producer), from [SA-2026-007 §14](../../../features/SA-2026-007_Contacts_CRM.md) (Approved 2026-12-07/08), the [Sprint P2-5 Plan](../Sprint_P2-5_Plan.md), [D09](D09_Test_Plan.md) (`P25-C1..C8`) and `THREAT_MODEL.md` `T-92..T-95`. Nick has not reviewed it; Jane has not yet audited the Input Model Contract (`2_DESIGN` exit).
> Repo references (versioned, base `d90c5ed`): `subapps/contacts/index.html` (local token block, see C.0), `subapps/contacts/src/{main,model}.ts`, `subapps/contacts/src/viewer/graph-viewer.{js,css}`, [`docs/subapp-design-guide.md`](../../../subapp-design-guide.md). Prior brief with the global rules this one inherits: [P2-4 D03](../p2-4/D03_Design_Brief.md).

### Overview and goals

Brand promise: **One door, no surprises.** Contacts becomes a calm, fast, document-first tool: a glance at the list says who needs a nudge, the card reads like a note, the graph shows how you know people, and the org's news is in front of you right before you reach out.

| # | Surface | Slice | Where |
| :-- | :-- | :-- | :-- |
| 1 | Health flag, Circle, Seniority and recency on rows | S1 | People list, Contact card header |
| 2 | Duplicates / Cleanup filter bar and Merge preview sheet | S1 | People tab, card overflow |
| 3 | Inline document-first card, `[[Wikilink]]` autocomplete, CRM details disclosure | S2 | Contact card, Org card |
| 4 | Discovery Graph v2, hub toggle, node drawer | S3 | Graph tab |
| 5 | Enrichment banner, Company News, "News since last touch" | S4 | Org card, Contact card |

Success measures: a row's health, circle and recency read in one scan without colour (P25-C2); zero horizontal scroll at 360 px and 130% font in every view (P25-C5); a merge is previewed before it happens and is undoable; an inline edit saves with ≤ 1 tap and shows Undo; an org headline opens in 1 tap; axe-core clean in Light and Dark (P25-C2, C8).

### C.0 Global rules (apply to every section)

* **Tokens only, no new tokens, no token-version bump.** Contacts declares its own local variables in the `:root` block of `subapps/contacts/index.html` (values mirror shell token set v1.0.0). Use only: `--bg --surface --text --muted --border --accent --accent-text --danger --warning --success --focus --tap (48px) --r (10px)`. No hex literals in new CSS. Dark values come from the existing `prefers-color-scheme` and `[data-theme='dark']` blocks; nothing new is added there.
* **Zero `innerHTML`** (lint error, AGENTS.md #8): build with `el()`/`textContent`/`createElementNS`. Note bodies, org news and enrichment values are rendered as text only; Markdown is displayed as styled plain text (no HTML, no autolinking inside notes).
* **Colour is never the only cue.** Every status = glyph (shape) + word + token colour. Glyphs are inline SVG, `aria-hidden="true"`, 16 px, `stroke: currentColor`, `fill: none` unless stated; the word carries the accessible name.
* **Contrast (computed against the existing token values, WCAG 2.1 AA).** Text pairs must be ≥ 4.5:1; glyphs and focus rings ≥ 3:1.

| Token (as text/glyph) | Light on `--bg` / `--surface` | Dark on `--bg` / `--surface` |
| :-- | :-- | :-- |
| `--text` | 17.79 / 16.31 | 15.31 / 13.59 |
| `--muted` | 6.15 / 5.64 | 7.95 / 7.06 |
| `--accent` | 6.62 / 6.07 | 8.16 / 7.24 |
| `--danger` | 6.54 / 5.99 | 10.95 / 9.72 |
| `--warning` | 6.33 / 5.80 | 12.57 / 11.16 |
| `--success` | 5.38 / 4.93 | 10.86 / 9.64 |
| `--accent-text` on `--accent` (filled chips) | 6.62 | 8.31 |

  All pass. **`--border` is only 1.42:1 (Light) / 1.60:1 (Dark) on `--bg`**, so a border is decoration, never the sole boundary of a control: interactive controls must also have a visible text label or glyph, and the focus ring is `3px solid var(--focus)`, `outline-offset: 2px` (existing rule). Never put coloured text on a coloured tint: badges are `--surface` fill with `--text` label; only the leading glyph takes the status token.
* **Targets:** every tappable control `min-height: var(--tap)` (48 px) and ≥ 48 px wide (or 48 px hit area via padding) with ≥ 8 px gap to its neighbour. Badges inside a row are **not** separate tap stops (see A.1); the row is the one target.
* **Reflow:** `min-width: 0; overflow-wrap: anywhere` on every text child, `flex-wrap: wrap` on every cluster, no fixed widths in px for text. Verify at 360 px with root font 130%. The letter strip (`.c-letters`) is the only existing horizontal scroller and is unchanged.
* **Reduced motion:** all transitions ≤ 150 ms opacity/transform only and removed under `@media (prefers-reduced-motion: reduce)`. No auto-animating graph layout for reduced-motion users (S3).
* **States for every new surface:** loading (`aria-busy="true"` + `Loading…` text, no spinner-only), empty (one calm sentence + one action), error (non-blocking toast `role="status"`, never a modal, never `alert`), offline/degraded (cached content stays, a `.c-notice` line says `Offline: showing saved data`).

---

### Section A. S1: People list, Model C Relationship Health, `Acolyte` Circle, Merge and Cleanup

#### A.0 Requirements

* **S1.** I see, on every person row, how healthy the relationship is, which circle they are in (especially `Inner` and `Acolyte`), whether they are senior (`C-Suite`, `VP`, `Director`) and how long since I last touched them, without colour and without opening the card. (`P25-C1`, `P25-C2`)
* I can find and merge duplicate people or organizations in minutes, see exactly what will be combined first, and undo it. (`P25-C4`, `T-95`)

#### A.1 People row anatomy

Existing row (`.c-row`, grid `1fr auto`) is kept as **one button** (one tab stop, one 56 px+ target). Content is restructured to three lines; no badge is independently focusable.

```text
┌──────────────────────────────────────────────────────────┐
│ Dana Whitfield                              ◔ Cooling    │  line 1: name | health flag
│ CFO · Northwind Capital                                   │  line 2: role · org (muted)
│ [★ Acolyte] [▲ C-Suite]                    12d ago        │  line 3: badges | recency
└──────────────────────────────────────────────────────────┘
```

* Line 1: `.c-row-title` (name, `--weight 600`) and **Health flag** (`.c-health`, right, `white-space: nowrap`; wraps under the name only at ≥ 130% font via `flex-wrap`).
* Line 2: `.c-row-sub` (`--muted`, `.9rem`): `Role · Org`; omit missing parts; empty line is removed (not blank).
* Line 3: `.c-badges` (flex, wrap, gap 6 px) then **recency** `.c-when` (`--muted`, `.85rem`, `margin-left: auto`, `font-variant-numeric: tabular-nums`). Line is omitted only if there are no badges *and* recency would be shown alone, in which case recency joins line 2's right edge. Compact mode (`.c-compact`): lines 2-3 collapse to a single line `Role · Org` plus health flag and recency; badges drop to glyph + short word only.

**Health flag** (one per person; word + glyph, glyph = shape that changes with state):

| State (`healthModel`) | Glyph (16 px) | Word | Glyph/word token | Meaning, ratio per §14.1 |
| :-- | :-- | :-- | :-- | :-- |
| `strong` | filled circle `●` | `Strong` | `--success` glyph, `--text` word | ratio ≤ 0.80 |
| `cooling` | half circle `◐` | `Cooling` | `--warning` glyph, `--text` word | 0.81–1.15 (`acolyte` 0.81–1.50) |
| `at-risk` | triangle with `!` `▲!` | `At Risk` | `--danger` glyph, `--text` word | > 1.15 (`acolyte` > 1.50) |
| `unscheduled` | dashed circle `◌` | `Unscheduled` | `--muted` glyph and word | no touch history or `no_reach_out` |

Word text is `--text` (not the status token) except `unscheduled` (`--muted`, 5.64:1 min) so no text depends on a status colour. Words are the visible labels; they are not abbreviated. `Dormant` circle people show **no health flag** (exempt from decay pressure) and show only the `Dormant` circle badge.

**Circle badge** (`.c-badge`, pill, `--surface` fill, `1px --border`, `--text` label, glyph left). Show a badge for `inner` and `acolyte` always; for `active`, `warm`, `network`, `dormant` show it only on the Contact card and when the People list is grouped/filtered by circle (keeps rows calm):

| Circle | Glyph | Label | Style |
| :-- | :-- | :-- | :-- |
| `inner` | filled ring `◉` | `Inner` | Glyph `--accent`; badge border `2px --accent` (emphasis, text unchanged) |
| `acolyte` | four-point star `✦` | `Acolyte` | Glyph `--accent`; **dashed** `1px --accent` border to differ from Inner by shape and text, not just hue |
| `active` | arrow `→` in circle | `Active` | Glyph `--muted` |
| `warm` | open circle `○` | `Warm` | Glyph `--muted` |
| `network` | three dots `⋯` | `Network` | Glyph `--muted` |
| `dormant` | moon `☾` | `Dormant` | Glyph and label `--muted` |

**Acolyte vs Inner (must be distinguishable and explained):** both are *trusted* (spotlighted in the graph, S3). They differ in rhythm: **Inner** = high trust, check-in every 14-30 days; **Acolyte** = same trust, **6-month rhythm** (180 d), gentle decay. This is shown three ways: (1) different glyph + dashed vs solid emphasis border; (2) on the Contact card the circle field's helper text reads `Inner: close, every 2-4 weeks` / `Acolyte: trusted, about every 6 months`; (3) an `Acolyte` at ratio 0.81-1.50 shows `Cooling` (never `At Risk` early), with the card line `Check-in due, no rush` (`--muted`). Accessible name for the badge: `Circle: Acolyte, trusted contact, six month rhythm` / `Circle: Inner, close contact`.

**Executive seniority badge** (from `seniorityOf`; only these three; others render nothing): glyph `▲` (solid up-chevron, `--text`) + label `C-Suite` | `VP` | `Director`. Same pill style, **no border emphasis** (so it never reads as a circle). Order in the cluster: Circle badge first, then seniority.

**Time since last contact** (`.c-when`, text only; `last_touch` relative to today in the shell's TZ):

| Elapsed | Text |
| :-- | :-- |
| today | `Today` |
| 1-59 days | `12d ago` |
| 60 d - 11 months | `4mo ago` (whole months, floor) |
| ≥ 12 months | `1y ago`, `2y ago` (whole years) |
| no `last_touch` | `Never` |

A glyph is not needed (text is the cue). Future dates clamp to `Today`.

**Row accessible name** (set on the row button, badge glyphs `aria-hidden`): `"Dana Whitfield, CFO at Northwind Capital. Health: Cooling. Circle: Acolyte. C-Suite. Last contact 12 days ago."` Omit absent parts; `Never` reads `Never contacted`. The visual order matches reading order (name → health → circle → seniority → recency).

**Contact card header** shows the same flag and badges at `--font-size 1rem` with the full phrase for health (e.g. `Cooling · check in soon`, `At Risk · overdue by 40 days`) and the cadence in use (`Every 180 days, from Acolyte`; `Every 30 days, set by you`).

**List reflow at 360 px / 130%:** line 3 wraps (badges first line, recency drops to its own right-aligned line); no row is wider than the viewport; row grows, min-height 56 px. Never truncate with ellipsis; wrap.

#### A.2 Duplicates / Cleanup filter bar

Placement: directly under `.c-seg` and above `.c-letters`, a collapsed **Cleanup** disclosure (`<details class="c-more">`, summary `Cleanup` with a count badge, e.g. `Cleanup · 7`; 48 px summary). Collapsed by default; remembers open state for the session only.

Inside: a single-select chip group (`role="radiogroup"` with `aria-label="Cleanup filter"`; each chip `<button role="radio" aria-checked>` 48 px tall, wraps to a second row at 360 px). Order and meaning:

| Chip | Shows | Count source |
| :-- | :-- | :-- |
| `Duplicates` | People clusters from `similarPeople` and org name-key matches, listed as **pairs** | pair count |
| `Missing details` | Stubs/ghosts or people with no email/phone or no org | person count |
| `Orphaned orgs` | Orgs with no people and no edges | org count |
| `Clear` (text link, 48 px) | Exits the filter | - |

Selected chip: `aria-checked="true"`, filled `--accent` + `--accent-text` **and** a leading check glyph (not colour alone). Result lists reuse `.c-list`/`.c-row`:

* **Duplicates** rows are pair rows: `Dana Whitfield  ⇄  Dana M. Whitfield` line 1, reason line 2 (`Same email` / `Similar name, same org`), and one **`Review merge`** button (48 px) at the end of the row. Tapping the row also opens the preview. Dismiss: overflow `Not a duplicate` (remembered, `aria-label="Not a duplicate: Dana Whitfield and Dana M. Whitfield"`).
* **Missing details** rows are normal person rows plus a `.c-sub` reason `No email, no org`; tapping opens the inline card (Section B).
* **Orphaned orgs** rows show org name, `0 people`, and buttons `Open` and `Merge into…` (opens the same org merge flow with survivor picker) and `Remove` (soft-delete + Undo toast).
* **Empty state** (per chip): `No duplicates found. Your list looks clean.` / `Nothing missing.` / `No orphaned organizations.`; one `Clear` action. **Loading:** `Looking for duplicates…` (`aria-busy`). **Error:** toast `Couldn't check for duplicates. Try again.`

Summary announcement on filter change: `role="status"` region (`.c-sr`), `"7 possible duplicates"`.

#### A.3 Merge Contacts / Organizations preview sheet (lossless)

One sheet for both kinds. Opened from a duplicate pair row, a card overflow menu `Merge with…` (opens a person/org picker with search; 48 px rows), or Orphaned orgs `Merge into…`. It is a **bottom sheet** (`role="dialog" aria-modal="true" aria-labelledby`), `max-height: 90vh` with internal scroll, **not** a modal chain: one sheet, one confirm.

```text
┌─ Merge people ───────────────────────────────── [Close] ┐
│ Keep:    (•) Dana Whitfield            ( ) Dana M. Whitfield │  ← "Keep this one" radiogroup (survivor A)
│ Absorb:  Dana M. Whitfield (will be removed after merge)     │
│                                                              │
│ What will be combined                                        │
│ Field          Keep (A)            From B → result           │
│ Name           Dana Whitfield      Dana M. Whitfield → kept A│
│ Email (2)      dana@nw.com         dana@work.com → added     │
│ Org            Northwind Capital   Northwind → same          │
│ Last contact   12d ago             40d ago → kept newer (A)  │
│ Circle         Acolyte             Warm → kept A             │
│ Notes          1 note              1 note → appended, dated  │
│ Moves: 14 interactions, 6 links, 2 dates, 1 membership       │
│ ⚠ 1 duplicate link removed (would link to itself)           │
│ ▸ Changes to "Dana Whitfield" notes (preview)  [expand]      │
│                                                              │
│ [ Merge ]  [ Cancel ]                                        │
└──────────────────────────────────────────────────────────────┘
```

* **Layout:** at ≥ 480 px, three columns (`Field | Keep | From the other`); at < 480 px (incl. 360 px/130%) each field becomes a stacked block: field label (`--muted`, `.85rem`), then `Keeps:` and `Adds:` lines. Never a horizontal table scroll. Use `<dl class="c-dl">` semantics, not a `<table>`, in the stacked layout.
* **Survivor picker:** a two-option `radiogroup` `Keep this record` (names + one-line distinguishing facts: org, last contact). Switching re-renders the preview and announces `"Keeping Dana M. Whitfield"` via the status region. Default survivor: the record with the later `last_touch`, then more fields filled.
* **Rows are read-only** except per-field `Use B's value` buttons (48 px, `aria-label="Use Dana M. Whitfield's name instead"`) for scalar conflicts; list-type fields (emails, phones, aliases, tags) always merge by union and dedupe by `channel + value_norm` (stated in the row: `deduped`). The preview states **what is kept, what is added, what is dropped as identical**; nothing is silently lost (`T-95`).
* **Moves summary** line is plain counts of re-pointed records (interactions, edges, contact points, key dates, memberships, mentions, enrichment, org/alma-mater references). Self-loop edges removed are called out with the `⚠` + words `1 link to itself removed`.
* **Notes:** non-empty B body is appended to A's under a dated divider `--- Merged from Dana M. Whitfield, 2026-12-09 ---`; an expander shows the exact resulting text (plain text, preformatted-wrap `white-space: pre-wrap`, ≤ 12 lines then `Show all`).
* **Org merge** adds a line `People moving: 5` and the list of people's names (collapsed, first 5).
* **Confirm:** `Merge` is a filled `.c-primary` 48 px button with the verb and record (`Merge Dana M. Whitfield into Dana Whitfield` as `aria-label`). `Cancel` and `Close` equal 48 px. No second "are you sure" dialog.
* **After merge:** sheet closes, focus returns to the surviving row; toast `Merged. Undo` (`role="status"`, 8 s, Undo is a 48 px button). Undo restores B (`deleted = false`) and reverses the re-points from the merge log; after the toast, restore is available for 14 days (ADR-005) from `Settings → Recently removed` (existing). A failed merge is atomic: toast `Merge didn't finish. Nothing changed.`, sheet stays open.
* **Sheet states:** loading (`Building preview…`, `aria-busy`), error (`Couldn't build a preview. Nothing changed.` + `Close`).
* **Focus:** opening moves focus to the sheet heading (`tabindex="-1"`); Tab is trapped inside; `Esc`/Close/Cancel closes and returns focus to the invoker. Background `inert`.

---

### Section B. S2: Obsidian-style lightweight editing

#### B.0 Requirements

* **S2.** Opening a person or org shows one calm, editable document, not a form. I can type in the note, link `[[Someone]]` without leaving the keyboard, and everything saves with an Undo. Advanced CRM data is out of the way. (`P25-C5`, `T-94`)

#### B.1 Document-first card layout (Contact and Org)

Single column, top to bottom (existing `h2:focus` pattern: heading takes focus on open):

1. **Back** (`.c-back`, 48 px) and an overflow `⋯` button (48×48, `aria-haspopup="menu"`) with `Merge with…`, `Log a touch`, `Archive`.
2. **Title** `h2` = the name, `contenteditable`-free: rendered as a text input styled as a heading (`font: inherit` 1.4rem, no border until hover/focus, `aria-label="Name"`).
3. **Top metadata strip** (`.c-strip`, one compact wrapping row of inline controls, gap 8 px; visible label via `aria-label`, plus placeholder text when empty):
   * Person: `Role` text input · `@ [[Organization]]` (autocomplete input) · `Circle` select · `Seniority` select · `Cadence` select/stepper.
   * Org: `Kind` select · `Website` input · `Cadence`-free (orgs have none).
   Each control `min-height: var(--tap)`; the strip wraps to 2-3 lines at 360 px; **each control fills `flex: 1 1 8rem; min-width: 0`**. Controls show their value as plain text until focused (borderless `--surface` pill), so the strip reads like Obsidian properties, not a form. Labels are not floating text; each control has a visible `.c-sr`-hidden label plus a 1-word visible prefix chip (`Role`, `Org`, `Circle`, `Level`, `Every`) in `--muted` `.8rem` so the meaning survives when empty.
4. **Health line** (person): the Section A flag + badges + recency, read-only.
5. **Note body** (Markdown): one `<textarea class="c-note">` (never a rich-text/contenteditable widget; zero `innerHTML`). `min-height: 12rem`, `field-sizing: content` where supported else grows on `input` (JS sets `style.height`), `font: inherit`, `line-height: 1.6`, `resize: none`, no border except the focus ring, `--bg` fill. Placeholder: `Write a note. Type [[ to link a person, org, project or event.` A **Preview** is **not** a separate mode: wikilinks are recognized in the textarea and shown in the adjacent **Links** line (item 6) as chips.
6. **Links line** (`.c-chips`): chips for each `[[Wikilink]]` in the note and each existing edge: `[[Northwind Capital]]` (resolved, `link` glyph + name, tappable → opens that card) vs `[[New Name]]` (unresolved, dashed border + `new` word: `Will create "New Name"`). `aria-label` on chips: `Open Northwind Capital` / `New person, will be created on save`.
7. **Sections** as before, kept lightweight and collapsed to one line each when empty: `Timeline`, `How we're connected`, `Org news / News since last touch` (Section D). Each is a `<details>`; `Timeline` open by default.
8. **CRM details** disclosure (`<details class="c-more">`, summary `CRM details`, 48 px, **closed by default; open state not persisted**): identities (emails, phones, handles, each copyable with `.c-select`), raw frontmatter/YAML (read-only `<pre class="c-yaml">` in `white-space: pre-wrap; overflow-wrap: anywhere`, never scrolls horizontally), import provenance (`Imported from LinkedIn CSV, 2026-11-28` text), Merge/Archive history. Text only.

```text
 ← Back                                                    ⋯
 Dana Whitfield                                    (title input)
 Role: [CFO]  Org: [Northwind Capital]  Circle: [Acolyte ▾]
 Level: [C-Suite ▾]  Every: [180 days ▾]
 ◐ Cooling · check in soon   ✦ Acolyte   ▲ C-Suite   12d ago
 ┌─────────────────────────────────────────────────────┐
 │ Met at the 2019 offsite. Intro'd me to [[Priya N…   │
 │            ┌────────────────────────────┐           │
 │            │ Priya Natarajan · person   │ ← popover │
 │            │ Priya Corp · org           │           │
 │            │ + Create "Priya N"         │           │
 └────────────└────────────────────────────┘───────────┘
 Links: [[Northwind Capital]] [[Priya Natarajan]]
 ▸ Timeline     ▸ News since last touch (3)
 ▸ CRM details
```

#### B.2 `[[Wikilink]]` inline autocomplete popover

* **Trigger:** typing `[[` in the note body (or the Org input in the strip, which is an implicit wikilink). Query = text between `[[` and caret (≤ 60 chars; closes on `]]`, newline or `Esc`).
* **Popover** (`role="listbox"`, `id="wl-list"`, anchored below the caret line, `max-width: min(22rem, calc(100vw - 32px))`, `max-height: 40vh`, scrolls vertically; never causes horizontal scroll; repositions above the caret when the on-screen keyboard leaves < 40vh). `--surface` fill, `1px --border`, `box-shadow: 0 4px 16px rgba(0,0,0,.18)`.
* **Options:** `role="option"`, 48 px tall, `[Name]` + kind chip (`person`, `org`, `project`, `event`, `school`) in `--muted`. Max 6 matches (prefix and substring, case-insensitive, via the existing search index, < 100 ms). Last option always **`+ Create "<typed>"`** (kind chosen by a second step only if ambiguous: default `person`; tapping the kind chip on the Links line afterwards changes it). No options and empty query: show `Type a name`.
* **Textarea ARIA:** `role="combobox"`, `aria-expanded`, `aria-controls="wl-list"`, `aria-autocomplete="list"`, `aria-activedescendant` set to the highlighted option id. Status region announces `"6 suggestions"` / `"No matches, press Enter to create Priya N"`.
* **Keyboard:** `↓/↑` move (wraps), `Enter` or `Tab` accepts (inserts `Name]]` and moves caret after), `Esc` closes without inserting (text kept), typing continues filtering. `Enter` with the popover closed inserts a newline as usual. **Touch:** tap an option; the popover does not steal textarea focus (`mousedown` default prevented, `pointerdown` on options) so the soft keyboard stays up.
* **Insert rule:** inserts only text `[[Name]]` (no ids in the note). Names with `]` or `|` are rejected from insertion (`Name can't contain ] or |`) in the status region. Inserted and typed wikilinks are plain text; the parser extracts targets (unit-tested) and the **save** step diffs edges (`contacts_edges`): added links create edges (and stub entities for `+ Create`), removed links delete only edges that were created from wikilinks (never edges created elsewhere).

#### B.3 Save, Undo, and no modal bloat

* **Autosave:** note and strip changes save 800 ms after the last input and on blur / tab hide / back; status text `Saved` / `Saving…` (`role="status"`, `.c-sub`, `--muted`, right-aligned under the strip, never a toast for routine saves). A visible 48 px `Save` button remains (for users who prefer it), disabled with the label `Saved` when clean.
* **Undo toast:** after each autosave that changed a **structured field, a created link or a stub**, show toast `Saved. Undo` (8 s, 48 px Undo button, `role="status"`); Undo restores the previous value of that save batch (field values, note text, and removes created stub/edges). Plain keystroke edits rely on the textarea's native `Ctrl/Cmd+Z`; no toast for those. At most one toast visible; a new one replaces the old.
* **Failure:** non-blocking `.c-error` under the field (`Couldn't save. Your text is kept.`) plus `Retry` link; text is never discarded. Offline: `Saved on this phone. Will sync when online.`
* **No modals:** editing, linking, adding a link and CRM details never open a dialog. The only sheets in the app are Merge (A.3) and the graph drawer (C.3).
* **Reflow / keyboard:** at 360 px / 130% the strip wraps, the textarea is full width; with the soft keyboard open the caret line is scrolled into view (`scrollIntoView({block:'center'})` on input).
* **Safety (`T-94`):** note content with `<script>`, HTML, bidi or control characters is displayed as inert text; control/bidi characters are stripped on save; wikilink names are shown via `textContent` only.

---

### Section C. S3: Discovery Graph v2

#### C.0 Requirements

* **S3.** The graph shows how I know people: places and groups read as one kind of thing, people as another; noisy catch-all hubs stay out of the way; my most trusted contacts stand out; tapping anything lets me explore from it or add a link right there. (`P25-C6`)

#### C.1 Node visual hierarchy

Tokens come from the viewer CSS custom properties, mapped to the same Contacts tokens (`--bg --surface --text --muted --border --accent --warning --focus`); the viewer remains a `.c-` host with its own `graph-viewer.css`, no new tokens.

| Node kind | Shape | Size | Fill / stroke | Label |
| :-- | :-- | :-- | :-- | :-- |
| Hub (org, role, project, event, school) | **Rounded square** (distinct silhouette) + kind glyph inside | 22 px (+ log-scale by degree, max 34) | `--surface` fill, `2px --muted` stroke | Always shown, `--text`, `--font 12px` bold, wraps ≤ 18 chars |
| Person | **Circle** | 14 px (max 18 by degree) | `--bg` fill, `1.5px --muted` stroke | Shown when zoomed in, or selected/neighbour, or trusted |
| Trusted bridge, `Inner` | Circle + **solid double ring** | 16 px | `--accent` fill `--bg` stroke; ring `2px --accent` | Always shown, bold |
| Trusted bridge, `Acolyte` | Circle + **dashed ring** + four-point star mark | 16 px | `--accent` fill; ring `2px dashed --accent` | Always shown, bold |
| Selected node | Same shape, `4px --focus` outer outline | +4 px | - | Always shown |
| Dimmed (outside focus) | Same | - | `opacity: .25` (stroke/labels still ≥ 3:1 not required for dimmed non-focus nodes; they are not the information target) | Hidden |

Edges: `1px --border` default; explicit relationship edges `1.5px --muted`; edges incident to a trusted or selected node `2px --accent`. Edge colour is never the only differentiator: hub-to-person edges are solid, person-to-person are dashed (`4 3`). Kind glyphs are 12 px SVG symbols (building = org, briefcase = role, folder = project, calendar = event, cap = school) in `--text`, `aria-hidden`.

**Legend** (collapsed `Legend` disclosure in the toolbar, 48 px): shows each of the 8 shapes with its word (`Organization`, `Role`, `Project`, `Event`, `School`, `Person`, `Inner`, `Acolyte`). Present for sighted users and read by SR as a list.

#### C.2 Toolbar and hub toggle

Toolbar (existing, above the canvas; wraps at 360 px; each control 48 px):

* **Toggle** (`<button role="switch" aria-checked="true">`, **default on**), visible label exactly **`Hide catch-all hubs (LinkedIn, Baypath)`**; the label wraps to 2 lines on narrow screens (`min-width: 0`). On-state shows a check glyph and the word `On`; off `Off` (word + glyph + `--accent` fill when on, not colour alone). Hiding removes the hub nodes (titles matching LinkedIn / Baypath variants per §14.2) and their edges *from the graph only*; the people stay, and explicit edges remain in the data and on cards. A hidden-count appears after the switch: `3 hubs hidden`. State persists in `localStorage`-equivalent subapp settings (`contacts.graph.hideCatchAll`), default `true`.
* **Trusted only** switch (`Show only trusted bridges`, default off): dims all non-`Inner`/`Acolyte` nodes (focus semantics below).
* **Focus** group (`1 hop` / `2 hops`, radio chips, see C.3) and **Reset** (clears selection and zoom).
* **Text alternative** (required, since the canvas is not SR-friendly): a `Show as list` button toggles a list view (`.c-list`) of the same nodes/edges as `Name, kind, N connections` rows; selecting a row selects the node and opens the same drawer. In list mode the canvas is hidden.
* Empty state: `No connections to show yet. Link people to organizations or projects to see them here.`; error: toast `Couldn't draw the graph. Try the list.` with auto-switch to list; loading: `Drawing graph…` (`aria-busy`).
* Reduced motion: layout is computed then **drawn static** (no continuous force animation); pan/zoom are instant.

#### C.3 Node-tap bottom drawer

Tap (or `Enter` on a focused node) selects the node, sets it as the focus centre, and opens a **non-modal bottom drawer** (`role="region" aria-label="Selected: Dana Whitfield"`, `position: sticky/fixed` bottom, `max-height: 45vh`, `--surface` fill, `1px --border` top, 16 px padding, **does not trap focus and does not block the canvas**).

```text
 ┌ Dana Whitfield  · person · ✦ Acolyte               [✕] ┐
 │ 12 connections · ◐ Cooling                              │
 │ Focus:  (•) 1 hop   ( ) 2 hops                          │
 │ [ + Link person / org / project here ]                  │
 │ [ Open card ]                                           │
 └─────────────────────────────────────────────────────────┘
```

* **Header:** name, kind chip, circle badge for people (same glyphs as A.1), connection count; `[✕]` close (48×48, `aria-label="Close"`). `Esc` closes and returns focus to the node.
* **Focus toggle** (`radiogroup`, `1 hop` default, `2 hops`): dims everything outside the chosen distance (`opacity: .25`), fits the viewport to the focused subgraph (instant under reduced motion), and announces `"Showing 12 people and places within 1 hop of Dana Whitfield"`.
* **`+ Link person / org / project here`** (`.c-primary`, 48 px, visible text verbatim): expands **inline within the drawer** (no new dialog) into a 2-step compact flow: (1) a kind select `Person | Org | Project` + search/autocomplete input (`role="combobox"`, same pattern as B.2; includes `+ Create "<typed>"`), (2) a relationship select (`Works at`, `Knows`, `Introduced by`, `Member of`, `Other`; options depend on the node kind pair, per `planLinkedAdd`) and `Add link` (48 px). On success the graph updates in place, the new edge is highlighted for 2 s (static outline under reduced motion), toast `Linked Dana Whitfield → Northwind Capital. Undo`. Cancel collapses it. Errors inline (`.c-error`): `Pick someone to link.` / `Those two are already linked.`.
* **`Open card`** (`.c-link`-style button, 48 px): navigates to that node's Contact/Org card (same navigation as Section B) and preserves the graph state so Back returns to the same selection.
* Hub nodes show the same drawer but with kind chip only, member count, and `+ Link` pre-filled as `Person` (adds a person to that hub).
* Drawer must not cause horizontal scroll at 360 px / 130% (stack all controls vertically; buttons full width).

#### C.4 Canvas interaction contract

* **Touch:** tap selects; drag pans; pinch zooms; **double-tap** zooms in 1 level. The canvas gets `touch-action: none`; no gesture is the only way (the list view and the drawer cover everything). Hit area for any node is ≥ 48 px (draw-radius < 24 px is padded with an invisible hit circle).
* **Keyboard:** the canvas is `tabindex="0"`, `role="application"` with `aria-roledescription="network graph"` and `aria-label="Contacts graph. Arrow keys move between connected nodes. Enter selects. L shows as list."`. Arrow keys move the roving focus to the nearest node in that direction among **visible neighbours of the current node** (focus ring `4px --focus` on the node); `Enter`/`Space` selects/opens the drawer; `+`/`-` zoom; `1` / `2` set the 1-hop/2-hop focus; `Esc` clears; `L` toggles list. Focus moves to the drawer's first control on `Tab` after selection.
* The focused/selected node name is announced via a visually-hidden `aria-live="polite"` region: `"Dana Whitfield, person, Acolyte, 12 connections"`.

---

### Section D. S4: Organization enrichment and dual news surfacing

#### D.0 Requirements

* **S4.** An org card shows what the Mini PC learned about it, lets me accept or reject each fact in one tap, and lists company news. A person's card shows what happened at their company since I last talked to them. (`P25-C7`, `P25-C8`, `T-92..T-94`)

Data contract (display rules only): `contacts_enrichment` rows with `status: 'proposed'` (`field`, `proposed_value`, `source`, `source_url`); `contacts_org_news` (server-derived, read-only, ≤ 50/org, 90-day retention: `title`, `url`, `published_at`, `source_label`, `via`); org fields `description`, `rss_url`, `news_enabled`, `enriched_at`. The client never sends person data in any request. All server-originated text is **untrusted plain text**; render with `textContent`, never autolinked, truncated by `line-clamp`, never as HTML.

#### D.1 Org card additions (order: after the strip/note in B.1)

**1. Enrichment review banner** (shown only when ≥ 1 `proposed` row exists; `.c-notice` with `border-left: 4px solid var(--accent)`, plus a leading `sparkle` glyph and the word `New facts`):

```text
 ✦ New facts found for Northwind Capital (3)       [Review]
```

`Review` (48 px) toggles an inline list (not a dialog) of one row per proposal:

```text
 Description
 "Regional asset manager focused on…"        ← proposed value (plain text, ≤ 4 lines, "Show more")
 from Wikipedia · en.wikipedia.org            ← source label + host
 [ Accept ]   [ Reject ]                      ← 48 px each, side by side, wrap on narrow screens
```

* Rows for `description`, `website`, `rss_url`, `industry`/`kind`, `hq` etc. show `Current: <value or "Empty">` on the line above `Proposed:` so replacements are visible (never auto-overwrites owner-curated fields; the row says `Replaces your value` in `--warning`-glyph + words when the field is non-empty).
* **Accept** writes the value and removes the row; **Reject** dismisses it (and suppresses re-proposal of the same value). Both give toast `Accepted description. Undo` / `Rejected. Undo` (8 s). Accessible names include the field: `Accept description`, `Reject description`. A `Accept all` text button (48 px) appears when ≥ 3 rows and **only** for rows that replace empty fields.
* States: loading `Checking sources…`; none: banner not rendered; failure: `.c-notice` with `--warning` border: `Couldn't reach public sources. Try again later.` and a `Retry` link.

**2. `Enrich org` button** (secondary 48 px button in the card's action row, glyph `sparkle`, visible text `Enrich org`; disabled with helper `Add a website or name to enrich` when no `website`/name). Tap → button label `Enriching…` (`aria-busy="true"`, disabled), status region says `Looking up public sources`; on completion either the banner above appears (`3 new facts found`) or `Nothing new found.` (`.c-sub`). Last enriched shown as `Last enriched 3 days ago` (`.c-sub`). Rate-limit/error message from server rendered as text: `Try again in a few minutes.`

**3. News toggle:** a switch `Show company news` (`role="switch"`, 48 px row, label visible, default off until the first Enrich or when `news_enabled`), `aria-checked` with the word `On`/`Off`. Turning on sets `news_enabled` and, if `rss_url` is set or discoverable, shows `Fetching headlines…`; the RSS URL is shown as editable text (`RSS feed`, input) plus host display only (`feeds.example.com`). Turning off hides the section; it does not delete past headlines.

**4. Company News list** (`<section aria-labelledby="org-news-h">`, `h3` `Company news`; each item a `<li>` in `.c-list`, **one tap target per headline**):

```text
 ┌──────────────────────────────────────────────────────┐
 │ Northwind names new CFO                              │ ← title, 2 lines max then wraps (line-clamp: 3)
 │ reuters.com · 3d ago · via Google News               │ ← host · age · via label (muted)
 └──────────────────────────────────────────────────────┘
```

* Row = `<button class="c-row">` min 56 px; **title** `--text` 600; meta line `--muted` `.85rem`: **`<host>`** (the hostname parsed from the URL, `www.` stripped, ≤ 30 chars, `overflow-wrap: anywhere`; never the full URL), relative age (`3d ago`, same format as A.1), and the literal label **`via Google News`** when the item came from the Google News feed (omit for direct company RSS; for direct feeds show `company feed`). A trailing `open-external` glyph (`aria-hidden`) indicates it leaves the app.
* Tap → `launcher.open(url)` (shell-mediated external open; the sub-app never navigates itself). Only `https:` URLs are rendered as tappable; any other scheme renders as a non-interactive line with the title only. Accessible name: `"Northwind names new CFO. reuters.com, 3 days ago, via Google News. Opens in your browser."`
* Shows the 10 newest; `Show more` (48 px) reveals the rest of the capped 50. Newest first.
* Empty: `No headlines yet. We'll look again soon.`; loading: `Loading headlines…`; error: `Couldn't load headlines.` + `Retry`; news off: section hidden; stale (> 7 d since refresh): a `.c-sub` line `Last updated 9 days ago`.
* All text is plain; titles are pre-sanitized server-side (HTML/bidi/control stripped, `T-93`) but still rendered as `textContent`.

#### D.2 Contact card: "News since last touch"

Placement: inside the card as a `<details>` section directly **after the note body and Links line** and before `Timeline`, summary `News since last touch` with a count badge (`· 3`); **open by default when count > 0** and the org has `news_enabled`, closed otherwise. Visible only for people with a `current_org` that has news enabled.

* **Selection rule (display contract):** all headlines for the person's *current org* with `published_at > last_touch` (strictly after, date granularity in the shell TZ); if `last_touch` is unset: the latest 5. Newest first. Subline under the summary: `Since your last touch, 12d ago` / `Latest headlines (no touch logged yet)`.
* **Row:** identical to the Company News row in D.1 plus the org name on the meta line only when the person has more than one org context (`Northwind Capital · reuters.com · 3d ago`). Same `launcher.open`, host display and `via Google News` rules.
* **Caught-up empty state** (org news on, none newer than `last_touch`): `✓ You're all caught up. Nothing new at Northwind Capital since 12d ago.` (check glyph + words, `--muted`, one line, no illustration, no action needed). If news exists but none are new and `last_touch` is set, also offer `Show latest headlines` (text button, 48 px) that expands the latest 5 in place.
* **No news source:** org has news off: one line `Turn on company news for Northwind Capital to see headlines here.` with a `Turn on` button (48 px) that sets `news_enabled` on the org (with Undo toast). No org: section hidden.
* **Loading / error:** `Loading headlines…` / `Couldn't load headlines.` + `Retry`; offline: cached headlines shown with `Offline: showing saved headlines`.
* **After logging a touch** from the card, the section re-evaluates and announces `"Caught up on Northwind Capital news"` in the status region.
* Header count is announced: the details summary `aria-label="News since last touch, 3 new headlines"`.

---

### Section E. Input Model & Accessibility Contract

Primary input model per `project-profile.md`: **touch** (Android phone, WebView) with **keyboard + TalkBack/screen reader** parity. Focus order is DOM order; no positive `tabindex`; focus is always visible (`3px solid var(--focus)`, offset 2 px; verified ≥ 3:1 on `--bg` and `--surface` in Light/Dark). `h2` takes programmatic focus (`tabindex="-1"`) on every view change (existing pattern).

#### E.1 Focus order per surface (every interactive element, top to bottom)

| Surface | Focus order |
| :-- | :-- |
| People list | segmented control `.c-seg` (4 buttons, arrow keys optional, Tab each) → search input → `Cleanup` disclosure summary → (if open) 3 filter radios (`roving tabindex`; arrows move, Tab leaves) + `Clear` → letter strip (each letter, Tab) → rows (one stop each, in list order) → bulk bar (if shown) |
| Cleanup lists | pair/org rows: row button → `Review merge` → overflow `Not a duplicate`; then next row |
| Merge sheet | heading (programmatic) → survivor radiogroup (arrows) → each `Use B's value` button in field order → notes expander → `Merge` → `Cancel` → `Close`. Focus trapped; `Esc` closes; focus returns to invoking row |
| Card | Back → overflow `⋯` → name input → strip controls in order (Role → Org → Circle → Level → Every) → note textarea → Links chips (each) → `Save` → `News since last touch` summary + rows + its buttons → `Timeline` summary + rows → `CRM details` summary + (if open) copy buttons |
| `[[` popover | focus stays in textarea; options by `aria-activedescendant` (not in Tab order); `Esc` closes |
| Org card extras | (after strip) `Enrich org` → banner `Review` → each proposal `Accept` → `Reject` → `Accept all` → `Show company news` switch → RSS input → headline rows → `Show more` |
| Graph | toolbar: `Hide catch-all hubs` switch → `Show only trusted bridges` switch → `1 hop`/`2 hops` radios → `Reset` → `Show as list` → `Legend` → canvas (single stop, arrow-key roving inside) → drawer (when open): `✕` → focus radios → `+ Link…` (and its inline controls in order) → `Open card` |

#### E.2 Touch contract

* All controls ≥ 48 × 48 px with ≥ 8 px spacing; row-level swipe is **not** used for any action (no hidden gestures); every action is a visible button.
* Long-press is never required. Graph gestures (pan/pinch/double-tap) all have non-gesture equivalents (`+`/`-` buttons in the toolbar for zoom, list view, drawer).
* Popover/drawer/sheet do not cover the control the user is typing in (viewport-aware repositioning, see B.2); the on-screen keyboard never hides the primary button (sheet footer is sticky inside the sheet).
* Toasts: ≥ 8 s, never auto-dismiss while hovered/focused, always carry a 48 px Undo for destructive or state-changing actions.

#### E.3 Keyboard contract

| Control | Keys |
| :-- | :-- |
| Buttons, chips, links | `Enter` / `Space` activate |
| Switches (`Hide catch-all hubs`, `Show only trusted bridges`, `Show company news`) | `Space` toggles; `Enter` also toggles |
| Radiogroups (cleanup filters, survivor, focus 1/2 hop) | `←/→/↑/↓` move and select; `Tab` leaves the group |
| `[[` popover | `↓/↑` move, `Enter`/`Tab` accept, `Esc` close |
| Merge sheet, graph drawer | `Esc` closes; sheet traps `Tab`, drawer does not |
| Graph canvas | Arrows roving, `Enter` select, `+/-` zoom, `1/2` hop, `L` list, `Esc` clear |
| Note textarea | native `Ctrl/Cmd+Z` / `Shift+Z` undo-redo; `Ctrl/Cmd+Enter` saves now |
| Overflow menu | `Enter` opens, `↓/↑` move, `Esc` closes and returns focus |

#### E.4 Screen-reader contract

* Every control has an accessible name that includes the **object** (`Accept description`, `Review merge: Dana Whitfield and Dana M. Whitfield`, `Open Northwind Capital`). Glyphs are `aria-hidden`; their meaning is always in adjacent visible text.
* Lists use `<ul>/<li>`; groups use `<h3>`; sheets/drawers use `role="dialog"` (Merge only) or `role="region"` (drawer) with a name; toasts and status changes use one shared `role="status"` live region (`aria-live="polite"`, `aria-atomic="true"`); errors are never announced assertively except form validation (`role="alert"` is **not** used; use `aria-describedby` on the invalid field plus `.c-error`).
* Announcements (exact strings): filter change `"7 possible duplicates"`; survivor change `"Keeping Dana M. Whitfield"`; merge done `"Merged. Undo available"`; wikilink suggestions `"6 suggestions"`; graph focus `"Showing 12 people and places within 1 hop of Dana Whitfield"`; enrich done `"3 new facts found"` / `"Nothing new found"`; news caught up `"Caught up on Northwind Capital news"`.
* `<details>` summaries expose their counts in the name (`News since last touch, 3 new headlines`, `Cleanup, 7 items`).
* Language: `lang="en"` on `<html>` (existing). Do not truncate with CSS `text-overflow`; wrap instead.

#### E.5 WCAG 2.1 AA checklist (Russ: axe + traversal)

* Contrast: every text/glyph pair uses a token pair from the table in C.0 (all pass in Light and Dark); verified by axe in both themes with `reducedMotion: 'reduce'`.
* Non-text contrast: glyph, focus ring and filled-chip states ≥ 3:1 (`--accent`, `--focus`, `--danger`, `--warning`, `--success` all ≥ 4.9:1 on `--surface`); `--border` is decorative only (see C.0).
* Use of colour (1.4.1): every status has a glyph and a word (A.1, C.1, C.2 switch On/Off words, D.1 `Replaces your value`).
* Reflow (1.4.10) and text spacing (1.4.12): no horizontal scroll at 360 px wide with root font 130%; `.c-yaml`, notes, merge preview and drawer wrap.
* Target size (2.5.5 as project standard): 48 px; pointer cancellation: actions fire on `click` (up event), not on `pointerdown`.
* Name/Role/Value (4.1.2): switch/radio/combobox/dialog roles as specified above; status messages (4.1.3) through the shared live region.
* Content on hover/focus (1.4.13): the popover is dismissible with `Esc` and does not obscure the focus indicator.

### Gate checklist for this brief (`2_DESIGN` exit)

* [x] Input Model Contract: focus order for every interactive element (E.1).
* [x] Token references: existing Contacts local tokens only, no new tokens, no version bump (C.0).
* [x] States: loading / empty / error (non-blocking toast) / offline for each surface (C.0, A.2, A.3, B.3, C.2, D.1, D.2).
* [x] Platform: touch-first Android WebView, no APK change (zero-APK sprint), `launcher.open` for all external links.
* [x] Traceability: `P25-C1..C8` ↔ A (C1, C2, C4), B (C5), C (C6), D (C7 UI side, C8).

### Open questions for Nick

1. **Time since last contact beyond a year:** brief uses `1y ago`; the PRD only lists `12d ago`, `4mo ago`, `Never`. Confirm.
2. **Accept all** is offered only for proposals that fill empty fields (A safer default than the PRD's 1-tap per fact). Confirm.
3. **`Dormant`** people show no health flag, only the `Dormant` badge (PRD §14.1 says "excluded from decay pressure"). Confirm.
