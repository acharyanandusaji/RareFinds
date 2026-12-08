# FEATURES

Living Shopify-parity tracker. Status vocabulary: **Done**, **In progress**,
**Planned**, **Won't do** (with reason). Updated at the end of every phase.

Current phase: **0 — Architecture complete, no application code**.
Everything customer-facing is Planned until its phase is built and tested.

---

## Foundation and architecture (Phase 0)

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Architecture document, module map, event/permission/provider contracts | Done | 0 | `ARCHITECTURE.md`, `docs/` |
| Complete schema contract with ER diagrams | Done | 0 | Tier 1 frozen after review; Tier 2+ directional |
| Assumptions and 3 owner decisions | Done | 0 | `docs/DECISIONS.md`; defaults applied |
| Docker infrastructure (Postgres+pgvector, Redis, MinIO, Mailpit) | Done | 0 | `docker-compose.yml`; app services in Phase 1 |
| Application code, migrations, seed | Planned | 1 | Nothing runnable yet, stated honestly |
| CI, Husky, lint/typecheck/test pipeline | Planned | 1 | Workflow added with the first code |
| OpenAPI spec generated and committed | Planned | 1 | From zod DTOs |
| Backups and tested restore | Planned | 1 | Nightly dump + weekly drill; hardened Phase 6 |

---

## Tier 1 — launch (Phases 1–3)

### Catalog

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Products with draft/active/archived states | Planned | 1 | Publish validates HSN, price, images, alt text |
| Variants and options (size/color/etc.) | Planned | 1 | Integer paise; per-variant SKU, barcode, cost, weight, HSN/GST |
| Product images and media library | Planned | 1 | Presigned upload, `sharp` re-encode, AVIF/WebP, alt text |
| Categories (taxonomy tree) | Planned | 1 | Separate from merchandising collections |
| Manual collections | Planned | 1 | Ordered product list |
| Rule-based collections | Planned | 1 | Validated rule DSL (tag, price, category, stock) |
| SKUs and barcodes | Planned | 1 | Unique partial indexes; barcode can be absent |
| Cost price and selling price | Planned | 1 | Cost used for margin; never exposed publicly |
| Stock display and availability filters | Planned | 1 | Availability from inventory projection; no oversell |
| Search and filters | Planned | 1 | Postgres FTS + trigram; facets in one query |
| CSV bulk import/export | Planned | 1 | Validated rows, dry-run report, idempotent by SKU |
| SEO fields on products/collections | Planned | 3 | Title, description, OG image, canonical |
| Barcode lookup prefill for add-product | Planned | 2 | Provider behind interface; manual fallback |

### Inventory operations, QR, and POS

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Append-only inventory ledger | Planned | 1 | Who/when/why, before/after, idempotency key; UPDATE/DELETE blocked. Write path in Phase 1; operations UI in Phase 2 |
| Stock levels per location | Planned | 1 | Projection reconciled against the ledger |
| Stock reservation and expiry | Planned | 1 | Conditional SQL update; no read-then-write; race tests |
| Daily ledger reconciliation and drift alert | Planned | 2 | Ledger is the source of truth |
| QR code per SKU | Planned | 2 | Signed token; printable |
| QR code per physical item (serialized units) | Planned | 2 | `inventory_units`; sold/damaged/lost states |
| Configurable label sheets | Planned | 2 | 38x25mm, 50x25mm, A4 grids; PDF in worker |
| Phone scanner PWA | Planned | 2 | BarcodeDetector + zxing fallback, torch, manual entry |
| Add product by barcode scan | Planned | 2 | Provider prefill; manual fallback; only cost/sell/qty required |
| Mini POS (cash/UPI/manual) | Planned | 2 | Scan to cart, GST invoice, stock deduction, session close |
| Stock adjust by scan | Planned | 2 | In/out/damaged/lost with reason codes and notes |
| Cash session reconciliation | Planned | 2 | Expected vs counted, variance, audit |
| Multi-location transfers | Planned | 4 | Ledger pair with one idempotency key |

### Cart and checkout

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Guest checkout | Planned | 1 | Default path; no forced account |
| Customer accounts | Planned | 1 | Email OTP primary, password optional |
| Saved addresses and address book | Planned | 1 | Address snapshot copied onto orders |
| Order notes at checkout | Planned | 1 | Printed on packing slip |
| Stock reservation with race handling | Planned | 1 | Conditional SQL update, 15-min TTL |
| Failed/abandoned payment recovery | Planned | 1 | Order stays payable; retry link; stock release on expiry |
| Shipping rate selection | Planned | 2 | One flat rate in Phase 1; zones/weight/price rules in Phase 2 |
| Discount code entry | Planned | 2 | Validated server-side, snapshotted; discounts ship in Phase 2 |
| COD checkout | Planned | 1 | Payment pending until delivery |
| Cart merge on login | Planned | 1 | Guest cart token merged into customer cart |
| Address/pincode serviceability check | Planned | 2 | Based on shipping zones/carrier |

### Payments

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Razorpay UPI, cards, netbanking, wallets | Planned | 1 | Standard Checkout; no card data on server |
| Server-side signature verification | Planned | 1 | Callback + webhook; raw body, constant-time compare |
| Webhook idempotency and out-of-order handling | Planned | 1 | Unique provider event id, state-machine guards, fixtures |
| Payment capture and failure states | Planned | 1 | Amount/currency/order checks |
| Full and partial refunds | Planned | 1 | Line-based; idempotency keys; credit note |
| COD order type and collection | Planned | 1 | Captured on delivery; staff attribution |
| Payment reconciliation view | Planned | 2 | Gateway vs order vs settlement |
| UPI QR at POS | Planned | 4 | Manual UPI reference in Phase 2; QR later |

### Orders and fulfilment

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Order lifecycle (placed/paid/packed/shipped/delivered/cancelled/refunded) | Planned | 1 | Explicit state machine, guarded transitions |
| Order timeline with staff notes | Planned | 1 | Append-only `order_events`; customer/internal visibility |
| Fulfilment and packing slips | Planned | 1 | Multiple fulfilments per order; location-aware |
| Shiprocket/Delhivery integration behind interface | Planned | 2 | Stub in Phase 1; live adapter when account exists |
| Tracking numbers and customer tracking page | Planned | 1/2 | Manual AWB first, carrier updates later |
| Cancellation with stock release | Planned | 1 | Refund required flag; audit |
| Order export CSV | Planned | 2 | Permissioned |
| Returns/exchanges (RMA) | Planned | 4 | See Tier 2 |

### Customers

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Customer accounts and order history | Planned | 1 | Guest order lookup by signed token |
| Email OTP login | Planned | 1 | Hashed codes, expiry, attempt limits |
| Address book | Planned | 1 | Default shipping/billing |
| Tags and notes | Planned | 1 | Admin-side segmentation |
| Data export and deletion | Planned | 1 | GDPR-style; anonymize, keep financial records |
| Customer segmentation | Planned | 4 | Uses tags/order history |

### Discounts

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Discount codes | Planned | 2 | Percentage, fixed, free shipping |
| Automatic discounts | Planned | 2 | No code required; priority rules |
| Buy-X-get-Y | Planned | 2 | Line-level free units, allocation snapshotted |
| Usage limits (total and per customer) | Planned | 2 | Transactional enforcement |
| Date ranges and minimum order/quantity | Planned | 2 | IST display, UTC storage |
| Stacking rules | Planned | 2 | `stackable` + priority; deterministic |
| Gift cards and store credit | Planned | 4 | Append-only credit ledger |
| Referral/loyalty discounts | Planned | 7+ | Tier 3, only if requested |

### Tax and invoicing

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| GST engine (inclusive pricing) | Planned | 1 | One tested money/rounding module |
| HSN codes and GST rate per variant | Planned | 1 | Snapshot on order lines |
| CGST/SGST/IGST split by place of supply | Planned | 1 | Shipping state vs seller state |
| GST invoice PDF per order | Planned | 1 | Seller/buyer, HSN table, amount in words, ₹ font |
| Credit notes for refunds | Planned | 1 | Separate numbering, linked to invoice/refund |
| Gap-controlled invoice numbering | Planned | 1 | FY-based, transactional row lock |
| GST reports | Planned | 2 | Rate-wise and HSN-wise summaries |
| E-invoice/IRN | Planned | 7+ | Only if turnover crosses the threshold; not assumed |
| Global tax engines | Won't do | — | Out of scope; India GST only |

### Shipping

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Flat shipping rate | Planned | 1 | One default rate; integer paise, applied before tax |
| Shipping zones (state/rest of country) | Planned | 2 | Non-overlapping priority |
| Flat, weight-based, price-based rates | Planned | 2 | Integer paise, weight in grams |
| Free-shipping thresholds | Planned | 2 | Applied before tax |
| COD fees | Planned | 2 | Per rate/zone |
| Carrier adapter interface and stub | Planned | 1 | Full flow works with stub |
| Live carrier rates/labels/tracking | Planned | 2 | After account selection |
| Serviceability by pincode | Planned | 2 | Carrier or zone data |

### Notifications

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Transactional email provider interface | Planned | 1 | Resend production, console dev, SES swappable |
| Order confirmation, shipped, delivered, refund, invoice emails | Planned | 1 | Editable templates, retries, deliveries logged |
| SMS interface | Planned | 1 | Console until DLT registration; MSG91 adapter |
| WhatsApp interface | Planned | 2 | Meta Cloud API; template approval required |
| Editable notification templates | Planned | 1 | Safe variables, no arbitrary code |
| Abandoned-cart email/WhatsApp | Planned | 4 | See Tier 2 |

### Staff, permissions, audit

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Staff accounts | Planned | 1 | Owner account only in Phase 1; staff invites ship with roles in Phase 2 |
| Roles: owner/manager/staff/read-only/POS | Planned | 2 | Granular permission keys |
| Permission guard on every admin route | Planned | 2 | Deny by default, 403 tests; owner-only routes guarded in Phase 1 |
| Audit log on every sensitive change | Planned | 1 | Append-only, before/after, request id |
| Optional admin 2FA (TOTP) | Planned | 2 | Enforceable per role in Phase 6 |
| Admin session management | Planned | 1 | Opaque hashed tokens, instant revoke |

### Theme and event system

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Theme packs as versioned data, not CSS | Planned | 3 | zod-validated JSON; immutable versions |
| Design tokens (light/dark, colors, fonts, radius, spacing, shadows) | Planned | 3 | CSS custom properties; whitelisted fonts |
| Swappable icon set | Planned | 3 | Whitelisted registry, no arbitrary SVG uploads |
| Theme assets (logo variants, hero, patterns, favicon) | Planned | 3 | `files` rows, image-only, re-encoded |
| Whitelisted animations with parameters | Planned | 3 | Snowfall, confetti, leaves, sparkles, diya glow, marquee, countdown |
| Content slots (announcement bar, hero, badges, footer message) | Planned | 3 | Text/links only, length-limited |
| Draft/preview/published/archived lifecycle with history | Planned | 3 | Versions immutable; audit |
| Signed, expiring preview link/cookie | Planned | 3 | Desktop/mobile iframe; no-store, noindex, never public |
| Publish confirmation with change summary | Planned | 3 | Explicit acknowledgement; permission-guarded |
| Scheduling in IST with calendar and auto-revert | Planned | 3 | Start/end, default theme at end |
| Overlapping schedule prevention | Planned | 3 | Postgres exclusion constraint on time ranges |
| One-click rollback | Planned | 3 | Copies prior version into a new published version |
| Duplicate theme pack or version | Planned | 3 | Original untouched |
| Seed presets (Default, Christmas, New Year, Diwali, Holi, Eid, Black Friday, Summer Sale) | Planned | 3 | Editable and duplicable |
| Global kill switch (animations/default theme) | Planned | 3 | Instant, audited, owner-only |
| Cached published theme with publish revalidation | Planned | 3 | Tag-based; preview bypasses cache |
| Editor: live preview, color pickers, icon picker, animation sliders, compare view | Planned | 3 | Same-origin preview, no admin secrets in iframe |
| WCAG AA contrast gate | Planned | 3 | Critical pairs block publish; override audited |
| `prefers-reduced-motion`, particle caps, lazy animation loading | Planned | 3 | Mobile caps; pause when hidden |
| Lighthouse mobile >= 90 gate | Planned | 3 | Measured on seeded default theme |
| No arbitrary user JavaScript/HTML/CSS | Planned | 3 | Structural safety, not sanitization-only |
| Internal event bus and transactional outbox | Planned | 1 | At-least-once, idempotent consumers, DLQ |
| Outgoing webhooks and feeds | Planned | 4 | Signed deliveries with retry log |

### SEO and CMS

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Meta tags and OpenGraph | Planned | 3 | Per product/collection/page |
| JSON-LD product schema | Planned | 3 | Price, availability, rating when real |
| sitemap.xml and robots.txt | Planned | 3 | Excludes admin, preview, account |
| Clean URLs | Planned | 1 | Handles/slugs, stable canonical |
| 301/302 redirect manager | Planned | 3 | Loop detection, hit counter |
| Policy pages (returns/privacy/terms/shipping) | Planned | 3 | Editable HTML, sanitized |
| Menus and navigation | Planned | 3 | Header/footer/mobile |
| Blog | Planned | 4 | Tier 2 |
| Cookie consent and privacy controls | Planned | 6 | Compliance pass |

### Admin dashboard

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Sales, orders, revenue, AOV | Planned | 2 | Daily rollups, date filters |
| Top products and low stock | Planned | 2 | Uses ledger-derived availability |
| Profit margin (cost vs selling) | Planned | 2 | Labeled "cost before ITC" unless purchase tax recorded |
| Date filters and CSV export | Planned | 2 | Permissioned |
| Conversion funnel and cohorts | Planned | 4 | Tier 2 analytics |
| Live order queue and alerts | Planned | 1 | New paid orders, failed payments |

### Cross-cutting platform, security, and operations

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| zod validation at every boundary | Planned | 1 | Unknown write fields rejected |
| Provider interfaces with mocks | Planned | 1 | Payments, shipping, email, messaging, storage, lookup, AI |
| Health and readiness endpoints | Planned | 1 | DB/Redis/storage/queue checks |
| Structured JSON logs and request IDs | Planned | 1 | PII/secret redaction |
| Error tracking hooks (Sentry-compatible) | Planned | 1 | No-op in dev |
| Responsive image optimization | Planned | 1 | Next/Image + AVIF/WebP; immutable CDN keys |
| Branded error and checkout-recovery pages | Planned | 1 | No stack traces in production |
| Rate limiting | Planned | 1 | Redis-backed, per route class |
| CSRF and secure headers/CSP | Planned | 1 | Nonce-based CSP; strict admin frame policy |
| OpenAPI spec generated and committed | Planned | 1 | From zod DTOs |
| CI (lint, typecheck, unit, integration, e2e, migrations) | Planned | 1 | Required to merge |
| Nightly backups + tested restore | Planned | 1/6 | Offsite, encrypted; weekly drill |
| OWASP Top 10 review | Planned | 6 | Findings fixed or documented |
| Load test (20 concurrent checkouts, no oversell) | Planned | 6 | k6 against staging |
| Deployment guide and production checklist | Planned | 6 | VPS first, Vercel port documented |
| Cookie consent and privacy controls | Planned | 6 | Consent-gated analytics |
| Data export/deletion for customers | Planned | 1 | Financial records retained/anonymized |

---

## Tier 2 — Phase 4

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Abandoned-cart recovery (email/WhatsApp) | Planned | 4 | Scheduled steps, cancel on order, opt-out |
| Gift cards | Planned | 4 | Hashed codes, balance ledger, expiry |
| Store credit | Planned | 4 | Append-only ledger, refunds can issue credit |
| Reviews and ratings | Planned | 4 | Moderation, verified purchase, images |
| Wishlist | Planned | 4 | Account or guest token |
| Recommendations | Planned | 4 | Co-purchase/related, no AI required |
| Recently viewed | Planned | 4 | Cookie/local storage + optional account sync |
| Analytics: funnel, repeat rate, cohorts, margin by product | Planned | 4 | Rollups + live today |
| Blog | Planned | 4 | Sanitized content, SEO, sitemap |
| Multi-location inventory | Planned | 4 | Schema ready from Phase 1; UI in Phase 2/4 |
| Purchase orders and supplier tracking | Planned | 4 | Receiving writes ledger; optional ITC field |
| Bundles | Planned | 4 | Component stock deduction |
| Pre-orders | Planned | 4 | Explicit payment/stock policy |
| Back-in-stock alerts | Planned | 4 | Subscriptions + notification job |
| Returns/exchanges (RMA) | Planned | 4 | Approve, receive, restock, refund, credit note |
| Outgoing webhooks | Planned | 4 | Signed, retries, delivery log |
| Public REST API with API keys | Planned | 4 | Scoped keys, separate versioning |
| Google Merchant feed | Planned | 4 | Validated feed, scheduled generation |
| Meta catalog feed | Planned | 4 | Same pipeline, different schema |
| GA4 and Meta Pixel | Planned | 4 | Consent-gated, server events where possible |

---

## Tier 3 — Phase 7+ (only on request)

| Feature | Status | Phase | Notes |
|---------|--------|:-----:|-------|
| Multi-currency presentment | Planned | 7+ | Schema fields exist; tax remains INR/GST |
| Multi-language UI and content | Planned | 7+ | Translation table exists; content work is the cost |
| Subscriptions | Planned | 7+ | Needs payment mandate/recurring design first |
| Loyalty and referrals | Planned | 7+ | Points ledger, fraud considerations |
| Marketplace sync (Amazon/Flipkart) | Planned | 7+ | Separate integration surface, rate limits |
| Fraud scoring | Planned | 7+ | Start with rules (velocity, COD history); no black box |
| B2B/wholesale price lists | Planned | 7+ | Customer groups, tax invoice differences |

---

## Explicitly out of scope

| Feature | Status | Reason |
|---------|--------|--------|
| Shop Pay equivalent | Won't do | No strategic value in India; Razorpay covers UPI/cards |
| Global tax engines beyond GST | Won't do | India-only business; would add unmaintained complexity |
| Storing or processing raw card data (PCI) | Won't do | Razorpay Standard Checkout keeps card data off our servers |
| Shopify App Store-style ecosystem | Won't do | Single-owner platform; modules are internal, not a marketplace |
| Multi-vendor marketplace | Won't do | Business is own-stock resale; schema is single-seller by design |
| Native iOS/Android apps | Won't do | PWA covers scanner and storefront; native is duplicate cost |
| Crypto payments | Won't do | Not requested; regulatory and accounting burden |
| Kubernetes/microservices | Won't do | One VPS and a modular monolith are simpler and sufficient |

---

## Known gaps at Phase 0

- No runnable app, migrations, seed, or tests yet. Only documentation and local
  infrastructure exist.
- Barcode lookup provider is not selected; add-by-scan will ship with a stub and
  manual fallback until coverage/cost is verified.
- No shipping carrier account; the stub provider is the Phase 1 path.
- Razorpay live activation is an owner task; sandbox is the development target.
- SMS/WhatsApp require DLT/WhatsApp template approval; email-only launch is the
  fallback.
- E-invoicing/IRN is deliberately not built.
- Tier 3 is intentionally unspecified in detail until Tiers 1–2 are stable.
