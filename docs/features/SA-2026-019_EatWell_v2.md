# Feature Name: EatWell v2 — Precision Gut Health, Stride Fueling & Ecosystem Sync

- **Feature ID:** SA-2026-019
- **Doc ID:** D02 (PRD) · **Producer:** Qz (`gemini-antigravity`) · **Consumers:** Anansi (D03), Mara (D04), Priya (D18), Russ (D09), Jules, Jane
- **Version:** 1.0 · **Status:** Approved (Nick, 2026-12-08 — `EW-Q1..EW-Q4` locked; Zero APK in Phase 3 Sprint P3-3) · **Date:** 2026-12-08 (EST)
- **Subapp id:** `eatwell` (`1.0.0`)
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
