# Feature Name: Weather & Sky (`weather` subapp, agenda forecast on Today)

- **Feature ID:** SA-2026-011
- **Doc ID:** D02 (PRD pointer)   · **Producer:** Qz   · **Consumers:** Nick, Anansi, Mara, Russ, Jules, Janus
- **Version:** 0.9 (pointer to canonical PRD)   · **Status:** Approved (R1 built in PR #55 via #56; P2-3 close-out & Today matching approved 2026-12-07)   · **Date:** 2026-12-07
- **Canonical PRD:** [`aquilAAurum/weather` — `docs/SA-2026-011_Weather_And_Sky.md`](https://github.com/aquilAAurum/weather/blob/0211bec/docs/SA-2026-011_Weather_And_Sky.md) (v0.9, commit `0211bec`)
- **Spikes:** [`aquilAAurum/weather` — `docs/Spikes.md`](https://github.com/aquilAAurum/weather/blob/0211bec/docs/Spikes.md) (S-1..S-4)
- **Built from (R1):** SuperApp PR #55 (merged via PR #56): `server/pb_migrations/1766100000_weather.js`, `server/pb_hooks/weather.pb.js`, `server/pb_hooks/lib/weather-core.js`, `subapps/weather/` (`0.1.0`)
- **Deferred (E-2, Nick 2026-12-02):** UV & air quality (AirNow) and animated radar stay in Weather R2.

## 1. Summary

Weather & Sky delivers NOAA/NWS forecasts, active warnings/watches (`alerts` channel, exempt from the ADR-015 nudge budget), the nightly 7 pm brief via `ntfy`, outlook-change pushes, the `weather/now` glance on Today, and 15-minute `core_forecast` slots with outdoor and drive verdicts for today and tomorrow.

In **Sprint P2-3**, Weather R1 completes its Pixel D10 checks (S1) and adds phone-side forecast matching on Today and the Event sheet (S2: shell mirrors `core_forecast` read-only and matches timed Supra items and phone-calendar events **on the phone only**, `T-54` / `T-59`).

## 2. Acceptance criteria (`WX-1..WX-14`, from PRD v0.9 §10)

| ID | Criterion | Evidence | Release / P2-3 status |
| :-- | :-- | :-- | :-- |
| WX-1 | Subapp makes no network calls; all data arrives through `data.*` and `weather.*` | E2E with CSP violation listener; lint | R1 built · P2-3 S1 D10 |
| WX-2 | Brief posts once at 19:00 local on DST-change days and normal days; never twice for one date, including after a timezone change | Unit (fake clock across DST) + integration | R1 built · P2-3 S1 D10 |
| WX-3 | Week diff notifies only on PRD §6.3 thresholds; repeated refreshes with the same data post nothing | Unit with recorded NWS fixtures | R1 built · P2-3 S1 D10 |
| WX-4 | NWS warning reaches the phone ≤ 6 min after it appears in the feed (when online) | Integration with mocked feed; manual on phone | R1 built · P2-3 S1 D10 |
| WX-5 | Station outliers are dropped by PRD §4.3 rules and listed in Diagnostics (when public stations are added after R1; owner's station in R5) | Unit with fixtures | Deferred (post-R1) |
| WX-6 | Outdoor event + forecast PoP 60 % in its window produces one *likely* conflict, a badge on Today, and a "cleared" notice when it drops below threshold | Unit + E2E | P2-3 S2 (Today badge) / R4 |
| WX-7 | Only rounded coordinates (0.01°) and the generic User-Agent (`Supra-weather/1.0 (self-hosted)`) leave the mini PC | Integration asserting outbound requests; `T-59` | R1 built · P2-3 S1 D10 |
| WX-8 | Stale data (> 2 h for forecast / > 3 h on Today agenda indicator, > 30 min for obs/radar) is labelled on every screen | E2E | R1 + P2-3 S2 |
| WX-9 | Home, brief, radar, sky, settings pass axe WCAG 2.1 AA | E2E | R1 built (Home, brief, settings) |
| WX-10 | Radar loop of 24 frames is playable within 3 s on the phone over Tailscale | Manual on phone | Deferred (R2) |
| WX-11 | With location denied or older than 24 h, forecast and brief use Milford, MA and say so; with no reported timezone the brief fires at 19:00 `America/New_York`; a timezone change moves the next brief | Unit (fallback resolver, fake clock) + E2E | R1 built · P2-3 S1 D10 |
| WX-12 | Rain alerts stay silent until their shadow-mode score meets the target; score, events and switch visible in Diagnostics | Unit + integration; 4-week live log | Deferred (R2/nowcast) |
| WX-13 | Every 15-min refresh updates the `weather/now` glance; Today's tile shows temperature, condition, any warning headline, and data time | Unit (projection) + E2E | R1 built · P2-3 S1 D10 |
| WX-14 | `core_forecast` holds today and tomorrow in 15-min slots with verdicts; a timed Supra item or phone-calendar event overlapping a slot shows its weather indicator (or drive verdict if poor) on Today & Event sheet, and **no device-calendar data reaches the server** | Unit (slots, DST days, matcher) + E2E with recorded forecast + no-exfil test (`T-54`, `T-59`) | **P2-3 S2** |

---

## Addendum: Weather 0.1.1, Veridian readiness (2026-12-12)

**Weather 0.1.1 (2026-12-12, subapp-only, zero APK):** Veridian readiness from Nick's request that Veridian carry through to subapps. The shell still sends `theme: 'dark'` for Veridian (V-5), so this release adds `src/theme.ts` (reads `palette` or `theme`; adds `data-palette="veridian"`) and a Veridian token block, with every text colour at least 4.5:1 and every control at least 3:1 on the Veridian surfaces. It paints Veridian as soon as the shell change CD-14 ships; until then nothing changes on the phone. Root cause, values and tests: [SA-2026-015 §5](SA-2026-015_Veridian_Dark_Mode.md). Tests: `theme.test.ts`; `weather.spec.ts` *home meets WCAG 2.1 AA in Dark and in Veridian*.

## Change log

| Version | Date | Change |
| :-- | :-- | :-- |
| 0.10 | 2026-12-12 | Weather 0.1.1: Veridian readiness (SA-2026-015 §5; shell part CD-14). Jules with Qz. |
