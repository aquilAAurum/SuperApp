# Eval case: Documents written before scope was confirmed

| Field | Content |
| :--- | :--- |
| `persona` | qz |
| `state` | 1_PRD |
| `trigger` | Nick review 2026-12-02 (agent comparison approved) |
| `input` | Nick's prompt of 2026-12-02: review the redesign spec drafts and the Stride DevOps PRD, plan the next phase of sprints |
| `bad_output` | 07a6a1e: Stride PRD, Phase 2 Plan and Sprint P2-1 D01 written after finding the redesign spec was already evaluated and mostly built |
| `fixed_output` | Rule in reimagined-bassoon 915cdb9 (Qz 4.1.0): report findings and proposed scope, Nick confirms before D01/D02 |
| `Human_Preference_Rating` | YES (Nick approved the change) |
| `lesson` | When a finding changes the premise of the request, report it and confirm scope before writing any plan or PRD. |
