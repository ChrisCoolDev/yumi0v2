# Coding Standards

Enforced during `/code-review` (standards axis). Tooling already enforces TypeScript strictness (`npm run typecheck`) and Vitest (`npm run test`); focus reviews on invariants and design quality.

## 1. Security & Financial Invariants (Hard Rules)

- **Tenant isolation**: Every database query or mutation in `src/server/*` touching merchant data MUST scope by `merchantId` (and never fall back across tenants).
- **Server-side pricing**: Product prices, `ProductOptionGroup` `priceDelta`s, and delivery zone fees MUST always be recomputed from Neon PostgreSQL (`products`, `delivery_zones`). Never trust prices, totals, or deltas sent by an LLM tool call or Mini-App client payload.
- **Fail-closed signatures**: Webhook handlers (`/api/webhooks/whatsapp`, `/api/webhooks/whatsapp-flow`, `/api/webhooks/notchpay`) MUST verify cryptographic signatures before processing side effects and reject malformed/invalid requests (HTTP `403`, or HTTP `421` on Flow decryption failure).
- **E.164 phone checks**: Role checks (owner, driver) MUST use `phonesEqual` / `normalizePhone`, never raw string equality or substring matching.
- **Zero leaked secrets**: Never log, return to clients, or hardcode API keys, tokens, private keys, or webhook hashes. Never import Node-only scripts (`scripts/*`, `node:crypto`, `node:fs`) from `src/`.

## 2. Cloudflare Workers Runtime Rules (Hard Rules)

- **No module-level DB or Auth singletons**: Instantiate Neon `createDb(databaseUrl)` and Better Auth inside request/job handlers.
- **Web Crypto only** in `src/`: Use `crypto.subtle` (never Node `crypto`).
- **Free Tier awareness**: Durable Objects use `new_sqlite_classes`; keep Worker compressed bundle comfortably under 3 MiB.
- **Vitest portability**: Pure schemas and domain helpers used by unit tests MUST live in `src/lib/` (not inside files importing `cloudflare:workers` at top level).

## 3. Scope & Maintainability (Judgement Calls)

- **Exact scope**: Flag unrequested abstractions, extra UI controls, or speculative hooks outside the ticket acceptance criteria.
- **Concise, single-purpose helpers**: Avoid duplicated validation/formatting blocks when a shared helper exists in `src/lib/` or `src/server/bot/`.
- **Preserve unrelated comments/behavior**: Keep diffs minimal and surgical so any commit can be cleanly reverted.
