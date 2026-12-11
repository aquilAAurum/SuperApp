[Workflow Manager] - [Janus]

[[CONTEXT: core/personas/qz.md, project-profile.md]]

To: Qz (Product Manager)

## Handoff: Contacts 0.10.0 product definitions and backlog candidates

- **Date:** 2026-12-11 · **Feature:** [SA-2026-007 §16](../../features/SA-2026-007_Contacts_CRM.md) · **Branch:** `ccr-c5552c86-lcrp33`
- **Ask for Qz:** confirm or change the definitions in §1 (record the answers in SA-2026-007 §16 and its Change Log), and rank the backlog candidates in §3. Nothing here needs a decision before merge; the defaults below are what ships.
- **Evidence:** build `a38c0bc`, publish `83e6699`; CI run on the PR. Tests ran locally (counts below are local, not CI).

- **Update 0.10.1:** CodeQL High alert fixed: new record ids use rejection sampling instead of `byte % 36` (unbiased `[a-z0-9]{15}`), in a unit-tested `newRecordId()` in `model.ts`. No product definition changes.
- **Update 0.10.2:** the last CodeQL alert on record ids is fixed: `newRecordId()` now masks each byte to 6 bits (`b & 63`) and rejects 36–63, with no `%`, division or rounding on crypto bytes. Still unbiased; no product definition changes.

### 1. What shipped in 0.10.0: definitions to confirm or change

| # | Definition as built | Where |
| :-- | :-- | :-- |
| D-1 | **Stale** = no rhythm (no cadence and no circle default) **and** 180+ days since the last touch | C10-1 |
| D-2 | **At risk** = Model C health `at-risk` (§14.1) | C10-1 |
| D-3 | The Today line shows **4 people** (3–5 allowed), in a daily order seeded by the date | C10-1 |
| D-4 | A dismissal lasts **for the day**, stored as a `contacts_enrichment` row (`field = today_dismissed`) | C10-1 |
| D-5 | Quick updates show **up to 3 suggestions** per person, by source priority (enrichment proposals, org notes, own note, `[[links]]`, interaction summaries, mentions); "formerly / previously / ex-" cues make an organization a former one | C10-2 |
| D-6 | Every `works_at` edge counts as a **current** organization; `current_org` is the **primary** (first shown) | C10-3 |
| D-7 | Quick log types are **Meeting, Call, Message, Email, Note**; an interaction stores the **date only** | C10-4 |

### 2. Behaviour change

`findMissingDetails` no longer flags "no organization" when a `works_at` link exists, because a person can now have current organizations without `current_org` text. The P25-C4 test expectation was updated to match.

### 3. Backlog candidates for Qz to rank

Each one changes something outside the Contacts subapp, so each needs a PRD and Nick's approval. Options for each include **defer**.

| # | Candidate | Note |
| :-- | :-- | :-- |
| (a) | Server migration adding a time to `contacts_interactions` | Today the record's `created` is the only time |
| (b) | A dedicated dismissals collection instead of enrichment rows | Keeps dismissals out of enrichment history |
| (c) | **Pre-existing bug:** Undo after delete re-creates the record under its old id and the server returns 409 | Affects prior-org removal and wikilink-removal Undo. 0.10.0's new Undo paths use a fresh id |
| (d) | Flaky E2E P25-C8 "Turn on" company news | Timed out once, then passed 8/8 on repeat |
| (e) | Keep the Test checklist and the semi-automated [Test Automation Plan](Test_Automation_Plan.md) (`7f67225`) aligned with Antigravity's newer sprints P2-5..P3-3 | `7f67225` predates them |

### 4. Provenance

Built by a Claude Code session while Antigravity was down. Only `subapps/contacts` (plus its published bundle and docs) changed: no shell, contract, SDK, server or Android change, and no migration. All tests ran locally (unit 1649, 115 in Contacts; Contacts E2E 53/54 with the flaky P25-C8 above, plus 5 new); CI evidence is on the PR. Review by Antigravity after Monday's reset; Nick merges.

From: Janus
