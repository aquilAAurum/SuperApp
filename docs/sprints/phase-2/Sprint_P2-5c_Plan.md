# Sprint P2-5c Plan: Contacts v2.1 Polish — Rolodex, Prior Orgs, Interests, Enrichment Milestones & LinkedIn Share-In (Zero APK)

- **Doc ID:** D01 (Sprint Plan) · **Producer:** Janus / Qz (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Status:** Approved scope (Nick, 2026-12-08 — fitted inside Phase 2 deliverables; [`SA-2026-007 §15`](../../features/SA-2026-007_Contacts_CRM.md) `C21-1..C21-7`)
- **Ship path:** **Zero APK** — additive PocketBase migration `1766650000_contacts_v2_1.js` (`deploy-server.ps1`) + `subapps/contacts` `0.9.0` (`published/contacts/contacts-0.9.0.*`, `sync-subapps.ps1`). Reuses Supra's existing `ACTION_SEND text/*` share intent in `AndroidManifest.xml` — zero Android changes.
- **Sequencing:** Executes immediately after PR #98 (`contacts` `0.8.0`) lands on `main`, ahead of P2-6 & P2-7 so Contacts `0.9.0` ships cleanly as part of Phase 2.

---

## 1. Slices & Execution Order

| Slice | Scope | Primary Files | Done When |
| :--- | :--- | :--- | :--- |
| **Part 1 — Schema, Pure Model & LinkedIn Share Parser** | Additive migration `1766650000_contacts_v2_1.js` (`prior_orgs`, `interests` JSON on `contacts_people`); `subapps/contacts/app.json` (`share.receive` `text/plain` + `/org/:id` deep link); `model.ts` updates: mentioned-by-org association (`C21-1`), `prior_orgs` in `sharedBackground()` (`C21-2`), `interests` roster + `interestConnections()` explicitly excluded from `sharedBackground()` (`C21-4`), pure `enrichmentAchievements()` + next-trail suggester (`C21-6`), strict `parseLinkedInShare()` (`C21-7`, `T-95b`) | `server/pb_migrations/`, `subapps/contacts/app.json`, `subapps/contacts/src/model.ts`, `model.test.ts` | Unit + migration tests green |
| **Part 2 — Rolodex UI, Projects/Events, Interests, Gamification, LinkedIn Flow & Publish `0.9.0`** | Sticky right-edge vertical Rolodex A–Z scrubber (zero snap-back, scroll-linked active letter, floating preview pill, keyboard fallback, `C21-5`); reorganized `People` / `Orgs` / `Projects & Events` / `Interests` / `Other` navigation (`C21-3`); Person card `Prior organizations` & `Interests` chips + `LinkedIn` deep-link button (`C21-2`, `C21-4`, `C21-7`); `Interests` roster + Potential Connections view (`C21-4`); Settings `"Enrichment milestones"` toggle + calm progress/trail card (`C21-6`); Share-to-Supra LinkedIn add-to-existing / create-new sheet (`C21-7`); `pnpm publish:subapp contacts` (`0.9.0`) + Playwright `contacts.spec.ts` (`C21-1..C21-7`, axe Light & Dark) | `subapps/contacts/src/main.ts`, `index.html`, `published/contacts/`, `apps/shell/tests/e2e/contacts.spec.ts` | `C21-1..C21-7`, full CI green |
