# Decisions and assumptions

Status: Phase 0. These are the assumptions the architecture is built on and the
three decisions the owner should confirm personally. Each has a default so that
Phase 1 can start immediately; changing one later is possible but has the stated
cost.

---

## Top 5 assumptions

These are treated as true until the owner says otherwise. Each is cheap to
verify and expensive to discover late, so they are listed first.

### A1. One seller, one GSTIN, one dispatch location at launch

RareFinds is a single legal entity selling its own owned stock. There is no
multi-vendor marketplace, no consignment, and no dropshipping. One default
warehouse dispatches orders. The schema supports multiple `locations`, and
inventory is modelled per location from day one, but the admin UI exposes one
location until multi-location ships in Tier 2.

Why: multi-vendor changes order splitting, payouts, tax invoicing, and
permissions. Adding it later would be a data-model rewrite. Single-seller with
multi-location is additive.

### A2. GST-registered, GST-inclusive displayed prices, no assumed input tax credit

- The store is GST-registered and issues GST tax invoices with the seller GSTIN.
- Catalogue prices are displayed **inclusive of GST**, which is the Indian retail
  norm. The tax engine backs tax out of the inclusive price.
- GST rate and HSN code are set per variant, snapshot onto order lines at
  checkout, and never recomputed from the current catalogue when viewing old
  orders.
- Purchases are often made from physical retail stores. Unless a purchase
  invoice with the seller's GSTIN is recorded, the platform does **not** assume
  input tax credit. Margin reporting uses the manually entered cost price and
  labels it "cost before ITC". Purchase orders and supplier invoices (Tier 2)
  can later record ITC explicitly.
- Intra-state supply (seller state == place of supply) splits into CGST + SGST;
  inter-state supply uses IGST. Place of supply is the shipping address state;
  a buyer GSTIN, when present, is printed on the invoice.

Why: this is the most common Indian D2C configuration. The opposite choices
(tax-exclusive pricing, ITC-inclusive margin) would change every price shown,
every invoice, and the dashboard's profit number.

### A3. Year-1 scale fits one small VPS

Planning envelope: <= 5,000 SKUs, <= 50 variants per product, <= 10,000 orders
per month, <= 20 concurrent checkouts, <= 50 GB of product media. A single
4 vCPU / 8 GB VPS (or 2 vCPU / 4 GB with object storage) is sufficient. No
Elasticsearch, no Kubernetes, no Kafka, no separate read replica.

Why: the architecture can be scaled out later (stateless web/api/worker,
Postgres + Redis are the only stateful services), but pre-building for
marketplace scale would add operational cost and failure modes a solo operator
does not need.

### A4. B2C, English-first, INR-first, guest checkout

Customers are consumers in India. Guest checkout is allowed and is the default;
accounts are optional. Login is email OTP first, password optional. The
storefront ships in English with `en-IN` formatting, INR only. The schema carries
`locale`, `currency`, `presentment_currency`, and a `translations` table so that
Hindi and multi-currency can ship later without a migration of existing rows.

Why: forcing account creation reduces conversion; multi-language UI without
translated content is worse than English-only. Both are reversible additions.

### A5. Owned inventory, manual cost entry, COD is a first-class payment method

All stock is bought, received, and resold. Adding a product by barcode asks only
for cost price, selling price, and quantity, plus whatever the lookup provider
returned. There is no supplier invoice ingestion at launch. Cash-on-delivery is a
real payment method with its own state (`pending` until collected), not a hack on
top of the card flow. Shipping carriers are stubbed behind an interface until a
Shiprocket/Delhivery account exists.

Why: this matches the stated business ("buy from market, add to website") and
avoids pretending integrations exist before accounts and credentials do.

---

## Three decisions for the owner

### D1. Backend platform: custom NestJS modular monolith, not Medusa v2

**Recommendation: custom NestJS + Drizzle modular monolith.** Default applied in
this architecture.

What I verified (not assumed):

- Medusa v2 uses its own DML on top of **MikroORM** for data models and
  migrations (Medusa docs: "Medusa now uses MikroORM"; DML is "a layer on top of
  MikroORM"). It does not use Prisma or Drizzle. The brief says "ORM: Prisma or
  Drizzle". Using Medusa would require dropping or bending that constraint, and
  Medusa owns the core schema.
- Medusa v2 has **no official Razorpay provider**. The v1 plugin was not ported;
  community v2 packages exist but one is archived and the maintained one has
  documented untested capture/refund paths. A production Razorpay provider would
  be custom work either way.
- Medusa's core money and promotion model is built around its own pricing
  primitives and workflows. The brief requires every money value as integer
  minor units with a single tested GST/rounding module; adopting Medusa would
  mean either bending that rule or maintaining a parallel money/tax layer and
  reconciling two sources of truth.
- The differentiating requirements here are **not** commodity commerce CRUD:
  append-only inventory ledger with per-item QR, GST invoice/credit-note engine,
  theme versioning with preview/publish/schedule/kill switch, mini-POS, AI
  listing drafts. These need first-class tables and admin UX. In Medusa they
  become custom modules + linked tables + admin widgets around a core that still
  owns carts, orders, and payments.

Cost of this choice: we build cart, checkout, order state machine, discounts,
and fulfilment ourselves. Estimate: Phase 1 is larger than it would be on Medusa.
Benefit: one schema, one migration system, one money representation, one admin,
and no upstream upgrade conflict for the features that make the store different.

Revisit trigger: if Phase 1 core commerce slips by more than ~50% because of
undifferentiated plumbing, pause and re-evaluate buying commerce core. The
provider interfaces, event bus, and module boundaries keep that pivot contained
(but it is not free).

### D2. GST and invoicing posture

**Recommendation: registered seller, inclusive pricing, invoice on payment
capture for prepaid and on dispatch for COD, credit notes for refunds, no ITC in
margin until purchase invoices are captured.** Default applied.

Sub-choices the owner must confirm:

1. Are you GST-registered now, and in which state? (Needed for CGST/SGST vs
   IGST and the invoice header. Phase 1 seeds this in settings, so it is a
   configuration change, not a migration.)
2. Are your market purchases accompanied by GST invoices? If often not, margin
   is "cost before ITC" and the dashboard must say so. If yes, Tier 2 purchase
   orders should record tax credit.
3. Is annual turnover expected to cross the e-invoicing threshold? If yes, IRN
   generation via the IRP becomes a Phase 6+ integration, not something to
   retrofit silently.

Why this is expensive to undo: invoice numbering, credit-note linkage, and the
tax snapshot columns on order lines depend on when the tax point occurs. Changing
"invoice at capture" to "invoice at placement" later creates a discontinuity in
the invoice sequence and reports.

### D3. Hosting shape: VPS first, serverless later only as a port

**Recommendation: one VPS with Docker Compose (Caddy, web, api, worker,
Postgres+pgvector, Redis, MinIO or R2), backups to R2.** Default applied.

Why: BullMQ workers, Chromium-free PDF rendering, `sharp` image processing, and
nightly `pg_dump` all want a long-running Linux host. On Vercel, every one of
those needs a second platform (queue + worker + cron), and local MinIO no longer
mirrors production. The brief lists VPS as the primary target and Vercel +
managed Postgres as the alternative, so VPS is the lower-risk default.

Vercel path (documented, not built): Next.js storefront on Vercel, NestJS API on
a container host (Fly/Railway/Render), managed Postgres (Neon/Supabase) with
pgvector, Upstash Redis, R2 storage, and the worker on the container host. The
code must therefore never assume it can write to local disk or hold in-process
state.

Revisit trigger: if VPS operations become a burden (security patching, uptime),
the port is mostly environment variable and queue-host changes. It is not a
rewrite.

---

## Internal decisions (mine, stated for the record)

These were not escalated because they are cheap to reverse or are implementation
detail:

- **Drizzle ORM**, not Prisma. The schema needs exclusion constraints (theme
  schedule overlap), partial/expression indexes, generated `tsvector`, pgvector
  columns, and append-only triggers. Drizzle keeps migrations as readable SQL
  and avoids shipping a query engine binary to a small VPS. Type safety comes
  from inferred types.
- **NestJS on Fastify** for the API, separate BullMQ worker process. Not
  Next.js route handlers as the backend: checkout, webhooks, and admin need
  long-running workers, transaction control, and a stable REST surface.
- **One Next.js app** containing storefront and `/admin` (route groups), not two
  deployments. Faster to operate solo; admin routes are code-split, `noindex`,
  and get a stricter CSP.
- **Razorpay Standard Checkout**, server-created Razorpay Orders, server-side
  signature verification and webhooks. No card data touches our servers.
- **Email via provider interface** (Resend default in production, console in
  dev), **SMS/WhatsApp via MSG91/Meta Cloud API interfaces** with console mocks.
  DLT registration is an owner ops task for SMS.
- **Postgres full-text search + `pg_trgm`** at launch; pgvector semantic search
  in Phase 5. No separate search cluster.
- **PDFs via `@react-pdf/renderer`** in the worker (no Chromium), `qrcode` and
  `bwip-js` for labels. Fonts embedded (Noto Sans supports the rupee sign).
- **Inventory ledger write path in Phase 1, operations UI in Phase 2.** Every
  stock change from checkout, cancellation, or manual adjustment writes an
  `inventory_ledger` row in the same transaction as the level projection from the
  first release. Phase 2 adds the ledger browser, QR/units, POS, and daily
  reconciliation. This avoids retrofitting stock history: a Phase 1 that only
  updated `inventory_levels` would have no auditable past to reconcile against.
- **Opaque server-side sessions**, hashed in the DB, not JWTs, so admin access
  can be revoked instantly.
- **Single tenant.** One store per deployment. Multi-store is not a goal and
  would add a tenant key to every table and query.

---

## Open questions (non-blocking for Phase 0/1 start)

Answers can arrive during Phase 1; defaults are shown.

| # | Question | Default until answered |
|---|----------|------------------------|
| 1 | Legal name, GSTIN, seller state, invoice address | Seeded as demo values; must be replaced before real invoices |
| 2 | Invoice number prefix and starting number | `INV/<FY>/000001`, reset each fiscal year |
| 3 | Do you have a Razorpay account and is it activated? | Sandbox keys in dev; live keys required for launch |
| 4 | Shiprocket or Delhivery? Existing account? | Stub provider; manual tracking numbers |
| 5 | COD available? Pincode restrictions? | COD on, prepaid-only pincodes configurable |
| 6 | Is SMS/WhatsApp required at launch, or is email enough? | Email only; WhatsApp interface present but disabled |
| 7 | Return window and who pays return shipping? | 7 days, customer pays unless defective; editable policy page |
| 8 | Do you want Hindi storefront at launch? | No; schema ready, UI later |
| 9 | Product photography: phone photos acceptable? | Yes; AI cleanup optional in Phase 5 |
| 10 | Is admin 2FA mandatory for all staff? | Optional, recommended; enforced for owner in Phase 6 |
| 11 | Domain and transactional email domain/DNS access | `localhost` in dev; owner supplies before deploy |
| 12 | Expected SKU count in first 3 months | < 1,000; drives CSV import and label printing tests |
