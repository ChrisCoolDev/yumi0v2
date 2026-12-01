# ADR-001: Cloudflare R2 Media Storage & Worker Proxy for Storefront HD Images

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

Redesigning the mobile ordering storefront (`/m/$slug`) around a DoorDash-inspired light layout requires crisp HD photography for merchant cover banners, round store logos, wide featured cards, and the 2-column product grid.

Existing `imageThumbBase64` fields (`200×200` JPEG `< 25 KB` stored directly in PostgreSQL) were designed for Meta WhatsApp Flows `start.image` constraints and look blurry when stretched to hero banners or large product cards. Storing HD images as Base64 in Neon would bloat database rows and slow catalog queries.

## Decision

1. **Cloudflare R2 Binding (`MEDIA_BUCKET`)**:
   - Bind a Cloudflare R2 bucket named `MEDIA_BUCKET` in `wrangler.jsonc`.
   - Use client-side resizing (`WebP` / `JPEG`, ~800px–1200px max edge, under 2 MB upload cap) before uploading.
2. **Authenticated Tenant-Scoped Uploads**:
   - Storefront & catalog image uploads run through authenticated merchant endpoints/functions (`requireMerchantAccess`), verifying MIME type (`image/webp`, `image/jpeg`, `image/png`) and byte limit.
   - Store objects under strict tenant-scoped keys:
     `merchants/<merchantId>/<kind>/<uuid>.<ext>` where `kind ∈ {cover, logo, categories, products}`.
   - Persist the served path `/api/media/<key>` into `merchants.coverImageUrl`, `merchants.logoImageUrl`, `product_categories.imageUrl`, and `products.imageUrl`.
   - Keep generating `imageThumbBase64` (`< 25 KB`) for categories/products so Meta WhatsApp Flows compatibility remains intact.
3. **Public Worker Media Proxy (`GET /api/media/$`)**:
   - Serve stored objects via a Worker route validating keys against a strict safe regex (no path traversal), reading from `env.MEDIA_BUCKET`, and returning `Cache-Control: public, max-age=31536000, immutable`.
   - Works identically in local Miniflare (`vite dev`) and Cloudflare production without requiring custom R2 public domains or CORS workarounds.

## Consequences

- Crisp HD photography across `/m/$slug` with near-zero latency and Cloudflare edge caching.
- Zero Neon PostgreSQL bloat; uses Cloudflare R2 Free Tier (10 GB storage, zero egress fees).
- Clean separation between HD web media (`imageUrl` via R2) and Meta WhatsApp Flow thumbnails (`imageThumbBase64`).
