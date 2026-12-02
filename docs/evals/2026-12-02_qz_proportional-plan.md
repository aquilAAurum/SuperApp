# Eval case: Full ceremony on a single-owner sprint plan

| Field | Content |
| :--- | :--- |
| `persona` | qz |
| `state` | 1_PRD |
| `trigger` | Nick review 2026-12-02 (agent comparison approved) |
| `input` | Nick's prompt of 2026-12-02: review the redesign spec drafts and the Stride DevOps PRD, plan the next phase of sprints |
| `bad_output` | 07a6a1e: Sprint P2-1 D01 with unchecked boilerplate rows for every gate |
| `fixed_output` | Rule in reimagined-bassoon 915cdb9 (Qz 4.1.0): keep template structure, mark inapplicable rows N/A with a reason |
| `Human_Preference_Rating` | YES (Nick approved the change; he also asked to keep the plan's structure) |
| `lesson` | Fill the template in proportion to the Profile; N/A with a reason beats an unchecked box. |
