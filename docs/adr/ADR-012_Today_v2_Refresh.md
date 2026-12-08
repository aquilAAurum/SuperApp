---
id: ADR-012
title: Today v2 refresh (zones, tokens v2, shell log-touch capability, local suggestions, Hello deprecated)
status: Accepted
date: 2026-11-28
decided_by: nick
supersedes: []
---

# ADR-012: Today v2 refresh

Amends ADR-011 decisions 4 and 6. Source: SA-2026-010 (Option B, approved by Nick 2026-11-28).

## 1. Context

The redesign spec asks Today to work as an exception queue: unlock, clear what is overdue, act, lock (target under 15 s). ADR-011 built the data contract (`core_agenda`, `core_glances`). Two things it does not allow: the shell acting on another app's items, and dark-first tokens. Hello was the bridge demo and was never a product. The spec's chat features have no Android data source.

## 2. Decisions

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **Four zones** below a compact 44 dp header (date + sync indicator shown only on fault): (1) Now / Free time, (2) Exceptions (People to reach), (3) Agenda, (4) Digest + live tiles. Sync centre and Diagnostics move into Settings. Empty zones collapse to a one-line state ("All relationships current"). | Five-second scan; nothing below the fold that needs action. |
| 2 | **Tokens v2.0.0**, dark-first: canvas `#0B0E14`, card `#131822`, elevated `#1C2333`, hairline `#262F42`, text `#F1F5F9`/`#94A3B8`, accent `#3B82F6` for text and lines, **`#2563EB` for filled controls with white text**, domain health `#10B981`, contacts `#F59E0B`, news `#8B5CF6` for bars/icons and **`#A78BFA` for text**. Status pills use a 12% fill, a 25% border and full-strength text. Tabular numerals on all times and counts. | Spec §3, with the two pairs that fail WCAG AA corrected (white on `#3B82F6` is 3.7:1; `#8B5CF6` text on card is 4.2:1). axe-core in CI stays the gate. |
| 3 | **Shell log-touch capability** (amends ADR-011 #4): the shell may create one kind of record it does not own, a Contacts interaction, through a dedicated server route `POST /api/sa/contacts/touch` (owner auth, person id + channel + optional note). A hook validates ownership and writes the interaction, and the existing projection clears the reach-out item. The route is rate-limited and audited. No other cross-app writes. | One-tap resolution from Today without waiting for the M5 bus, and without giving the shell general write access to Contacts. |
| 4 | **"Message" hands off** to the contact's preferred channel (ADR-007 routing): it opens the SMS, Signal, WhatsApp or email app with the address filled in. Supra reads no messages. | Android gives third-party apps no access to message threads; hand-off is the honest version. |
| 5 | **Suggested blocks are local** (e.g. "12:30 Log lunch", "16:00 Call Stacy B."). They are computed on the phone from glances and reach-out items, shown dashed, and never synced. *Accept* writes a normal shell-owned `core_agenda` item. *Dismiss* hides it for the day (local preference). | No server noise and no records nobody asked for; suggestions stay disposable. |
| 6 | **Hello is deprecated.** It is removed from the launcher, dock, Today and the published subapp set. `subapps/hello` stays in the repo only as the bridge test fixture (E2E handshake, forged-frame tests) and is renamed in its manifest description as such. | It is a demo, and a "Hello" tile on the home screen is clutter (spec Seiri). |
| 7 | **Live tiles read `core_glances` only**: EatWell intake, Contacts "N due" (computed by the shell from `core_agenda`), and Weather and News when those apps publish their glances. Tiles never run subapp code. A glance older than its day shows a muted "stale" mark. | Satisfies the spec's 100 ms render budget and fault isolation by construction (ADR-003 isolation unchanged). |
| 8 | **People to reach has two piles** (Nick, 2026-11-28). **Aging:** overdue for 7 days or less, including every contact with no logged touch. **Stale:** overdue for more than 7 days. *Overdue since* = the reach-out due date (`next_touch`, else last touch + cadence). For a never-touched contact it is the date the contact first entered the queue: the projection records it once and never moves it forward, so the 7-day clock starts when the rule ships rather than at import. Logging a touch removes the contact from either pile. Aging is shown first; Stale is collapsed under one header with a count ("Stale · 12"), oldest first. | Separates what is slipping now from the backlog, so a large backlog does not bury this week's people. |

## 3. Consequences

- Shell: `src/ui/today/*` restructured, `src/styles/tokens.css` → 2.0.0, Settings gains Sync centre and Diagnostics, launcher hides deprecated apps.
- Server: migration/hook for the touch route with integration tests (owner only, rate limit, projection clears). New threat model entry for the route.
- Tests: E2E + axe for every zone and collapse state, 130% font scale, 360 px width with no horizontal overflow.
- Server: the reach-out projection gains never-touched contacts (currently skipped when there is no due date) and a preserved `overdue_since`; unit tests cover the 7-day boundary and the preserved first date.

## Amendment (2026-12-07, Sprint P2-3 S2)

Decision #7 stays Accepted. In addition to reading `core_glances`, Today may now:

- **Mirror `core_forecast` read-only** (the Weather forecast the server already publishes), to show tomorrow's outlook with the day's agenda (T-54).
- **Match timed Supra items and phone-calendar events against that forecast on the phone only.** The match runs locally, is never written to the server and never synced, and the phone makes no outside call (T-54, T-59).

Tiles still never run subapp code, and the 100 ms render budget and the "stale" mark for old glances are unchanged.
