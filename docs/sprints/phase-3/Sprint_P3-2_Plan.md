# Sprint P3-2 Plan: Supra Home Director — Weather Insights, Kids' Chores & Asset Health Horizon (`tasks-0.2.0`)

- **Doc ID:** D05 (Sprint Plan) · **Producer:** Janus (`gemini-antigravity`) · **Date:** 2026-12-09 (EST)
- **Feature:** [`SA-2026-018`](../../features/SA-2026-018_Home_Director.md) (`HD-7`, `HD-9`, `HD-10`)
- **Threat / Privacy / Test Sources:** [`THREAT_MODEL.md §C.18`](../../../THREAT_MODEL.md) (`T-109..T-112`), [`p3-1/D09_Test_Plan.md`](p3-1/D09_Test_Plan.md), [`p3-1/D18_Privacy_Compliance.md`](p3-1/D18_Privacy_Compliance.md)
- **Delivery Mode:** **Zero APK** (`published/tasks/tasks-0.2.0.{zip,json,zip.sha256}` + PocketBase migration `1767000000_home_director_p32.js` + `server/pb_hooks/lib/weather-core.js` projection).

---

## 1. Slice Breakdown

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **S1 — Weather Outlook Projection & Pure Weather Maintenance Engine (`HD-9`, `T-112`)** | Migration `1767000000_home_director_p32.js` (adds optional `daily` & sanitized `alerts` JSON fields to `core_forecast`, adds `"pending_check"` to `tasks_items.status`, adds `"enabled"` to `tasks_weather_state.status`); `weather-core.js` populates today's `core_forecast.daily` (7-day numeric outlook) and sanitized `core_forecast.alerts` (`cap_id`, `event`, `kind`, `severity`, `onset`, `ends`, `active` — zero raw NWS HTML); pure deterministic `subapps/tasks/src/weather-rules.ts` + `weather-rules.test.ts` (Dry-Window Flip, First-Freeze `≤ 32°F` & Deep-Freeze `≤ 15°F` seasonal guard, Pre-Storm Prep `cap_id` dedupe, Post-Storm / Heavy-Rain `≥ 2"` check, per-rule Eye-Icon toggles, quiet-hours safe) | `server/pb_migrations/1767000000_home_director_p32.js`, `server/pb_hooks/lib/weather-core.js`, `subapps/tasks/src/weather-rules.ts`, `weather-rules.test.ts` | Unit tests (`weather-core.test.ts`, `migrations.test.ts`, `weather-rules.test.ts`) + PocketBase integration green |
| **S2 — Weather Proposals UI, Full Kids' Chores (`HD-7`), Asset Health Horizon & Publish `0.2.0`** | Wire `core_forecast` read into `subapps/tasks/src/store.ts`; calm 1-tap Weather Proposals strip in Today (`Add` / `Flip to <Day>` / `Already winterized` / `Dismiss`) + Weather Insights Eye-Icon controls sheet (`tasks_weather_state`); full Kids' Chores tab (`HD-7`: 48 px checklist, weekly streak, optional `"Parent checks off"` toggle with `pending_check` → 1-tap parent verify, zero guilt/red); Asset Health Horizon summary card on Home Assets (60-day warranties, ≥ 80% expected life, open/out-of-service & repeat-issue counts); bump `subapps/tasks` to `0.2.0`, publish `published/tasks/tasks-0.2.0.*`, expand `apps/shell/tests/e2e/tasks.spec.ts` for `HD-7` & `HD-9` (Light & Dark axe clean) | `subapps/tasks/`, `published/tasks/tasks-0.2.0.*`, `apps/shell/tests/e2e/tasks.spec.ts` | `pnpm check` + Playwright (`tasks.spec.ts` + `links.spec.ts` + `updates.spec.ts`) + CI 10/10 green |

---

## 2. Guardrails & Locked Decisions
- **Zero APK:** Zero edits to `apps/shell/android/`, `packages/contracts/`, `packages/sdk/`, or shell manifest permissions (`core.forecast.read` is already declared in `subapps/tasks/app.json`).
- **T-112 Compliance:** Weather insights run 100% locally over synced `core_forecast` (zero outbound requests from subapp); every insight is an explicit **1-tap proposal** (never auto-inserted into `tasks_items`); zero raw NWS description/HTML rendered (locally formatted calm strings only); seasonal winterization suppresses for the entire season year; storm tips deduplicate by `cap_id`; per-rule Eye-Icon toggles let Nick disable any rule independently.
- **HD-Q2 / HD-7 Kids' Chores:** Owner-only storage on parent phone, 48 px tap targets, positive weekly streak only (no broken-streak or red overdue language), optional `"Parent checks off"` verification toggle (`tasks_weather_state` key `chores:parent_check`).
- **HD-Q6 Simplicity:** Zero root-cause forms or receipt/cost fields anywhere.
