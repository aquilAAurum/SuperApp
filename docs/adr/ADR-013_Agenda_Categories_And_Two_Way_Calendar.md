---
id: ADR-013
title: Agenda categories (self-tagged now), external calendars read-only next, two-way calendar later
status: Accepted
date: 2026-11-28
decided_by: nick
supersedes: []
---

# ADR-013: Agenda categories and the path to a two-way calendar

Source: SA-2026-010 issues I-5 and I-16; Nick's decision 2026-11-28: "self tagged to start, and then publish to a 2 way calendar later".

## 1. Context

The spec colours agenda items by whose commitment they are (you, partner, kids, family, FYI) and separates hard commitments from passive items. Supra has one owner per record and no shared data. The phone already syncs Google and Outlook calendars through Android accounts.

## 2. Decisions

| # | Decision | Rationale |
| :-- | :-- | :-- |
| 1 | **Phase 1, self-tagged:** add `category` (`you`, `partner`, `kid1`, `kid2`, `family`, `fyi`; default `you`) and `commitment` (`hard`, `fyi`) to `core_agenda`. The owner sets them in quick add and on an item. Labels and the 8-swatch palette are set in Settings; colours are checked for AA against `#131822`. | Gives the colour channel and the All/Family/Kids/FYI filter chips without sharing data between users. |
| 2 | **Phase 2, read-only device calendars (Option B R3):** a Kotlin plugin reads `CalendarProvider` (READ_CALENDAR, consent sheet per the ADR-010 pattern). The owner maps each device calendar to a category once. Events are shown on Today and Week **on the phone only**: kept in memory or in the encrypted local store, and never synced to the mini PC. | No OAuth tokens or calendar copies on the server; Google and Outlook both work through the accounts already on the phone. |
| 3 | **Phase 3, two-way calendar (later, separate ADR):** Supra items marked for publishing are written to one chosen device calendar (WRITE_CALENDAR), with a stable id to avoid duplicates, so the family sees them in their own calendar apps. Edits made there flow back. That ADR decides conflict rules (ADR-004 applies), which items publish, and whether real multi-user sharing on PocketBase is still needed. | Matches "publish to a two-way calendar later" with no server-side calendar integration. |
| 4 | Supra-generated prompts (local suggestions, ADR-012 #5) are **never** published to external calendars. | Keeps family calendars free of personal nudges. |

### 2.1 Phase 2 details (Nick, 2026-11-29)

| # | Detail | Decision |
| :-- | :-- | :-- |
| 2a | Calendar sources | Google and Outlook both reach Supra through Android. Outlook is already synced into Google Calendar on the Pixel, so it is read like any other device calendar; no Microsoft or Google sign-in in Supra. |
| 2b | Declined invitations | Hidden. |
| 2c | Tentative invitations | Shown as FYI (`commitment: fyi`). |
| 2d | Weather guard | Reads device-calendar events on the phone with the same rules as the server (SA-2026-010 W-3, option b). |
| 2e | Write-back | Stays phase 3 (separate ADR). |
| 2f | Timing | Phase 2 ships in Refresh R3 as planned; R2 goes first. |

## 3. Consequences

- Phase 1: migration adding two fields with defaults (existing items become `you`/`hard`), quick-add chips, Settings palette, filter chips on Week; unit + E2E + axe.
- Phase 2 (built 2026-12-01, Refresh R3 S1): in-repo `DeviceCalendarPlugin.kt`, `READ_CALENDAR` asked from Settings → Calendars (the shell's own setting, so no subapp consent sheet), threat model T-54. Notifications about calendar events are not part of phase 2.
- Phase 3: its own ADR before build.
