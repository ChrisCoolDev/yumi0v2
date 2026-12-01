# Domain Glossary

Canonical domain terms used across specs, tickets, code, and tests in Yumika:

- **Merchant (Tenant)**: A commerce/restaurant account in `merchants`, isolated by `merchantId` and accessible at `/store/$slug`.
- **WABA (WhatsApp Business Account)**: Meta business messaging account (`whatsapp_accounts.wabaId`) owning a `phoneNumberId` and optional `flowId`.
- **Owner / Driver / Customer**: Strict E.164 role routing (`phonesEqual`) in `src/server/bot/handler.ts`:
  - **Owner** (`merchants.ownerPhone`): Runs **Terrain Commands** (`liste`, `prêt`, `livreur`, `rupture #N`, `dispo #N`, `fermé`, `ouvert`, `#client`).
  - **Driver** (`merchant_drivers`): Runs delivery status updates (`liste`, `pris`, `arrivé`, `livré`, `problème`).
  - **Customer** (`customers`): Ordered via **Client FSM** (`conversation_sessions`).
- **ConversationDO**: Per-conversation SQLite Durable Object (`${merchantId}:${customerPhone}`) guaranteeing FIFO ordering and 7-day idempotency.
- **Session FSM**: Stateless DB-backed state machine in `src/server/bot/client-fsm.ts` (`idle` → `ordering` → `awaiting_confirmation` → `awaiting_collection_mode` → `awaiting_schedule` → `awaiting_saved_address`/`awaiting_zone`/`awaiting_address` → `awaiting_payment_method` → `awaiting_phone` → `awaiting_payment_confirmation`).
- **Product Options & Modifiers**: `ProductOptionGroup` & `SelectedOption` (`src/lib/product-options.ts`). Distinct variant/note combinations in `cart_items` are keyed by `itemSignature`.
- **Menu Delivery Strategy** (`resolveMenuDeliveryStrategy`): Chooses between **Meta Flow** (`flow`), **Mini-App Menu** (`cta_url` opening `/m/$slug?t=<signedToken>`), and **Interactive Category List** (`list`) with automatic fallback.
- **Cash Anti-Fraud**: Merchant settings (`requireMomoFirstOrder`, `maxCashOrderAmount`) evaluated server-side by `evaluatePaymentMethods` to hide/reject Cash when Mobile Money is available.
- **Payment Settlement & Workflow**: `NotchPay` checkout triggered via `initiateMobileMoneyCheckout` + durable `PaymentVerificationWorkflow`, settled idempotently once via `settleOrderPaymentSuccess`.
