# Triage Label Vocabulary

Canonical Matt Pocock triage roles mapped to this repository's local ticket `**Status:**` / `**Category:**` fields:

## Category Roles

| Canonical Role | Local Label | Meaning |
|---|---|---|
| `bug` | `bug` | Defect or regression in existing behavior |
| `enhancement` | `enhancement` | New feature, UX improvement, or refactor slice |

## State Roles

| Canonical Role | Local `**Status:**` Value | Meaning |
|---|---|---|
| `needs-triage` | `needs-triage` | Newly captured request awaiting review |
| `needs-info` | `needs-info` | Blocked on missing user decision or external detail |
| `ready-for-agent` | `ready-for-agent` | Spec/criteria verified; ready for `/implement` |
| `ready-for-human` | `ready-for-human` | Requires human action (Meta dashboard, secrets, deploy) |
| `wontfix` | `wontfix` | Explicitly dropped or out of scope |
| *(completed)* | `done` | Implemented, tests passing, reviewed, and committed |
