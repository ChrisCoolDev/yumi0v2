# Issue Tracker Configuration

## Active Tracker: Local Markdown Files (`.scratch/`)

This repository uses local Markdown files for specs and vertical-slice tickets so feature breakdown and rollback tracking stay fast, offline-ready, and free of remote account friction.

### Directory Layout

- **Specs** (`/to-spec`): `.scratch/<feature-slug>/spec.md`
- **Tickets** (`/to-tickets`): `.scratch/<feature-slug>/issues/<NN>-<slug>.md`
  - Numbered sequentially from `01` in dependency order (blockers first).
  - Strictly **one ticket per file**.

### Operations

1. **Publish spec**: Write `.scratch/<feature-slug>/spec.md` using the `to-spec` template and mark status `ready-for-agent`.
2. **Publish tickets**: Create `.scratch/<feature-slug>/issues/01-<slug>.md`, `02-<slug>.md`, etc., listing explicit blocking edges under `**Blocked by:**`.
3. **Select next work (frontier)**: Pick the lowest-numbered ticket whose `**Status:**` is `ready-for-agent` and whose `**Blocked by:**` tickets are all `done` (or `None`).
4. **Update ticket status**: Change `**Status:**` in the ticket file from `ready-for-agent` → `in-progress` → `done` (and check off acceptance criteria `- [x]`) as work completes.

### Optional Future Switch: GitHub Issues

Remote repository is `ChrisCoolDev/yumi0v2`. If switching from local files to GitHub Issues later, ensure `gh auth switch` points to `ChrisCoolDev` before running `gh issue` commands, and update this file accordingly.
