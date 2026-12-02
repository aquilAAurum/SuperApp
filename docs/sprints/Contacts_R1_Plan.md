# Contacts subapp: Sprint R1 Plan (Core V4 Template)

**Doc ID:** D01   ·   **Project Profile:** `project-profile.md`   ·   **From:** Qz (Product Manager)   ·   **Status:** done 2026-12-02 (Contacts 0.5.0; earlier R1 items shipped in 0.1–0.4)

**Sprint Goal:** A `contacts` subapp on the phone with list, search, card and edit over the migrated data; networks, contexts and identities; Markdown/CSV export; phone-contacts import.

## 1. Prerequisites
| # | Prerequisite | Status |
| :-- | :-- | :-- |
| P1 | R0 done (D03 + D04 accepted, ADR-007 decided) | ☐ |
| P2 | M4 `device.contacts` (for phone-contacts import only) | ☐ (import can slip to R2 without blocking the rest) |
| P3 | Vault migrated with `push` (cutover optional at R1) | ☐ (Nick) |

## 2. Scope
| Item | Notes |
| :-- | :-- |
| Additive migration: `contacts_contexts`, `contacts_memberships`, `contacts_identities`, `contacts_filters` | Seeded contexts from PRD §2.2/§2.3; identity addresses entered in Settings (not in the repo) |
| `subapps/contacts` scaffold + manifest (`data.own`, `core.people.read`; no `core.people.write`, ADR-006) | Contract-first: no bridge change in R1 |
| Today (read-only), People list, search (< 100 ms on 5k), card, edit, archive/restore | Reuses `contacts_reach_out` |
| Lens + context chips; memberships edit; context suggestions from §2.3 confirmed in a review screen | |
| Graph view tab (reuse Supra---Contacts `src/viewer/`) | |
| Export Markdown/CSV; round-trip test | |
| Phone-contacts import (E1.3) with consent and matching | If M4 lands |

## 3. Definition of Done
PRD §11.5 for R1's epics; D10 import fidelity on a synthetic 500-note vault (`tools/gen-vault.mjs`); required checks green; D08 PASS.

## 4. Outcome (2026-12-02)
| Item | Result |
| :-- | :-- |
| Migrations `contacts_contexts`, `contacts_memberships`, `contacts_identities`, `contacts_filters` | Contexts, memberships and identities built (1766200000, 1765238400); saved filters not needed yet (the lens covers it) |
| Scaffold, Today, People, search, card, edit, archive | Built (0.1–0.3) |
| Lens + context chips; memberships edit; suggestions reviewed | Built (0.5.0): lens on Today and People; context notice and editor on the card; Settings → Suggested contexts with Accept all |
| Graph view tab | Built (0.1) |
| Export Markdown/CSV | Built (0.5.0) through Supra files and the share sheet; round-trip import not needed (Obsidian retired) |
| Phone-contacts import (E1.3) | Built (0.5.0) as search, match and merge (the shell answers searches, not whole address books) |
| Identity routing | Replaced by Nick's decision: selector + notice, no automatic choice (ADR-007 §2.1) |
