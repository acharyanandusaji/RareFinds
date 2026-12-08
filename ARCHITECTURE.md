# RareFinds — Architecture

Status: **Phase 0 (architecture only)**. No application code exists yet. This
document is the contract to review before Phase 1. Assumptions and the three
owner decisions are in [docs/DECISIONS.md](docs/DECISIONS.md); event, permission,
and provider contracts are in [docs/EVENTS.md](docs/EVENTS.md),
[docs/PERMISSIONS.md](docs/PERMISSIONS.md), and
[docs/PROVIDERS.md](docs/PROVIDERS.md).

Target: a Shopify-class, single-seller, India-first commerce platform that one
person can own, run on one VPS, and extend without vendor lock-in.

---

## 1. Stack

| Layer | Choice | Why / constraints |
|-------|--------|--------------------|
| Storefront + admin | Next.js (App Router), TypeScript strict, Tailwind | SSR/ISR for SEO; one app with `/admin` route group; admin is code-split and `noindex` |
| API | NestJS on Fastify, REST `/api/v1` | Transaction control, guards, DI, queues, OpenAPI; long-running process suits VPS |
| Worker | Node process + BullMQ | Emails, PDFs, image processing, feeds, AI, webhooks, scheduled theme switches |
| DB | PostgreSQL 16 + `pgvector`, `pg_trgm` | Relational commerce core, FTS, vector search, exclusion constraints |
| ORM | Drizzle + SQL migrations | Postgres-specific constraints/triggers/indexes stay visible; no engine binary; see D1 |
| Cache/queue | Redis 7 + BullMQ | Sessions/rate limits/cache + jobs with retries and backoff |
| Storage | S3 API (`@aws-sdk/client-s3`): MinIO local, R2 prod | Presigned uploads, private invoice PDFs, CDN for public media |
| Payments | Razorpay Standard Checkout (custom adapter) | UPI/cards/netbanking; no card data on our servers; no official v2 plugin exists |
| Email | `EmailProvider`: Resend prod, console dev | Simple deliverability; swappable to SES |
| SMS/WhatsApp | `MessagingProvider`: MSG91 / Meta Cloud API, console dev | India DLT/WhatsApp templates; disabled until registration exists |
| PDF | `@react-pdf/renderer`, `qrcode`, `bwip-js` | No Chromium on a small VPS; embedded Noto Sans for ₹ |
| Images | `sharp` in worker; Next/Image responsive sizes | Resize/AVIF/WebP, strip EXIF, re-encode untrusted uploads |
| Validation | zod at every boundary; OpenAPI generated | Runtime + types from one schema |
| Tests | Vitest, Testcontainers/compose services, Playwright | Unit for money/tax/stock; integration for webhooks; e2e checkout/theme |
| Tooling | pnpm workspaces, Turborepo, ESLint, Prettier, Husky, GitHub Actions | One repo, cached tasks |

Runtime target: Node.js 22 LTS in Docker (local Node may be newer; production is
pinned). All timestamps `timestamptz`; application timezone Asia/Kolkata; INR.

---

## 2. System shape

```mermaid
flowchart LR
  subgraph Client
    B[Browser / PWA scanner]
    A[Admin browser]
  end

  subgraph Edge
    C[Caddy: TLS, compression, security headers]
  end

  subgraph App
    W[Next.js web<br/>storefront + /admin]
    API[NestJS API<br/>/api/v1]
    WK[Worker<br/>BullMQ consumers]
  end

  subgraph State
    PG[(PostgreSQL 16<br/>pgvector + pg_trgm)]
    RD[(Redis 7)]
    S3[(MinIO / R2)]
  end

  subgraph External
    RZ[Razorpay]
    EM[Email provider]
    MSG[SMS / WhatsApp]
    SH[Shipping carrier]
    AI[AI provider]
    BK[Barcode lookup]
  end

  B --> C --> W
  A --> C
  W -->|SSR fetch + signed revalidate| API
  W -->|presigned upload| S3
  API --> PG
  API --> RD
  API -->|enqueue| RD
  WK -->|consume| RD
  WK --> PG
  WK --> S3
  API -->|create order / verify| RZ
  RZ -->|webhook| API
  WK --> EM
  WK --> MSG
  WK --> SH
  WK --> AI
  API --> BK
  SH -->|webhook| API
```

Key properties:

- **Modular monolith.** One API deployable, internally split into modules with
  explicit boundaries. No network hop between modules; communication is through
  the event bus or a module's public service interface.
- **One source of truth.** Postgres. Redis holds only cache, sessions, rate
  limits, and queue state; losing Redis loses no business data.
- **Stateless app containers.** Uploads go to object storage; no local disk
  assumptions. This keeps the Vercel/container-host escape hatch open.
- **Two write paths.** Storefront/admin HTTP and background jobs both call the
  same domain services; jobs are thin and idempotent.

---

## 3. Module map

Each module owns its tables, routes, admin pages, permissions, events, and tests.
A module manifest declares its feature flag, permissions, admin navigation, and
subscribed events. Removing a module must not require editing another module.

| Module | Owns | Phase | Key permissions | Publishes |
|--------|------|:-----:|-----------------|-----------|
| `platform` | settings, sequences, files, audit, outbox, idempotency, health, jobs | 1 | `settings:*`, `audit:read`, `job:*`, `backup:run` | `job.failed`, `backup.*` |
| `identity` | staff, roles, permissions, sessions, 2FA, customer OTP | 1/2 | `staff:*`, `role:*` | security audit only |
| `catalog` | products, variants, options, categories, collections, media, CSV | 1 | `product:*`, `collection:*`, `category:*`, `media:*`, `catalog:*` | `catalog.*` |
| `inventory` | locations, levels, ledger, units, reservations, reconciliation | 1/2 | `inventory:*`, `location:*`, `unit:*`, `label:print` | `inventory.*` |
| `pricing` | money, GST engine, discount engine, shipping rate engine (pure) | 1/2 | none (internal) | none (called in transaction) |
| `customers` | accounts, addresses, tags, notes, GDPR export/delete | 1 | `customer:*` | `customer.*` |
| `cart` | carts, line items, applied discounts, abandonment | 1/4 | none public | `cart.*` |
| `checkout` | checkout orchestration, reservations, order draft | 1 | none public | `checkout.*` |
| `orders` | order lifecycle, timeline, notes, cancellation | 1 | `order:*` | `order.*` |
| `payments` | Razorpay, COD, webhooks, refunds, reconciliation | 1 | `payment:*`, `order:refund` | `payment.*` |
| `fulfillment` | packing, shipments, tracking, carrier adapter | 1/2 | `order:fulfill`, `shipment:create`, `shipping:*` | `shipping.*` |
| `invoicing` | GST invoices, credit notes, numbering, PDF | 1 | `invoice:*`, `credit_note:issue`, `tax:*` | `invoice.*`, `credit_note.*` |
| `notifications` | templates, email/SMS/WhatsApp deliveries | 1 | none admin (templates edited via settings UI + `settings:manage`) | delivery audit |
| `discounts` | codes, automatic discounts, stacking, redemptions | 2 | `discount:*` | `discount.*` |
| `shipping` | zones, rates, free-shipping thresholds | 1/2 | `shipping:*` | none |
| `content` | pages/policies, redirects, menus, blog | 3/4 | `page:*`, `redirect:manage`, `menu:manage`, `blog:manage` | `content.*` |
| `themes` | theme packs, versions, preview, publish, schedule, kill switch | 3 | `theme:*` | `theme.*` |
| `search` | FTS, trigram, embeddings index, filters | 1/5 | none public | index metrics |
| `analytics` | dashboard, rollups, exports, funnel | 2 | `report:*` | none |
| `reviews` | reviews, moderation, ratings | 4 | `review:*` | `review.*` |
| `wishlist` | wishlists, recently viewed | 4 | none public | none |
| `returns` | RMA, restock, refunds linkage | 4 | `return:*`, `order:refund` | `returns.*` |
| `purchasing` | suppliers, purchase orders, receiving | 4 | `inventory:adjust`, `location:manage` | `purchase_order.*` |
| `giftcards` | gift cards, store credit ledger | 4 | `discount:manage`, `customer:update` | `gift_card.*`, `store_credit.*` |
| `pos` | sessions, scan-to-sell, cash reconciliation | 2 | `pos:*`, `order:create` | `pos.*` |
| `ai` | listing drafts, semantic search jobs, insights, chat | 5 | `ai:*` | `ai.*` |
| `integrations` | outgoing webhooks, feeds, public API keys | 4 | `webhook:manage`, `apikey:manage` | `webhook.*`, `feed.*` |

Module dependency rule: a module may import `packages/domain`, `packages/db`,
`packages/providers`, and another module's **public service interface**, but never
its repositories or tables. Cross-module reactions use events. The only allowed
synchronous orchestration is inside checkout/order creation, where consistency
requires one transaction; that orchestration lives in `checkout`, not inside the
modules.

---

## 4. Repository layout

```text
rarefinds/
  apps/
    web/                      Next.js storefront + /admin
      src/app/(storefront)/   product, collection, cart, checkout, account, pages
      src/app/(admin)/admin/  dashboard, products, orders, themes, pos, settings
      src/app/api/revalidate/ signed internal ISR revalidation
      src/features/<module>/  module UI (server components + client islands)
      src/lib/                api client, theme renderer, analytics
    api/                      NestJS on Fastify
      src/modules/<module>/
        domain/               entities, invariants, state machines
        application/          use cases; transaction boundaries
        infrastructure/       repositories (Drizzle), adapters
        http/                 controllers, zod DTOs, guards
        events/               subscribers + publishers
        permissions.ts
        module.manifest.ts
      src/common/             filters, interceptors, audit, idempotency, pagination
      src/main.ts
    worker/                   BullMQ processors, schedulers, health
      src/jobs/<job>.ts
      src/schedulers/
  packages/
    db/                       Drizzle schema, SQL migrations, seed, ER source
    domain/                   money, tax, discounts, inventory, order state (pure)
    contracts/                zod schemas, OpenAPI, shared API types
    providers/                interfaces + vendor adapters + mocks
    ui/                       design system (storefront + admin primitives)
    config/                   tsconfig, eslint, prettier, tailwind preset
  docs/                       ARCHITECTURE, EVENTS, PERMISSIONS, PROVIDERS, DECISIONS, api/
  docker/                     web/api/worker Dockerfiles, Caddyfile
  scripts/                    check-docs, backup, restore, seed helpers
  .github/workflows/ci.yml
  docker-compose.yml          dev infrastructure (Phase 0) then full stack
  docker-compose.prod.yml
  .env.example
  FEATURES.md
  CHANGELOG.md
  README.md
```

`packages/domain` is intentionally framework-free so the pricing, tax, discount,
and inventory rules can be unit-tested without DB or Nest. Phase 1's coverage
target is >= 90% on that package.

---

## 5. Cross-cutting rules

### 5.1 Money

- Every money column is `bigint` **minor units** (`*_minor`), never integer
  rupees, never float. For INR, 1 rupee = 100 paise.
- Every monetary aggregate (cart, order, payment, refund, invoice, discount,
  shipping rate) carries `currency char(3)`; line items inherit their parent's
  currency. Orders also carry `presentment_currency` and `exchange_rate
  numeric(18,8)` (default 1) so that multi-currency can ship later without
  rewriting totals.
- Rates are integer basis points (`*_bp`): 1800 = 18.00%.
- TypeScript uses `bigint` in the domain and at the DB boundary; JSON APIs expose
  money as **strings** to avoid JavaScript precision loss. Formatting happens
  once, in the UI, with `Intl.NumberFormat('en-IN', { currency: 'INR' })`.
- No arithmetic on money outside `packages/domain/money`. Lint rule bans `number`
  in money function signatures.

### 5.2 Rounding

One module, fully tested:

1. Inclusive line price: `taxable = round_half_up(gross * 10000 / (10000 + rate_bp))`,
   `tax = gross - taxable`. This guarantees `taxable + tax = gross` exactly.
2. Tax split: intra-state `cgst = round_half_up(tax / 2)`, `sgst = tax - cgst`;
   inter-state `igst = tax`. The split always re-adds to the total tax.
3. All rounding is half-up (commercial rounding), applied once per line and per
   tax component. No iterative re-rounding.
4. Invoice grand total is rounded to the nearest rupee; the difference is stored
   as `round_off_minor` and printed on the invoice. Order totals keep paise;
   invoices explicitly show the round-off line.
5. Discounts are allocated before tax (see 5.4). Shipping tax uses the shipping
   rate's GST rate, default 18% unless configured otherwise.

### 5.3 GST engine

- Seller profile (legal name, GSTIN, address, state code) lives in `settings` and
  is snapshotted onto each invoice.
- Place of supply = shipping address state code. If seller state == place of
  supply: CGST + SGST; else IGST. Buyer GSTIN is optional and printed when given.
- HSN code and GST rate live on the **variant**; both are snapshotted onto order
  line items and tax lines at checkout. Historical orders never read current
  product tax data.
- Allowed GST rates: 0, 5, 12, 18, 28 percent (0/500/1200/1800/2800 bp). Cess is
  supported as a separate component but unused at launch.
- Publishing a taxable product requires an HSN code and a rate; the validator
  blocks publish otherwise. Non-taxable items use 0%.
- Invoice numbering: `INV/<FY>/<000001>`, fiscal year Apr–Mar, allocated inside
  the invoice transaction via a row lock on `document_sequences`. Credit notes
  use a separate `CN/<FY>/<000001>` sequence.
- Invoice content: seller and buyer blocks, invoice number/date, order number,
  place of supply, HSN-wise lines, quantity, taxable value, CGST/SGST/IGST, cess,
  discount, shipping, round-off, grand total, amount in words, "tax payable on
  reverse charge: No", signature block. PDF is generated in the worker, stored in
  private object storage, and hashed (`pdf_sha256`) for tamper evidence.
- Invoice timing: prepaid on payment capture; COD on dispatch. Refunds always
  produce a credit note linked to the invoice and refund.
- Shipping is a taxable service line on the invoice (SAC, default 18% GST,
  configurable): it appears in `invoice_line_items` with `line_type = shipping`
  and in `order_tax_lines`, never as an untaxed add-on.
- COD refunds are recorded as manual payouts with a UTR/reference and actor; they
  are not sent through the prepaid gateway refund API.
- E-invoicing/IRN is reserved as a nullable field but **not implemented**; it is
  required only above the government threshold (see open questions).
- Tax reports are derived from `order_tax_lines` and `invoice_line_items`, not
  recomputed from current rates.

### 5.4 Discounts and pricing pipeline

Order of calculation, deterministic and stored on the order:

1. Line-level price (variant price or POS override, validated by permission).
2. Line-level discounts (BXGY free units, product/collection percentage or fixed).
3. Order-level discount allocation across lines proportional to line subtotal
   using the largest-remainder method; an order discount never exceeds the
   discountable subtotal.
4. Shipping discount (free shipping) applied to the shipping amount.
5. Tax computed on the discounted line amounts (5.2), shipping tax separately.
6. Round-off on the invoice only.

Stacking: each discount has `stackable` and `priority`. Non-stackable discounts
are exclusive with any other discount at the same or lower priority. At most one
entered code applies per order at launch; automatic discounts apply if stackable
with the chosen code. Usage limits are enforced with row locks plus unique
redemption rows, never by a cached counter alone. All allocations are snapshotted
so re-running pricing never changes a placed order.

### 5.5 Inventory ledger

- `inventory_ledger` is append-only: a trigger blocks UPDATE and DELETE, and the
  API role has no TRUNCATE. Every row has `delta`, `before_qty`, `after_qty`,
  reason, actor, reference, and an `idempotency_key`.
- `inventory_levels.on_hand` is a **projection** updated in the same transaction
  as the ledger insert. A daily reconciliation job recomputes each level from the
  ledger; any drift writes `inventory.reconciled` and alerts. The ledger wins.
- Available to sell = `on_hand - reserved - safety_stock` (safety stock defaults 0).
- Checkout reserves stock with a single conditional statement:
  `UPDATE inventory_levels SET reserved = reserved + $q, version = version + 1
   WHERE variant_id = $v AND location_id = $l AND on_hand - reserved - safety_stock >= $q`.
  Zero rows means sold out; the checkout returns a line-level error and the UI
  recovers. This is the race-condition guard; no read-then-write in application
  code.
- Reservations expire after 15 minutes (configurable). Expiry releases the
  reservation and cancels the unpaid order.
- Prepaid: payment capture commits the reservation: ledger `-qty` with reason
  `sale`, `on_hand -= qty`, `reserved -= qty`.
- COD: the reservation is committed when the order is placed/confirmed, because
  stock is owed to the customer immediately; `payments.status` stays `pending`
  until cash is collected on delivery. Cancellation/RTO reverses it with a return
  ledger row, never by editing history.
- Per-item tracking is a second mode: `inventory_units` rows carry a unique QR
  token and status. For serialized variants, the sum of in-stock units must equal
  `on_hand`; reconciliation checks both. Non-serialized variants use quantity only.
- Reason codes: `purchase_receipt`, `sale`, `pos_sale`, `return_restock`,
  `damage`, `loss`, `theft`, `correction`, `transfer_in`, `transfer_out`, `sample`,
  `preorder_hold`. Damage/loss/correction require a note.

### 5.6 Event bus and outbox

See [docs/EVENTS.md](docs/EVENTS.md). Summary:

- A domain transaction writes state + an `outbox_events` row atomically.
- Dispatcher claims rows with `FOR UPDATE SKIP LOCKED`, enqueues BullMQ jobs by
  event name, marks dispatched. Retries with exponential backoff, DLQ after 8.
- Consumers are idempotent (dedupe by event id) and never rely on ordering.
- Outgoing webhooks and emails are subscribers, not inline calls. Payment webhooks
  are acknowledged only after the raw event is persisted; processing is queued.

### 5.7 Idempotency

- `idempotency_keys` stores `(scope, key)` unique with a request hash, status, and
  stored response. Used on checkout submit, payment capture, refunds, POS sale
  submit, stock adjustment, and theme publish.
- Same key + same hash returns the stored response; same key + different hash is
  a 409. In-flight keys return 409 with `retry_after`.
- Provider webhooks dedupe on `(provider, provider_event_id)`; internal events
  dedupe on `event.id`.

### 5.8 Auth, sessions, RBAC

- Passwords: argon2id (m=19456 KiB, t=2, p=1 baseline; tuned on the VPS), never
  logged. Customer passwords optional; email OTP is the default.
- OTP: 6 digits, stored as HMAC-SHA256 with a server pepper, 10-minute expiry,
  5 attempts, single use, per-identifier and per-IP rate limits.
- Sessions: 256-bit random opaque token, only SHA-256 hash stored. Cookies
  `__Host-rf_session` (storefront) and `__Host-rf_admin` (admin), `HttpOnly`,
  `Secure`, `SameSite=Lax`, path `/`. Revocation is immediate by row update.
- Admin 2FA: TOTP, secret encrypted with `ENCRYPTION_KEY`; recovery codes stored
  hashed. Optional from Phase 2, enforceable per role in Phase 6.
- RBAC: permission keys declared per module, seeded per role, checked by a guard.
  Owner is superadmin. See [docs/PERMISSIONS.md](docs/PERMISSIONS.md).
- CSRF: `SameSite=Lax` plus strict `Origin`/`Referer` validation on all non-GET
  requests; admin mutations additionally require a double-submit CSRF header.
  Webhooks are exempt because they are signature-verified and use raw bodies.
- Rate limits: Redis-backed, per IP + identifier + route class (auth, checkout,
  webhook, AI, search). Fail closed on Redis outage for auth, fail open with
  logging for read-only search.

### 5.9 Security baseline (detailed in Phase 6)

- zod validation on every body/query/params; unknown fields rejected on writes.
- Parameterized SQL only (Drizzle). No string-built SQL with user input.
- Strict CSP with per-request nonce, `strict-dynamic` for the storefront; admin CSP
  adds `frame-ancestors 'none'`. HSTS, `X-Content-Type-Options`, `Referrer-Policy`.
- Uploads: presigned PUT with size/content-type constraints, then worker
  re-encode with `sharp`; reject SVG uploads; strip EXIF; private bucket by
  default; short-lived signed reads for invoices.
- Secrets only in env. API keys stored hashed with a visible prefix. TOTP and
  provider credentials encrypted at rest with `ENCRYPTION_KEY` when they must be
  in the DB.
- Webhook signature verification on raw bytes, constant-time compare, replay
  window, and amount/currency/order checks.
- Dependency and secret scanning in CI; `pnpm audit` reviewed, not auto-fixed
  blindly. OWASP Top 10 review in Phase 6.

### 5.10 Search and caching

- Launch search: Postgres `tsvector` (title, description, tags, SKU) with GIN,
  plus `pg_trgm` for fuzzy handles/titles. Facets (category, price, availability,
  tags) are one SQL query with CTEs; no N+1 and no separate search cluster.
- Phase 5 adds `product_embeddings` (pgvector) and hybrid ranking with reciprocal
  rank fusion; keyword search remains the fallback if the AI provider is down.
- Storefront uses ISR with tags: `product:<id>`, `collection:<handle>`,
  `catalog`, `theme`, `page:<slug>`. The API/worker calls a signed internal
  revalidation endpoint after publishes; TTL (60s) is the safety net.
- Preview responses are `private, no-store`, `Vary: Cookie`, `noindex`; the
  preview cookie is signed and short-lived.
- Images are served immutably from a CDN/R2 with content-hashed keys and
  `Cache-Control: public, max-age=31536000, immutable`.

### 5.11 i18n, currency, and locations

- `locale` on customers/orders/carts, default `en-IN`; UI strings via message
  catalogs. `translations` stores per-entity field translations
  (`entity_type, entity_id, locale, field, value`) for products/pages/themes.
- `currency` + `presentment_currency` + `exchange_rate` on carts/orders from day
  one. Tax is always computed in INR; presentment is display-only until a future
  phase.
- `locations` + `inventory_levels` model stock per location. Orders record the
  fulfilling location. Transfers are ledger pairs (`transfer_out`/`transfer_in`)
  with one idempotency key.

### 5.12 Observability

- Structured JSON logs (pino) with `request_id`, `correlation_id`, `actor_id`,
  route, status, duration. Redact cookies, auth headers, OTPs, phone/email in
  logs where not needed for support.
- Error tracking via a thin `ErrorReporter` interface, Sentry-compatible; no-op in
  dev.
- `/healthz` (liveness) and `/readyz` (DB, Redis, storage, queue lag). Docker
  healthchecks use them.
- BullMQ failed jobs are visible in admin (`job:read`) with retry. Slow query log
  threshold 200ms in production. Daily metrics job also records DB size and queue
  depth.
- Branded 404/500/maintenance pages and a checkout recovery path; production
  responses never include stack traces, SQL, or internal IDs.

---

## 6. Database schema

### 6.1 Conventions

- `snake_case`, plural table names. `id uuid primary key default gen_random_uuid()`
  unless a natural/composite key is noted. UUIDs are never used as authorization.
- `created_at timestamptz not null default now()` everywhere; `updated_at` with a
  trigger where rows mutate. Financial/append-only tables have no `updated_at`.
- Money: `bigint` minor units, `CHECK (amount_minor >= 0)` where negative is
  invalid. Rates: integer `_bp`. Quantities: `integer` with `CHECK`.
- Enums are `text` + named `CHECK` constraints (e.g. `orders_status_check`), not
  Postgres enum types, so adding a value is a normal migration.
- `jsonb` only for snapshots/config validated by zod; never for money that needs
  aggregation.
- Soft delete (`deleted_at`) only for products, variants, categories,
  collections, customers, pages, discounts, files, users, locations. Orders,
  payments, invoices, ledger, audit, and events are never deleted.
- Foreign keys: `RESTRICT` for financial parents (order/payment/invoice),
  `CASCADE` only for owned presentation rows (images, options, cart lines).
  Deleting a customer nulls/anonimizes references, never deletes orders.
- Every FK has an index. Unique indexes are partial where soft delete applies
  (`WHERE deleted_at IS NULL`).
- Extensions: `vector`, `pg_trgm`. `gen_random_uuid()` is in core Postgres 13+.
- Single tenant. There is no `store_id`; one deployment = one store. This is a
  deliberate simplification (D1 notes).

### 6.2 ER diagrams

The diagrams show relationships, not every column. The table catalog in 6.3 is
the column-level contract. Tier 1 tables are frozen after Phase 0 approval; Tier
2+ tables are directional and may change when their phase is specified.

#### Catalog, media, and inventory

```mermaid
erDiagram
  CATEGORIES ||--o{ PRODUCTS : classifies
  PRODUCTS ||--o{ VARIANTS : has
  PRODUCTS ||--o{ PRODUCT_OPTIONS : defines
  PRODUCT_OPTIONS ||--o{ PRODUCT_OPTION_VALUES : offers
  VARIANTS ||--o{ VARIANT_OPTION_VALUES : selected_by
  PRODUCT_OPTION_VALUES ||--o{ VARIANT_OPTION_VALUES : used_in
  PRODUCTS ||--o{ PRODUCT_IMAGES : displays
  FILES ||--o{ PRODUCT_IMAGES : stores
  PRODUCTS ||--o{ COLLECTION_PRODUCTS : listed_in
  COLLECTIONS ||--o{ COLLECTION_PRODUCTS : contains
  VARIANTS ||--o{ INVENTORY_LEVELS : stocked_at
  LOCATIONS ||--o{ INVENTORY_LEVELS : holds
  VARIANTS ||--o{ INVENTORY_LEDGER : audited_by
  LOCATIONS ||--o{ INVENTORY_LEDGER : recorded_at
  VARIANTS ||--o{ INVENTORY_UNITS : serialized_as
  VARIANTS ||--o{ STOCK_RESERVATIONS : reserved_as
  VARIANTS ||--o{ PRODUCT_EMBEDDINGS : embedded_as

  BARCODE_LOOKUPS {
    text barcode PK
    text provider PK
    jsonb payload_json
    boolean found
    timestamptz fetched_at
  }
```

#### Customers, carts, orders, payments, tax

```mermaid
erDiagram
  CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : saves
  CUSTOMERS ||--o{ CARTS : owns
  CUSTOMERS ||--o{ ORDERS : places
  CARTS ||--o{ CART_LINE_ITEMS : contains
  CARTS ||--o{ CART_DISCOUNTS : applies
  DISCOUNTS ||--o{ CART_DISCOUNTS : offered_as
  CARTS ||--o| ORDERS : converts_to
  ORDERS ||--o{ ORDER_LINE_ITEMS : contains
  ORDERS ||--o{ ORDER_TAX_LINES : taxes
  ORDERS ||--o{ ORDER_DISCOUNTS : discounts
  ORDERS ||--o{ ORDER_EVENTS : timeline
  ORDERS ||--o{ FULFILLMENTS : fulfills
  FULFILLMENTS ||--o{ FULFILLMENT_ITEMS : packs
  ORDERS ||--o{ PAYMENTS : paid_by
  PAYMENTS ||--o{ REFUNDS : refunded_by
  REFUNDS ||--o{ REFUND_LINE_ITEMS : breaks_down
  ORDERS ||--o| INVOICES : invoiced_by
  INVOICES ||--o{ INVOICE_LINE_ITEMS : contains
  REFUNDS ||--o| CREDIT_NOTES : credited_by
  DISCOUNTS ||--o{ DISCOUNT_REDEMPTIONS : redeemed
  ORDERS ||--o{ DISCOUNT_REDEMPTIONS : uses
  SHIPPING_ZONES ||--o{ SHIPPING_RATES : prices
  NOTIFICATION_TEMPLATES ||--o{ NOTIFICATION_DELIVERIES : renders
  ORDERS ||--o{ NOTIFICATION_DELIVERIES : notifies
  ORDERS ||--o{ PAYMENT_WEBHOOK_EVENTS : reconciled_by

  OTP_CHALLENGES {
    uuid id PK
    text identifier
    text channel
    text code_hash
    timestamptz expires_at
  }
```

#### Platform, staff, content, themes

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : assigned
  ROLES ||--o{ USER_ROLES : grants
  ROLES ||--o{ ROLE_PERMISSIONS : contains
  USERS ||--o{ SESSIONS : authenticates
  USERS ||--o{ AUDIT_LOGS : acts_in
  USERS ||--o{ API_KEYS : creates
  USERS ||--o{ PAGES : authors
  USERS ||--o{ BLOG_POSTS : writes
  THEMES ||--o{ THEME_VERSIONS : versions
  THEME_VERSIONS ||--o{ THEME_SCHEDULES : scheduled_as
  MENUS ||--o{ MENU_ITEMS : contains
  MENU_ITEMS ||--o{ MENU_ITEMS : nests
  FILES ||--o{ PAGES : backs
  FILES ||--o{ BLOG_POSTS : covers

  SETTINGS {
    text key PK
    jsonb value_json
    uuid updated_by
    timestamptz updated_at
  }
  REDIRECTS {
    uuid id PK
    text from_path
    text to_path
    integer status_code
  }
  DOCUMENT_SEQUENCES {
    text doc_type PK
    text fiscal_year PK
    text prefix
    bigint next_value
  }
  IDEMPOTENCY_KEYS {
    text scope PK
    text key PK
    text request_hash
    text status
  }
  OUTBOX_EVENTS {
    uuid id PK
    text name
    text status
    timestamptz available_at
  }
  TRANSLATIONS {
    text entity_type PK
    uuid entity_id PK
    text locale PK
    text field PK
    text value
  }
```

#### Tier 2–5 tables (directional)

```mermaid
erDiagram
  ORDERS ||--o{ ORDER_RETURNS : returns
  ORDER_RETURNS ||--o{ RETURN_ITEMS : contains
  REFUNDS ||--o| ORDER_RETURNS : settles
  PRODUCTS ||--o{ REVIEWS : reviewed
  CUSTOMERS ||--o{ REVIEWS : writes
  REVIEWS ||--o{ REVIEW_IMAGES : shows
  CUSTOMERS ||--o{ WISHLISTS : saves
  WISHLISTS ||--o{ WISHLIST_ITEMS : contains
  CUSTOMERS ||--o{ GIFT_CARDS : receives
  CUSTOMERS ||--o{ STORE_CREDIT_LEDGER : credited
  SUPPLIERS ||--o{ SUPPLIER_PRODUCTS : supplies
  SUPPLIERS ||--o{ PURCHASE_ORDERS : receives
  PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_ITEMS : contains
  WEBHOOK_ENDPOINTS ||--o{ WEBHOOK_DELIVERIES : delivers
  POS_SESSIONS ||--o{ ORDERS : sells
  VARIANTS ||--o{ BACK_IN_STOCK_SUBSCRIPTIONS : watches
  VARIANTS ||--o{ BUNDLE_COMPONENTS : bundles_or_composes
  FILES ||--o{ FEED_EXPORTS : exports
  CARTS ||--o{ ABANDONED_CART_RECOVERIES : recovers
  USERS ||--o{ BLOG_POSTS : writes
  USERS ||--o{ AI_GENERATIONS : requests

  DAILY_METRICS {
    date day PK
    bigint gross_revenue_minor
    bigint cogs_minor
    bigint refunds_minor
  }
  SEARCH_QUERIES {
    uuid id PK
    text query
    int result_count
    uuid clicked_product_id
  }
  AI_USAGE_DAILY {
    date day PK
    text feature PK
    int calls
    bigint cost_minor
  }
```

### 6.3 Table catalog

Column lists here are the review contract. Standard columns (`id`, `created_at`,
`updated_at`, soft delete where applicable) are omitted from the prose but are
present. "Phase" is the first phase that creates the table; later phases may add
columns.

#### Platform and identity

<!-- TABLE_CATALOG_START -->
| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `settings` | Key/value store for store profile, GSTIN, seller state, invoice prefixes, feature flags, active/default theme, kill switch. `key` unique, `value_json`, `updated_by`. Typed accessors in code. | 1 |
| `users` | Staff accounts. `email` unique (lowercase), `name`, `password_hash`, `status` (invited/active/disabled), `totp_secret_enc`, `totp_enabled`, `failed_login_count`, `locked_until`, `last_login_at`, `deleted_at`. | 1 |
| `roles` | `name`, `slug` unique, `is_superadmin`, `description`. Seeded: owner (superadmin), manager, staff, read_only, pos_operator. | 1 |
| `user_roles` | Composite PK `(user_id, role_id)`. A user's effective permissions are the union of roles. | 1 |
| `role_permissions` | Composite PK `(role_id, permission_key)`. Keys validated against the module registry at boot. | 1 |
| `sessions` | Opaque server sessions for staff and customers. `subject_type` (staff/customer), `subject_id`, `token_hash` unique, `ip`, `user_agent`, `expires_at`, `revoked_at`, `last_seen_at`. Index `(subject_type, subject_id)`. | 1 |
| `audit_logs` | Append-only. `actor_type`, `actor_id`, `action`, `entity_type`, `entity_id`, `before_json`, `after_json`, `ip`, `user_agent`, `request_id`. Indexes on `(entity_type, entity_id, created_at)` and `(actor_id, created_at)`. UPDATE/DELETE blocked by trigger. | 1 |
| `api_keys` | Public API keys (Phase 4). `name`, `key_prefix`, `key_hash` unique, `scopes text[]`, `created_by`, `last_used_at`, `expires_at`, `revoked_at`. Plaintext shown once. | 4 |
| `idempotency_keys` | `scope`, `key` composite unique, `request_hash`, `status` (in_progress/completed/failed), `response_status`, `response_json`, `expires_at`. Cleanup job after 48h. | 1 |
| `outbox_events` | Transactional outbox. `event_id` unique, `name`, `version`, `payload_json`, `occurred_at`, `status` (pending/dispatched/failed), `attempts`, `available_at`, `dispatched_at`, `last_error`. Index `(status, available_at)`. | 1 |
| `document_sequences` | Gap-controlled numbering. Composite PK `(doc_type, fiscal_year)`, `prefix`, `next_value`. Locked with `SELECT ... FOR UPDATE` inside the issuing transaction. | 1 |
| `translations` | Per-field content translations. Composite PK `(entity_type, entity_id, locale, field)`, `value`. Used by catalog/pages/themes when i18n ships. | 3 |
| `otp_challenges` | `identifier` (email/phone), `channel`, `purpose`, `code_hash`, `attempts`, `max_attempts`, `expires_at`, `consumed_at`, `ip`. Rate-limited; single use. | 1 |
| `files` | Object-storage metadata. `storage_key` unique, `bucket`, `mime`, `size_bytes`, `sha256`, `width`, `height`, `kind` (image/pdf/label/other), `visibility` (public/private), `uploaded_by`, `deleted_at`. | 1 |
| `barcode_lookups` | Cache for external barcode lookups. Composite PK `(barcode, provider)`, `payload_json`, `found`, `fetched_at`, `expires_at`. Unknown results cached briefly to avoid hammering the provider. | 2 |

#### Catalog

| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `categories` | Taxonomy tree distinct from merchandising collections. `parent_id` self-FK, `name`, `slug` unique, `path` (materialized, e.g. `/home/kitchen`), `description`, `position`, SEO fields, `deleted_at`. | 1 |
| `products` | Sellable parent. `handle` unique, `title`, `description_html`, `status` (draft/active/archived), `vendor`, `category_id`, `tags text[]`, `attributes_json`, SEO fields, `og_image_id`, `search_vector tsvector` maintained by the catalog service in the same transaction (or trigger; expression volatility verified in Phase 1), `published_at`, `deleted_at`. GIN on tags and search vector; trigram index on title. | 1 |
| `product_options` | Option definitions per product (`Size`, `Color`). `product_id`, `name`, `position`; unique `(product_id, name)`. | 1 |
| `product_option_values` | Values for an option (`M`, `Red`). `option_id`, `value`, `position`; unique `(option_id, value)`. | 1 |
| `variants` | Stock-keeping unit. `product_id`, `sku` (unique partial where not null), `barcode` (unique partial), `title`, `price_minor`, `compare_at_price_minor`, `cost_price_minor`, `weight_grams`, `requires_shipping`, `tax_inclusive` default true, `hsn_code`, `gst_rate_bp`, `position`, `active`, `deleted_at`. Price/stock indexes. | 1 |
| `variant_option_values` | Composite PK `(variant_id, option_id)`, `option_value_id`. Defines the variant matrix; unique `(variant_id, option_value_id)`. | 1 |
| `product_images` | `product_id`, `file_id`, `variant_id` nullable, `alt` required for published products, `position`. Unique `(product_id, position)` where not deleted. | 1 |
| `collections` | Merchandising collections. `handle` unique, `title`, `type` (manual/automated), `rules_json` (validated rule DSL), `sort_order`, `published_at`, SEO fields, `deleted_at`. | 1 |
| `collection_products` | Composite PK `(collection_id, product_id)`, `position`. Rebuilt transactionally for automated collections. | 1 |
| `product_embeddings` | Semantic index. Composite PK `(product_id, model)`, `embedding vector(1536)`, `content_hash`, `updated_at`. IVFFlat/HNSW index added when the row count justifies it. | 5 |

#### Inventory and purchasing

| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `locations` | Warehouse/store/POS. `name`, `code` unique, `type`, address fields, `is_default`, `active`, `deleted_at`. | 1 |
| `inventory_levels` | Projection per `(variant_id, location_id)` composite PK: `on_hand`, `reserved`, `incoming`, `safety_stock`, `version`, `updated_at`. CHECKs non-negative. Hot path for checkout reservation. | 1 |
| `inventory_ledger` | Append-only source of truth. `variant_id`, `location_id`, `delta` nonzero, `reason_code`, `reference_type`, `reference_id`, `actor_type`, `actor_id`, `note`, `before_qty`, `after_qty`, `idempotency_key` unique. CHECK `before_qty + delta = after_qty`. Index `(variant_id, location_id, created_at)`. UPDATE/DELETE blocked. Write path ships in Phase 1; Phase 2 adds the operations UI and reconciliation. | 1 |
| `inventory_units` | Serialized physical items. `variant_id`, `location_id`, `serial` unique, `qr_token` unique, `status` (in_stock/reserved/sold/damaged/lost/returned), `order_line_item_id`, `last_ledger_id`. | 2 |
| `stock_reservations` | `cart_id` or `order_id`, `variant_id`, `location_id`, `quantity`, `status` (active/committed/released/expired), `expires_at`, `idempotency_key` unique, `released_at`. Partial index on active reservations by expiry. | 1 |
| `pos_sessions` | `location_id`, `opened_by`, `opened_at`, `closed_at`, `opening_cash_minor`, `counted_cash_minor`, `expected_cash_minor`, `variance_minor`, `status` (open/closed), `notes`. One open session per location enforced by partial unique index. | 2 |
| `suppliers` | `name`, `contact_name`, `phone`, `email`, `gstin`, `notes`, `active`. | 4 |
| `supplier_products` | Composite PK `(supplier_id, variant_id)`, `supplier_sku`, `last_cost_minor`, `lead_time_days`. | 4 |
| `purchase_orders` | `supplier_id`, `po_number` unique, `status` (draft/ordered/received/cancelled), `location_id`, `expected_at`, `received_at`, `subtotal_minor`, `tax_minor`, `total_minor`, `notes`, `created_by`. | 4 |
| `purchase_order_items` | `purchase_order_id`, `variant_id`, `quantity_ordered`, `quantity_received`, `unit_cost_minor`, `gst_rate_bp`, `tax_minor`, `total_minor`. Receiving writes `inventory_ledger` rows. | 4 |

#### Customers and carts

| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `customers` | `email` (normalized, unique partial), `phone` (E.164, unique partial), `first_name`, `last_name`, `password_hash` nullable, `email_verified_at`, `phone_verified_at`, `accepts_marketing`, `tags text[]`, `notes`, `tax_exempt`, `default_address_id`, `total_spent_minor` projection, `orders_count`, `last_order_at`, `locale`, `anonymized_at`, `deleted_at`. | 1 |
| `customer_addresses` | `customer_id`, `label`, `name`, `phone`, `line1`, `line2`, `city`, `state_code`, `pincode`, `country_code` default IN, `is_default_shipping`, `is_default_billing`, `deleted_at`. | 1 |
| `carts` | `token` unique (opaque), `customer_id` nullable, `email`, `phone`, `currency`, `presentment_currency`, `status` (active/completed/abandoned/merged), cached `subtotal_minor`/`discount_minor`/`tax_minor`/`shipping_minor`/`total_minor`, address snapshots, `selected_shipping_rate_id`, `discount_codes text[]`, `source`, `anonymous_id`, `utm_json`, `expires_at`, `completed_at`, `order_id`. | 1 |
| `cart_line_items` | `cart_id`, `variant_id`, `quantity`, `line_key` (hash of variant + properties), snapshots of `unit_price_minor`, title, SKU, HSN, `gst_rate_bp`, `tax_inclusive`, `properties_json`. Unique `(cart_id, line_key)`. | 1 |
| `cart_discounts` | Composite PK `(cart_id, discount_id)`, `code` snapshot, `applied_at`. | 1 |
| `abandoned_cart_recoveries` | `cart_id`, `customer_id`, `channel`, `step` (1/2/3), `sent_at`, `opened_at`, `recovered_order_id`. Unique `(cart_id, channel, step)`. | 4 |

#### Orders, payments, invoicing

| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `orders` | `order_number` unique, `sequence_number` unique, `customer_id` nullable, `email`, `phone`, `status` (open/completed/cancelled/archived), `payment_status` (pending/authorized/paid/partially_refunded/refunded/failed/cod_pending), `fulfillment_status` (unfulfilled/partially_fulfilled/fulfilled/delivered), totals in minor units (subtotal, discount, shipping, tax, total, paid, refunded), `currency`, `presentment_currency`, `exchange_rate`, `tax_inclusive`, seller/buyer snapshots, shipping/billing address JSONB snapshots, `place_of_supply_state_code`, `source` (web/pos/admin), `cart_id`, `pos_session_id`, `tags`, `cancel_reason`, lifecycle timestamps. | 1 |
| `order_line_items` | `order_id`, `variant_id`/`product_id` nullable (kept for history), title/SKU/HSN snapshots, `quantity`, `unit_price_minor`, `unit_cost_minor`, `discount_minor`, `taxable_minor`, `tax_minor`, `total_minor`, `gst_rate_bp`, `tax_inclusive`, `fulfilled_quantity`, `refunded_quantity`, `requires_shipping`, `weight_grams`, `properties_json`. | 1 |
| `order_tax_lines` | Per-line tax breakdown: `order_id`, `line_type` (product/shipping), `order_line_item_id` nullable for shipping, `hsn_code`/`sac_code`, `gst_rate_bp`, `taxable_minor`, `cgst_minor`, `sgst_minor`, `igst_minor`, `cess_minor`, `tax_inclusive`, `jurisdiction_state_code`. | 1 |
| `order_discounts` | `order_id`, `discount_id` nullable, `code`, `type`, `title`, `amount_minor`, `allocation_json` (line allocations). Immutable after placement. | 1 |
| `order_events` | Append-only timeline and staff notes. `order_id`, `type` (placed/paid/packed/shipped/delivered/cancelled/refunded/note/email_sent/…), `actor_type`, `actor_id`, `visibility` (internal/customer), `body`, `data_json`. | 1 |
| `fulfillments` | `order_id`, `location_id`, `status` (pending/packed/shipped/delivered/cancelled), `carrier`, `awb`, `tracking_url`, `provider_shipment_id`, `weight_grams`, `label_file_id`, `shipped_at`, `delivered_at`, `created_by`. | 1 |
| `fulfillment_items` | `fulfillment_id`, `order_line_item_id`, `quantity`. | 1 |
| `payments` | `order_id`, `provider` (razorpay/cod/manual/store_credit), `method` (upi/card/netbanking/wallet/cod/manual), `status` (created/authorized/captured/failed/cancelled), `amount_minor`, `currency`, `provider_order_id`, `provider_payment_id` unique partial, `fee_minor`, `failure_code`, `failure_reason`, `captured_at`, `idempotency_key` unique, `raw_json` redacted. | 1 |
| `payment_webhook_events` | `provider`, `provider_event_id` composite unique, `event_type`, `signature_valid`, `payload_json`, `normalized_json`, `status` (received/processed/ignored/failed), `attempts`, `received_at`, `processed_at`, `last_error`. Raw payload retained 90 days. | 1 |
| `refunds` | `order_id`, `payment_id`, `amount_minor`, `currency`, `reason`, `status` (pending/processed/failed), `provider_refund_id`, `idempotency_key` unique, `initiated_by`, `processed_at`, `credit_note_id`. | 1 |
| `refund_line_items` | `refund_id`, `order_line_item_id`, `quantity`, `amount_minor`, `restock`. | 1 |
| `invoices` | `order_id` unique, `invoice_number` unique, `fiscal_year`, `invoice_date`, `status` (issued/cancelled), seller snapshot, buyer snapshot, `place_of_supply_state_code`, `supply_type` (intra/inter), `taxable_minor`, CGST/SGST/IGST/cess totals, `shipping_minor`, `discount_minor`, `round_off_minor`, `grand_total_minor`, `currency`, `pdf_file_id`, `pdf_sha256`, `irn` nullable, `issued_at`, `cancelled_at`, `cancel_reason`. Immutable once issued. | 1 |
| `invoice_line_items` | `invoice_id`, `line_type` (product/shipping), `order_line_item_id` nullable, `description`, `hsn_code`/`sac_code`, `quantity`, `unit_price_minor`, `discount_minor`, `taxable_minor`, `gst_rate_bp`, CGST/SGST/IGST/cess, `line_total_minor`. | 1 |
| `credit_notes` | `order_id`, `refund_id`, `credit_note_number` unique, `fiscal_year`, `credit_note_date`, `reason`, tax totals, `grand_total_minor`, `pdf_file_id`, `pdf_sha256`, `issued_at`. | 1 |
| `order_returns` | `order_id`, `return_number` unique, `status` (requested/approved/rejected/in_transit/received/refunded/closed), `reason`, customer/admin notes, lifecycle timestamps, `refund_id`, `created_by`. | 4 |
| `return_items` | `return_id`, `order_line_item_id`, `quantity`, `reason`, `condition`, `restock`, `refund_amount_minor`. | 4 |

#### Pricing and shipping

| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `discounts` | `code` unique nullable (null = automatic), `title`, `type` (percentage/fixed/free_shipping/bxgy), `value_bp`/`value_minor`, `applies_to` (order/products/collections/shipping), `target_ids uuid[]`, `min_order_minor`, `min_quantity`, `max_discount_minor`, `starts_at`, `ends_at`, `usage_limit`, `per_customer_limit`, `stackable`, `priority`, `status`, `conditions_json`, `created_by`, `deleted_at`. | 1 |
| `discount_redemptions` | `discount_id`, `order_id`, `customer_id`, `amount_minor`; unique `(discount_id, order_id)`. Per-customer limits enforced by count under lock. | 1 |
| `shipping_zones` | `name`, `country_code` default IN, `state_codes text[]`, `is_rest_of_country`, `priority`, `active`. Zones are non-overlapping by priority validation. | 1 |
| `shipping_rates` | `zone_id`, `name`, `type` (flat/weight/price/free), min/max weight or order value, `amount_minor`, `free_over_minor`, `cod_fee_minor`, `carrier`, `service_code`, `position`, `active`. | 1 |

#### Notifications

| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `notification_templates` | `key` + `channel` + `locale` unique; `subject`, `body` (rendered with a safe template engine, no arbitrary code), `enabled`, `version`, `updated_by`. Seeded for order confirmation, shipped, delivered, refund, invoice, OTP, abandoned cart. | 1 |
| `notification_deliveries` | `template_key`, `channel`, `to_address`, `order_id`, `provider`, `provider_message_id`, `status` (queued/sent/delivered/failed), `attempts`, `idempotency_key` unique, `error`, `sent_at`. | 1 |

#### Content and themes

| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `pages` | CMS/policy pages. `slug` unique, `title`, `body_html` (sanitized), `type` (page/policy), `policy_key` unique nullable (returns/privacy/terms/shipping), `status` (draft/published), SEO fields, `published_at`, `deleted_at`. | 3 |
| `redirects` | `from_path` unique, `to_path`, `status_code` (301/302), `hits`, `created_by`. Middleware/cache reads this table; loop detection on write. | 3 |
| `menus` | `handle` unique, `title`, `location` (header/footer/mobile). | 3 |
| `menu_items` | `menu_id`, `parent_id` self-FK, `label`, `url`, `type` (custom/page/collection/product), `target_id`, `position`, `open_new_tab`. | 3 |
| `themes` | Theme pack identity. `name`, `slug` unique, `description`, `is_system`, `created_by`, `archived_at`. Seeded presets: Default, Christmas, New Year, Diwali, Holi, Eid, Black Friday, Summer Sale. | 3 |
| `theme_versions` | Immutable version payload. `theme_id`, `version` (unique per theme), `status` (draft/preview/published/archived), `based_on_version_id`, `tokens_json`, `icons_json`, `assets_json`, `animations_json`, `content_json`, `settings_json`, `checksum`, `created_by`, `published_at`, `published_by`. | 3 |
| `theme_schedules` | `theme_version_id`, `starts_at`, `ends_at`, `timezone` default `Asia/Kolkata`, `status` (scheduled/active/completed/cancelled), `created_by`, cancellation fields. Exclusion constraint on overlapping `tstzrange` for scheduled/active rows; CHECK `ends_at > starts_at`. | 3 |
| `blog_posts` | `slug` unique, `title`, `excerpt`, `body_html` sanitized, `cover_file_id`, `author_id`, `status` (draft/published), `tags text[]`, SEO fields, `published_at`, `deleted_at`. | 4 |

#### Merchandising, growth, integrations, AI, reporting

| Table | Purpose and key columns | Phase |
|-------|-------------------------|:-----:|
| `reviews` | `product_id`, `customer_id`, `order_id` nullable, `rating` 1–5 CHECK, `title`, `body`, `status` (pending/approved/rejected), `verified_purchase`, `admin_reply`, `published_at`. Unique `(product_id, customer_id, order_id)` to prevent duplicates. | 4 |
| `review_images` | `review_id`, `file_id`, `position`. | 4 |
| `wishlists` | `customer_id` nullable, `token` unique nullable (guest), unique customer. | 4 |
| `wishlist_items` | `wishlist_id`, `product_id`, `variant_id` nullable; unique `(wishlist_id, product_id)`. | 4 |
| `gift_cards` | `code_hash` unique, `code_last4`, `initial_minor`, `balance_minor`, `currency`, `status` (active/disabled/expired), `expires_at`, `customer_id`, `order_id`, `created_by`. | 4 |
| `store_credit_ledger` | Append-only. `customer_id`, `delta_minor` nonzero, `balance_after_minor`, `reason`, `reference_type`, `reference_id`, `actor_id`, `idempotency_key` unique. | 4 |
| `back_in_stock_subscriptions` | `variant_id`, `email`, `customer_id`, `status` (active/notified/cancelled), `notified_at`; unique `(variant_id, email)`. | 4 |
| `bundle_components` | `bundle_variant_id`, `component_variant_id`, `quantity`, `discount_bp`; unique pair. Inventory deducts components, not the bundle. | 4 |
| `search_queries` | `query`, `normalized`, `result_count`, `clicked_product_id`, `customer_id`, `session_id`, `created_at`. No raw IP; 90-day retention. | 5 |
| `webhook_endpoints` | `url`, `secret_enc`, `events text[]`, `active`, `description`, `created_by`, `last_success_at`, `last_failure_at`. | 4 |
| `webhook_deliveries` | `endpoint_id`, `event_id`, `event_name`, `payload_json`, `status` (pending/succeeded/failed), `attempts`, `response_status`, `next_attempt_at`, `last_error`. | 4 |
| `feed_exports` | `type` (google_merchant/meta), `status`, `file_id`, `product_count`, `error`, `generated_at`, `created_by`. | 4 |
| `ai_generations` | `feature`, `model`, `prompt_version`, `input_hash`, `input_json`, `output_json`, `status`, `cost_minor`, `input_tokens`, `output_tokens`, `latency_ms`, `actor_id`, `reviewed_by`, `applied_at`, `error`. Unique cache key `(feature, model, prompt_version, input_hash)` partial where succeeded. | 5 |
| `ai_usage_daily` | Composite PK `(day, feature)`: `calls`, `input_tokens`, `output_tokens`, `cost_minor`, `cap_minor`. Enforces daily caps before calls. | 5 |
| `daily_metrics` | Nightly rollup PK `day`: orders, paid orders, gross/net revenue, tax, shipping, discounts, COGS, refunds, AOV, new/returning customers. Dashboard reads this for ranges, live SQL for today. | 2 |
<!-- TABLE_CATALOG_END -->

### 6.4 Integrity and performance rules

- **Hot checkout path** is covered by indexes:
  `inventory_levels (variant_id, location_id)` PK,
  `carts (token)` unique, `cart_line_items (cart_id, line_key)` unique,
  `variants (product_id, position)`, `products (status, published_at)`,
  `orders (customer_id, created_at)`, `orders (status, created_at)`,
  `payments (order_id)`, `order_events (order_id, created_at)`.
- **Listing pages** use a single query per page: product + variant aggregates +
  first image + inventory availability, via a lateral join or a covering query.
  No loop queries. EXPLAIN checks are part of Phase 1 acceptance.
- **Ledger reconciliation** runs daily and on demand; it compares
  `SUM(delta)` per (variant, location) with `inventory_levels.on_hand`, and for
  serialized variants compares in-stock unit counts.
- **Append-only tables**: `inventory_ledger`, `audit_logs`, `order_events`,
  `store_credit_ledger`. A shared trigger function raises on UPDATE/DELETE.
  Corrections are new rows.
- **Immutability**: issued `invoices`, `invoice_line_items`, `credit_notes`,
  `order_tax_lines`, `order_discounts` are not edited. Corrections use credit
  notes or new documents.
- **Money invariants** validated in tests and, where cheap, by CHECK:
  `total_minor = subtotal_minor - discount_total_minor + shipping_total_minor`
  under GST-inclusive pricing. `tax_total_minor` is the tax **inside** that total,
  not an extra charge. On the invoice, `grand_total_minor = taxable_total_minor +
  cgst + sgst + igst + cess + round_off_minor`, and `taxable_total_minor +
  tax_total_minor` equals the order total before round-off. If tax-exclusive
  pricing is ever enabled, the order formula becomes `total = subtotal -
  discount + shipping + tax`, using the same tested module. Also:
  `paid + refunded <= total`, `fulfilled_quantity <= quantity`,
  `refunded_quantity <= quantity`.
- **Soft-delete uniqueness**: handles, slugs, SKUs, emails use partial unique
  indexes `WHERE deleted_at IS NULL`.
- **No cascading deletes into financial data.** Deleting a product archives it;
  variants referenced by orders are never hard-deleted.

### 6.5 Migrations

- Drizzle Kit generates SQL into `packages/db/migrations`; triggers, exclusion
  constraints, partial indexes, and generated columns are added as explicit SQL
  migrations, reviewed like code.
- Migrations are forward-only in production (expand → deploy → contract). Each
  migration is tested on an empty DB **and** on a dump of the previous phase's
  schema (Phase 1 onward).
- Seed script creates: owner user, roles/permissions, store settings, GST sample
  settings, default theme + all presets, demo products with variants/stock, one
  shipping zone/rate, notification templates, and demo orders in several states.
- `db:seed` is idempotent and refuses to run in production without an explicit
  flag.

---

## 7. API surface

Base: `/api/v1`. JSON, `application/problem+json` for errors with `code`,
`message`, `details[]`, `request_id`. Cursor pagination (`limit`, `cursor`) for
lists; `?page` only for admin tables. All write endpoints accept
`Idempotency-Key` where money/stock is involved.

Public/store:

```text
GET    /store/products?query=&category=&collection=&tag=&min_price=&max_price=&available=
GET    /store/products/:handle
GET    /store/collections
GET    /store/collections/:handle
GET    /store/categories
GET    /store/search?q=
GET    /store/pages/:slug
POST   /store/auth/otp/request
POST   /store/auth/otp/verify
POST   /store/auth/login | /logout
GET    /store/account | /orders | /addresses
POST   /store/cart
GET    /store/cart/:token
POST   /store/cart/:token/lines
PATCH  /store/cart/:token/lines/:lineId
DELETE /store/cart/:token/lines/:lineId
POST   /store/cart/:token/discounts
DELETE /store/cart/:token/discounts/:code
POST   /store/checkout            (creates order + payment intent)
POST   /store/checkout/verify     (Razorpay callback signature)
GET    /store/orders/:token       (signed guest order token)
```

Admin (all permission-guarded):

```text
GET/POST/PATCH/DELETE  /admin/products, /admin/variants, /admin/collections
POST                   /admin/products/import | /export
GET/POST               /admin/inventory/adjustments
GET                    /admin/inventory/ledger
POST                   /admin/labels        (PDF label sheet)
GET/POST               /admin/orders
POST                   /admin/orders/:id/cancel | /fulfill | /refund | /notes
GET/POST               /admin/discounts
GET/POST               /admin/shipping/zones | /rates
GET/POST               /admin/themes, /admin/themes/:id/versions
POST                   /admin/themes/:id/versions/:vid/preview-link | /publish | /rollback
GET/POST               /admin/themes/schedules
POST                   /admin/settings/theme-kill-switch
GET/POST               /admin/pages | /redirects | /menus
GET                    /admin/reports/sales | /products | /tax | /inventory
GET                    /admin/audit-log
GET/POST               /admin/staff | /roles
POST                   /admin/pos/sessions | /sales
POST                   /admin/scan/lookup  | /scan/resolve
POST                   /admin/ai/listing-drafts | /approve
```

Webhooks (raw body, signature verified, always 2xx after persistence):

```text
POST /webhooks/razorpay
POST /webhooks/shipping/:provider
```

OpenAPI is generated from the zod DTOs at build time and served at
`/api/v1/openapi.json` (Swagger UI in non-production only). The generated spec is
committed to `docs/api/openapi.yaml` from Phase 1. The public API (Phase 4) is a
separate `/api/public/v1` with API-key auth and its own versioning; it never
exposes cost price, internal notes, or customer PII beyond the key's scopes.

---

## 8. Theme and event system

The differentiator. A theme is a versioned **data object**, never user CSS/JS.

### 8.1 Theme pack payload

Validated by zod, stored in `theme_versions`:

```ts
type ThemePack = {
  tokens: {
    light: TokenSet;               // colors, fonts (whitelisted), radius, spacing, shadows
    dark: TokenSet;
  };
  icons: Record<IconSlot, IconName>;      // cart, wishlist, search, badge, close...
  assets: {
    logoLightFileId?: string;
    logoDarkFileId?: string;
    heroFileId?: string;
    patternFileId?: string;
    faviconFileId?: string;
  };
  animations: Array<{
    type: "snowfall" | "confetti" | "leaves" | "sparkles" | "diya_glow"
        | "marquee" | "countdown";
    enabled: boolean;
    params: Record<string, string | number | boolean>; // schema per type
  }>;
  content: {
    announcementBar?: { text: string; link?: string };
    heroHeadline: string;
    heroSubhead?: string;
    promoBadges: Array<{ text: string; link?: string }>;
    footerMessage?: string;
  };
  productCard: { style: "grid" | "list"; showRating: boolean };
};
```

- Colors are hex values; fonts come from a whitelist loaded with `next/font`.
  Tokens compile to CSS custom properties in a server-rendered `<style>` tag. No
  arbitrary CSS strings.
- Animations are components from a whitelisted registry, dynamically imported
  client-side with `ssr: false`. Each has a zod parameter schema and hard caps
  (particle count, speed, opacity). Mobile caps are lower. `prefers-reduced-motion`
  disables them entirely.
- Assets are `files` rows; only image MIME types, re-encoded by the worker.
- Content slots are plain text/links, sanitized, length-limited.

### 8.2 Lifecycle

`draft → preview → published → archived`. Theme version payloads are immutable;
only lifecycle status changes. Editing a published theme creates a new draft
based on it. Rollback copies a prior version into a new published version
(linear, auditable history). Duplicating a theme pack or a version creates a new
theme/draft without changing the original.

- **Preview**: admin requests a signed link
  (`HMAC(themeVersionId, userId, exp)`), opening the real storefront in an iframe
  at desktop/mobile widths. Middleware verifies, sets an HttpOnly `theme_preview`
  cookie (30 min), and redirects to strip the token from the URL. Responses are
  `no-store`, `Vary: Cookie`, `noindex`; normal visitors never see drafts.
- **Publish**: explicit confirmation with a diff summary (tokens changed, assets,
  animations, content). Owner/manager only. Sets the version published, archives
  the previous published version, updates `settings.active_theme_version_id`,
  writes audit, revalidates the `theme` cache tag, and emits `theme.published`.
- **Schedule**: start/end datetimes entered in IST, stored as `timestamptz`.
  An exclusion constraint blocks overlapping scheduled/active windows. A delayed
  job activates the window and a 5-minute reconciliation scheduler is the safety
  net. At end, the store reverts to the default theme unless another window began
  (overlaps are blocked, so it cannot). Calendar view lists windows.
- **Kill switch**: `settings.theme_kill_switch` immediately disables all
  animations and optionally forces the default theme. Revalidation is synchronous
  with the settings write; a storefront request also checks a short-TTL cached
  flag, so the worst case is seconds. Signed previews respect the animation
  kill switch too.

### 8.3 Performance and accessibility

- Theme JSON is cached at the edge/ISR; switching a theme does not add a DB query
  per request.
- Animation code is lazy-loaded and never blocks LCP; particle counts are capped
  (e.g. 40 mobile / 120 desktop) and paused when the tab is hidden or the section
  is off-screen.
- The editor computes WCAG AA contrast for critical pairs (body text, muted text,
  primary button, links). Publishing is blocked on a failing critical pair; the
  owner can override with an explicit reason, which is audited. Non-critical
  pairs warn only.
- Lighthouse mobile >= 90 is a Phase 3 acceptance gate, measured on the seeded
  default theme with animations enabled and on a throttled profile.
- The editor has a live preview pane, token pickers, icon picker, animation
  sliders, "compare with published", and a schedule calendar.

### 8.4 Safety

- No arbitrary JavaScript, no raw HTML in theme fields, no remote CSS.
- All theme writes are permission-guarded and audited; preview links are scoped,
  expiring, and single-admin.
- Publish/rollback/kill switch emit events and revalidate exactly one tag.
- A corrupted theme payload fails validation and the storefront falls back to the
  default published theme with an error log and alert.

---

## 9. QR, barcode, and POS

- **Codes**: QR payloads are signed opaque tokens
  (`v1:variant:<id>:<sig>` / `v1:unit:<id>:<sig>`), not raw enumerable URLs.
  Labels: per-SKU and per-unit, printable sheets with configurable sizes
  (38x25mm, 50x25mm, A4 grids), human-readable SKU/price/size, generated in the
  worker with `qrcode`/`bwip-js` and `@react-pdf/renderer`.
- **Scanner**: `/admin/scan` PWA route. Uses `BarcodeDetector` when available,
  falls back to `@zxing/browser`; continuous scan, torch toggle, beep/haptic,
  manual code entry, and a clear error state. Camera frames never leave the
  device. Mutations require connectivity; an offline queue is out of scope.
- **Add by scan**: scan EAN/UPC, call `BarcodeLookupProvider`, prefill title,
  brand, description, category, images. If unknown/outage, start a blank form.
  The only required human inputs are cost price, selling price, and quantity.
  Nothing is created until the admin saves.
- **Mini POS**: open a session at a location, scan items into a sale, choose
  cash/UPI/manual, generate a GST invoice, deduct stock through the ledger,
  create an order with `source = pos`, print/email the invoice. Cash sessions
  reconcile expected vs counted cash. At launch, UPI is recorded with a reference
  and verified by the operator; Razorpay QR integration is a later enhancement.
- **Stock adjustment**: scan variant/unit, choose reason, quantity, note; write
  one ledger row in a transaction with the level projection update. Damage/loss
  require a note.
- **Reconciliation**: ledger sum vs `on_hand`; serialized variants also compare
  in-stock units. Drift alerts and an audited repair action (a new ledger row,
  never an edit).

---

## 10. AI architecture

- Server-side only. `AiProvider` interface; mock by default; model and prompt
  version recorded per generation.
- Feature flags per feature in `settings`: `ai.photo_to_listing`,
  `ai.semantic_search`, `ai.sales_insights`, `ai.support_chat`.
- Caching: `ai_generations` keyed by `(feature, model, prompt_version,
  input_hash)`; successful identical requests reuse the output.
- Cost caps: `ai_usage_daily` per feature, checked before the call; when the cap
  or provider is unavailable, the feature degrades to manual workflow (never
  blocks checkout, catalog, or admin).
- Human review: outputs are drafts. Publishing/using them requires an explicit
  admin action; `reviewed_by` and `applied_at` are recorded.
- Photo → listing: upload to a temp key, worker calls vision, validates the
  structured draft, stores it; admin edits and saves the product.
- Semantic search: embeddings per product in pgvector, hybrid with FTS and RRF;
  keyword fallback if embeddings are stale or the provider is down.
- Sales insights: deterministic SQL computes sales velocity, days of cover, and
  margin; the model only writes the explanation, and the underlying numbers are
  shown with every suggestion.
- Chatbot: retrieval over published products/policies only, strict refusal and
  handoff with the store contact. No order lookup unless the user is verified,
  and no promises about delivery dates.
- Optional background removal goes through the provider's API, never a local
  model, and keeps the original file.

---

## 11. Testing and CI

| Layer | Tool | What is covered |
|-------|------|-----------------|
| Domain unit | Vitest | money, rounding, GST split, inclusive/exclusive, discount allocation/stacking, reservation state machine, order/payment state transitions, invoice totals |
| API integration | Vitest + Postgres/Redis (compose or Testcontainers) | repositories, transactions, outbox, idempotency, RBAC guards, webhook fixtures, CSV import |
| Contract | Vitest | provider adapters against mock and sandbox, webhook signatures, error mapping |
| E2E | Playwright | guest checkout with mocked Razorpay, COD order, admin login/2FA, product create, stock adjust, POS sale, theme preview → publish → public view → rollback, schedule overlap |
| Performance | Lighthouse CI, k6 (Phase 6) | mobile storefront >= 90, checkout latency, 20 concurrent checkouts no oversell |
| Docs | `node scripts/check-docs.mjs` | links resolve, table/event/permission names unique and consistent, feature status vocabulary |

CI (GitHub Actions): install → lint → typecheck → unit → integration (Postgres +
Redis services) → build → e2e smoke → migration check (empty and previous dump)
→ docs check. A PR cannot merge if any step fails. Husky runs lint-staged and the
domain tests on commit (fast subset only; full suite in CI).

Test data: deterministic factories with a fixed seed; no production data in
tests. Payment webhook fixtures include duplicate, out-of-order, invalid
signature, wrong amount, and unknown order.

---

## 12. Hosting and operations

### 12.1 VPS (primary)

- Ubuntu LTS, Docker Engine + Compose plugin, 4 vCPU / 8 GB recommended (2/4
  works for launch with swap), 80 GB SSD, daily provider snapshot.
- Caddy terminates TLS (automatic certificates), sets HSTS, compression, body
  limits, and proxies `web`/`api`.
- Compose services: `caddy`, `web`, `api`, `worker`, `postgres`, `redis`,
  `minio` (or R2), plus one-off `migrate` and `seed` jobs. Redis is not exposed
  publicly; Postgres listens on the private network only.
- UFW (22/80/443), fail2ban, unattended security updates, Docker log rotation,
  no root SSH passwords, key-only access.
- Healthchecks on every service; Caddy returns 502 rather than a hanging request.
- Migrations run as a one-off job before the new containers take traffic;
  backward-compatible expand/contract only.
- Backups: nightly `pg_dump -Fc` encrypted and uploaded to R2 with 30-day
  retention + monthly retained copy; object storage versioning; a weekly restore
  drill into a scratch database that runs row-count and invoice-total checks.
  Documented RPO 24h, RTO 4h. The restore procedure is tested, not just written.
- Monitoring: external uptime check on `/healthz`, Sentry for exceptions, daily
  log review, disk/queue alerts. No Prometheus stack at launch.
- Deploy: `git pull`, build, `docker compose up -d`, run migrations; rolling
  restart is acceptable with seconds of 502s. A blue/green setup is overkill for
  one store.

### 12.2 Vercel + managed Postgres (alternative, documented only)

`web` on Vercel, `api` and `worker` on a container host, Postgres with pgvector
(Neon/Supabase), Upstash Redis, R2. Constraints: no local disk, queue workers
must not be Vercel functions, cron for schedules/backups, and connection pooling
for serverless. The codebase avoids local disk and in-process state so this port
stays mostly configuration.

### 12.3 Compliance and operations

- GST invoice format reviewed by a CA before launch; invoice numbering and credit
  notes tested.
- Privacy policy, terms, returns, shipping, cookie consent, and a data
  export/delete path for customers.
- DLT registration for SMS and WhatsApp template approval are owner tasks with
  lead times; the store launches with email only if they are not ready.
- Razorpay KYC/activation is a lead-time item; the store can launch with COD
  while payment activation completes.

---

## 13. Risks and mitigations

| Risk | Impact | Mitigation |
|------|--------|-----------|
| Scope is very large for one developer | Phase slippage, half-built features | Strict phase gates, Tier 3 gated, thin vertical slices, no speculative UI |
| Custom commerce core takes longer than Medusa | Delayed launch | Reuse pure libraries, keep modules small, revisit D1 if Phase 1 slips > 50% |
| Razorpay activation/KYC delay | No prepaid orders | COD launch path, sandbox-tested integration, provider interface |
| GST rules applied incorrectly | Compliance and refunds | One tested tax module, CA review, invoice fixtures, credit notes instead of edits |
| Overselling under concurrency | Bad customer experience | Conditional reservation update, TTL, race tests, reconciliation |
| Theme animations hurt performance | Lighthouse/SEO failure | Lazy load, caps, reduced motion, perf gate in Phase 3 |
| Barcode database misses Indian products | Add-by-scan friction | Manual fallback, cached lookups, provider not a hard dependency |
| SMS DLT/WhatsApp approval delays | No SMS at launch | Email-only launch, console provider, interfaces ready |
| Windows dev vs Linux prod drift | "Works on my machine" | Docker for DB/Redis and CI on Linux; no path/line-ending assumptions |
| Single VPS failure | Downtime/data loss | Provider snapshots + nightly offsite dumps + tested restore |
| Disk growth from media/PDFs | VPS full | R2/MinIO for objects; DB stores metadata; retention and size alerts |
| Secret leakage | Account takeover | Env only, no secrets in repo, gitleaks in CI, least-privilege keys |
| Admin compromise | Refunds/data loss | 2FA, short sessions, permission granularity, audit, rate limits, no public admin |

---

## 14. Phase plan and gates

| Phase | Delivers | Gate |
|-------|----------|------|
| 0 | This document set, schema contract, decisions | Owner review; schema objections resolved |
| 1 | Catalog, cart, checkout, Razorpay/COD, orders, customers, GST invoices, ledger write path, flat shipping, emails, owner admin + audit | One-command compose up; checkout e2e with mocked and sandbox Razorpay; invoice PDF verified; tests green |
| 2 | Ledger operations UI, QR/POS, discounts, zone/weight shipping rates, dashboard, staff roles | No oversell test; ledger reconciliation; POS sale + invoice; roles/permissions tests |
| 3 | Themes, preview/publish/schedule/rollback/kill switch, SEO, CMS | Preview isolation test; publish/rollback e2e; schedule overlap blocked; Lighthouse >= 90; AA contrast |
| 4 | Tier 2: abandoned carts, reviews, wishlist, returns, POs, webhooks/API, feeds, analytics | Public API contract; webhook retry tests; RMA flow e2e; feed validation |
| 5 | AI: photo listing, semantic search, insights, chatbot | Cost caps; cache; human review; graceful degradation tests |
| 6 | Hardening: security review, perf/load, deploy guide, backup/restore drill | OWASP checklist; load test; restore drill output; production checklist |
| 7+ | Tier 3 only on request | Separate scope and approval |

---

## 15. Definition of done (every phase)

1. `docker compose up` from a clean clone starts the stack with one command.
2. Lint, typecheck, unit, integration, and e2e tests pass; output is shown.
3. Migrations apply on an empty DB and on the previous phase's dump.
4. Manual verification checklist is accurate and was actually walked.
5. Known limitations and tech debt are listed honestly.
6. `FEATURES.md` is updated with statuses and reasons.
7. No secret, generated artifact, or local-only file is committed.
