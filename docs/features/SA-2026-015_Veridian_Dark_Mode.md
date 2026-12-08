# SA-2026-015: Veridian Dark Mode

- **Doc ID:** PRD (`SA-2026-015`)   ·   **From:** Qz (Product Manager, `gemini-antigravity`)   ·   **To:** Nick   ·   **Date:** 2026-12-07   ·   **Status:** **Approved** (Nick, 2026-12-07: ship as 4th theme option **and** the new default dark theme; shell-only in R1)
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
