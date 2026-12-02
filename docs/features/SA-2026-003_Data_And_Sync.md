# Feature Name: Data and sync (M3)

- **Feature ID:** SA-2026-003
- **Version:** 1.1   · **Status:** Approved   · **Date:** 2026-11-21 (closed out 2026-11-28)
- **Owner(s):** Qz   · **T-Shirt Size:** L
- **RICE:** R:1 | I:3 | C:85% | E:1 = 2.6

## 1. Executive Summary
### 1.1 Problem
Subapps need shared data that keeps working on bad connectivity, never loses or duplicates a write, and shows what is pending.
### 1.2 Solution
`data.*` bridge methods over an encrypted local mirror and a durable outbox; a sync worker that drains it through `/api/sa/ops`; a Sync centre that shows status and resolves failures.
### 1.3 Business Value & KPIs
KPI 2 (zero lost or duplicated writes); brand promise "no surprises" (header always shows Synced / Pending (n) / Offline / Error).
### 1.4 Hypothesis
Fixing `baseVersion` at enqueue plus opId idempotency makes the outbox safe to retry at any time.
### 1.5 Competitive Landscape
Offline-first sync engines (e.g. CRDT stores); we choose server-wins with review because the server is truth (spec principle).

## 2. Functional Specification
### 2.1 Acceptance criteria (spec M3) → tests
| Criterion | Test |
| :-- | :-- |
| 100 writes made in airplane mode all reach the server after reconnect with no duplicates | unit `sync.test.ts`; e2e `sync.spec.ts` "100 writes made in airplane mode…" |
| Killing the app mid-sync loses nothing | unit "killing the shell mid-sync…"; e2e "killing the app mid-sync loses nothing and duplicates nothing" (reload while a slow server is applying ops) |
| A forced version conflict appears in Needs attention | unit conflict cases; e2e "a forced version conflict appears in Needs attention and can be resolved" |
| Failure table (offline, 5xx backoff → dead after 10, 400 dead, 401 pause + refresh, 409/404 conflict, schema mismatch pause) | unit `sync.test.ts`, `engine.test.ts` |
| Subscribers get local results immediately, then server updates | unit `engine.test.ts`; SDK `data.subscribe` test |
### 2.2 MVP (MoSCoW)
Must: all of §2.1, Sync centre (status, outbox, Needs attention with Retry / Discard / Keep server / Apply mine / Recreate). Should: realtime while foreground. Could (follow-up, **built 2026-11-28**): daily integrity check, *Edit* in Needs attention.
### 2.3 Out of Scope
Files upload path (M4), cross-device bus (M5).

## 3. UI/UX
### 3.1 User Flow — header status → Sync centre → Needs attention item → action → toast.
### 3.2 Input Model Contract — header status is a real button (opens Sync centre); actions are buttons in DOM order: Status → Sync now → each Needs-attention item (details, primary action, secondary) → Waiting list.
### 3.3 Accessibility — axe on Sync centre (e2e).
### 3.4 Feedback Plan — toasts for actions; subapps get `data.sync_failed` to show their own message.

## 4. Technical & Architectural Overview
See ADR-004 and `apps/shell/src/sync/`. Server: `server/pb_hooks/lib/ops.js`; `hello_notes` migration as the reference app collection.

## 5. Security & Privacy
`THREAT_MODEL.md` T-15…T-19. Data inventory: Profile §5 (encrypted mirror). HB-DATA-02.

## 6. Non-Functional Requirements
100 queued ops drain in < 20 s against the mocked server (e2e budget); max 4 records in parallel.

## 7. RAID Log
| Type | Item | Owner |
| :-- | :-- | :-- |
| Risk (closed 2026-11-28) | SQLCipher on device: database header is ciphertext (D10 R-6, M-2) | Russ |
| Issue | Web builds need sign-in after reload (token in memory by design) | Qz |
| Done (2026-11-28) | Daily integrity check; Needs-attention *Edit*; Tailscale hint when the server is unreachable (D10 R-12) | Jules |

### 2.4 Follow-ups built at close-out (2026-11-28)
| Item | Behaviour | Tests |
| :-- | :-- | :-- |
| Daily integrity check (spec §Integrity) | Runs on resume when the last check is over 24 h old (`SyncEngine.maybeIntegrityCheck`). For every collection this device uses it compares `id`+`version` with the server (`fields=id,version`): newer or missing records are refetched, records the server no longer has (14-day purge) are removed, and records with unsent changes are left alone. The report is kept in the store and shown in Sync centre → Integrity check, which also has "Check now". | unit `engine.test.ts` "the daily integrity check…"; e2e "a conflicting change can be edited…" (Check now) |
| *Edit* in Needs attention | A failed or conflicting change can be edited field by field and sent again as a new op. A conflict is rebased on the server version, like *Apply mine*. Only fields the change carried are editable, reserved fields are stripped, and deletes and deleted-on-server rows are not editable. | unit `sync.test.ts` "Edit in Needs attention"; e2e "a conflicting change can be edited in Needs attention and sent again" |
| Tailscale hint (D10 R-12) | When the server is unreachable, Sync centre says to check the Tailscale app (airplane mode and battery savers switch it off). | e2e "when the server is unreachable, Sync centre says to check Tailscale" |

## 8. Release & Operations
Rollback: reinstall previous APK; the outbox format is versioned by `meta` keys and stays readable.

## 9. Post-Launch
Success: zero items in Needs attention caused by the shell itself over two weeks of use.

## 10. Governance
Sign-off: Qz, Jane, Mara, Russ, Theo, Nick. DoD: §2.1 green in CI with run links.

## 11. Close-out (2026-11-28)
- **Merged:** PR #6 (`8b38cfd`). The device run is in PR #10: M-3, 105 offline writes, outbox 105 → 0, nothing in Needs attention, server total 106 (D10 R-8).
- **DoD met:** §2.1 is green in CI (latest run 46188344170), and the follow-ups in §2.4 are built and tested.
- **State:** `7_CEO_REVIEW` once the close-out PR merges. `8_RELEASE` waits on v0.1.0 (D11).

## Appendix: Change Log
- 1.0 (2026-11-21): initial.
- 1.1 (2026-11-28): close-out, §2.4 follow-ups (integrity check, Edit, Tailscale hint), §11.
