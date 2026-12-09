[UX/UI Design Architect] - [Anansi]
[[CONTEXT: core/personas/jules.md, project-profile.md]]
To: Jules (S1-S3 build), Jane (Input Model Contract and token audit), Russ (traversal, axe and contrast tests)

## Design Brief: Stride R1 "Log, Progress & Run", Sprint P2-7 (Doc ID D03)

> Prepared by Claude acting as Anansi (Core v4.1 persona, D03 producer), from [SA-2026-012](../../../features/SA-2026-012_Stride.md) v1.0 (`ST-1..ST-12`, Approved 2026-12-08, **Boston Marathon 2028** North Star `N-5`), the [Sprint P2-7 Plan](../Sprint_P2-7_Plan.md), [D09](D09_Test_Plan.md), [D04](D04_Threat_Model_Delta.md) (`T-104..T-106b`), [D18](D18_Privacy_Compliance.md) and the [Subapp design guide](../../../subapp-design-guide.md), at repository `dff976a`. Nick has not reviewed it; Jane has not audited it.
> Repo references (versioned): shell tokens `apps/shell/src/styles/tokens.css` (token set **v2.3.0**; Light, Obsidian and Veridian), subapp colour pattern `subapps/eatwell/index.html` (copied custom properties, Light and Dark). No unversioned external document is referenced.

### Overview and goals

Brand promise (unchanged): **One door, no surprises.** Stride must feel like a calm coach, not a nag: you open it, see where today sits on the road to Boston, do or move the session, and leave in **under 15 seconds** (`ST-8`).

| # | Surface | Slice | Tests |
| :-- | :-- | :-- | :-- |
| A1 | Today: horizon header, Readiness, today's session, Day-Flip + Goal-Horizon Impact, Weather swap, Fueling card | S2/S3 | `ST-3`, `ST-7`, `ST-11`, `ST-12` |
| A2 | Check-in and 4-State Onset capture, Body Map + list picker, clinician disclaimer | S2 | `ST-4`, `ST-5` |
| B1 | Strength Logger (Top Priority) | S1/S2 | `ST-9` |
| B2 | Endurance Running and Cardio, secondary file import review | S1/S2 | `ST-10`, `ST-2` |
| B3 | Trends and the EatWell bridge | S2/S3 | `ST-3`, `ST-12`, `ST-7` |
| C | Input Model and Accessibility Contract | all | `ST-5`, `ST-8` |

Success measures: Today answers "what is my session, is anything proposed" with no scrolling on a 360 x 640 px viewport at 100% font; every Flip or Skip shows its impact **before** the owner commits and never in red; Strength opens pre-filled so a normal session needs only taps on `Done` per set; Strength and Endurance never share a form; every badge reads without colour; axe-core clean in Light and Dark; no horizontal scroll at 360 px and 130% font.

### Section 0. Global rules

#### 0.1 Token-only

Subapps cannot import `tokens.css` (design guide §5), so Stride copies a **named subset** into `index.html` as CSS custom properties on `:root` with a `[data-theme='dark']` override, exactly as EatWell does. No raw colour, spacing or radius literal appears outside that block. Role mapping (every value must equal the shell token or the EatWell copied value already audited; **no new colour is introduced**, so no token-set bump is proposed):

| Stride role (`--st-*`) | Shell token (`tokens.css`) | Used for |
| :-- | :-- | :-- |
| `--st-bg`, `--st-surface`, `--st-surface-2` | `--color-bg`, `--color-surface`, `--color-surface-raised` | page, cards, nested rows |
| `--st-text`, `--st-muted` | `--color-text`, `--color-text-muted` | all text (muted is never used below 4.5:1) |
| `--st-border`, `--st-border-control` | `--color-border`, `--color-border-control` | card hairlines (decorative), inputs and unselected chips (>= 3:1) |
| `--st-accent`, `--st-accent-fill`, `--st-accent-text` | `--color-accent`, `--color-accent-fill`, `--color-accent-text` | primary buttons, selected state |
| `--st-focus` | `--color-focus` | `:focus-visible` outline, 3 px |
| `--st-strength` | `--color-kind-task` (amber) | Strength world accent (stripe, glyph) |
| `--st-endurance` | `--color-kind-event` (blue) | Endurance world accent (stripe, glyph) |
| `--st-health` | `--color-domain-health` | fueling and weight insight card |
| `--st-attention` | `--color-warning` | **informational** proposals and Pain/Discomfort badges only; never filled red |
| `--st-danger` | `--color-danger` | **only** the inline validation error (e.g. non-numeric load) and the Pain >= 7 disclaimer icon ring. Never for missed, skipped, late or unfinished work |
| `--st-radius`, `--st-tap` | `--radius-lg`, `--tap-target` (48 px) | cards, targets |
| `--st-motion` | `--motion-duration` (<= 0.2 s; `0s` under `prefers-reduced-motion: reduce`) | all transitions |

Light theme values follow the EatWell Light set; Dark follow the Obsidian set. Jules adds a unit test that parses the Stride `:root` block and asserts the contrast of every text-on-surface pair in Section C.4 in both themes (same method as the shell `VR-3` token-file test); Russ owns the axe run. This brief states required ratios, not measured ones.

#### 0.2 Two worlds, never one form

Strength and Endurance are different **screens with different layouts, vocabulary and metrics**. They share only the app chrome, the Onset capture sheet and the Day-Flip control. A session card always carries a world marker made of **icon + word + stripe** (Section C.5): `Strength` (barbell glyph, amber stripe) or `Endurance` (shoe/run glyph, blue stripe). Colour is the third cue, never the only one.

#### 0.3 Voice and the no-red rule

- Calm, factual, second person, no exclamation marks, no streak shaming. Allowed: *"Moved to tomorrow. 0 days impact on Boston 2028."* Forbidden anywhere: `MISSED`, `OVERDUE`, `BEHIND`, `FAILED`, red banners, red badges, red counters, "you skipped".
- A session whose day has passed unfinished simply moves to a neutral `Not done` chip (grey outline, icon + word) with the buttons `Move it` and `Skip`; it does not escalate.
- **Propose, don't impose:** every swap, deload, progression bump and fueling cue is a card with `[Accept]` / `[Keep plan]` and shows its inputs (*"Based on: forecast 5 PM rain 70% 34 F"*). Nothing changes until a tap. Deep links only navigate or prefill (design guide §5, `T-66`).
- All impact numbers carry the label `Estimate` (D18 §2). Text is set with `textContent`; zero `innerHTML`.

#### 0.4 Screens and navigation

Bottom bar (64 px) of five real buttons, matching `deepLinks`: `Today` (`/today`), `Check-in` (`/checkin`), `Log` (`/log`, Strength and Endurance tabs), `Plan` (`/plan`), `Trends` (`/trends`). Active tab is marked with `aria-current="page"` plus an underline bar and bold weight. `sa.app.setTitle('Stride')` (<= 80 chars); `sa.app.ready()` after the Today skeleton renders. Android Back is shell-handled; sheets close on Back before screens.

#### 0.5 States every screen must specify (summary; details per section)

| State | Treatment |
| :-- | :-- |
| **Loading** | Skeleton rows of the final height (no layout jump); `aria-busy="true"` on the region; static (no shimmer) under reduced motion. Local store answers first, so loading is normally < 200 ms |
| **Empty** | One sentence + one 48 px action, e.g. Plan empty: *"No plan yet. Start with the Boston 2028 base-building plan."* `[Use Boston 2028 plan]` |
| **Error** | Non-blocking toast in an `aria-live="polite"` region (SA-U2), attributed text, `[Retry]` where retryable; fields keep their values. Validation errors use `role="alert"` inline |
| **Offline / degraded** | Writes still succeed locally; the saved row shows `Pending` (icon + word). Missing `core_forecast` hides the Weather card; missing `core_nutrition_day` shows the Fueling empty copy; missing optional scope (`files.read`, `nav.open`, `device.health.read`) hides that control instead of erroring (`NOT_IMPLEMENTED` / `SCOPE_DENIED`) |
| **Sync failure** | `sa.data.onSyncFailed` shows a toast: *"A change needs attention. Open the Sync centre."* |

---

## Section A. Today, Check-in and Goal-Horizon Impact (< 15 s time-to-exit)

### A.1 Today screen (`/today`), top to bottom

Order below is the visual order, the DOM order and the tab order (one rule, Section C.1). Width 100% of viewport, max 560 px centred, 16 px gutters, 12 px gaps.

```text
┌───────────────────────────────────────────┐
│ ▸ BOSTON MARATHON 2028 · Apr 17, 2028     │  1 Horizon header
│   Week 41 of 72 · Aerobic Base            │
│   [ progress bar ■■■■■□□□□□ 57% ]          │
├───────────────────────────────────────────┤
│ Readiness                 [Check in] 48px │  2 Readiness card
│ ✓ Checked in today · Good to go           │
├───────────────────────────────────────────┤
│ ▌ENDURANCE  Long Run · 12 mi · Zone 2     │  3 Today's session
│   "Practice fueling every 35-40 min"      │
│   [Log it] [Flip to Tomorrow]             │
│   [Swap with Rest Day] [Skip]             │
│   Impact (estimate): 0 days on Boston 2028│
├───────────────────────────────────────────┤
│ Weather · Rain 70% & 34 F at 5 PM         │  4 Proposal (only when open)
│  Swap Outdoor Run for 45m Zone 2 ride?    │
│  [Swap] [Keep Outdoor]                    │
├───────────────────────────────────────────┤
│ Fueling · Protein 1.3 g/kg (7d)           │  5 Insight card
│  Light carbs yesterday before a long run  │
│  [Open in EatWell]                        │
└───────────────────────────────────────────┘
        [Today][Check-in][Log][Plan][Trends]
```

**1. Horizon header** (`<header>`, a heading `h1` reading `Boston Marathon 2028`). Contents: event name and date from `stride_goals` (`event_name`, `event_date`), `Week N of M` and the current phase name (`Aerobic Base & Durability`, `Stepping-Stone Milestones`, `Marathon Build`, `Peak`, `Taper`), and a progress bar (`role="progressbar"`, `aria-valuenow`, `aria-valuetext="Week 41 of 72, 57 percent"`). Secondary line: one factual trajectory sentence, e.g. *"Marathon pace gap: 0:48 per mi to BQ pace (estimate)"* linking to Trends. Not interactive except that link (48 px). If no goal row exists the header shows the default (`Boston Marathon 2028`) with the empty-plan CTA; it never shows a blank.

**2. Readiness card.** Two states.
- *Not checked in:* `Readiness` + `[Check in]` primary button (48 px) deep-linking to `/checkin`; helper *"20 seconds. Sleep, fatigue, anything sore."*
- *Checked in:* a status line with icon + word (`Good to go`, `Take it easy`, `Consider modifying`) and the summary (*"Sleep 4/5 · Fatigue 2/5 · Right calf: Soreness 2"*). `Take it easy` and `Consider modifying` come from the S2 proposal engine (`ST-3`) and are amber-with-icon, never red. A `Change` link reopens the check-in. If a proposal is open the card includes its `[Accept]` / `[Keep plan]` pair (§A.3). **Today glance hygiene (`T-105`):** this card is in-app only; the shell Today glance never carries pain detail or weight (D18 §1).

**3. Today's planned session card.** One card per planned session (usually one, never more than two before a `Show 1 more` disclosure). Required elements, in order:
1. World marker (icon + word `Strength` or `Endurance` + coloured stripe) and the session name: *"Lower Body & Posterior Chain"* (Strength) or *"Long Run"* (Endurance).
2. Prescription line, in world vocabulary. Strength: `5 exercises · ~45 min · last done Mon`. Endurance: `12 mi · Zone 2 · ~2 h 05`.
3. One calm cue line (Endurance: contextual run form cue; Strength: first exercise's Form cue).
4. Primary action `Log it` (opens the matching world screen pre-filled; Strength opens the Strength Logger, Endurance opens the 2-tap Quick-Log with the template pre-selected).
5. **Day-Flip row** (below), then the **Impact line** (§A.2).

Session-card states: `Planned` (default), `Logged` (check icon + `Done · 12.1 mi`, actions collapse to `Edit`), `Moved` (neutral chip `Moved to Thu`), `Skipped` (neutral chip `Skipped`, `Undo`), `Not done` (§0.3). **Rest day:** *"Rest day. Recovery is training."* with `Add a session` (secondary). **Loading:** skeleton card. **Empty plan:** §0.5.

### A.2 Flexible Day-Flipping and Goal-Horizon Impact

**Controls** (a single `role="group"` labelled `Move or skip today's session`, wrapping to two rows at narrow width, each a real `<button>`, min 48 x 48 px, 8 px gap):

| Button | Behaviour | Impact shown (`goalImpact()`, deterministic, `ST-11`) |
| :-- | :-- | :-- |
| `Flip to Tomorrow` | Moves the session to tomorrow; tomorrow's session (if any) moves to today (a true flip). Disabled with reason text if tomorrow is already a long session of the same type: *"Tomorrow is also a long run"* | Within same week: `0 days impact on Boston 2028` |
| `Swap with Rest Day` | Opens a 48 px list of this week's rest days (a native-feeling `radiogroup`, not a calendar widget); selecting swaps session and rest day | Same-week: `0 days impact`. Cross-week: shows the computed delta |
| `Pick Day` | Secondary (text button) listing the remaining days of this and next week | Computed as above |
| `Skip` | Marks today's session skipped; neutral, undoable for 10 s via toast `Undo` | Shows both deltas below |

**Preview before commit.** The impact is visible **on the card at all times** (before any tap) as a muted line under the buttons, and the Flip/Swap/Skip buttons each carry their own impact in their accessible description (`aria-describedby`), so a screen-reader user hears *"Skip, Estimate: about 4 days on pace, about 1 week on goal weight"* before activating. After activation the same text appears in the confirmation toast with `Undo`. There is no confirm dialog (zero `confirm()`); `Undo` is the safety net.

**Impact copy (calm, factual, estimate-labelled):**

| Case | Exact copy pattern |
| :-- | :-- |
| Move within the week | `0 days impact on Boston 2028. Weekly volume preserved. (Estimate)` |
| Skip (pace and weight) | `Estimate: about +4 days on aerobic build pace and +1 week on goal weight pace if intake stays unchanged.` |
| Skip, pace only (no weight data) | `Estimate: about +3-5 days on aerobic build pace.` |
| Skip, trajectory unknown (`< 14 days` data) | `Not enough history for an estimate yet. Moving it to another day keeps your week intact.` |
| Skip a Strength session | `Estimate: strength block shifts about +2 days. Running pace goal unaffected.` |

Presentation: a two-column mini-table when both deltas exist (`Pace` / `Goal weight`, values in tabular numerals, the unit written out), a single sentence otherwise. A leading `info` glyph, text colour `--st-text` on `--st-surface-2`. **Never** red, never bold-alarm, never an overdue banner, never a counter of skipped sessions. Skipping three times in a row does not change the tone; if the engine finds a pattern it offers a proposal (*"Want to lighten next week? [Accept] [Keep plan]"*).

### A.3 Weather Outdoor to Indoor swap proposal (`core_forecast`, `ST-11`)

Appears **only** when an outdoor session in the next 24 h collides with rain >= 50%, storms, ice or extreme temperature, and the `weather swap` setting is on. It is a proposal card directly under the session it concerns:

- Title: `Weather` (icon + word). Body: *"Rain 70% and 34 F at 5 PM. Swap Outdoor Run for a 45 min Peloton Zone 2 ride?"* The "based on" line states the forecast slot used.
- Buttons: `[Swap]` (primary) and `[Keep Outdoor]` (secondary), 48 px, stacked at narrow width.
- The proposal inherits the session's world marker but the replacement is labelled by its sport (`Indoor · Zone 2 ride`). An indoor replacement preserves the intended load; if load differs the Impact line says so (`0 days impact` or the delta).
- `Keep Outdoor` dismisses for this session only; the card does not return unless the forecast changes materially.
- **Degraded:** `core_forecast` missing/stale > 3 h shows nothing (the card is a convenience, never a placeholder error); the Settings toggle explains why.

### A.4 Weigh-In and EatWell fueling insight card (`core_nutrition_day`, `ST-12`)

Reads only the server-projected, read-only summary totals (`intake_kcal`, `budget_kcal`, `protein_g`, `carbs_g`, `logged_meals`, `weight_kg`, `goal_weight_kg`). Shows **at most one** insight on Today, chosen by priority: pre-long-run carb readiness (when a long session is within 36 h and logged carbs are low), then protein vs load, then weight trend. Card layout: `Fueling` heading (health accent + fork glyph), one sentence, the number it rests on, `[Open in EatWell]`.

- Examples: *"Protein 1.3 g/kg over 7 days while load is up 18%. Recovery may benefit from a little more."* / *"Long run tomorrow. Logged carbs yesterday were light. Consider adding carbs at dinner."* (always phrased as a suggestion, not an instruction).
- `[Open in EatWell]` calls `nav.open("superapp://eatwell/")` (optional scope `nav.open`; hidden if absent or `NOT_IMPLEMENTED`). It only navigates; it never logs food. Stride never shows meal notes or symptoms (D18 §1).
- **Weigh-In entry** lives in `Log` (Section B.5) and Check-in; the Today card shows the trend only, never the raw daily weight, so a water-weight blip never appears as a headline.
- **Empty:** *"No food logs yet. Log meals in EatWell to see fueling insights."* `[Open in EatWell]`. **Offline/stale:** shows the last projected day with `Updated Mon` text. The card never blocks the session actions above it.

### A.5 Check-in screen (`/checkin`) and 4-State Onset tracking (`ST-4`)

A single scrolling form, target completion < 20 s. Order: (1) Sleep quality 1-5, (2) Fatigue 1-5, (3) **Anything off?** (Onset), (4) result + proposals, (5) `Save` (sticky bottom, 48 px).

**1-2. Sleep and Fatigue:** each a `radiogroup` of five 48 px segment buttons labelled `1`..`5` with end captions (`Poor`/`Great`, `Fresh`/`Wrecked`); the selected segment is filled **and** shows a check glyph. Defaults are unset (no pre-selected answer), `Save` is allowed with both blank only when the owner taps `Skip check-in` (neutral).

**3. Onset capture** is a reusable **bottom sheet** (also opened inline from Strength and Endurance, §B.1/B.2). Steps inside one sheet, in this order (also the tab order):

| Step | Control | Options / rules |
| :-- | :-- | :-- |
| a. What does it feel like? | `radiogroup`, four 48 px cards, each icon + word + one-line definition | `Tiredness` (whole-body or muscle fatigue), `Soreness` (normal muscle ache), `Discomfort` (tightness, pinch, early warning), `Pain` (sharp, joint, stop signal). The four use four **distinct glyphs and words**; the amber `--st-attention` tint is the same family for all so colour does not encode the state |
| b. When did it start? | `radiogroup` (wrapping chips, 48 px) | `Before`, `Warm-up`, `Mid-session`, `Late`, `Post`, `Next morning`. In a workout context `Mid-session` reveals an optional numeric `Set #` (Strength) or `Mile #` (Endurance) field with a `<label>`; on Check-in the timing list omits nothing but defaults to `Next morning` or `Before` as unset |
| c. Where? | Body Map **and** Region list (§A.6) | Region, side `Left` / `Right` / `Both` |
| d. How strong? | Severity 0-10 | A `radiogroup` of eleven 48 px number buttons in two rows (0-5, 6-10), **not** a drag slider; selected shows a filled button + check glyph; `aria-label` like `Severity 7 of 10` |
| e. Flags | Two `checkbox` rows, 48 px | `Sharp` (sharp or stabbing), `Joint` (in or near a joint) |

`Save onset` returns to the caller. Multiple onsets per check-in are allowed (`Add another`, max 6 per form; a list of added rows each with `Edit` and `Remove`). Saved onsets write into `stride_readiness.regions` (check-in) or `stride_activities.onsets` / `stride_workouts.onsets` (inline), schema per SA-2026-012 §4.2. Pending writes show `Pending`.

**Clinician disclaimer (mandatory, D18 §2).** When severity >= 7, or `Sharp`, or `Joint` is set (any one is enough, and also whenever the kind is `Pain` with severity >= 7), the sheet shows, immediately under the Flags and again on the saved row and on the resulting proposal, a panel (`role="note"`, never auto-dismissed, no close button) with an info glyph and the **exact wording**:

> **If pain is sharp or lasts more than a few days, check with a clinician.**

Beneath it: *"Stride does not diagnose. Consider modifying or resting the movement that aggravates it."* The panel border uses `--st-attention` with an icon and a 2 px left bar; the glyph ring may use `--st-danger` (the one allowed red mark, because it is a safety signal, not missed work). The text itself stays `--st-text` for contrast. Proposal results map to SA-2026-012 §5: mild (1-3) keeps the session with a warm-up cue; moderate (4-6) or ACWR > 1.5 proposes an indoor swap or a 24-48 h flip; recurrence (same region >= 2x in 14 d) proposes a -25% deload plus a prehab tip; pain >= 7/Sharp/Joint proposes modifying or locking out the aggravating movement, each as `[Accept]` / `[Keep plan]`.

**Pattern awareness copy:** *"Right Achilles discomfort began around Mile 5 twice in the last 14 days. Add 5 min of calf prehab before runs? [Accept] [Keep plan]"*. Past onsets for the same region show in the sheet as a muted line `Last: Right calf, Soreness 2, 3 days ago`.

**Check-in states.** *Loading:* skeleton form. *Empty history:* no line. *Error:* inline `role="alert"` for invalid values (e.g. severity unset when a region is chosen) and a toast for save failures with the draft preserved. *Offline:* saves locally, row shows `Pending`; the proposal engine runs on-device so proposals appear offline.

### A.6 Accessible Body Map plus list picker (`ST-4`, `ST-5`)

Both representations edit the **same** selection model and stay in sync; the list is not a fallback hidden by default, it is the primary accessible path and is always in the DOM.

**Region list picker (primary for keyboard/SR):** a `<fieldset>` with legend `Where?`. A segmented control above chooses the view, in this order: `List` (default for screen readers via a `prefers`-independent setting remembered in `stride_settings`) and `Map`. List content is grouped under `<h3>`-labelled groups, each region a 48 px `checkbox`-style row (`role="checkbox"` or real `<input type="checkbox">`) with the region name, never an icon alone. Region set (v1, matches `region` field; shown as `Left`/`Right`/`Both` after the name per side-aware regions):

| Group | Regions |
| :-- | :-- |
| Head and neck | Neck |
| Upper body | Shoulder, Upper Arm, Elbow, Forearm, Wrist and Hand, Chest, Upper Back, Lower Back, Abs and Core |
| Hips and pelvis | Hip, Glute, Groin |
| Upper leg | Quad, Hamstring, IT Band |
| Knee and lower leg | Knee, Shin, Calf, Achilles |
| Foot | Ankle, Foot Arch, Heel, Toes |

Side-aware regions show a nested `radiogroup` `Left` / `Right` / `Both` (48 px) once checked; midline regions (Neck, Chest, Upper Back, Lower Back, Abs and Core) show no side control. Selected rows show a check glyph and `aria-checked="true"`; the live summary beneath the list (`aria-live="polite"`) reads *"Selected: Right Achilles"*.

**SVG Body Map (secondary, pointer and touch):** an inline `<svg role="group" aria-label="Body map. Use the region list for keyboard and screen reader access.">` with a `Front` / `Back` toggle (two 48 px buttons, `aria-pressed`). Front shows quads, shins, chest, abs, shoulders, knees, feet; Back shows hamstrings, calves, Achilles, glutes, lower back, upper back, heels. Each region is a `<path>` wrapped in a `<g>` with `tabindex="0"`, `role="checkbox"`, `aria-checked`, `aria-label="Right calf"`, handling `Enter` and `Space`. Left/Right is anatomical (the figure's right is the owner's right) and is **printed as `L` and `R` letters on the silhouette** so side is not inferred from position alone. Hit areas are padded invisibly to >= 48 x 48 px (touch overlay shapes, not visual enlargement); adjacent small regions (toes, heel) that cannot reach 48 px at 360 px use the list instead and the map shows a `More regions in List` link. Selected regions get a **pattern fill** (diagonal hatch) plus a 3 px outline, never colour alone; focus shows the `--st-focus` 3 px ring on the path. Tab order on the map is head-to-toe, left side of the figure first then right, matching list order, and `Esc` leaves the map group.

**Body Map states.** *Loading:* outline silhouette only. *Empty:* no selection, summary reads *"Nothing selected"*. *Error:* if SVG fails to render, the list alone is shown with a toast. *Reduced motion:* no pulse or zoom on select.

---

## Section B. Distinct Strength vs Endurance Running Worlds

`Log` (`/log`) opens a two-tab view (`role="tablist"`: `Strength`, `Endurance`, each tab 48 px, arrow-key navigation, `aria-selected`). A third text link `Weigh-In` is below the tabs (§B.5). The tab remembers the last used. Opening from a session card goes straight to the right tab with the session pre-selected.

### B.1 Strength Logger (`ST-9`, Top Priority)

**Template picker (`Strength` tab, no active workout).** A list of 48 px+ rows: the three pre-seeded marathon-runner durability templates (*Lower Body & Posterior Chain*, *Upper Push/Pull*, *Runner's Core & Single-Leg Stability*) then the owner's custom templates and `New template`. Each row shows the last-done date and exercise count. **Empty (no custom):** the three seeds always exist, so the list is never blank.

**Active workout screen.** Header: template name, elapsed timer is **not** shown (no pressure). Body: one **exercise card** per exercise, in template order, each laid out as:

```text
┌───────────────────────────────────────────┐
│ Romanian Deadlift                [Cue ▾]  │  name (h3) + cue toggle 48px
│ Soft knees, hinge hips straight back,     │  1-line Form & Muscle-Isolation cue
│ bar tight to shins - load hamstrings.     │
│ Last: 3x8 @ 135 lb  ->  Try 140 lb        │  progression cue (calm)
│  Set 1   [ 8 ] reps  [ 135 ] lb  RPE [7]  │  prepopulated, editable
│  Set 2   [ 8 ] reps  [ 135 ] lb  RPE [7]  │
│  Set 3   [ 8 ] reps  [ 135 ] lb  RPE [ ]  │
│  [+ Set]  [Use 140 lb]  [Log onset]       │
└───────────────────────────────────────────┘
```

1. **Prepopulation (the speed feature).** On open, every exercise is filled with the **exact sets, reps, load and RPE from the last completed session** of that template/exercise. Prefilled values are real input values (selectable, editable) but marked by a small `From Mon` source label so the owner knows they are carried forward and not yet confirmed; a set row becomes `Done` only on tap of its `Done` toggle (48 px, check glyph + word `Done`). Under 2 minutes of normal use means: open, tap `Done` per set, finish. First time ever: fields are empty with placeholder text from the template's target (`3 x 8`).
2. **Double-progression cue (inline, calm).** A single line under the Form cue: *"Last: 3x8 @ 135 lb (RPE 7) -> Try 140 lb or 3x9"*. Rules shown to the owner (`Why?` disclosure, 48 px): *"Previous session RPE was 8 or lower with no pain or discomfort on this movement, so a small step is suggested."* The cue offers `Use 140 lb` / `Use 3x9` buttons that fill the set rows; it never auto-applies. **Pain/discomfort guard:** if the last session flagged `Discomfort` or `Pain` on this movement, or a current onset is open for its region, the line instead reads *"Hold at 135 lb this time."* with the reason, and **no** progression button is shown (`ST-9`: never push load when pain/discomfort flagged). Units follow `stride_settings` (`lb`/`kg`); steps are `+2.5-5 lb` or `+1 rep`.
3. **Form & Muscle-Isolation cue per exercise.** One line (<= 120 chars), always visible by default (collapsible via `Cue ▾`, remembered), text-only (zero video, 100% offline), e.g. *"Single-Leg Calf Raise: 3-sec slow lower off step, pause at bottom. Isolates soleus and Achilles for marathon durability."* Custom exercises get an `Add a cue` text field (max 120, `maxlength`, labelled). The cue is `--st-muted` on `--st-surface` and must meet 4.5:1; it wraps, never truncates.
4. **Inline onset capture.** `Log onset` on every exercise card opens the same Onset sheet (§A.5) pre-set to `Timing: Mid-session`, `Set #` prefilled with the current set, and the region guessed from the exercise (e.g. RDL suggests Hamstring/Lower Back, as an unselected hint). The saved onset appears as a compact chip on the card (`Discomfort · Right hamstring · Set 3 · 4/10`, icon + words) and immediately re-evaluates the progression cue.
5. **Finish.** `Finish workout` (sticky, 48 px). Summary sheet: total sets, volume, any progression accepted, onsets recorded, with `Save`. Saved offline-first with `Pending`. A `Discard` text button asks inline (no `confirm()`): a two-step button (`Discard` becomes `Tap again to discard` for 4 s, announced via live region).

**Strength states.** *Loading:* skeleton exercise cards. *Empty:* first-time template with empty rows and the `3 x 8` placeholder hint. *Error:* invalid load (non-numeric, > 2000 lb) is an inline `role="alert"` message tied by `aria-describedby`, save failure is a toast with the draft retained. *Offline:* fully functional, `Pending`.

### B.2 World-Class Endurance Running and Cardio (`ST-10`)

**Manual-first 2-tap Quick-Log (`Endurance` tab, default).** A grid of seven 48 px+ template buttons (two per row at 360 px, wrapping): `Easy Run`, `Long Run`, `Tempo / Threshold`, `Intervals`, `Peloton PZ Ride`, `Peloton Recovery Ride`, `Core & Mobility`. **Tap 1:** pick a template (pre-fills sport, category, planned zone, last-used distance/duration, shoe). **Tap 2:** `Log it` saves with the prefilled/planned values (distance or duration, then `Save`). A `Details` disclosure reveals the full cardio form for the owner who wants more; Quick-Log never requires a field beyond duration or distance.

**Cardio detail form** (single column, every field a labelled `<input>` with a unit suffix; optional fields grouped under `More metrics`): Date/time, Duration, Distance, Avg HR, Max HR, **Cadence (spm)**, Elevation (optional), Shoe (select from `stride_settings.shoes`), RPE, Notes (<= 200 chars), optional Running dynamics (`Ground contact ms`, `Vertical oscillation cm`, `Stride length m`), optional Power (`W`) and Output (`kJ`). The contextual cue line sits at the top of the form and changes with run type (*Easy Run: "Conversational pace, tall posture, quick light steps"*; *Long Run: "Practice fueling every 35-40 min, relax shoulders late"*).

**Endurance metrics panel (on the run detail and the `Endurance` tab header),** each metric a card with a value, a one-line plain-language read and a trend glyph that is also text (`up`, `down`, `steady`). Required cards and wording:

| Metric | Display | Reading rule |
| :-- | :-- | :-- |
| **Cadence (`spm`)** | Value, 4-week sparkline, note | Guidance band `170-185 spm`; late-run drop note: *"Cadence eased about 6 spm in the last 3 mi."* Neutral tone, not a fault |
| **VO2 max / VDOT and marathon pace gap** | `VDOT 46 · Marathon pace equivalent 3:55` and `Gap to Boston 2028 BQ pace: 0:48 per mi (estimate)` | Manual or Garmin VO2 max, or VDOT estimated from a timed run/race; the gap vs the Boston target in `stride_goals.target`; progress shown as a bar with a text value |
| **Aerobic efficiency / cardiac drift (`Pa:Hr`)** | `Decoupling 3.8%` + `Strong aerobic base` / `Building` | `< 5%` reads as strong; otherwise *"Pace per heartbeat faded in the second half."* Shown for runs >= 60 min |
| **HR zones and 80/20 split** | Stacked horizontal bar Z1-Z5 for the week and a headline `82% easy / 18% hard` | **Pattern + label**: each zone segment has a visible `Z1`..`Z5` text and a distinct hatch; the easy (Z1-Z2) vs hard (Z3-Z5) total is also text. Calm note if hard > 25%: *"A bit more easy running would protect your base. (Suggestion)"* |
| **Running dynamics (optional)** | Small table `GCT`, `VO`, `Stride length`, `Power`, `Output` | Hidden entirely when no data (no empty zeros) |
| **Shoe mileage tracker** | Row per pair: name, `Miles 312 / 450`, linear gauge with text | Wear note from ~350 mi: *"Approaching typical wear. Consider rotating a new pair."* Calm, amber icon, never red; `Retire` and `Add shoes` actions 48 px |
| **Run form cues** | The single line described above | Offline text, per run type |

**Secondary Garmin / Peloton file import (de-emphasised, below the Quick-Log under `Import a file`, a text button).** Flow: `files.pick` (optional scope `files.read`, hidden if unavailable) accepts Garmin CSV/TCX/GPX/FIT and Peloton `workouts.csv`; a **review screen** (never auto-saves) lists parsed sessions with a summary line at the top:

> **Found 14 · 9 already in Stride · 2 merged**   (copy pattern: `Found N · M already in Stride · K merged`)

with the count words written out for screen readers (*"Found 14 sessions, 9 already in Stride, 2 merged"*). Below, a list of the new sessions (checkbox per row, all checked by default; sport glyph + word, date, distance/duration), then rows `Merged with an existing run` (read-only, with the fields kept: HR/power/cadence/class) and `Already in Stride` (collapsed). Buttons: `Import K new` (primary, shows the exact number) and `Cancel`. Re-import is idempotent so the second review shows `Found 14 · 14 already in Stride · 0 merged` and `Import 0 new` disabled with reason. **Error:** hostile/malformed/oversized file shows a toast *"That file couldn't be read. It may be damaged or too large."*, no partial import (`T-104`). **Empty parse:** *"No sessions found in this file."* Never shows file contents beyond the parsed fields; all strings via `textContent`.

**Endurance states.** *Loading:* skeleton metric cards. *Empty (no runs):* each metric card shows its definition and `Log your first run to see this`, never `NaN` or zero. *Not enough data* (e.g. fewer than 3 runs for the gap) states how many more are needed. *Error/offline:* as §0.5.

### B.3 Trends and the EatWell Bridge (`/trends`, `ST-3`, `ST-12`)

A scrolling screen of cards; each has a visible `<h2>`, a text summary first, and the chart second (every chart has a text equivalent: a `<table>` visually hidden but available, or the stated numbers).

1. **Training load (fixed 28-day ACWR).** Heading `Training load`. **Under 21 days of history show only the text `Building baseline`** with a muted sub-line *"Needs 21 days of logging. 9 days so far."* and a progress bar `9 of 21 days`, never a ratio or a gauge. At >= 21 days: the ratio (`1.12`), a band label with icon + word (`Steady`, `Building`, `High`) and a one-sentence read (*"Your 7-day load is about 12% above your 28-day average."*). `High` (> 1.5) is amber with an info glyph and attaches the standard proposal; it is never red. Chart: a 28-day bar series (7-day window highlighted by an outlined bracket plus the word `Last 7 days`).
2. **Weight trend and weeks to goal.** Heading `Weight`. A **7-day** and a **14-day** smoothed line (selected with a two-button toggle `7 days` / `14 days`, `aria-pressed`), raw daily points as faint dots. Headline text: *"14-day trend 168.4 lb, down 0.6 lb/week. About 11 weeks to goal race weight 160 lb (estimate)."* Single-day swings are not headlined (*"Daily weigh-ins vary with water; the trend smooths them."* as a muted tip once). Needs >= 7 data points; otherwise *"Add a few more weigh-ins to see a trend."*
3. **Protein vs training load.** Heading `Protein and load`. Two-row text-first comparison: `Protein 1.3 g/kg (7 days)` and `Load +18% vs last week`, plus a calm cue when protein is low on a heavy week (*"Heavy week with lighter protein. A little more can aid recovery."*). Chart optional (paired bars with value labels).
4. **Long-run carb readiness** (when a long session is upcoming): the same cue as §A.4.
5. **`Open in EatWell` button.** A 48 px secondary button at the bottom of the Fueling cards and at the end of this screen, text exactly `Open in EatWell`, calling `nav.open("superapp://eatwell/")`. It is **navigation only** and says so in its accessible description (*"Opens EatWell. Stride does not log food."*). Hidden if `nav.open` is not granted or not implemented; when hidden, the cards still read fully without it.
6. **Also here:** VO2/VDOT trend (from `stride_physiology`) and the 80/20 weekly history as additional cards on the same pattern.

**Trends states.** *Loading:* skeleton cards. *Empty:* each card's own explanatory copy, never a blank chart frame. *Error/offline:* last computed values with `Updated <day>`; `core_nutrition_day` offline reads the local mirror. No chart ever animates beyond `--st-motion`.

### B.4 Plan (`/plan`)

Brief only (not a ST item beyond `ST-3`): a vertical list of weeks (current first), each a card with seven day rows (`Mon`..`Sun`) showing session world markers and `Rest`. Each day row is a real button opening that session with `Flip`/`Swap`/`Skip` controls and the same Impact line as §A.2. The phase banner names `Aerobic Base & Durability` -> `Stepping-Stone Milestones` -> `Marathon Build` -> `Peak` -> `Taper`; build caps (5-10% weekly) and deload weeks are shown as labelled `Deload week` chips (icon + text), never as errors. No drag-and-drop in R1 (touch drag is inaccessible); moving is always via the `Pick Day` list.

### B.5 Weigh-In (`/log` → `Weigh-In`)

Manual entry in `Log`: Weight (`lb` or `kg` per settings), optional body fat %, skeletal muscle, BMR, `Attach Fit Profile image` (optional scope `files.write`, hidden if absent) and Date. Saves to `stride_body_comp`. After saving, the confirmation is *"Saved. Today's weight feeds your trend."* The raw value is never echoed into the Today glance (D18 §1). No judgemental language about weight; the trend card is the only interpretation.

---

## Section C. Input Model and Accessibility Contract

Primary input model for Stride: **touch (phone)**, with every element reachable by keyboard / D-pad and screen reader (`project-profile.md` §1, SA-U1..U5, HB-A11Y-02).

### C.1 Focus / navigation order (every interactive element)

Rule: **DOM order = visual order = tab order.** No positive `tabindex`; `tabindex="0"` only on the SVG region paths. Sheets trap focus, move focus to the sheet heading on open, return focus to the invoking control on close, and close on `Esc`/Android Back.

| Screen | Focus order (first to last) |
| :-- | :-- |
| **App chrome** | Back/Close (if shown) → current screen content → bottom bar `Today`, `Check-in`, `Log`, `Plan`, `Trends` (left to right). The bar is last in the DOM so content is reached first |
| **Today** | 1 Horizon `Marathon pace gap` link → 2 Readiness `Check in` / `Change` (and its `Accept` / `Keep plan` if present) → 3 Session card: `Log it` → `Flip to Tomorrow` → `Swap with Rest Day` → `Pick Day` → `Skip` → (Impact line is not focusable text; read via `aria-describedby`) → 4 Weather proposal `Swap` → `Keep Outdoor` → 5 Fueling `Open in EatWell` → bottom bar |
| **Check-in** | Sleep 1..5 → Fatigue 1..5 → `Add onset` → (each saved onset: `Edit`, `Remove`) → proposal `Accept` / `Keep plan` → `Skip check-in` → `Save` |
| **Onset sheet** | Close → Kind (4 radios, arrow keys move within, `Tab` leaves) → Timing (6 radios) → `Set #`/`Mile #` field (if shown) → view toggle `List`/`Map` → region list (head to foot) → side radios of the checked region → *(Map view only: `Front`/`Back` toggle → regions)* → Severity 0-10 → `Sharp` → `Joint` → clinician note (non-interactive, read via live region on appearance) → `Save onset` |
| **Strength Logger** | Template name/back → for each exercise in order: `Cue` toggle → progression `Use ...` button(s) → `Why?` → each set row (`reps`, `load`, `RPE`, `Done`) → `+ Set` → `Log onset` → next exercise → `Finish workout` |
| **Endurance** | Tabs → 7 template buttons (row-major) → `Details` → form fields in reading order (More metrics after) → `Save` → metric cards (focusable only if they contain a link/button) → `Import a file` |
| **Import review** | Summary (heading, not focusable) → session checkboxes (top to bottom) → `Import K new` → `Cancel` |
| **Trends / Plan** | Page heading → card by card: toggles (`7 days`/`14 days`) → table-toggle links → `Open in EatWell`. Plan: week cards → day rows (Mon to Sun) → session actions |

Arrow keys: `radiogroup` and `tablist` use roving `tabindex` with Left/Right (Up/Down) arrows; Home/End jump. The Body Map is **one** tab stop group entered with `Tab`, traversed with `Tab` (paths in order, not arrow roving), so keyboard users never get stuck.

**Focus visibility (always).** `:focus-visible { outline: var(--st-focus-width, 3px) solid var(--st-focus); outline-offset: 2px }` on every button, link, input, radio, checkbox, tab and SVG path; never `outline: none`. On a D-pad (Google TV) the same outline is the focus state; there is no hover-only affordance. The outline colour must achieve >= 3:1 against the adjacent surface in both themes (WCAG 1.4.11).

### C.2 Targets and spacing

All interactive controls, including Day-Flip buttons, Severity numbers, `Done` toggles, region rows, chips and bottom-bar items, are **>= 48 x 48 px** (`--st-tap`) with >= 8 px between adjacent targets. Inline text links (e.g. `Why?`, `Retire`) are padded to a 48 px hit area. Dense numeric inputs (set rows) wrap onto two lines rather than shrink below 48 px at 360 px.

### C.3 Reflow, zoom and layout

- Works at **360 px** wide with **no horizontal scroll**, including at **130% font scale** (and 200% text resize per WCAG 1.4.4); long cues and impact lines wrap, never truncate or ellipsise essential text. Set rows reflow from one line to a labelled stack; the Day-Flip group wraps two-up then one-up; the HR-zone bar's labels stack beneath it.
- Units: `rem` for type, no fixed-height text containers, `min-height` not `height` on buttons and cards.
- Landscape / tablet: single column capped at 560 px (as EatWell); `formFactors: ["phone"]` in R1 (tablet not designed).
- Bottom bar respects the safe-area insets and the shell edge dead zone for swipe content.

### C.4 Contrast and themes (WCAG 2.1 AA, Light and Dark)

Required minimums, **both** themes, verified by the token-file contrast test (Jules) and the axe run (Russ): body and muted text >= 4.5:1 on `--st-surface` and `--st-surface-2`; large text (>= 18.66 px bold or 24 px) >= 3:1; icons, the focus ring, input borders, unselected chip borders, the Body Map region outlines and chart marks >= 3:1 (1.4.11); `--st-accent-text` on `--st-accent-fill` >= 4.5:1; `--st-attention` and `--st-danger` as **text** on any surface >= 4.5:1 (or the text stays `--st-text` and only the border/icon carries the tint, which is the default in this brief). Theme follows `ctx.theme` (`document.documentElement.dataset.theme`) with `color-scheme: light dark`. Playwright runs axe in Light and Dark with `reducedMotion: 'reduce'` over Today, Strength, Endurance, Plan, Trends, Check-in and the Onset sheet (`ST-5`).

### C.5 Non-colour-only signalling

Every state or category is conveyed by **icon + word (+ pattern where graphical)**, with colour as reinforcement only:

| Signal | Non-colour cue |
| :-- | :-- |
| Strength vs Endurance | Barbell vs shoe glyph and the written word on every session card, row and log entry |
| Onset kind (4 states) | Four distinct glyphs and the kind word on every chip and row |
| Severity | The numeric value and `n/10` text; band words `Mild`, `Moderate`, `High` |
| Readiness / load bands | Icon + word (`Good to go`, `Take it easy`, `Consider modifying`; `Building baseline`, `Steady`, `Building`, `High`) |
| Pending, Done, Moved, Skipped, Not done | Icon + word on a chip (`Pending`, `Done`, `Moved to Thu`, `Skipped`, `Not done`) |
| Selected option (radio/chip/region) | Check glyph + filled state; map regions use hatch pattern + outline |
| HR zones | Text labels `Z1`..`Z5` + hatch patterns, plus the easy/hard percentage as text |
| Impact estimate | The word `Estimate` and the numbers; no colour semantics |
| Errors | Icon + `role="alert"` text next to the field (the only place `--st-danger` carries meaning) |

### C.6 Screen reader and semantics

Semantic HTML first: one `h1` per screen, ordered headings, `<nav>` for the bottom bar, `<fieldset>`/`<legend>` for groups, a `<label>` for every input, `role="radiogroup"`/`role="tablist"` per ARIA authoring practices. Live regions: a single `role="status"` / `aria-live="polite"` toast region for confirmations, Undo prompts and sync notices (SA-U2); `role="alert"` only for inline validation errors. Charts have text summaries and hidden data tables; the Body Map has the full list alternative (Section A.6); icons are decorative (`aria-hidden="true"`) when a word sits beside them. Touch exploration (TalkBack) reads each Day-Flip button with its Impact description before activation. Sheets are `role="dialog"` with `aria-modal="true"` and an `aria-labelledby` heading.

### C.7 Motion

All transitions <= 0.2 s (`--st-motion`); under `prefers-reduced-motion: reduce` they become 0 s: no slide-in sheets, no progress animation, no chart draw-on, no skeleton shimmer, no focus-ring animation. Haptics (optional scope `device.haptics`) fire once on `Done`, `Swap` and `Save` and never on errors; absent scope is silently skipped.

### C.8 Security and platform rules the design must not violate

- **Zero `innerHTML`** / `outerHTML` / `insertAdjacentHTML`; zero `alert` / `confirm` / `prompt` (lint errors, `AGENTS.md` rule 8). All text (names, notes, cues, file-derived strings) via `textContent`; SVG built with `createElementNS`. Confirmations are inline two-step buttons, toasts or `Undo`, never dialogs from the browser.
- No network, storage or non-SDK imports (sandbox CSP, design guide §4); one self-contained `index.html` (inline JS/CSS, data-URI SVG, `system-ui` fonts) within the 600 KB gzip budget (`ST-1`).
- Deep links (`/today`, `/checkin`, `/log`, `/plan`, `/trends`) only navigate or prefill; route parameters are untrusted text (`T-66`, `T-67`). `Accept`, `Swap`, `Skip` and `Import` always require a tap.
- Logs (`sys.log`) carry counts and ids only, never HR, weight, calories, pain text or region names (D18 §1, `T-105`).
- Optional scopes (`device.health.read`, `files.read`, `files.write`, `device.haptics`, `nav.open`) degrade by hiding the dependent control; `core_forecast` / `core_nutrition_day` absence hides or empties the dependent card.
- Not medical advice: the clinician note (A.5) and `Estimate` labels (A.2) are non-negotiable copy (D18 §2).

### C.9 Design acceptance checklist (for Russ, Jules and Jane)

- [ ] Today shows horizon, readiness, session and flip controls without scrolling at 360 x 640 px; Check-in to `Save` is reachable in < 15 s (`ST-8`).
- [ ] No red appears on missed, skipped, unfinished or late work; no `MISSED`/`OVERDUE` strings exist in the bundle (E2E text assertion).
- [ ] Day-Flip shows `0 days impact` for within-week moves and a labelled `Estimate` delta for Skip, announced before activation (`ST-11`).
- [ ] Strength opens prepopulated from the last session; progression cue and Form cue render per exercise; cue is withheld when pain/discomfort is flagged (`ST-9`).
- [ ] Quick-Log saves in 2 taps; cadence, VDOT gap, `Pa:Hr`, 80/20, shoe mileage and run cues render; import review shows `Found N · M already in Stride · K merged` (`ST-10`, `ST-2`).
- [ ] ACWR shows `Building baseline` under 21 days; weight trend 7/14-day and weeks-to-goal; `Open in EatWell` navigates only (`ST-3`, `ST-12`).
- [ ] Onset capture covers 4 kinds x 6 timings x L/R x 0-10 + Sharp/Joint, via Body Map **and** list; clinician wording appears exactly for severity >= 7 / Sharp / Joint (`ST-4`).
- [ ] Focus order matches §C.1 for every screen; focus ring visible on every control; every target >= 48 px; every badge readable without colour.
- [ ] axe-core clean in Light and Dark with reduced motion; no horizontal scroll at 360 px / 130% font (`ST-5`).
- [ ] Zero `innerHTML`; `pnpm check` and `pnpm test:e2e` pass.

### Open points for Nick / Jane

1. **Token proposals:** none. If Jane prefers a dedicated Stride accent distinct from the shell accent, that is an additive token and would bump the token set (v2.3.0 → v2.4.0); this brief assumes reuse of existing roles.
2. **Region granularity:** the v1 region list (§A.6) is a proposal; changing it is cheap before S2 starts and expensive after data exists.
3. **Skip impact numbers** are produced by Jules's `goalImpact()` (`impact.test.ts`); the strings in §A.2 are examples of tone and format, not fixed values.
