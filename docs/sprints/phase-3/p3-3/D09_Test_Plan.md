# Sprint P3-3 Test Plan: EatWell v2 (D09)

- **Doc ID:** D09 (Test Plan) · **Producer:** Russ (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-019`](../../../features/SA-2026-019_EatWell_v2.md) (`EW-1..EW-10`), [`Sprint_P3-3_Plan.md`](../Sprint_P3-3_Plan.md), [`D04_Threat_Model_Delta.md`](D04_Threat_Model_Delta.md) (`T-113..T-116`).

| ID | Slice | Verification |
| :--- | :--- | :--- |
| **EW-1** | S2 | Unit `gut.test.ts` + E2E: multiple timestamped gut events per day log cleanly with exact 12h time, optional Bristol 1–7, expanded symptoms (`reflux`, `fatigue`), context chips (`stress`, `after_run`, `NSAID`), and edit/delete support. |
| **EW-2** | S2 | Unit `gut.test.ts`: 3-window lag matcher (`Fast 0.5–4h`, `Mid 4–16h`, `Delayed 16–36h`) accurately separates fast-onset triggers (e.g. erythritol/reflux) from mid FODMAP fermentation and delayed colonic shifts; displays sample counts & non-medical disclaimer (`T-116`). |
| **EW-3** | S1/S2 | Unit `weather-core.test.ts` & `gut.test.ts` (`T-113`): Open-Meteo Air Quality fetches rounded `0.01°` coords with ≤ 256 KB cap; 24h barometric pressure delta stored; gut events auto-stamp pollen/AQI/pressure/run/sleep/stress context and highlight high-pollen/pressure/run confounders alongside foods. |
| **EW-4** | S1/S2 | PocketBase integration `server.test.ts` + E2E (`T-114`): `Exercise` tile removed from EatWell; `core_training_day` refuses client writes (`403 SCOPE_DENIED`) and projects Stride burn, recovery state, sleep, and tomorrow's long run into EatWell protein/carb/calorie targets cleanly. |
| **EW-5** | S2 | Unit `model.test.ts` + E2E: Spotlight Nutrients (`Added Sugar`, `Sodium`, `Fiber`) render below macros; `Intra-run fueling` excluded from added-sugar cap; `Sodium` cap adds dynamic sweat headroom on long/warm Stride runs; `Fiber` adapts in Gentle Mode / pre-long-run; `Caffeine` warns calmly past `2:00 PM` cutoff. |
| **EW-6** | S2 | Unit + E2E: Hydration tile logs `+8 oz Water` and `+ Electrolyte` (`BodyArmor Flash I.V.`, `BodyArmor`, `BodyArmor Lyte` with erythritol polyol FODMAP warning, `Liquid I.V. / Nuun`), crediting 100% fluid AND auto-logging calories/sugar/sodium/potassium/FODMAP flags in one tap. |
| **EW-7** | S2 | Unit `foods.test.ts` + E2E: 5-tier food search returns active Shopping List (`eatwell_groceries`) & Meal Plan items **first** (`In pantry / list` badge), followed by personal frequent/recent foods, Recipe Book (`core_recipes`), built-in SR28, and explicit online lookup. |
| **EW-8** | S3 | E2E `eatwell.spec.ts`: Pre/post-run fueling card, 1-tap `+ Restock` → Shopping List, Dinner-Out/Gathering mode, Caffeine-to-Sleep correlation insight, and `"Usual Breakfast"` copy work offline & sync cleanly. |
| **EW-9** | S2/S3 | Unit + E2E (`T-115`): GI Clinician Export previews date range and produces clean Markdown/CSV summary (timestamped meals, Bristol/symptoms, top food & environmental correlations) without leaking health details to `sys.log` or Today glance. |
| **EW-10** | S3 | `pnpm check` green; `published/eatwell/eatwell-1.0.0.*` valid; Playwright `eatwell.spec.ts` axe WCAG 2.1 AA clean in Light & Dark (`reducedMotion: 'reduce'`, 360 px / 130% reflow, zero `innerHTML`). |
