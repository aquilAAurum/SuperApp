# Sprint P2-5 Test Plan: Contacts v2 Redesign (D09)

- **Doc ID:** D09 (Test Plan) · **Producer:** Russ (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-007 §14`](../../../features/SA-2026-007_Contacts_CRM.md), [`Sprint_P2-5_Plan.md`](../Sprint_P2-5_Plan.md), `THREAT_MODEL.md` (`T-92..T-95`).

---

## 1. Test Cases (`P25-C1..C8`)

| ID | Slice | Requirement | Verification |
| :--- | :--- | :--- | :--- |
| **P25-C1** | S1 | **Model C Relationship Health & `Acolyte` circle:** `healthModel()` scores `inner`, `acolyte` (default 180 d, extended gentle band `0.81–1.50`, Inner-level trust preserved), `active`, `warm`, `network`, and `dormant` accurately; `no_reach_out` / unscheduled returns `unscheduled`. | Unit `subapps/contacts/src/model.test.ts`; E2E `contacts.spec.ts` |
| **P25-C2** | S1 | **People list indicators:** Rows show non-color-only Health flag, Circle badge (`Acolyte` / `Inner`), Executive seniority badge (`C-Suite` / `VP` / `Director`), and time since last contact (`12d ago`, `4mo ago`, `Never`). | Unit `model.test.ts`; E2E `contacts.spec.ts` + axe WCAG 2.1 AA (Light & Dark) |
| **P25-C3** | S1 | **Shared background exclusion:** `sharedBackground()` excludes `LinkedIn` / `LinkedIn Network` / `LinkedIn Content` and `Baypath` / `Baypath Content` / `Baypath Humane Society` hub nodes from shared-background rows while preserving explicit edges and Context filters. | Unit `model.test.ts` (explicit LinkedIn & Baypath fixtures) |
| **P25-C4** | S1 | **Lossless Merge & Cleanup (`T-95`):** `planMerge()` re-points interactions, edges (eliminating self-loops), contact points (deduped by `channel + value_norm`), key dates, memberships, and appends non-empty Markdown notes; soft-deletes absorbed record; Duplicates/Cleanup view lists candidates cleanly. | Unit `model.test.ts` (adversarial duplicate & self-edge fixtures); E2E merge preview + confirm |
| **P25-C5** | S2 | **Obsidian-style lightweight editing (`T-94`):** Inline editable header + Markdown note body with `[[Wikilink]]` autocomplete creates/updates `contacts_edges` on save, renders safely with zero `innerHTML` (script/HTML stays plain text), and passes axe at 360 px / 130% font. | Unit `model.test.ts` (wikilink parser & edge diff); E2E inline edit + XSS regression + axe |
| **P25-C6** | S3 | **Discovery Graph v2:** Graph visually distinguishes network hub nodes vs people, hides LinkedIn/Baypath catch-all hubs by default with a toggle, spotlights `Acolyte` & `Inner` bridges, and supports tapping any node for 1-hop/2-hop focus and `"+ Link here"` build-out. | Unit `model.test.ts` (`graphData` v2 options) + `viewer.test.ts`; E2E graph drawer & add-link flow |
| **P25-C7** | S4 | **Mini PC Org enrichment & company news (`T-92`, `T-93`, `T-94`):** Server rejects SSRF URLs (`http://`, `127.0.0.1`, `100.64.x.x`, `.ts.net`, userinfo), never includes person PII in outbound requests, strips HTML/bidi/control chars, writes proposed facts to `contacts_enrichment`, stores capped headlines in read-only `contacts_org_news` (ops rejects client writes). | Server unit `contacts-org-core.test.mjs`; PocketBase integration test (`pb-integration.mjs`) |
| **P25-C8** | S4 | **Dual News Surfacing:** Organization card shows enriched proposals (Accept/Reject) + company news feed; **Contact card ("News since last touch")** displays all headlines for the person's current org published after `last_touch` (or latest 5 if unset), opening links via `launcher.open` with host display and `"via Google News"` label. | Unit `model.test.ts` (`orgNewsSinceTouch`); E2E Org card + Contact card news filtering + axe WCAG 2.1 AA |

---

## 2. Release & Hygiene Gates

- `pnpm check` (Step 0, docs, lint, typecheck, all unit tests) — **PASS**
- `pnpm test:e2e` (Playwright + `axe-core` WCAG 2.1 AA in Light and Dark themes, `reducedMotion: 'reduce'`) — **PASS**
- PocketBase integration test (`contacts_org_news` migration + hooks + owner-only read-only enforcement) — **PASS**
- `pnpm publish:subapp contacts` — `published/contacts/contacts-0.8.0.*` verified intact by Step 0.
- **Zero APK changes:** `apps/shell/android/` untouched in Sprint P2-5.
