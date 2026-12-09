[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (S1-S3 build), Jane (Input Model Contract and token audit), Russ (traversal, axe and contrast tests)

## Design Brief: Supra Home Director "Flexible Tasks & Residential CMMS", Sprint P3-1 (Doc ID D03)

> Prepared by Claude acting as Anansi (Core v4.1 persona, D03 producer), from [SA-2026-018](../../../features/SA-2026-018_Home_Director.md) v1.0 (`HD-Q1..HD-Q6`, `HD-1..HD-9`, Approved 2026-12-08), the [Sprint P3-1 Plan](../Sprint_P3-1_Plan.md), [D09](D09_Test_Plan.md) (`HD-1..HD-10`), [D04](D04_Threat_Model_Delta.md) (`T-109..T-112`), [D18](D18_Privacy_Compliance.md) and the [Subapp design guide](../../../subapp-design-guide.md), at repository `e1b5633`. Nick has not reviewed it; Jane has not audited it.
> Repo references (versioned): shell tokens `apps/shell/src/styles/tokens.css` (token set **v2.3.0**; Light and Obsidian Dark), subapp colour pattern `subapps/eatwell/index.html` (copied custom properties, Light and Dark), structure precedent [`p2-7/D03_Design_Brief.md`](../p2-7/D03_Design_Brief.md). No unversioned external document is referenced.

### Overview and goals

Brand promise (unchanged): **One door, no surprises.** Home Director must feel like a calm household helper, not a nagging to-do list: you open it, see what fits today, move or finish things in one tap, and leave. Unfinished soft work rolls forward quietly; only real cutoffs ever look urgent.

| # | Surface | Slice | Tests |
| :-- | :-- | :-- | :-- |
| A1 | Today: capacity bar, Carry-over tray, task rows, Day-Flip, completion + `+ Flag issue`, pre-use heads-up | S1/S3 | `HD-1`, `HD-2`, `HD-3`, `HD-6` |
| A2 | Upcoming (soft windows by day / week / month) | S1/S3 | `HD-1`, `HD-2` |
| B1 | Home Assets: registry, health badges, consumables, manuals, contractor, Service Log | S2 | `HD-4` |
| B2 | New England Starter PM Kit (opt-in) | S2 | `HD-5` |
| B3 | Flag Issue sheet (`PM -> Issue`), `Specific` vs `Repetitive`, safety reminder | S2 | `HD-6` |
| B4 | 2-Step Outsource flow and Phone-Ready Brief | S3 | `HD-8` |
| C1 | Chores tab preview (P3-2) | P3-2 S2 | `HD-7` |
| C2 | Input Model and Accessibility Contract | all | `HD-10` |

Success measures: Today answers "what fits today and is anything blocked by an open issue" with no scrolling on a 360 x 640 px viewport at 100% font; completing a task is **one tap**, and `+ Flag issue` is one more tap from the same toast; no red appears on any soft task; every badge reads without colour; axe-core clean in Light and Dark; no horizontal scroll at 360 px and 130% font.

### Section 0. Global rules

#### 0.1 Token-only

Subapps cannot import `tokens.css` (design guide §5), so Home Director copies a **named subset** into `index.html` as CSS custom properties on `:root` with a `[data-theme='dark']` override, exactly as EatWell and Stride do. No raw colour, spacing or radius literal appears outside that block. **Zero new tokens; no token-set bump is proposed.** Role mapping (every value must equal the shell token value already audited):

| Home role (`--hd-*`) | Shell token (`tokens.css`) | Light value | Obsidian Dark value | Used for |
| :-- | :-- | :-- | :-- | :-- |
| `--hd-bg` | `--color-bg` | `#f5f7fa` | `#0b0e14` | page |
| `--hd-surface` | `--color-surface` | `#ffffff` | `#131822` | cards, rows |
| `--hd-surface-2` | `--color-surface-raised` | `#eef1f6` | `#1c2333` | nested rows, brief panel |
| `--hd-text` | `--color-text` | `#0f172a` | `#f1f5f9` | all text |
| `--hd-muted` | `--color-text-muted` | `#475569` | `#94a3b8` | secondary text (never below 4.5:1) |
| `--hd-border` | `--color-border` | `#d9dfe8` | `#262f42` | card hairlines (decorative only) |
| `--hd-border-control` | `--color-border-control` (falls back to `--color-border` where unset; see Open point 1) | see Open point 1 | see Open point 1 | inputs, unselected chips (>= 3:1) |
| `--hd-accent` | `--color-accent` | `#1d4ed8` | `#3b82f6` | links, selected state |
| `--hd-accent-fill` / `--hd-accent-text` | `--color-accent-fill` / `--color-accent-text` | `#2563eb` / `#ffffff` | `#2563eb` / `#ffffff` | primary buttons |
| `--hd-accent-soft` | `--color-accent-soft` | `rgb(37 99 235 / 0.1)` | `rgb(59 130 246 / 0.12)` | selected-chip tint |
| `--hd-focus` | `--color-focus` | `#1d4ed8` | `#60a5fa` | `:focus-visible` outline, 3 px |
| `--hd-ok` | `--color-success` | `#047857` | `#10b981` | `Running` badge, completion check (icon only; text stays `--hd-text`) |
| `--hd-attention` | `--color-warning` | `#b45309` | `#f59e0b` | **informational** only: `Issue open`, heads-up badge, safety reminder border, `Check before next use` |
| `--hd-danger` | `--color-danger` | `#b91c1c` | `#f87171` | **only** the cases in §0.3 |
| `--hd-kind-task`, `--hd-domain-contacts` | `--color-kind-task`, `--color-domain-contacts` | `#b45309`, `#92400e` | `#e8a33d`/`#f59e0b` set, per shell | task stripe, contractor accent (stripe/icon only, never text) |
| `--hd-radius`, `--hd-tap` | `--radius-lg`, `--tap-target` | `16px`, `48px` | same | cards, targets |
| `--hd-motion` | `--motion-duration` (<= 0.2 s; `0s` under `prefers-reduced-motion: reduce`) | `0.2s` | same | all transitions |

Jules adds a unit test that parses the Home `:root` block and asserts every text-on-surface pair in §C.4 in both themes (same method as the shell `VR-3` token-file test). Russ owns the axe run. This brief states required ratios, not measured ones. Exact dark `--color-kind-*` / `--color-domain-contacts` values are copied by Jules from `tokens.css` at the referenced SHA; the table lists the audited shell names, not new values.

#### 0.2 One subapp, four tabs (`HD-Q1`)

Home Director (subapp id `tasks`) has exactly four tabs in a bottom bar (64 px, real `<button>`s inside `<nav>`): `Today` (`/today`), `Upcoming` (`/upcoming`), `Chores` (`/chores`), `Home Assets` (`/assets`). Active tab: `aria-current="page"` plus underline bar and bold weight. `sa.app.setTitle('Home Director')` (<= 80 chars); `sa.app.ready()` after the Today skeleton renders. In P3-1 the `Chores` tab shows the preview in §C.1 (empty-state with the calm layout); the full view ships in P3-2. Android Back is shell-handled; sheets close on Back before screens.

#### 0.3 Voice and the no-red rule

- Calm, factual, second person, no exclamation marks. Allowed: *"Moved to Saturday."* *"3 things carried over. Pick a day when you're ready."*
- **Forbidden strings anywhere in the bundle:** `OVERDUE`, `LATE`, `MISSED`, `BEHIND`, `FAILED`, `You skipped`, red counters, red banners, streak-loss language. An unfinished **soft** task is never red and never counted as overdue; it rolls into the Carry-over tray (§A.2).
- **Red / strong warning emphasis (`--hd-danger`) is permitted in exactly three places and nowhere else:**
  1. A real missed **Hard Deadline** (`hard_due_on` passed, task open): chip `Past due date` with a warning glyph, plus the date, e.g. *"Warranty claim by Dec 1"*. Text stays `--hd-text`; the chip border and icon carry the red.
  2. Asset status `Out of service` (icon + word on the badge).
  3. The safety-reminder icon ring (§B.4.4).
- **`--hd-attention` (amber) is informational only:** `Issue open`, `Check before next use`, `Repetitive`, the heads-up badge, the capacity note when the day is full. Amber never means "you are behind".
- **Propose, don't impose:** weather insights (P3-2, `HD-Q3`) are 1-tap proposal cards (`Add` / `Flip to Fri` / `Already winterized`) and never silently change the list. Deep links only navigate or prefill (`T-66`, §C.9).
- **Not professional advice (D18 §2):** starter PMs and reminders are general household reminders. The exact reminder in §B.4.4 is mandatory copy.

#### 0.4 Safe rendering and platform constraints (WebView `srcdoc`)

- **Zero `innerHTML`**, `outerHTML`, `insertAdjacentHTML`, `alert`, `confirm`, `prompt` (lint errors, `AGENTS.md` rule 8). All text (task titles, asset names, make/model/serial, issue notes, contractor names) via `textContent` / DOM nodes after C0/C1 and bidi control stripping (`T-110`). Confirmations are toasts with `Undo`, or inline two-step buttons (the button becomes `Tap again to delete` for 4 s, announced via the live region).
- **Zero `<datalist>`.** It is unreliable in the Android WebView `srcdoc` sandbox. Contractor and asset pickers are in-page **combobox-style `<input role="combobox">` + `<ul role="listbox">`** with `aria-expanded`, `aria-activedescendant`, an **opaque** `--hd-surface-2` popup (no transparency over content) and full-width 48 px option rows; or a plain `radiogroup` list when fewer than 8 options. Native `<select>` is allowed for short fixed lists (category, owner).
- **Editing mode keeps keyboard room.** When any text input in a sheet gains focus, the app hides the bottom bar and any sticky footer chrome that is not the sheet's own `Save` button, the sheet body becomes the scroll container (`overflow-y: auto`, `scroll-padding-bottom` of one sheet-footer height), the focused field is scrolled into view with `scrollIntoView({block:'center'})`, and the sticky `Save` sits above the soft keyboard (`visualViewport` resize listener; fallback `100dvh`). Toasts move to the top edge while a keyboard is open. The bottom bar returns on blur/close.
- One self-contained `index.html` (inline JS/CSS, data-URI SVG, `system-ui` fonts); no network, storage or non-SDK imports (sandbox CSP `connect-src 'none'`).
- Optional scopes (`files.upload`, `launcher.open`, `core_agenda` read/write, `core_people` read) degrade by **hiding** the dependent control with a one-line explanation, never an error wall.

#### 0.5 States every screen must specify (summary; details per section)

| State | Treatment |
| :-- | :-- |
| **Loading** | Skeleton rows of final height (no layout jump); `aria-busy="true"` on the region; static (no shimmer) under reduced motion. Local store answers first, so loading is normally < 200 ms |
| **Empty** | One sentence + one 48 px action. Today: *"Nothing planned. Enjoy the quiet, or add something."* `[+ Add task]`. Upcoming: *"Nothing coming up."* Home Assets: *"No equipment yet. Add your furnace, water heater or any appliance."* `[Add equipment]` `[Browse Starter Kit]` |
| **Error** | Non-blocking toast in an `aria-live="polite"` region (SA-U2), attributed text, `[Retry]` where retryable; fields keep their values. Validation errors are inline `role="alert"` (the only red text-adjacent mark besides §0.3) |
| **Offline / degraded** | Writes succeed locally; the saved row shows `Pending` (icon + word). No `core_agenda` -> capacity bar shows *"Calendar unavailable. Planning without free-time."* and task creation is never blocked. No `core_people` -> contractor field falls back to typed name with `Save to Contacts` hidden. No `files.upload` -> `Add photo` hidden |
| **Sync failure** | `sa.data.onSyncFailed` toast: *"A change needs attention. Open the Sync centre."* Never red |

---

## Section A. Today and Upcoming: Soft-Deadline Planning and Morning Triage (`HD-1..HD-3`)

### A.1 Today screen (`/today`), top to bottom

Visual order = DOM order = tab order (rule C.1). Width 100% of viewport, max 560 px centred, 16 px gutters, 12 px gaps.

```text
┌───────────────────────────────────────────┐
│ Today · Tue Dec 9            [+ Add task] │  1 Header
├───────────────────────────────────────────┤
│ ◔ 2h 15m free today · 3 tasks (~45m)      │  2 Capacity bar
├───────────────────────────────────────────┤
│ ▸ Carry over from yesterday (2)       [v] │  3 Tray (collapsed by default if > 3)
│   Take out recycling   [Today][Weekend][This Week]
├───────────────────────────────────────────┤
│ ▌ Replace furnace filter   ~10m  This Week│  4 Task rows
│   ⚠ Open issue: rattling on startup       │
│   [ ○ Done ] [Tomorrow][This Weekend]...  │
├───────────────────────────────────────────┤
│ Scheduled · Thu 2:00 PM  Plumber visit    │  5 Timeline items (core_agenda)
└───────────────────────────────────────────┘
      [Today][Upcoming][Chores][Home Assets]
```

**1. Header.** `h1` reading `Today` with the date. `+ Add task` is a 48 px secondary button opening the Add sheet (title, soft window radiogroup, optional Hard Deadline, owner, optional estimate, optional linked Asset).

**2. Calendar-aware capacity bar (`HD-3`).** A single non-interactive status row (`role="status"`, text first):

- Copy pattern: *"2h 15m free today · 3 tasks (~45m)"*. Source: free time computed from Today's `core_agenda` events; task estimate = sum of `estimate_min` of today's soft-window tasks (missing estimates count as unknown and are omitted from the `~` figure; if none have estimates: *"2h 15m free today · 3 tasks"*).
- Visual: a short linear gauge (decorative, `aria-hidden`) with the text always present. The gauge shows tasks as a share of free time; it never exceeds the track width.
- When tasks exceed free time the row stays **neutral/amber-icon** with calm copy: *"45m free today · 5 tasks (~1h 30m). Consider moving a few."* Never red, never blocks creation, never auto-moves anything (`HD-3`).
- **Degraded** (no calendar scope or read error): *"Calendar unavailable. Planning without free-time."* **Loading:** skeleton row. **Empty day:** *"Open day · 8h free · 0 tasks"* style, no warning.

**3. "Carry over from yesterday (N)" tray (Morning Triage, `HD-1`).** Appears only when N >= 1. A compact disclosure (`<button aria-expanded>`, heading level 2 text `Carry over from yesterday (N)`), 48 px header; expanded by default when N <= 3, collapsed (header only) when larger.

- Each row: title, original window in muted text (*"was: Today"*), and three 48 px chips (a `role="group"` labelled `Move <title>`): `Today`, `Weekend`, `This Week`. One tap moves the single task and shows a toast *"Moved to this weekend."* with `Undo` (10 s).
- Tray-level shortcut when N >= 2: `Move all to Today` / `Move all to This Week` (secondary text buttons, 48 px) with the same `Undo`.
- **Zero red.** No red dot on the tab, no overdue counter, no "N overdue" language. The count in the tray title is plain `--hd-text`. A carried-over item that is a **hard-deadline** task does not live here: it stays in the main list with its own `Past due date` chip (§0.3).
- Empty: tray not rendered. Dismissal: none needed; the tray empties as items are moved or completed.

**4. Task rows (soft windows, hard deadlines, recurrence).** One row per today-planned (or `Today` window) task, ordered: tasks with a hard deadline today first, then time-linked, then soft-window tasks by owner then title. Each row is a card (`min-height: 48px`) containing, in order:

1. **Completion control:** a 48 x 48 px `Done` toggle (`<button role="checkbox" aria-checked>`; check glyph + visually hidden word `Done`). **One tap completes** (`HD-6`, §A.4).
2. **Title** (`h3`), linked-Asset chip if any (`Furnace`), kind marker for `pm` (`Maintenance` glyph + word), `chore`, `issue`.
3. **Soft window chip** (icon + word): `Today`, `Tomorrow`, `This Week`, `This Weekend`, `This Month`, or the soft day (`Sat Dec 13`). Neutral outline. This is *planning*, not a deadline.
4. **Optional Hard Deadline badge:** `Due Dec 12` with a lock glyph and the word `Hard deadline` in the accessible name. Neutral while in the future. Only after the date has passed with the task still open does it become `Past due date` with the `--hd-danger` border/icon (§0.3.1).
5. **Recurrence note** (muted, one line, only for recurring): *"Repeats every 90 days after you finish it"* (`every!`, floating `after_completion`) or *"Repeats the 1st of each month"* (`fixed`). Completing late never creates stacked duplicates; the next date is computed from the actual completion date (`HD-2`). Owner is shown as a text chip (`Nick`, `Partner`, `Either`).
6. **Pre-use heads-up badge (§A.5)** when applicable.
7. **Day-Flip row (§A.3).**

Row states: `Open` (default), `Done` (strikethrough **and** check glyph and word `Done`, row collapses to one line after 4 s unless reduced motion, in which case it simply stays one line), `Scheduled` (outsourced; §B.5), `Pending` (offline write). Completing a recurring task shows the next date in the toast: *"Done. Next: Mar 9."*

**5. Timeline items (`HD-Q4`).** Time-blocked tasks and scheduled contractor visits project onto Today's chronological list from `core_agenda`: a row with time, title and a `Scheduled` chip. They are read-only here (edited in Supra Calendar); a `View in Calendar` link navigates only. Soft tasks stay in the compact task block above. Order on screen: capacity bar -> tray -> **Timeline** -> **Tasks**; the wireframe shows items 4 and 5 as one block for brevity, but DOM order matches visual order as built.

### A.2 Upcoming (`/upcoming`)

A scrolling list grouped under `h2` headings: `Tomorrow`, `This Weekend`, `Next Week`, `This Month`, `Later`. Each group lists tasks with the same row anatomy as §A.1.4 but with the Day-Flip row replaced by a single `Move` button opening the same Day-Flip list (so rows stay compact). Hard-deadline tasks also show a `Due <date>` badge. A `Hard deadlines` filter chip (`aria-pressed`) narrows the list to real cutoffs. Empty group headings are omitted; fully empty state per §0.5. **No** counters; group headings show only their name.

### A.3 1-tap Day-Flip

A `role="group"` labelled `Move <task title>`, wrapping, each control a real `<button>` >= 48 x 48 px, 8 px gap. Buttons: `Tomorrow`, `This Weekend`, `Next Week`, `Pick Day`. (P3-2 adds the weather-suggested `Flip to Dry Day` / `Flip to Fri` as a proposal card only; not in P3-1.)

| Button | Behaviour |
| :-- | :-- |
| `Tomorrow` | Sets the soft window to tomorrow |
| `This Weekend` | Sets the window to the coming Sat/Sun (soft) |
| `Next Week` | Sets `Next Week` (soft) |
| `Pick Day` | Opens a 48 px `radiogroup` list of the next 14 days (weekday + date, with that day's free time from `core_agenda` as muted text, e.g. *"Sat · 5h free"*), **not** a calendar widget and **not** a native date popup, so it works in the WebView `srcdoc` |

Every flip is immediate, shows a toast (*"Moved to Saturday."*) with `Undo` (10 s), and never changes a Hard Deadline (a flip beyond the deadline shows an inline calm note *"Past its due date of Dec 12. Keep the deadline or change it in Edit."* and still lets the owner proceed). **No confirm dialogs.** To keep Today uncluttered the row shows only `Tomorrow` and `This Weekend` inline at narrow widths, with `More` (48 px) revealing `Next Week` and `Pick Day`.

### A.4 One-tap completion and inline `+ Flag issue` (`HD-6`)

- Tapping `Done` completes the task immediately (no sheet, no questions). A **completion toast** appears in the polite live region (stays 8 s, longer with assistive tech active):

```text
  ✓ Done · Furnace filter. Next: Mar 9.   [Undo] [+ Flag issue]
```

- `+ Flag issue` is a 48 px text button on the toast, available for any task, and **always** for `pm` tasks and any task with a linked Asset. It opens the **Flag Issue sheet** (§B.4) with the Asset pre-linked and the sheet title `Flag an issue with <Asset name>`. For tasks with no Asset, the sheet asks `Which equipment?` first (combobox, §0.4) with `No equipment` as an option.
- A standalone `+ Flag Issue` (note the capital `I` in the PRD for this variant; render as `+ Flag issue`) also exists on Home Assets cards (§B.1) and in the Today `+ Add task` menu.
- If the owner does nothing, the completion stands and nothing is nagged. Undo reverses completion and any scheduled recurrence advance.
- Focus: the toast does not steal focus; its buttons are reachable by `Tab` from the live region's position in the DOM (immediately after the list) and `Esc` dismisses it.

### A.5 Pre-use heads-up badge (`check_before_next_use`)

When an **open** issue with impact `check_before_next_use` exists on a task's linked Asset, that task (and the next recurrence of its parent PM) shows a pinned badge directly under the title:

> `⚠ Open issue: <note>`   (warning glyph + the words `Open issue:` + the owner's plain note, wrapping, `textContent`)

- Amber (`--hd-attention`) border and icon; text `--hd-text` on `--hd-surface-2`. Never red (the asset is usable with care; red is reserved for `Out of service`).
- The badge is a button (48 px) that opens the Asset detail's open issue; its accessible name is *"Open issue on Furnace: <note>. View."* It is also shown on the Home Assets card.
- It clears automatically when the issue is resolved (§B.4.6, §B.5.3). It is informational: it never blocks completing the task.

---

## Section B. Home Assets, Starter PM Kit, Issue Tracking and Outsourcing (`HD-4..HD-6`, `HD-8`)

### B.1 Home Assets tab (`/assets`, `HD-4`)

**List.** A `<ul>` of equipment cards grouped under `h2` category headings in this order: `HVAC`, `Plumbing & Water`, `Appliances`, `Electrical & Power`, `Exterior & Roof`, `Lawn & Yard`, `Vehicles`, `Safety`. Empty categories are not rendered. A `Starter Kit` secondary button and `+ Add equipment` primary button sit under the `h1 Home Assets`. A category filter is a `role="radiogroup"` of chips (`All`, then the eight categories), 48 px, wrapping.

**Equipment card (collapsed).** Each card is a real `<button>` row (48 px minimum) containing: name (`Furnace`), location in muted text (`Basement`), and the **operational health badge**: icon + word, one of

| Status | Glyph + word | Colour (reinforcement) |
| :-- | :-- | :-- |
| `running` | check-circle + `Running` | `--hd-ok` icon, text `--hd-text` |
| `issue_open` | alert-triangle + `Issue open` | `--hd-attention` |
| `out_of_service` | octagon-x + `Out of service` | `--hd-danger` (permitted, §0.3.2) |

An `Issue open` card with a repetitive pattern also carries a `Repetitive · 3 in 12 months` chip (§B.4.3). Warranty ending within 60 days shows the neutral chip `Warranty ends Jan 31` (information, not a deadline).

**Equipment detail (opens as a full-screen sheet; Back closes).** Sections in DOM/tab order, each an `h2`:

1. **Identity:** `Make`, `Model #`, `Serial #` (monospace, `user-select: all`, plus `Copy` button 48 px that uses the clipboard via the SDK if granted and is otherwise hidden), `Location`, `Installed`.
2. **Warranty and lifespan:** `Warranty until <date>`, `Expected life <N> years`, `Age: <N> years`. Plain text lines; a muted note `Getting toward typical lifespan.` appears from ~80% of expected life (amber icon, never red).
3. **Consumables:** one row per part (`20x25x1 MERV-11 filter`) with `Search part` (a 48 px link-style button). It calls `launcher.open` with a fixed `https:` template built **only** from the sanitised part string via `encodeURIComponent`; it never includes serial number, address or owner (`T-111`). Its accessible description: *"Opens a web search for this part name only."* If `launcher.open` is unavailable the button is hidden and the part name remains selectable text. `+ Add part` row.
4. **Manual or nameplate photo (optional):** `Add manual or photo` (`files.upload`; PDF, JPEG, PNG, WebP; size cap enforced by the shell). Each attachment is a row with file name and `Open` / `Remove` (two-step). Hidden if the scope is absent. Hostile type/size shows toast *"That file can't be added. It may be the wrong type or too large."* and nothing is stored (`T-110`).
5. **Preferred contractor:** shows the linked Contact (name, `Call` / `Text` / `Email` 48 px buttons if the Contact has those channels) or `Choose from Contacts`. Picker = combobox over `core_people` / `contacts_organizations` (§0.4, **no `<datalist>`**), plus the typed-name fallback with a 1-tap `Save to Contacts` (`HD-Q5`).
6. **Open issues:** zero or more rows (note, pattern chip `Specific`/`Repetitive`, impact word, date) with `Resolve` and `Outsource` buttons (§B.4.6, §B.5). Above them a `+ Flag issue` 48 px button.
7. **Service Log:** lightweight dated list (newest first), each entry one line: `Mar 9, 2026 · DIY · Replaced filter` or `· Contractor · Annual tune-up`, with the pattern tag if set. `+ Log service` adds an entry via a small sheet: **Date** (default today), **Who** (`DIY` / `Contractor` radios), **Short note** (<= 200 chars). **There are no root-cause fields, no cost fields, no receipt or photo-of-receipt fields, and no categories beyond DIY/Contractor.** Entries are append-and-edit; `Remove` is two-step.
8. **PM schedule:** the PM rules attached to this Asset with the next due soft window, and `Edit`.
9. **Notes** (free text, <= 500 chars) and a two-step `Remove equipment` text button (retained 14 days in soft-delete per D18).

**Add/Edit equipment sheet.** Single column, every field a labelled `<input>`/`<select>`: Name*, Category* (select), Location, Make, Model #, Serial #, Installed, Warranty until, Expected life (years), Preferred contractor (combobox). `Save` is sticky; editing mode hides the bottom bar and keeps keyboard room (§0.4). Inline `role="alert"` for invalid dates/numbers; the field keeps its value.

**States.** *Loading:* skeleton cards. *Empty:* §0.5. *Error / offline / sync failure:* §0.5. A card never shows `NaN`, `undefined` or an empty badge: a missing status renders as `Running`.

### B.2 New England Starter PM Kit (opt-in, `HD-5`)

Entered from `Starter Kit` (Home Assets) or the empty state. A full-screen sheet titled `Starter maintenance kit · New England`. It is a **proposal list**: nothing is created until the owner taps `Add selected`.

- Lead copy (always visible, `role="note"`): *"General household reminders, tailored to a Milford, CT-area home. Not a substitute for a licensed technician."*
- Items grouped under three `h2` tiers, in this order, each item a 48 px `checkbox` row (name, cadence in plain words, a one-line why, plus a category glyph and word):

| Tier | Meaning | Example starter items (cadence) |
| :-- | :-- | :-- |
| `Protect the House` | Prevents expensive damage or safety risk | Smoke and CO detector check (spring/fall, with the clock change), Sump pump test (every 6 months), Gutter clean (spring and fall), Exterior spigots and irrigation winterization (fall), Water heater flush (every 12 months), Chimney sweep (every 12 months) |
| `Keep It Running` | Keeps systems efficient and reliable | HVAC filter (every 90 days), HVAC seasonal tune-ups (spring and fall), Dryer vent clean (every 6 months), Fridge filter and coils (every 6 months), Generator and snowblower service (fall) |
| `Nice to Have` | Comfort and curb appeal | Lawn care season start/end, other seasonal yard tasks |

- **Defaults:** `Protect the House` items are pre-checked; `Keep It Running` pre-checked only if a matching Asset exists; `Nice to Have` unchecked. Items needing an Asset ask `Link to equipment?` after add (optional). Each tier heading has `Select all` / `Clear` 48 px buttons. A live summary (`aria-live="polite"`): *"7 selected."*
- **Recurrence defaults:** floating `every!` after completion for routine items; fixed seasonal windows for tune-ups, winterization and detector checks. The owner can change this per item after adding.
- Primary `Add selected (N)` (disabled with reason text if N = 0); secondary `Not now`. After adding: toast *"Added 7 maintenance tasks. They'll appear in Upcoming."* Idempotent: items already added show `Added` with a check glyph and are disabled.
- Weather-driven suggestions (first freeze, pre-storm, dry-window flips) are **P3-2** and not designed here beyond the proposal pattern in §0.3.

### B.3 Where PM and issues appear on Today

PM instances are normal task rows with the `Maintenance` kind marker (§A.1.4). Issue follow-ups (`kind: 'issue'`) show the `Issue` marker and the Asset chip. `Out of service` issues are promoted to the `Protect the House` tier and shown at the **top** of Today's task block with the `Out of service` badge (§0.3.2) and the `Outsource` button.

### B.4 Flag Issue sheet (`PM -> Issue`, `HD-6`)

A bottom sheet (`role="dialog"`, `aria-modal="true"`, labelled by its heading) opened from the completion toast, Asset detail, or the Today menu.

**Order of controls (also the tab order):** Close -> Equipment (combobox; pre-linked and shown as a removable chip when opened from a task or Asset) -> **What happened?** short plain note (single `<textarea>`, `maxlength="200"`, label `What happened?`, helper *"A short note is plenty."*) -> **Is it one-off or recurring?** radiogroup -> **Can you still use it?** radiogroup -> safety reminder (when shown) -> `Save issue`.

**4.1 Pattern: `Specific` vs `Repetitive`.** A two-option `radiogroup` of 48 px cards, each icon + word + one-line definition: `Specific` (*"A one-off problem"*, default) and `Repetitive` (*"It keeps coming back"*). Colour never encodes the choice; the selected card shows a check glyph and filled state.

**4.2 Auto repeat-count pill.** When the chosen Asset already has issues logged in the last 12 months, a pill beneath the radiogroup reads *"Same equipment: 2 issues in the last 12 months"* (icon + words, amber icon, informational). When the count is >= 2 and the owner chose `Specific`, a calm suggestion appears: *"This looks repeated. Mark as Repetitive?"* with `[Mark Repetitive]` / `[Keep Specific]`; it never changes the selection on its own. The Asset card then shows `Repetitive · N in 12 months` (§B.1).

**4.3 Operational impact.** A three-option `radiogroup`, each a 48 px card, icon + word + consequence line:

| Option | Word | Consequence line | Outcome (`HD-6`) |
| :-- | :-- | :-- | :-- |
| `usable` | `Usable` | *"Keep using it. We'll add a follow-up this week."* | Follow-up task, window `This Week`; Asset badge `Issue open` |
| `check_before_next_use` | `Check before next use` | *"We'll remind you the next time this comes up."* | Follow-up task **and** heads-up badge (§A.5) pinned on the next recurrence of the parent task/PM; Asset badge `Issue open` |
| `out_of_service` | `Out of service` | *"Marks it out of service and moves it to Protect the House."* | Asset status `Out of service`, issue promoted to `Protect the House`, offers `Outsource -> Call <Preferred contractor>` |

**4.4 Mandatory safety reminder (D18 §2).** Shown, inside the sheet **and** again on the saved issue row and Asset detail, whenever any of these is true: the linked task/Asset is in the `Protect the House` tier, the Asset category or note indicates gas or electrical (categories `HVAC` with a gas fuel flag, `Electrical & Power`, or the note text matching a conservative keyword list such as `gas`, `electric`, `breaker`, `sparks`), or the impact is `Out of service`. A panel (`role="note"`, never auto-dismissed, no close button) with an info glyph and the **exact wording**:

> **Follow manufacturer safety instructions; contact a licensed technician for gas, electrical, or structural issues.**

The panel has an amber 2 px left bar and border, text in `--hd-text`; the glyph ring may use `--hd-danger` (the third permitted red mark, because it is a safety signal, not missed work). The panel is placed directly above `Save issue` so it is read before saving, and is announced via a polite live region when it appears. If the sheet is saved without the reminder condition, none is shown (no boilerplate on trivia).

**4.5 Save.** `Save issue` (sticky, 48 px). Result toast: *"Issue saved. Follow-up added for this week."* with `Undo`. For `Out of service`, the toast adds `Outsource` (opens §B.5) and the Asset badge updates at once. Offline: `Pending`.

**4.6 Resolving an issue.** `Resolve` (Asset detail or issue row) opens a tiny sheet: `How was it fixed?` `DIY` / `Contractor` radios and an optional short note (<= 200 chars). Saving appends a dated entry to `home_service_logs` (date, actor, summary, the issue's `Specific`/`Repetitive` tag), clears the heads-up badge, and returns the Asset to `Running` when no other open issues remain. No cost, receipt or root-cause fields.

**States.** *Loading:* skeleton of the sheet. *Empty (no assets yet):* the equipment combobox offers `No equipment` and `Add equipment` and the sheet still saves. *Error:* inline `role="alert"` for an empty note; toast for save failure with the draft kept. *Offline:* local save, `Pending`.

### B.5 2-Step Outsource flow (`HD-8`)

Triggered by `Outsource` on any task, PM, or issue (task row `More` menu, Asset detail, `Out of service` toast). The contractor defaults to the Asset's preferred contractor; otherwise the combobox (§0.4) chooses from Contacts or a typed name with `Save to Contacts`.

**Step 1: Call and schedule.** Spawns a work order task titled **`Call <Contractor> — Schedule <Task>`** (e.g. *"Call Milford HVAC — Schedule furnace tune-up"*) shown in Today's task block, `Outsource` marker. Opening it shows the **Phone-Ready Brief** panel:

```text
┌───────────────────────────────────────────┐
│ Call Milford HVAC — Schedule tune-up      │
│ [ Call ]  [ Text ]  [ Email ]    48 px    │  1-tap, from Contacts
│ ─ Brief (read this to them) ───────────── │
│ Equipment: Furnace · Basement             │
│ Make: Carrier   Model #: 59SC5A           │
│ Serial #: 1234ABC567                      │
│ Issue: rattling on startup (Repetitive)   │
│ Last service: Mar 9, 2026 (DIY)           │
│ [Copy brief]                              │
│ [ Mark Scheduled ]                        │
└───────────────────────────────────────────┘
```

- `Call`, `Text`, `Email` (each a 48 px button, only for channels the Contact has; hidden otherwise with *"Add a phone number in Contacts"*) launch via the existing navigation-only SDK paths; the app never places a call itself.
- The brief shows `Make`, `Model #`, `Serial #`, the open issue note (and its `Specific`/`Repetitive` tag), and `Last service` from `home_service_logs`. Missing fields show `Not recorded` (muted), never blank. `Copy brief` copies this text locally (hidden if clipboard is unavailable). The Brief is rendered only inside this panel and in the clipboard action; it is **never** placed in a URL or deep link (`T-111`).

**`Mark Scheduled`.** Tapping opens a minimal sheet: **Day** (`radiogroup` list of the next 14 days with free time, as `Pick Day`, §A.3), **Time** (`<input type="time">` with a text fallback `HH:MM`) and optional **Duration** (default 1 h). `Confirm` (48 px) then: completes Step 1, creates a `core_agenda` event linked to the contractor Contact (so `CA-14c` and `CA-12` can track it), and sets the work order to the chip **`Scheduled · Thu 2:00 PM`** (calendar glyph + words). Offline: `Pending`. If the calendar write scope is unavailable the sheet says *"Can't add it to your calendar. Saved here as Scheduled."* and records the day/time on the work order only. `Undo` for 10 s reverts to Step 1.

**Step 2: Post-visit close-out.** After the scheduled time passes, the work order row shows the calm prompt *"How did the visit go?"* with one 48 px primary `Mark done` and `Reschedule` (back to the Day/Time sheet). `Mark done` offers an optional short note (<= 200 chars), then: completes the work order, appends to `home_service_logs` (`actor: contractor`), closes linked open issues, resets the Asset's PM clock (the next recurrence is computed from the visit date), and toasts *"Logged. Next service: Sep 9."* with `Undo`. There is **no** invoice, cost or receipt entry. A visit that has passed but is not closed out stays amber-neutral (`Visit time passed`), never red.

**States.** *Loading:* skeleton brief. *Empty (no contractor chosen):* the brief still renders and `Choose contractor` is the primary action. *Error:* toast with `Retry` and the draft kept. *Offline:* `Pending`. *Degraded Contacts:* typed name only.

---

## Section C. Chores Preview (P3-2) and Input Model / Accessibility Contract (`HD-7`, `HD-10`)

### C.1 Chores tab preview (`/chores`, full view in P3-2 `HD-7`)

Kids' chores are managed on the **parent phone** in R1 (`HD-Q2`): the owner hands the phone over or checks things off together. No child account or sign-in exists (D18 §2).

```text
┌───────────────────────────────────────────┐
│ Chores        [Kid 1 ▾]   This week ✓ 4   │
│ ┌───────────────────────────────────────┐ │
│ │ [ ] Feed the dog                      │ │  48+ px row, 48 px check target
│ │ [✓] Make bed             Done         │ │
│ └───────────────────────────────────────┘ │
│  Weekly streak: 4 days this week ★        │
└───────────────────────────────────────────┘
```

- A kid selector (`Kid 1`, `Kid 2`, family display labels, `radiogroup` chips, 48 px) above one checklist. Each row has a **>= 48 x 48 px** check target; checked = check glyph + word `Done` (visually hidden on the check, visible in the row's status text) and a muted line-through.
- **Weekly streak** is positive-only: *"4 days this week"* with a star glyph. When no days are done it shows nothing (no zero, no broken-streak message). Missed days never render. There is **no** red, no shame copy, no overdue concept, and no ranking between kids.
- Optional parent-verification toggle (`Parent checks off`) is a labelled switch (`role="switch"`, 48 px); when on, a kid's completion shows `Waiting for a parent check` in neutral grey until the parent taps `Looks good`.
- In P3-1 this tab renders the empty state *"Chores are coming soon."* with the layout above as a static preview only if the feature flag is on; otherwise only the sentence. Tab order is defined in §C.1a below so it is stable when P3-2 ships.
- Data: owner-only, family labels stored in the owner's PocketBase only, zero telemetry (D18 §2.2, COPPA-safe by design).

**Chores states.** *Loading:* skeleton checklist. *Empty:* *"No chores yet. Add one to get started."* `[+ Add chore]`. *Error/offline/sync failure:* §0.5.

### C.1a Focus / navigation order (every interactive element)

Rule: **DOM order = visual order = tab order.** No positive `tabindex`. Sheets trap focus, move focus to the sheet heading on open, return focus to the invoking control on close, and close on `Esc` / Android Back. The bottom bar is last in the DOM so content is reached first; while editing a text field the bar is hidden (§0.4).

| Screen | Focus order (first to last) |
| :-- | :-- |
| **App chrome** | Back/Close (if shown) -> screen content -> bottom bar `Today`, `Upcoming`, `Chores`, `Home Assets` (left to right) |
| **Today** | `+ Add task` -> capacity bar (not focusable; read as status) -> Carry-over header toggle -> per tray row: `Today`, `Weekend`, `This Week` -> (tray-level `Move all ...`) -> timeline items' `View in Calendar` links -> per task row, in order: `Done` -> heads-up badge button (if present) -> `Tomorrow` -> `This Weekend` -> `More` (-> `Next Week`, `Pick Day`) -> row `Outsource`/`Flag issue` in the row menu -> completion toast (`Undo`, `+ Flag issue`) -> bottom bar |
| **Upcoming** | `Hard deadlines` filter -> group by group: row `Done` -> badge -> `Move` -> bottom bar |
| **Home Assets list** | `Starter Kit` -> `+ Add equipment` -> category chips (roving radiogroup) -> equipment cards (top to bottom, one tab stop each) -> bottom bar |
| **Equipment detail** | Back -> Identity (`Copy` serial) -> consumable `Search part` buttons -> `+ Add part` -> `Add manual or photo` / attachment `Open`/`Remove` -> contractor `Call`/`Text`/`Email` -> `Choose from Contacts` -> `+ Flag issue` -> each open issue (`Resolve`, `Outsource`) -> `+ Log service` -> Service Log rows -> PM rows `Edit` -> `Remove equipment` |
| **Starter Kit** | Close -> tier 1 `Select all`/`Clear` -> its checkboxes -> tier 2 ... -> tier 3 ... -> `Not now` -> `Add selected` |
| **Flag Issue sheet** | Close -> Equipment combobox -> note textarea -> pattern radios (`Specific`, `Repetitive`; arrow keys inside, `Tab` leaves) -> `[Mark Repetitive]` suggestion (if shown) -> impact radios (3) -> safety reminder (not focusable; announced) -> `Save issue` |
| **Outsource Step 1** | Back -> `Call` -> `Text` -> `Email` -> `Copy brief` -> `Mark Scheduled` -> (Day/Time sheet: Close -> day radios -> time -> duration -> `Confirm`) |
| **Chores (P3-2)** | Kid chips -> `Parent checks off` switch -> chore rows top to bottom -> `+ Add chore` -> bottom bar |

Arrow keys: `radiogroup` and `tablist` use roving `tabindex` with Left/Right (Up/Down) arrows; Home/End jump. Comboboxes: `Down` opens, arrows move `aria-activedescendant`, `Enter` selects, `Esc` closes the popup first and the sheet second.

**Focus visibility (always).** `:focus-visible { outline: 3px solid var(--hd-focus); outline-offset: 2px }` on every button, link, input, radio, checkbox, switch, chip and combobox option; never `outline: none`. D-pad focus uses the same outline; there is no hover-only affordance. The outline must be >= 3:1 against the adjacent surface in both themes (WCAG 1.4.11).

### C.2 Targets and spacing

All interactive controls (Day-Flip buttons, `Done` toggles, tray chips, radio cards, region/combobox rows, bottom-bar items, Starter Kit checkboxes, chore checks) are **>= 48 x 48 px** (`--hd-tap`) with >= 8 px between adjacent targets. Inline text links (e.g. `Search part`, `Why?`) are padded to a 48 px hit area. Dense rows wrap onto two lines rather than shrink below 48 px at 360 px.

### C.3 Reflow, zoom and layout

Works at **360 px** wide with **no horizontal scroll**, including at **130% font scale** (and 200% text resize per WCAG 1.4.4): long titles, issue notes and Phone-Ready Brief lines wrap, never truncate or ellipsise essential text. The Day-Flip group wraps two-up then one-up; tray chips wrap; the Brief stacks label above value. Units: `rem` for type, `min-height` not `height`. Single column capped at 560 px; `formFactors: ["phone"]` in R1. The bottom bar respects safe-area insets and the shell edge dead zone.

### C.4 Contrast and themes (WCAG 2.1 AA, Light and Dark)

Required minimums, **both** themes (Light and Obsidian Dark), verified by Jules's token-file contrast test and Russ's axe run: body and muted text >= 4.5:1 on `--hd-surface` and `--hd-surface-2`; large text (>= 18.66 px bold or 24 px) >= 3:1; icons, the focus ring, input borders, unselected chip borders, gauge fills and badge icons >= 3:1 (1.4.11); `--hd-accent-text` on `--hd-accent-fill` >= 4.5:1; `--hd-attention`, `--hd-danger` and `--hd-ok` **as text** >= 4.5:1 on any surface, or (the default in this brief) the text stays `--hd-text` and only the border/icon carries the tint. Theme follows `ctx.theme` (`document.documentElement.dataset.theme`) with `color-scheme: light dark`. Playwright runs axe in Light and Dark with `reducedMotion: 'reduce'` over Today, Upcoming, Home Assets (list and detail), Starter Kit, Flag Issue sheet, Outsource brief and Chores (`HD-10`).

### C.5 Non-colour-only signalling

Every state or category is conveyed by **icon + word (+ pattern where graphical)**, colour as reinforcement only:

| Signal | Non-colour cue |
| :-- | :-- |
| Asset health | `Running` check, `Issue open` triangle, `Out of service` octagon-x, each with the word |
| Hard deadline | Lock glyph + `Due <date>` / `Past due date` word; soft window is a plain outline chip with calendar glyph |
| Heads-up | Warning glyph + `Open issue:` words |
| Pattern | `Specific` (single-dot glyph) vs `Repetitive` (loop glyph) + the word |
| Impact | Glyph + `Usable` / `Check before next use` / `Out of service` |
| Scheduled / Pending / Done | Calendar / clock / check glyph + the word on a chip |
| Selected option | Check glyph + filled state |
| Capacity | The text sentence is primary; the gauge is decorative |
| Safety reminder | Info glyph + the full sentence (never colour only) |
| Errors | Icon + `role="alert"` text next to the field |

### C.6 Screen reader and semantics

Semantic HTML first: one `h1` per screen, ordered headings, `<nav>` for the bottom bar, `<fieldset>`/`<legend>` for groups, a `<label>` for every input, ARIA authoring practices for `radiogroup`, `tablist`, `combobox` and `switch`. Live regions: a single `role="status"` / `aria-live="polite"` toast region for confirmations, Undo prompts and sync notices (SA-U2); `role="alert"` only for inline validation errors. Icons are `aria-hidden="true"` where a word is beside them. Sheets are `role="dialog"` with `aria-modal="true"` and `aria-labelledby`. Each Day-Flip button's accessible name includes the task (*"Tomorrow, move Furnace filter"*).

### C.7 Motion

All transitions <= 0.2 s (`--hd-motion`); under `prefers-reduced-motion: reduce` they become 0 s: no sheet slide-in, no row-collapse animation, no gauge animation, no skeleton shimmer, no focus-ring animation. Optional haptics (`device.haptics`) fire once on `Done` and `Save`, never on errors; absent scope is silently skipped.

### C.8 Security and platform rules the design must not violate

- Zero `innerHTML` / `outerHTML` / `insertAdjacentHTML`; zero `alert` / `confirm` / `prompt`; zero `<datalist>`; all text via `textContent` after control/bidi stripping (`T-110`).
- All `home_*` data is owner-only and written solely via `/api/sa/ops`; logs (`sys.log`) carry counts and ids only, never serials, notes, contractor names or issue text (`T-109`, `HB-DATA-03`).
- Consumables links contain only the sanitised part string in a fixed `https:` template through `launcher.open` (`T-111`).
- Weather rows (P3-2) render only locally formatted strings, never raw NWS body text, and are always proposals deduplicated by season or `cap_id` (`T-112`).
- Not professional advice: the safety reminder (§B.4.4) and the lead copy in §B.2 are non-negotiable (D18 §2).

### C.9 Deep links and inbound launches (`T-66` zero-write rule)

Routes: `/today`, `/upcoming`, `/chores`, `/assets`, plus `/assets/<id>` and `/flag?asset=<id>`. An inbound link (shell Today glance, another subapp, or a notification) **only navigates or prefills a form**. It never creates, completes, flips, schedules or flags anything on arrival. `/flag?asset=<id>` opens the Flag Issue sheet with the Asset pre-linked and **unsaved**; `Save issue` still needs a tap. Route and query parameters are untrusted text: IDs are validated against local records (unknown id -> the list screen with the toast *"We couldn't find that item."*), and no parameter is rendered as HTML. The Today glance (`core_glances`) carries counts and a single task title only, never serials, notes or contractor details.

### C.10 Design acceptance checklist (for Russ, Jules and Jane)

- [ ] Today shows capacity bar, Carry-over tray and the first task rows without scrolling at 360 x 640 px; capacity copy matches *"2h 15m free today · 3 tasks (~45m)"* (`HD-3`).
- [ ] No red appears on soft tasks, carried-over items or unfinished work; no `OVERDUE`/`LATE`/`MISSED` strings exist in the bundle (E2E text assertion); red appears only for a missed Hard Deadline, `Out of service`, and the safety-reminder icon ring (`HD-1`).
- [ ] Carry-over tray offers `Today`, `Weekend`, `This Week` in 1 tap with `Undo`; Day-Flip offers `Tomorrow`, `This Weekend`, `Next Week`, `Pick Day`; floating `every!` recurrence shows the next date from the actual completion date (`HD-2`).
- [ ] Completing a task is 1 tap; the toast carries `+ Flag issue`; the sheet pre-links the Asset, captures note, `Specific`/`Repetitive`, impact; the repeat-count pill appears for >= 1 prior issue in 12 months (`HD-6`).
- [ ] `check_before_next_use` pins `⚠ Open issue: <note>` on the next recurrence; `out_of_service` sets the badge `Out of service` and offers Outsource.
- [ ] The exact safety sentence *"Follow manufacturer safety instructions; contact a licensed technician for gas, electrical, or structural issues."* appears for `Protect the House`, gas, electrical and `out_of_service` (D18 §2).
- [ ] Home Assets: eight categories, health badges with icon + word, Make/Model/Serial, Warranty/Lifespan, Consumables `Search part` (no serial/PII in URL), optional `files.upload` photo, preferred contractor combobox (no `<datalist>`), Service Log without cost/receipt/root-cause fields (`HD-4`).
- [ ] Starter Kit lists three tiers in order and creates nothing until `Add selected` (`HD-5`).
- [ ] Outsource: Step 1 title `Call <Contractor> — Schedule <Task>`, Phone-Ready Brief with Call/Text/Email, `Mark Scheduled` -> `Scheduled · <Day Time>` + `core_agenda` event; close-out logs to `home_service_logs` and resets the PM clock (`HD-8`).
- [ ] Focus order matches §C.1a for every screen; focus ring visible on every control; every target >= 48 px; every badge readable without colour.
- [ ] Editing a text field hides the bottom bar and keeps the sticky `Save` above the keyboard in the srcdoc WebView.
- [ ] Inbound deep links write nothing until a tap (`T-66`).
- [ ] axe-core clean in Light and Dark with reduced motion; no horizontal scroll at 360 px / 130% font (`HD-10`).
- [ ] Zero `innerHTML`, `alert`/`confirm`, `<datalist>`; `pnpm check` and `pnpm test:e2e` pass.

### Open points for Nick / Jane

1. **`--color-border-control`:** Light theme in `tokens.css` leaves it as `initial` (falls back to `--color-border`, `#d9dfe8`, which is below 3:1 on white). Inputs and unselected chips need >= 3:1 (1.4.11). Jules should copy the EatWell resolved control-border value used for Light, or Jane may propose an additive token (token set v2.3.0 -> v2.4.0). This brief assumes reuse of the existing audited EatWell value; **no new token is proposed**.
2. **Safety-reminder trigger keywords (§B.4.4)** are a conservative proposal; changing the list is cheap before S2.
3. **Chores in P3-1:** shown as an empty/preview tab only; full behaviour is `HD-7` in P3-2.
4. **Capacity estimates:** tasks without `estimate_min` are omitted from the `~` figure; confirm that is acceptable versus a default (e.g. 15 m).
