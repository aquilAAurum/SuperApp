# SA-2026-015: Veridian Dark Mode

**Feature ID:** SA-2026-015
**Status:** Approved (Nick, 2026-12-07: ship as 4th theme option **and** the new default dark theme; shell-only in R1)
- **From:** Qz (Product Manager, `gemini-antigravity`)   ·   **To:** Nick   ·   **Date:** 2026-12-07
- **Source intake:** [`docs/sprints/phase-2/Intake_2026-12-08_Stride_and_Veridian.md`](../sprints/phase-2/Intake_2026-12-08_Stride_and_Veridian.md) §2
- **Sprint:** [Sprint P2-4 Plan](../sprints/phase-2/Sprint_P2-4_Plan.md) (S3 — bundled into the P2-4 APK)

---

## 1. Goal & Motivation

Give Supra a calmer, warm forest-and-cream dark theme (**Veridian**) inspired by natural paper/linen surfaces instead of stark cold slate or pure OLED black — reducing nighttime eye glare while keeping every shell screen crisp, legible, and WCAG 2.1 AA compliant.

## 2. Product Decisions (Locked — Nick, 2026-12-07)

| # | Decision | Choice |
| :-- | :-- | :-- |
| `V-1` | Theme option vs default | **Both:** a **4th selectable option** in Settings → Theme (`System`, `Veridian` (default), `Dark` (Obsidian), `Light`), and **the new default dark theme** on fresh installs and when `System` resolves to dark. Classic "Obsidian & Electric Cobalt" stays selectable as `Dark`. |
| `V-2` | Colour-meaning collisions | Anansi resolves amber (`#DAA520`) collisions with Contacts domain hue & `kid2` category hue in D03 so no two unrelated meanings share the same swatch without text/shape distinction. |
| `V-3` | Depth & subtle texture | Permitted in Veridian **only** via CSP-safe inline CSS/SVG data (zero external network fetches) and verified within the P2-1 cold-start and write-frame budgets. Hairline borders remain so card-vs-canvas separation never relies solely on the 1.15:1 tint delta. |
| `V-4` | System bars (`--color-system-bars`) | Veridian uses **canvas green (`#1A1E17`)** behind Android status/navigation bars (respecting "no pure black anywhere"); Obsidian `Dark` preserves `#000000` OLED black. |
| `V-5` | Subapp boundary (R1) | **Shell-only in R1.** Bridge envelope stays unchanged (`theme: 'light' | 'dark'`); subapps receive `'dark'` when Veridian is active. No Bridge API version bump needed. |
| `V-6` | Motion | Subtle tap/overlay transitions ≤ `200 ms`, disabled (`0s`) under `prefers-reduced-motion: reduce`. |

## 3. Target Palette & Required Contrast Fixes (Anansi D03 Input)

| Role | Brief Reference | WCAG 2.1 AA Constraint |
| :-- | :-- | :-- |
| Canvas (`--color-bg`) | `#1A1E17` | Deep muted forest/charcoal green (no `#000000`) |
| Card / surface (`--color-surface`) | `#252A23` | Paired with a visible hairline `--color-border` (card-vs-canvas tint alone is 1.15:1) |
| Primary text (`--color-text`) | `#E0E0D1` | 12.7:1 on canvas, 11.0:1 on card (AAA) |
| Secondary text (`--color-text-muted`) | *Anansi picks* | Must pass ≥ 4.5:1 on both `#1A1E17` and `#252A23` |
| Active / due accent | `#DAA520` (warm amber) | 7.6:1 on canvas, 6.5:1 on card; disambiguated from Contacts/`kid2` in D03 (`V-2`) |
| Primary `+` FAB (`--color-accent-fill`) | Brushed copper (e.g. `#B87333`) | **Fix required:** cream on copper fails (2.8:1) → use dark canvas glyph (`#1A1E17`, ≥ 4.5:1) or lighten copper |
| Timeline / active-block line | `#386956` (brief) | **Fix required:** fails 3:1 non-text contrast (2.3:1 on card) → lighten to ≥ 3.0:1 on `#252A23` |

## 4. Acceptance Criteria (`VR-1..VR-5`)

- **VR-1 (Default & Selection):** Fresh install defaults to `Veridian` (or `System` dark → Veridian). Settings → Display → Theme lists `System`, `Veridian`, `Dark` (Obsidian), `Light`; choice persists across reload/restart.
- **VR-2 (WCAG 2.1 AA):** Automated `axe-core` passes with 0 violations on Today, Week, QuickAdd, EventSheet, ContactSheet, Apps, Settings hub & all sub-screens in `Veridian` (as well as `Light` and `Dark`), with `reducedMotion: 'reduce'` during theme switch.
- **VR-3 (Contrast Table):** Every token pair in `[data-theme='veridian']` meets ≥ 4.5:1 text / ≥ 3:1 non-text contrast (documented in D03 and verified in unit/token check).
- **VR-4 (Subapps & System Bars):** Subapps receive `theme: 'dark'` when Veridian is active; Android system bars render `#1A1E17` in Veridian and `#000000` in Obsidian Dark.
- **VR-5 (Performance & Reduced Motion):** Cold-start and local-write frame times remain within P2-1 baselines; transitions drop to `0s` when `prefers-reduced-motion: reduce` is enabled.

---

## 5. Addendum: subapps ready for Veridian (2026-12-12, subapp-only, zero APK)

**Source:** Nick (2026-12-12): *the Veridian theme colours must carry through to subapps; they currently use dark.* Built by Jules with Qz, inside `subapps/**` only. No shell, contract, SDK, server or Android change.

**Root cause (by design in R1, V-5 / VR-4).** The bridge cannot say "Veridian":

- The welcome message types the theme as `theme: 'light' | 'dark'` (`packages/contracts/src/envelope.ts:24`).
- `Shell.effectiveTheme()` (`apps/shell/src/shell.ts`, the method under "The bridge theme (V-5)") returns `isDarkTheme(choice, systemPrefersDark) ? 'dark' : 'light'`. `isDarkTheme()` (`apps/shell/src/core/theme.ts`) is true for `veridian`, `dark` and `system` on a dark phone, so Veridian and Obsidian both reach subapps as `'dark'`.
- Every subapp then sets `document.documentElement.dataset.theme = ctx.theme`, and its stylesheet has only a light set and an Obsidian-like dark set. A subapp could not tell Veridian apart, so it painted Obsidian.

The shell half is core work, deferred to Antigravity as **CD-14** in [the core backlog](../sprints/phase-2/Backlog_Core_Deferred_for_Antigravity.md).

**Subapp half (built now, so no subapp change is needed when CD-14 ships):**

- Each subapp has `src/theme.ts`: `paletteOf(ctx)` reads `ctx.palette` when the shell sends one (`'light' | 'dark' | 'veridian'`), else `ctx.theme` (which may also be `'veridian'`), else light. `applyTheme()` keeps `data-theme` as `light` or `dark`, so every existing dark rule still applies, and adds `data-palette="veridian"` for Veridian. Today's behaviour is unchanged: `'dark'` paints dark, `'light'` paints light.
- Each stylesheet gains a `:root[data-palette='veridian']` token block after its dark block, using this PRD's Veridian values: canvas `#1A1E17`, card `#252A23`, raised `#2F352C`, cream text `#E0E0D1`, muted `#A8AC9A`, control outline `#78826E`, amber `#DAA520` with `#1A1E17` text, copper fill `#C4803F`, focus `#9CCBF2`, danger `#F28B82`, success `#6FCF97`, warning `#E8A33D`. Each subapp's data colours (protein, carbs, fat, strength, endurance, over-budget, weather watch) were re-picked to the Veridian family. Every text colour is at least 4.5:1 and every control or graphic at least 3:1 on all three Veridian surfaces (the lowest is muted on raised, 5.42:1).

| Subapp | Version | Published |
| :-- | :-- | :-- |
| The Aerie | 0.2.1 | yes |
| Contacts | 0.12.0 (also calendar context, SA-2026-007 §18) | yes |
| EatWell | 1.1.2 | yes |
| Hello (sample) | 1.1.1 | built into the APK only (it has no `published/` channel) |
| Recipe Book | 0.3.1 | yes |
| Stride | 0.1.1 (also the Agenda move fix, SA-2026-012 §7) | yes |
| Home Director | 0.4.0 (also the people palette, SA-2026-018 §8) | yes |
| Test checklist | 0.1.3 | yes |
| Weather | 0.1.1 | yes |

**Tests.** Each subapp has a `theme.test.ts` (light and dark unchanged; Veridian via `palette` or `theme`; the attributes it paints). The subapp E2E specs run axe (WCAG 2.1 AA) in Veridian over the same screens as their Light and Dark runs, by painting the palette the shell will send. The helper also checks that the canvas really is `#1A1E17`. Each test that does this first checks that the shell still sends `'dark'` today, so it records the gap. Covered: Aerie, EatWell (EW-10 screens), Recipe Book, Stride, Home Director, Test checklist, Weather, Contacts and Hello.

**Acceptance once CD-14 ships:** with Settings → Theme → Veridian (or System on a dark phone), each subapp's background is `#1A1E17` with cream text; with Dark (Obsidian) it stays as today; with Light, unchanged.

## Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 1.0 | 2026-12-07 | Approved by Nick: Veridian as the fourth theme and the default dark; shell-only in R1 (V-5). |
| 1.1 | 2026-12-12 | §5 addendum: Nick asked for Veridian in subapps. The root cause is V-5: the bridge sends `'dark'` for Veridian. All nine subapps are now ready: they read `palette`/`theme` and carry a Veridian token block, with axe in Veridian. The shell change is backlogged as CD-14. Jules with Qz. |
