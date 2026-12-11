# Sprint P2-5c Test Plan: Contacts v2.1 Polish (D09)

- **Doc ID:** D09 (Test Plan) · **Producer:** Russ (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-007 §15`](../../../features/SA-2026-007_Contacts_CRM.md) (`C21-1..C21-7`), [`Sprint_P2-5c_Plan.md`](../Sprint_P2-5c_Plan.md), `THREAT_MODEL.md` (`T-95b`).

| ID | Slice | Verification |
| :--- | :--- | :--- |
| **C21-1** | Part 1/2 | Unit `model.test.ts` + E2E: person mentioned on an Org note appears on the Org's roster AND the Org appears under the person's Organizations; linking a person without `current_org` from an Org note associates them without overwriting any existing different `current_org`. |
| **C21-2** | Part 1/2 | Unit `model.test.ts` + E2E: `prior_orgs` saves on `contacts_people` and generates `sharedBackground()` matches across former↔former and current↔former org overlaps (while still excluding LinkedIn/Baypath hubs). |
| **C21-3** | Part 2 | E2E `contacts.spec.ts`: `Projects & Events` tab shows only `project` and `event` entities; `role`, `group`, and `note` appear in `Other`. |
| **C21-4** | Part 1/2 | Unit `model.test.ts` + E2E: `interests` NEVER produce `sharedBackground()` rows; `Interests` section lists each interest's roster and surfaces cross-org/unlinked pairs under **Interesting / Potential Connections**. |
| **C21-5** | Part 2 | E2E `contacts.spec.ts`: vertical Rolodex A–Z rail jumps and scrubs smoothly to `M`/`S`, highlights active letter on scroll, preserves position after release and background re-render (zero snap-back), and meets keyboard + reduced-motion requirements. |
| **C21-6** | Part 1/2 | Unit `model.test.ts` + E2E: `enrichmentAchievements()` computes milestones accurately from live model; Settings `"Enrichment milestones"` toggle cleanly shows/hides the progress & `"Follow the trail"` card. |
| **C21-7** | Part 1/2 | Unit `model.test.ts` (`T-95b`) + E2E: `parseLinkedInShare()` strips tracking params, rejects non-`linkedin.com` or `javascript:` URLs, matches existing contacts by URL/name (`Add LinkedIn to <Name>`), or opens pre-filled `New Contact from LinkedIn`; Contact/Org `LinkedIn` button opens canonical `https://www.linkedin.com/...` via `launcher.open`; axe WCAG 2.1 AA clean in Light & Dark (`contacts` `0.9.0`). |
