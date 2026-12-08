# Sprint P2-5 Plan: Contacts v2 Redesign (Zero APK)

- **Doc ID:** D01 (Sprint Plan) · **Producer:** Janus / Qz (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Status:** Approved scope (Nick, 2026-12-07/08; [`Phase_2_Plan.md`](Phase_2_Plan.md), [`SA-2026-007 §14`](../../features/SA-2026-007_Contacts_CRM.md))
- **Ship path:** **Zero APK** — `subapps/contacts` `0.8.0` bundle published via ADR-009 + PocketBase migration `1766600000_contacts_org_news.js` & hook `server/pb_hooks/contacts-org.pb.js` deployed on Mini PC (`deploy-server.ps1` + `sync-subapps.ps1`).

---

## 1. Sprint Goal

Transform `subapps/contacts` from a heavy CRM into a calm, Obsidian-fast personal network tool with industry-standard **Model C Relationship Health + first-class `Acolyte` circles**, clean **LinkedIn/Baypath shared-background filtering**, **lossless contact/org Merge**, **Discovery Graph v2**, and **Mini PC public-source Org enrichment + company RSS/Google News** surfaced on both the **Org card** and the **Contact card ("News since last touch")**.

---

## 2. Slices & Execution Order

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **Pre-Sprint** | `SA-2026-007 §14` R2 amendment, `Sprint_P2-5_Plan.md`, `THREAT_MODEL.md` (`T-92..T-95`), `p2-5/D09_Test_Plan.md`, `p2-5/D03_Design_Brief.md` | `docs/`, `THREAT_MODEL.md` | All governance docs validated, cross-model reviewed, merged |
| **S1 — Health, `Acolyte`, Exclusion & Merge** | Model C Relationship Health + `Acolyte` circle (6-mo cadence, Inner trust, slow decay); executive seniority & time-since-touch badges; exclude LinkedIn & Baypath from `sharedBackground()`; lossless Contact & Org Merge + Duplicates/Cleanup filter | `subapps/contacts/src/model.ts`, `model.test.ts`, `main.ts`, `index.html` | `P25-C1..C4` unit & E2E pass |
| **S2 — Obsidian-Style Lightweight Editing** | Inline document-first contact/org card; lightweight Markdown note editor with `[[Wikilink]]` autocomplete syncing `contacts_edges`; collapsible advanced CRM drawer | `subapps/contacts/src/model.ts`, `main.ts`, `index.html` | `P25-C5` unit & E2E pass; zero horizontal scroll at 360 px |
| **S3 — Discovery Graph v2** | Visual hierarchy for network/context hub nodes vs people; hide noisy LinkedIn/Baypath hubs by default (toggleable); `Acolyte` / `Inner` trusted-bridge spotlight; tap-to-focus 1-hop/2-hop & "+ Link person/org/project here" build-out drawer | `subapps/contacts/src/model.ts`, `viewer/graph-viewer.js`, `viewer/graph-viewer.css`, `main.ts` | `P25-C6` unit & E2E pass |
| **S4 — Mini PC Org Enrichment & Company News** | PocketBase migration `1766600000_contacts_org_news.js` (`contacts_org_news` server-derived collection + org `description`/`rss_url`/`enriched_at`/`news_enabled`); `server/pb_hooks/contacts-org.pb.js` + `lib/contacts-org-core.js` reusing `feed-core.js` (public website metadata + Wikipedia summary → `contacts_enrichment` proposals; company RSS + Google News → `contacts_org_news`, zero PII); Org card enrichment review + news feed; **Contact card "News since last touch"**; bump `contacts` to `0.8.0` and publish `published/contacts/` | `server/pb_migrations/`, `server/pb_hooks/`, `subapps/contacts/`, `published/contacts/` | `P25-C7`, `P25-C8`, PocketBase integration + Playwright axe WCAG 2.1 AA pass |

---

## 3. Governance & Cross-Model Roles (Core v4.1)

- **Gemini (`gemini-antigravity`):** `janus` (orchestrator), `qz` (`SA-2026-007 §14` & `D01`), `mara` (`T-92..T-95` threat review), `russ` (`D09` test plan & verification), `jane` (independent code/design review).
- **Claude Code (`claude-code`):** `anansi` (`D03` Design Brief), `jules` (S1–S4 build & tests).
- **Merge gate (ADR-005):** All agent-generated PRs require green CI, independent cross-model review, and Nick's explicit merge authorization.
