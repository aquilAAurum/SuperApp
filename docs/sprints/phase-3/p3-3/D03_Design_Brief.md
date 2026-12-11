# Sprint P3-3 Design Brief: EatWell v2 (D03)

- **Doc ID:** D03 (Design Brief) · **Producer:** `anansi (claude-code)` · **Date:** 2026-12-10 (EST)
- **Scope:** [`SA-2026-019`](../../../features/SA-2026-019_EatWell_v2.md) `EW-1..EW-9` UX (`subapps/eatwell` `1.0.0`). Consumers: Jules (S2/S3 build), Russ (`D09`), Priya (`D18`).
- **Inputs:** [`Sprint_P3-3_Plan.md`](../Sprint_P3-3_Plan.md), [`D09_Test_Plan.md`](D09_Test_Plan.md), [`D18_Privacy_Compliance.md`](D18_Privacy_Compliance.md), tokens in `subapps/eatwell/index.html` (`:root` + dark block, at `e610c3f`).
- **Primary input model:** touch (mobile WebView) with keyboard + screen-reader parity.

---

## 1. Visual Guardrails (apply to every surface below)

| Rule | Requirement |
| :--- | :--- |
| **Tokens only — zero new colors** | Reuse existing EatWell Light/Dark tokens: `--bg --surface --text --muted --border --accent --accent-text --ring --track --over --danger --protein --carbs --fat --focus --radius --tap --nav-h`. No hex literals in new CSS. No token-version bump required. |
| **Contrast** | Text `>= 4.5:1`; UI borders/icons/bars/focus rings `>= 3:1` against adjacent surface, in Light **and** Dark. Bars/badges never rely on color alone (always icon/word/number). |
| **Selected-state contrast** | `[aria-checked="true"] .muted, [aria-pressed="true"] .muted { color: inherit; }` — muted sub-text inside selected chips/radios must inherit the selected foreground (`--accent-text` on `--accent`). |
| **Tap targets** | `min-height/width: var(--tap)` (48 px) for every button, chip, slider thumb row, list row action, and tier button; ≥ 8 px gap between adjacent targets. |
| **Reflow** | No horizontal scroll at `360 px` width and at 130% text zoom; chip groups `flex-wrap`; sheets scroll vertically. |
| **Motion** | Honor `prefers-reduced-motion: reduce` (E2E runs `reducedMotion: 'reduce'`): sheets/drawers/bars appear instantly, no transitions required to understand state. |
| **Code constraints** | Zero `<datalist>` (food/electrolyte pickers are custom listbox/buttons). Zero `innerHTML` (build via `createElement`/`textContent`). |
| **Tone** | Calm, factual, no guilt. No red "shame" language (`over`, `bad`, `cheat`, `failed`, `warning!`). Over-cap uses `--over` (amber-orange) with neutral wording, e.g. "Above your usual sodium target". `--danger` is reserved for destructive confirms only. |
| **Accessible names (WCAG 2.5.3)** | `aria-label` must **start with / contain the visible text** verbatim (e.g. visible `+ Log gut event` → `aria-label="+ Log gut event"` or omit). Extra context goes in `aria-describedby`, not a divergent label. Avoid label-content-name-mismatch. |
| **Focus** | Visible `:focus-visible` ring using `--focus` (2 px + 2 px offset, ≥ 3:1) on every interactive element; never `outline: none` without replacement. |
| **Status** | Toasts: `role="status"` `aria-live="polite"`, non-blocking, ≥ 6 s, with `Undo` where noted. Errors never block the screen. |

---

## 2. Timestamped Gut Timeline & 3-Window Correlation (`EW-1`, `EW-2`, `EW-3`, `EW-9`)

### 2.1 Today — `Gut timeline` card (replaces `Edit last gut check-in`)

```
┌ Gut timeline ───────────────[+ Log gut event]┐
│ 8:15 AM   Bloating 3 · Gas 2        [Edit][🗑]│
│ 2:40 PM   Bristol 4 · Reflux 5      [Edit][🗑]│
│ (empty) No gut events yet today. Log one any time. │
└──────────────────────────────────────────────┘
```
- Card `<section aria-labelledby>` heading "Gut timeline"; list is `<ul>`, chronological ascending, 12h times (`8:15 AM`).
- Each row is a button-row (whole row opens edit; ≥ 48 px) with a separate `Delete` button; summary text = time + up to 3 highest symptoms + Bristol if set. Row `aria-label` begins with the visible time text.
- Delete: confirm via inline "Delete 2:40 PM entry?" `Delete` / `Keep` (no modal trap), then toast `Entry deleted · Undo` (14-day soft-delete per `D18 §1`).
- **States:** *Loading* — 2 skeleton rows using `--track` (static under reduced motion). *Empty* — message above + the add button remains. *Error* — toast "Couldn't save that. Your entry is kept on this device." and row stays with a `Retry` button. *Offline* — saves locally, subtle "Saved offline · will sync" text (`--muted`).

### 2.2 Quick-Log sheet (target < 15 s)

Bottom sheet, `role="dialog"` `aria-modal="true"`, focus moves to heading, `Esc`/`Cancel` closes and returns focus to `+ Log gut event`. `Save` is sticky at bottom (48 px), enabled with zero symptoms (time alone is valid).

| Order | Control | Spec |
| :-- | :-- | :-- |
| 1 | **Time** | `<input type="time">` rendered/announced in 12h (`h:mm AM/PM`); defaults to now; label "Time". |
| 2 | **Bristol Stool Scale (1–7)** *(optional)* | `role="radiogroup"` of 7 buttons, 48 px, icon + word: 1 `Hard lumps`, 2 `Lumpy`, 3 `Cracked`, 4 `Smooth`, 5 `Soft blobs`, 6 `Mushy`, 7 `Liquid`. Neutral iconography; 3–5 not "green/good" colored. `Skip / none` is the default selection. Never required for bloating/reflux-only logs. |
| 3 | **Symptoms 0–10** | Rows: `Pain`, `Bloating`, `Gas`, `Urgency`, `Reflux`, `Nausea`, `Fatigue`. Each: `<input type="range" min=0 max=10>` with visible numeric value + `−`/`+` 48 px steppers; value announced via `aria-valuetext` ("3 of 10, mild"). Default 0 = not logged. |
| 4 | **Context chips** | `High Stress`, `After Run`, `Caffeine`, `Alcohol` — `aria-pressed` toggle buttons. |
| 5 | **Meds chips** | `NSAID/Ibuprofen`, `Antacid`, `Probiotic`, `Enzyme` — same pattern, grouped under "Meds & supplements". |
| 6 | **Auto context pill** | Read-only, not focusable-as-control (`role="note"` / plain text, reachable by screen reader): "Auto-added: Pollen Moderate · AQI 42 · Pressure −6 hPa/24h · Sleep 6h 10m · Run 5h ago". Items missing from `core_air_quality`/`core_training_day` are omitted, never shown as blank. |

**Focus/navigation order (Input Model Contract):** `+ Log gut event` → Time → Bristol group (arrow keys move within; single tab stop) → Pain … Fatigue (each: slider → − → +) → Context chips → Meds chips → auto pill (SR-readable) → `Cancel` → `Save`. Escape closes. Tab is trapped in the sheet; focus returns to the opener.

### 2.3 Insights view — 3-window correlation

Three stacked cards (not tabs), each `<section>` with heading, in order:

| Card | Window | Typical links |
| :-- | :-- | :-- |
| **Fast** | 0.5–4 h | reflux, fat/dairy, caffeine, sugar alcohols |
| **Mid** | 4–16 h | FODMAP fermentation |
| **Delayed** | 16–36 h | transit / Bristol shifts |

Each card shows: sample count (`n = 9 events`), **Suspect foods / FODMAPs** list (food, FODMAP tag, `x of n`), and **Other factors** list *side by side* (two columns ≥ 480 px; stacked at 360 px with identical headings): `Pollen`, `AQI`, `Pressure drop`, `Run within 6 h`, `Short sleep`, `Heavy meeting day`, `High Stress`. Low `n` (< 5): show "Too few events to see a pattern yet" instead of rankings. Use words ("Seen in 4 of 9") and `--accent`/`--muted` bars; no red.
- **Footer (mandatory, always visible, `--muted` ≥ 4.5:1, not collapsible):** "Observational patterns from your own logs — not a diagnosis." + `Not medical advice — consult a healthcare professional for persistent changes, severe pain, fever, or blood in stool.`
- **Sources line:** `Air quality & pollen: Open-Meteo`.
- **States:** *Loading* skeleton cards; *Empty* "Log a few gut events and meals to see patterns here"; *Degraded* "Air & pollen data unavailable — showing foods only" (non-blocking).

### 2.4 GI Clinician Export (`EW-9`, `T-115`)

`Export for clinician` button in Insights → right-side/bottom **preview drawer** (`role="dialog"`):
1. Segmented radio `14 days` (default) / `30 days` (`aria-checked`, 48 px).
2. Preview summary (read-only): date range (`Nov 26 – Dec 9, 2026`), counts (`23 gut events · 41 meals · Bristol logged 9×`), included sections list.
3. Format radio `Markdown` / `CSV`; actions `Copy` and `Download` (disabled with reason text until preview loads).
4. Privacy line: "Stays on this device until you copy or share it." Nothing is exported before the owner taps Copy/Download. Success toast "Copied 14-day summary"; failure toast with retry; empty range → "No entries in this range" and actions disabled.
- Focus order: close → range → format → Copy → Download. Focus returns to `Export for clinician`.

---

## 3. Exercise Removal & Stride Fueling Strip (`EW-4`, `EW-8`)

- **Remove** the standalone `Exercise` tile and any manual workout entry from Today/menus entirely (no placeholder, no redirect tile). Grid reflows without gaps.
- **Stride Fueling** card (read-only, below Hydration/above meals), sourced from `core_training_day`. Heading + one-line items, no inputs (a single optional `Open Stride` link, 48 px):
  - **Training burn:** "Active burn today: 520 kcal (counted once in your budget)".
  - **Repair:** "Strength day — protein goal nudged to 1.9 g/kg".
  - **Tomorrow:** "Long run tomorrow (110 min) — add easy carbs tonight; go gentle on fiber".
  - **Sleep/caffeine:** "Short sleep last night — consider caffeine before 2:00 PM".
- Each line appears only when its data exists. **Empty state:** "Stride fueling tips appear here once Stride logs a training day." (`--muted`, not an error). *Stale/offline:* show last known with "as of 7:05 AM".
- Tone: suggestions phrased "consider/try", never "you must/missed".

---

## 4. Spotlight Nutrients & Hydration + Electrolytes (`EW-5`, `EW-6`)

### 4.1 Spotlight Nutrients strip (directly beneath macros)

- 3 compact bars in `<ul>` rows: **Added Sugar**, **Sodium**, **Fiber**. Each row: label, `value / target unit`, bar (`--track` track, fill `--accent`; over-target fill `--over` plus the words "Above target"), caps vs floors phrased differently ("12 g of 25 g limit" vs "18 g of 28 g goal"). Bars `role="meter"` / `aria-valuenow/min/max` with `aria-valuetext`.
- **Added Sugar:** note "Intra-run fueling not counted" when any `intra_run` carbs exist.
- **Sodium:** target shows dynamic headroom: "2,300 mg + 800 mg sweat headroom (long run)" when `core_training_day`/weather indicates a long/warm run.
- **Fiber:** in Gentle Mode or ≤ 24 h pre-long-run, label becomes "Fiber (gentle today)" with a lower calm ceiling note instead of a deficit.
- **Detail drawer:** `Show more nutrients` disclosure button (`aria-expanded`, `aria-controls`, 48 px) reveals `Potassium` (floor), `Sat Fat` (cap), `Caffeine` (cap; "Caffeine cutoff 2:00 PM" note — after cutoff, calm text "After your 2:00 PM cutoff; may affect sleep", no red). Disclosure state persists per session.
- Sweat-rate/cutoff settings are owner-editable; footer text "General sports-nutrition defaults, not medical advice (check with your clinician if you have hypertension or kidney conditions)." inside the drawer.
- **States:** no entries → bars at 0 with "Nothing logged yet"; targets missing → hide bar, show "Set a target" link.

### 4.2 Hydration card (replaces Water tile)

- Primary `+8 oz Water` (48 px, `--accent`), secondary `+ Electrolyte` opens a **picker** (listbox of buttons, no `<datalist>`):
  `BodyArmor Flash I.V.` (default/first), `BodyArmor`, `BodyArmor Lyte` — shows badge **`Erythritol / Polyol — FODMAP`** (icon + text, `--over` border, never color-only), `Liquid I.V. / Nuun`, `Custom…` (name, oz, kcal, sugar, sodium, potassium fields with visible labels).
- Each option shows muted sub-text (`20 kcal · 8 g sugar · 360 mg Na`); selected-state `.muted` inherits color (see §1).
- One tap credits **100% of volume** to fluid and logs kcal, added sugar, sodium, potassium, FODMAP flag; toast "BodyArmor Lyte added · Undo".
- Context cue (text only): "Long run today — a sodium-forward electrolyte may help" on > 60 min runs or heat index > 75°F; otherwise no cue (water stays default).
- **Focus order:** `+8 oz Water` → `+ Electrolyte` → picker options (arrow keys; Esc closes and returns focus) → Custom form → Save/Cancel. Fluid total shown as text next to the progress bar.
- **States:** offline saves locally; custom-save error toast keeps the form values.

---

## 5. 5-Tier Food Search & Ecosystem Quick Actions (`EW-7`, `EW-8`)

### 5.1 Food search results

Ordered strictly by tier; each result row (≥ 48 px) = name, serving/kcal, and a **text badge** (icon + word, border `--border`, ≥ 4.5:1):

| Tier | Badge / control |
| :-- | :-- |
| 1 Shopping List & Meal Plan | `In pantry / list` |
| 2 Recent & frequent / custom | `Recent / Frequent` |
| 3 Recipe Book (`core_recipes`) | `Recipe Book` |
| 4 Built-in SR28 | `Starter DB` |
| 5 Online USDA / OpenFoodFacts | Not a result: explicit `Search online` button at the list end (and for empty results), with helper "Sends only your search words". Never auto-fires. |

- Tier groups separated by visually-hidden + visible subheadings (`<h3>`) so screen readers hear the grouping; arrow-key/tab order follows rank. Results in a custom `role="listbox"` (no `<datalist>`).
- **States:** *Loading online* — button shows "Searching…" and stays focusable; *No results* — "No matches. Try Search online or add a custom food."; *Offline* — Tier 5 button disabled with "Online lookup needs a connection".

### 5.2 Quick actions on Today

- **`+ Restock`** on each logged meal row (48 px, visible text; `aria-label` starts with "+ Restock", description via `aria-describedby` naming the food). Adds item to Shopping List → toast "Added Greek yogurt to Shopping List · Undo" (`Undo` removes it; duplicate → "Already on your list"). Placed after `Edit`, before `Delete`.
- **`Usual Breakfast`** and **`Same as Yesterday`**: two 48 px buttons in the empty-meal state of Breakfast (and per-meal "Same as yesterday" when yesterday has items). Tap copies entries as new rows with toast "Copied 3 items · Undo". Hidden if no history (no disabled clutter).
- **`Dinner out tonight`** banner (calm, `--surface` with `--border`, icon + text, dismissible `×` 48 px): shown when `core_agenda` has an evening dinner/gathering — "Dinner out tonight — a lighter, gut-friendly lunch could help." Dismissal persists for the day. Never red, never prescriptive.
- **Fueling cards:** the pre/post-run card (`EW-8`) reuses the Stride Fueling visual pattern from §3.

---

## 6. Input Model Contract — Today screen focus order (top → bottom)

1. Header / date controls → 2. Macros summary → 3. Spotlight Nutrients bars (non-interactive) → `Show more nutrients` → 4. Hydration: `+8 oz Water`, `+ Electrolyte` → 5. Stride Fueling (`Open Stride` if present) → 6. `Dinner out tonight` banner (+ dismiss) → 7. Meals: per meal `+ Add food`, `Usual Breakfast`/`Same as Yesterday`, then row actions `Edit`, `+ Restock`, `Delete` → 8. Gut timeline: `+ Log gut event`, rows (Edit, Delete) → 9. Bottom nav (`--nav-h`).
Overlays (Quick-Log sheet, electrolyte picker, export drawer, food search) trap focus, close on `Esc`, restore focus to the opener, and expose a visible `Cancel`/close.

## 7. Acceptance Checklist (maps to `D09` `EW-1..EW-10`)

- [ ] Axe WCAG 2.1 AA clean in Light **and** Dark, `reducedMotion: 'reduce'`, 360 px / 130% reflow.
- [ ] No new CSS custom properties or hex literals; no `<datalist>`; no `innerHTML`.
- [ ] Every interactive element ≥ 48 px with visible focus; `aria-label`s contain visible text (2.5.3).
- [ ] Mandatory Priya `D18 §2` disclaimer and `Air quality & pollen: Open-Meteo` attribution visible in Insights.
- [ ] Loading, empty, error (non-blocking toast) and offline states implemented for each card/sheet above.
- [ ] Health details never appear in toasts logged to `sys.log` or the Today glance beyond non-identifying counts.
