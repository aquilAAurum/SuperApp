# Feature Name: EatWell v2 — Precision Gut Health, Stride Fueling & Ecosystem Sync

- **Feature ID:** SA-2026-019
- **Doc ID:** D02 (PRD) · **Producer:** Qz (`gemini-antigravity`) · **Consumers:** Anansi (D03), Mara (D04), Priya (D18), Russ (D09), Jules, Jane
- **Version:** 1.0 · **Status:** Approved (Nick, 2026-12-08 — `EW-Q1..EW-Q4` locked; Zero APK in Phase 3 Sprint P3-3) · **Date:** 2026-12-08 (EST)
- **Subapp id:** `eatwell` (`1.1.1`; Addendum A §4)
- **Depends on:** SA-2026-008 (EatWell R1/R2), SA-2026-011 (Weather), SA-2026-012 (Stride v1.0 & `core_training_day` projection), SA-2026-016 (Recipe Book `core_recipes`).

---

## 1. Goals & Locked Decisions (`EW-Q1..EW-Q4`)

Upgrade EatWell from a standalone food logger into Supra's unified nutrition & digestive-intelligence hub tightly integrated with **Stride** (Boston Marathon 2028), **Weather & Air Quality**, **Calendar**, and **Recipe Book**:

- **`EW-Q1` (Spotlight Nutrients):** Pin **`Added Sugar`**, **`Sodium`** (with dynamic sweat headroom on long/warm Stride run days), and **`Fiber`** (auto-adjusted for Gentle Mode flares & pre-long-run days) right beneath macros on Today, with `Potassium`, `Saturated Fat`, and `Caffeine` in the Nutrient drawer.
- **`EW-Q2` (Caffeine Cutoff):** Auto-track `caffeine_mg` + timestamp on coffee/tea/soda/energy drinks (`2:00 PM` cutoff) to correlate with next-morning Stride sleep quality and gut reflux/urgency.
- **`EW-Q3` (Environmental Allergen Feed):** Add free, zero-key **Open-Meteo Air Quality** (`https://air-quality-api.open-meteo.com/v1/air-quality`, fixed host, zero PII — `T-113`) to the Mini PC weather hook for Milford Tree/Grass/Weed Pollen, Mold, and US AQI / PM2.5.
- **`EW-Q4` (Electrolyte Quick-Picks):** Upgrade Water tile into **Hydration** (`+8 oz Water` + 1-tap `+ Electrolyte` defaulting to `BodyArmor Flash I.V.`, `BodyArmor`, `BodyArmor Lyte (with FODMAP polyol/erythritol warning)`, `Liquid I.V. / Nuun`, plus custom drinks) — counting 100% toward fluid while auto-logging calories, sugar, sodium, potassium, and FODMAP flags in one tap.

---

## 2. Functional Requirements (`EW-1..EW-10`)

### 2.1 Timestamped Multi-Entry Gut Health & 3-Window Lag Correlation (`EW-1`, `EW-2`)
- **Multiple Timestamped Entries Per Day (`EW-1`):** Replace single-day check-in UX with `+ Log gut event` + a compact chronological daily timeline (`8:15 AM`, `2:40 PM`, `7:30 PM`, 12h time).
- **Best-in-Class Clinical Elements:**
  - **Bristol Stool Scale (1–7)** logged per bowel movement (optional, never forced when logging bloating/reflux only).
  - **Expanded Symptoms (0–10):** `Pain / Cramps`, `Bloating`, `Gas`, `Urgency`, **`Reflux / Heartburn`**, `Nausea`, **`Fatigue / Brain Fog`**.
  - **Context & Meds Chips:** `High Stress`, `After Run / Workout`, `Caffeine`, `Alcohol`, plus Medications/Supplements (`NSAID / Ibuprofen`, `Antacid`, `Probiotic`, `Digestive Enzyme`).
- **Multi-Window Food Lag Engine (`EW-2`):** Upgrade `findSuspects()` from one `4–30 h` bucket into **3 biological lag windows**:
  - **Fast (`0.5–4 h`):** reflux, fat/dairy intolerance, caffeine, sugar alcohols (erythritol/sorbitol), runner's gut.
  - **Mid (`4–16 h`):** FODMAP fermentation (fructans, GOS, polyols, lactose, fructose).
  - **Delayed (`16–36 h`):** colonic transit & Bristol stool shifts.
- **Clinician-Ready Export (`EW-9`):** 1-tap 14-day / 30-day Markdown/CSV summary (timestamped meals, Bristol distribution, symptoms, top food + environmental correlations).

### 2.2 Environmental & Lifestyle Confounder Isolation (`EW-3`, `T-113`)
Automatically stamp each logged gut event with read-only local Supra context (zero manual typing):
- **Barometric Pressure & 24h Pressure Drop** (from existing `weather-core.js:373` `barometricPressure`).
- **Heat & Humidity** (from `core_forecast`).
- **Tree / Grass / Weed Pollen, Mold & US AQI / PM2.5** (from new zero-key Open-Meteo Air Quality fetch in `weather-core.js`, stored in read-only `core_air_quality`, `SERVER_DERIVED` in `ops.js`).
- **Stride Cross-Context:** `sleep_q` / `sleep_min` & any intense/long run within the prior 6 hours (`core_training_day`).
- **Calendar Stress Proxy:** Heavy meeting-day indicator (`> 5h` calendar events in `core_agenda`).

### 2.3 Remove Exercise Tracker → Clean Stride ↔ EatWell Bridge (`EW-4`, `T-114`)
- **Remove from EatWell:** Remove the standalone `Exercise` tile (`main.ts:346`) and any manual workout entry inside EatWell. **Stride owns all exercise, strength, cardio, and sleep/readiness.**
- **Read-Only `core_training_day` Projection (Stride → EatWell):**
  - PocketBase hook projects Stride's canonical `stride_activities` + `stride_readiness` + `stride_goals` into server-derived read-only `core_training_day` (`date`, `active_kcal`, `session_kind`, `session_summary`, `recovery_state`, `protein_g_per_kg`, `sleep_q`, `sleep_min`, `tomorrow_long_run_min`; `null` client write rules + `SERVER_DERIVED` in `ops.js`).
  - EatWell uses `core_training_day` to adjust active-burn calories (replacing raw Health Connect add-back without double counting), bump protein floor on strength/recovery days, surface evening pre-long-run carb/fiber cues, and flag short-sleep days.

### 2.4 Goal-Aligned Nutrient Caps & Floors (`EW-5`)
- **Caps (Reduce):** `Added Sugar` (≤ 25–36 g/day; **excludes** carbs explicitly tagged `Intra-run fueling` during > 60 min runs), `Sodium` (≤ 2,300 mg base, automatically adding **+500 to +1,000 mg** sweat headroom on long/hot Stride runs + user sweat-rate setting `Low`/`Average`/`Salty Sweater`), `Saturated Fat` (≤ 20 g), `Caffeine` (≤ 300–400 mg, `2:00 PM` cutoff).
- **Floors (Hit):** `Protein` (1.6–2.0 g/kg goal weight), `Fiber` (28–38 g/day; shifts calmly to low-residue ceiling in **Gentle Mode** or 18–24 h before a Long Run), `Potassium` (3,400 mg).

### 2.5 Hydration & Electrolyte Drinks (`EW-6`)
- Unified **Hydration** tile: 1-tap `+8 oz Water` + `+ Electrolyte` quick-picks (`BodyArmor Flash I.V.`, `BodyArmor`, `BodyArmor Lyte` with automatic erythritol/polyol FODMAP flag, `Liquid I.V. / Nuun`, custom).
- One tap credits 100% fluid volume AND logs calories, added sugar, sodium, potassium, and FODMAP flags cleanly.
- Context cue recommends sodium-forward electrolytes on > 60 min Stride runs or heat index > 75°F; plain water remains default on rest/easy days.

### 2.6 Smart 5-Tier Food Library Ranking (`EW-7`)
Deterministic priority ranking in food search (`subapps/eatwell/src/foods.ts` & `main.ts`):
1. **Tier 1:** Active **Shopping List (`eatwell_groceries`)** & **This Week's Meal Plan (`eatwell_plan`)** (`In pantry / list` badge).
2. **Tier 2:** **Previously Logged / Frequent Foods** (recency + frequency + meal-of-day affinity) & custom `eatwell_foods`.
3. **Tier 3:** **Saved Recipe Book (`core_recipes`)**.
4. **Tier 4:** Built-in SR28 Starter Database.
5. **Tier 5:** Online USDA / OpenFoodFacts barcode lookup (explicit tap only).

### 2.7 Supra Ecosystem Value-Adds (`EW-8`)
- **Pre-Run / Post-Run Fueling Cards** timed to Today's Stride calendar event.
- **1-Tap `+ Restock`** on any logged food row → appends directly to EatWell Shopping List (`Target` / `Shaw's` ready).
- **Calendar-Aware `"Dinner Out / Gathering"` Mode** (calmly suggests lighter, flare-safe lunch when Today shows an evening dinner out or Recipe Book gathering).
- **Caffeine-to-Sleep Correlation** (post-2:00 PM caffeine vs next-morning `core_training_day.sleep_q`).
- **1-Tap `"Usual Breakfast / Same as Yesterday"`** quick copy.

---

## 3. Data Contract (`server/pb_migrations/1767000000_eatwell_v2.js`)

- **Extend `eatwell_symptoms`:** `bristol` (1–7), `scores` (adding `reflux`, `fatigue`), `context_tags` (JSON: stress, after_run, caffeine, alcohol, meds/supplements), `env_snapshot` (JSON: pressure_hpa, pressure_delta_24h, temp_f, humidity, pollen_level, aqi, sleep_q, run_within_6h).
- **Extend `eatwell_entries` / `eatwell_foods` / `eatwell_water`:** `added_sugar_g`, `potassium_mg`, `sat_fat_g`, `caffeine_mg`, `intra_run` (bool), `drink_kind` (`water` | `electrolyte` | `electrolyte_zero`).
- **Extend `eatwell_settings`:** `spotlight_nutrients` (default `['added_sugar_g', 'sodium_mg', 'fiber_g']`), `nutrient_targets` (JSON caps/floors), `sweat_rate` (`low` | `average` | `salty`), `caffeine_cutoff_hour` (default `14`).
- **New server-derived read-only collections (`null` client write rules + `SERVER_DERIVED` in `ops.js`):**
  - `core_training_day` (projected from Stride `stride_activities` + `stride_readiness` + `stride_goals`).
  - `core_air_quality` (projected by `weather.pb.js` from Open-Meteo Air Quality: `date`, `us_aqi`, `pm25`, `pollen_tree`, `pollen_grass`, `pollen_weed`, `mold`, `pressure_hpa`, `pressure_delta_24h`).

---

## 4. Addendum A: EatWell 1.1.0, Nick's phone feedback (2026-12-12, `EW-11..EW-17`)

Subapp-only change (Zero APK, ADR-009: ships through `published/`). No change to the shell, SDK, server or Android project. Where an item needs one, it is listed under §4.3 as a blocker instead.

### 4.1 Requirements

| ID | Nick's request | Built in 1.1.0 |
| :-- | :-- | :-- |
| **EW-11** | Standard hydration amount is 12 oz of water | One tap of **+12 oz Water** logs 355 ml (`waterStep`; 355 ml in metric too). Stored rows keep their own `ml`, so older 8 oz taps are unchanged. Supersedes the "+8 oz" in `EW-Q4`/§2.5. |
| **EW-12** | Logging a meal from an Agenda item must be searchable, using the existing SKU/UPC lookup, ranked recent → shopping list → rest | Supra Today's meal slots open `superapp://eatwell/add?meal=<meal>` (shell `Today.svelte`). A `/add` link with **only** a meal now opens the searchable **Add to <meal>** sheet (`addRouteMode`). A link with `name` or `kcal` still opens Quick add, unchanged. Opening a link never writes (T-66). When logging, results are ordered **Recent / Frequent → In pantry / list → Recipe Book → Starter DB**, and a food that is in both shows once, under Recent (`LOG_ORDER`, `rankFoods({ recentFirst })`). Planning a meal keeps the EW-7 order (list first). Typing 8–14 digits offers **Look up UPC** through the existing `food.lookup`. Shopping List items the food catalog doesn't know are still listed: with a UPC they go to the lookup, otherwise to **Create a food** with the name filled in. |
| **EW-13** | Don't snap back to the top after entering food; portions as pieces and household sizes, with oz/g second | **Scroll:** the first sheet records the tab, its scroll offset and the meal card it came from. Closing the last sheet restores the offset, brings that meal card into view and focuses its **Add** button (`id="add-<meal>"`, so later re-renders keep the focus). **Portions** (`portions.ts`): foods logged by weight offer household units first. Meat, fish and tofu get `1 sm piece (1 oz)`, `1 med piece (3 oz)` and `1 lg piece (6 oz)`. Then come the food's own SR28 or package-label measures. Then `1 serving (½ cup)`, when only other cup sizes exist. The weight is secondary: oz for imperial, g for metric. Diary and plan rows read `2 eggs (100 g)`, `2 sm pieces (2 oz)`, `2 servings (1 cup · 5.6 oz)`. |
| **EW-14** | Grocery deep links use the item's UPC | A grocery row with a known UPC links to `…target.com/s?searchTerm=<UPC>` and `…shaws.com/shop/search-results.html?q=<UPC>` with only the number in them. Otherwise the link carries the name, as before (T-91). UPCs come from packaged foods (`off:<barcode>` on **+ Restock**), from **Find a product**, from Recipe Book (its event planner and barcode ingredients, 1.1.1: a `;upc:<digits>` tag at the end of the bus item's `name`, moved onto the row's `source`), and from typing a barcode into the add box. An EAN-13 with a leading 0 is sent as the 12-digit UPC-A. Rows show `UPC <n>`. |
| **EW-15** | Event planning is unusable; simplify, use SKU search | **Event planning lives in Recipe Book only** (Nick, 2026-12-12; SA-2026-016 §10, Recipe Book `0.3.0`). EatWell 1.1.0's **Groceries → Plan an event** sheet, its model (`events.ts`), its tests and the `For <event>` row label were removed in **1.1.1**. Recipe Book's planner sends its list over the existing `recipes.groceries.send` topic; EatWell writes those rows with `source` `recipes:<event>` and the item's UPC (`;upc:<digits>`). Rows 1.1.0 already wrote (`ev:<name>[;upc:…]`) stay and read like any other row, UPC included. The draft 1.1.0 kept on the phone (`localStorage` `eatwell.event.draft`) is dropped on first start. |
| **EW-16** | Retire EatWell's Recipes page; Recipe Book is the home for recipes | The Recipes tab view, the recipe editor and the "Recipes" buttons are removed. Goals and Plan show **Recipe Book**, which opens `superapp://recipes/` (Recipe Book's main screen, via `nav.open`). Plan shows a **Recipes are in Recipe Book** card. **Data is kept:** `eatwell_recipes` is never deleted. Rows still appear in search and planning and still feed groceries. Unsent recipes go to Recipe Book automatically over the durable `eatwell.recipes.export` topic (on start, and again when synced data arrives; each recipe version once). There is also a manual **Goals → Send recipes to Recipe Book**. The export is lossless: full notes, every ingredient line, and all seven per-serving nutrients. Transfer ids carry a content hash, so an edited recipe is a new transfer and is not dropped as a duplicate. |
| **EW-17** | Shaw's link opens the website, not the Shaw's app | The web link is kept. The subapp cannot target the app, see §4.3. |

### 4.2 Storage (backward compatible, no migration)

- **Portions.** A portion entry is stored like any per-serving food. `servings` is the count, `serving_label` is the portion with its weight (e.g. `1 sm piece (1 oz)`, at most 60 characters), and the nutrients are for the whole amount. By-weight entries (`100 g`, `servings` = grams/100) are unchanged, and older rows of both shapes display as before. Editing a reference food reopens it with all its units.
- **Grocery UPC.** `eatwell_groceries` has no UPC column, and server field names are fixed. A known UPC is appended to `source` as `;upc:<digits>` (text, 40 characters; nothing else reads `source`), e.g. `manual;upc:818290011565` or `recipes:Cookout;upc:072250011372` (the origin part is shortened so the UPC always fits). `plan.ts` holds `upcOf` / `withUpc`. A real `upc` column would be cleaner; it is optional follow-up, see §4.3.
- **`eatwell_recipes` (unchanged, kept for Recipe Book's import).** Fields: `id` (15 chars a-z0-9), `version`, `deleted`, `owner`, `origin_device`, `created`, `updated`; `name` (text ≤ 120, required); `yield_servings` (1–100); `ingredients` (JSON `[{ qty?: number, unit?: string, name: string }]`, ≤ 100 lines); `notes` (text ≤ 5000); `favorite` (bool); per serving `kcal`, `protein_g`, `carbs_g`, `fat_g`, `fiber_g`, `sugar_g`, `sodium_mg`. `eatwell_plan.recipe_id` links planned meals to these ids. Export event `eatwell.recipes.export` (target `recipes`) carries `{ items: [{ id, name, favorite, yield_servings?, notes?, ingredients: [{ name, qty?, unit? }], kcal?, protein_g?, carbs_g?, fat_g?, fiber_g?, sugar_g?, sodium_mg? }] }`, at most 20 recipes and about 12 KB per event.

### 4.3 Blockers and assumptions

- **EW-17 Shaw's app (blocked on the shell, web fallback kept).** `launcher.open` accepts only `https:`, `tel:`, `sms:`, `mailto:`, `geo:` and `google.navigation:` URLs, or allowlisted package ids (`apps/shell/src/launcher/external.ts`). `intent:` is refused by design (T-44). The native side sends an https URL as a plain `ACTION_VIEW` with no package (`CapabilityBroker.launch` → `AppLauncher.openUrl`). Android therefore opens the Shaw's app only if that app holds **verified App Links** for that `www.shaws.com` path. On Nick's phone it does not, so the browser opens. **Smallest core change:** add a launch target `{ kind: 'url-in-package', url, package }` (same https validation) that sets `Intent.setPackage(<package>)` with a fallback to the plain URL. Add the Shaw's package (`com.safeway.client.android.shaws`) to `EXTERNAL_APPS` and the manifest `<queries>`. That needs an APK. If the app does not accept the search URL in an intent, the fallback is to open the app's home screen by package (the same allowlist entry). **Verified:** the package name, from public app listings (APKMirror, AppGoblin). **Not verified:** whether the app declares intent filters or App Links for `shaws.com/shop/search-results.html`. The session could not reach `shaws.com/.well-known/assetlinks.json`, so this is assumed. **Phone check:** `adb shell am start -W -a android.intent.action.VIEW -d "https://www.shaws.com/shop/search-results.html?q=milk" com.safeway.client.android.shaws`, and `adb shell pm get-app-links com.safeway.client.android.shaws`.
- **UPC search at the stores (assumed).** Target's search accepts UPCs. Whether Shaw's website search matches a bare UPC is not verified; Nick to check on the phone.
- **Event planner in Recipe Book only (1.1.1).** Nick decided one planner, in Recipe Book (SA-2026-016 RB-5, simplified in `0.3.0`, §10 there). EatWell keeps only the receiving side. **Bus shape:** the shell refuses unknown keys on `recipes.groceries.send` items (`packages/contracts/src/bus.ts` `GROCERY_ITEM`: `qty`, `unit`, `name`, `aisle`), so a UPC travels as the `;upc:<digits>` tag at the end of `name`; `splitUpcTag` (`bridge.ts`) cuts it off before the name is cleaned. A real `upc` key in the contract is optional follow-up (shell change, APK).
- **Optional server follow-up.** An `upc` text field on `eatwell_groceries` (migration plus `FakeOpsServer`) would replace the `source` suffix. Not needed for 1.1.0.

### 4.4 Acceptance

| ID | Evidence |
| :-- | :-- |
| EW-11 | Unit `model.test.ts` "EW-11 hydration step"; E2E "EW-11/EW-13 …" (+12 oz Water writes 355 ml) |
| EW-12 | Unit `model.test.ts` "EW-12 /add route mode", `search.test.ts` "EW-12 recentFirst", `v2-search.test.ts`; E2E "EW-12: a Today meal-slot link …" |
| EW-13 | Unit `portions.test.ts`; E2E "EW-11/EW-13 …" (piece portion stored and shown, dinner card in view and focused after adding, edit reopens on the portion) |
| EW-14 | Unit `plan.test.ts` "EW-14 grocery UPCs"; E2E "EW-14: grocery store links use the UPC …" |
| EW-15 | 1.1.1: planner removed (its unit and E2E tests with it). Receiving side: unit `plan.test.ts` "1.1.1: a UPC sent by Recipe Book …"; E2E `recipes.spec.ts` "event planner: name, date, headcount → … EatWell groceries with UPCs" |
| EW-16 | Unit `plan.test.ts` (lossless export, unsent tracking); E2E "legacy recipe → meal plan …", "EW-16: Goals and Plan point to Recipe Book …", "EW-16: unsent EatWell recipes go to Recipe Book …" |
| EW-17 | Manual on the phone (see §4.3) |

## 5. Addendum B: EatWell 1.1.2, Veridian readiness

**EatWell 1.1.2 (2026-12-12, subapp-only, zero APK):** Veridian readiness from Nick's request that Veridian carry through to subapps. The shell still sends `theme: 'dark'` for Veridian (V-5), so this release adds `src/theme.ts` (reads `palette` or `theme`; adds `data-palette="veridian"`) and a Veridian token block, with every text colour at least 4.5:1 and every control at least 3:1 on the Veridian surfaces. It paints Veridian as soon as the shell change CD-14 ships; until then nothing changes on the phone. Root cause, values and tests: [SA-2026-015 §5](SA-2026-015_Veridian_Dark_Mode.md). Tests: `theme.test.ts`; the EW-10 WCAG sweep at 360 px runs in Veridian too.

## Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 1.0 | 2026-12-08 | Approved by Nick (`EW-Q1..EW-Q4`); EatWell 1.0.0. |
| 1.1 | 2026-12-12 | Addendum A (§4, `EW-11..EW-17`) from Nick's phone feedback: 12 oz water, searchable meal-slot logging (recent → list → rest, UPC lookup), scroll return, household portions, UPC grocery links, minimal event shopping, Recipes page retired in favour of Recipe Book (lossless automatic send). Shaw's app link blocked on a shell change (§4.3). EatWell 1.1.0, Jules. |
| 1.2 | 2026-12-12 | Nick's decision: event planning lives in Recipe Book only. EatWell 1.1.1 removes 1.1.0's **Plan an event** (EW-15: sheet, `events.ts`, tests, `For <event>` label); everything else in 1.1.0 is kept, including the `;upc:` grocery UPCs. Recipe Book grocery items may carry a UPC (`;upc:` tag on the bus item name), stored on the row so store links search that product. Older `ev:` rows still display. EatWell 1.1.1, Jules. |
| 1.3 | 2026-12-12 | Addendum B (§5): EatWell 1.1.2, Veridian readiness (SA-2026-015 §5; shell part CD-14). Jules with Qz. |
