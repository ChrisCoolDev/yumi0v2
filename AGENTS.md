# Yumika / Shoper — WhatsApp Commerce

Multi-tenant WhatsApp commerce, AI voice/text ordering, and Mobile Money (NotchPay) platform for Cameroon & Sub-Saharan Africa on Cloudflare Workers + TanStack Start + Neon PostgreSQL (Drizzle ORM).

## Agent skills

- Issue tracker config & operations: [docs/agents/issue-tracker.md](./docs/agents/issue-tracker.md)
- Triage label vocabulary: [docs/agents/triage-labels.md](./docs/agents/triage-labels.md)
- Domain vocabulary: [GLOSSARY.md](./GLOSSARY.md)
- Coding & review standards: [CODING_STANDARDS.md](./CODING_STANDARDS.md)
- Architecture Decision Records (ADRs): [docs/adr/README.md](./docs/adr/README.md)

## Workflow & Git Discipline

- Work in **small, vertical-slice tickets** (`/to-spec` → `/to-tickets` → `/implement` → `/code-review`).
- Create a dedicated short-lived branch per feature or fix (`feat/<slug>` or `fix/<slug>`), and keep **1 ticket = 1 atomic commit** for effortless rollback.
- Implement **strictly** what the approved ticket/spec requests — zero speculative extras or unrequested scope.
- Never stage, echo, or modify `.env` or `.dev.vars` secrets.

## Verification Commands

- Typecheck: `npm run typecheck`
- Tests: `npm run test` (or single file: `npx vitest run tests/<file>.test.ts`)
- Full build & Worker check: `npm run cf-typegen && npm run build && npx wrangler deploy --dry-run`
- DB schema changes: `npm run db:generate` then apply via `npm run db:migrate` (parse `DATABASE_URL` safely in Node, never `source .dev.vars`).
