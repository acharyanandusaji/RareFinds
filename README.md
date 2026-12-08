# RareFinds

India-first, self-hosted commerce platform for a solo reseller. One owner, one
store, owned inventory, GST invoices, Razorpay/COD, QR/POS workflows, and a
theme/event system that never publishes without an explicit preview and publish
step.

**Current status: Phase 0 — architecture complete, no application code yet.**
This repository currently contains the reviewed design (schema, modules, events,
permissions, provider contracts) and local infrastructure definitions. Do not
expect a running storefront until Phase 1.

---

## Read this first

| Document | What it contains |
|----------|------------------|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Stack, module map, folder layout, data flows, full schema catalog, ER diagrams, theme/QR/POS/AI design, testing, hosting, risks |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Top 5 assumptions, the 3 owner decisions, internal decisions, open questions |
| [FEATURES.md](FEATURES.md) | Shopify-parity tracker with honest statuses and out-of-scope reasons |
| [docs/EVENTS.md](docs/EVENTS.md) | Event envelope, delivery semantics, full event catalog |
| [docs/PERMISSIONS.md](docs/PERMISSIONS.md) | Granular permission keys, role defaults, audit contract |
| [docs/PROVIDERS.md](docs/PROVIDERS.md) | Payment/shipping/email/messaging/storage/lookup/AI interfaces, selected vs unverified providers |
| [CHANGELOG.md](CHANGELOG.md) | What changed, by phase |

The three decisions that need your explicit confirmation before Phase 1:
custom NestJS vs Medusa, GST/invoicing posture, and VPS vs serverless hosting.
Defaults are applied and explained in `docs/DECISIONS.md`.

**Read-only HTML version:** <https://acharyanandusaji.github.io/RareFinds-docs/>
(GitHub Pages, served from the public `acharyanandusaji/RareFinds-docs`
repository). The source repository stays private; only the generated static
HTML is published. The site renders these documents only; it is not the
storefront and has no API, database, or payment processing.

---

## Repository layout (planned)

```text
apps/
  web/       Next.js storefront + /admin
  api/       NestJS (Fastify) REST API
  worker/    BullMQ jobs, schedules, PDFs, emails, AI
packages/
  db/        Drizzle schema, SQL migrations, seed
  domain/    pure money/GST/discount/inventory/order logic
  contracts/ zod schemas + OpenAPI + shared types
  providers/ vendor interfaces, adapters, mocks
  ui/        shared design system
  config/    lint/ts/tailwind presets
docs/        architecture contracts
docs-site/   static documentation builder + publisher (GitHub Pages)
scripts/     docs checker, backup/restore helpers
docker/      Dockerfiles, Caddyfile
.github/     CI workflows (added in Phase 1)
```

Nothing under `apps/` or `packages/` exists yet. The tree above is the Phase 1
target, not a claim about current files.

---

## Prerequisites

- Node.js 22+ (Node 24 works for the docs checker)
- Docker Engine / Docker Desktop with Compose v2
- pnpm 9+ for the app phases (`corepack enable && corepack prepare pnpm@latest --activate`)
- Git

## Phase 0 verification (the commands available today)

From the repository root:

```bash
# 1. Documentation integrity: links, schema tables, ER coverage, events,
#    permissions, feature statuses, env keys.
node scripts/check-docs.mjs

# 2. Validate the local infrastructure compose file (works without the engine).
docker compose config -q

# 3. Build the read-only documentation site into _site/ (no server needed to build).
npm install --prefix docs-site
node docs-site/build.mjs

# 4. Preview the built site locally.
npx --yes serve _site -l 4173

# 5. Publish the built site to the public docs-only repository.
#    Requires authenticated git/gh; the source repo itself stays private.
node docs-site/publish.mjs
```

To actually start local infrastructure (Postgres+pgvector, Redis, MinIO,
Mailpit), Docker Desktop/Engine must be running:

```bash
docker compose up -d
docker compose ps
```

> Runtime startup was **not** executed in the environment where this phase was
> written because the Docker engine was not running. The compose file itself is
> validated; the images are standard upstream images. Application containers are
> added in Phase 1.

Local endpoints after step 3:

| Service | Endpoint |
|---------|----------|
| PostgreSQL (pgvector) | `localhost:5432`, db/user/pass from `.env` or compose defaults |
| Redis | `localhost:6379` |
| MinIO API / console | `http://localhost:9000` / `http://localhost:9001` |
| Mailpit SMTP / inbox | `localhost:1025` / `http://localhost:8025` |

Stop infrastructure with `docker compose down`. Add `-v` only when you intend to
delete local database/object data.

> Phase 1 will replace this with `docker compose up` starting the full stack
> (web, api, worker, migrate) after seeding. That command is not advertised as
> working yet.

## Environment

```bash
cp .env.example .env
```

Generate the three secrets (Git Bash/WSL/macOS/Linux):

```bash
openssl rand -base64 48   # SESSION_SECRET
openssl rand -base64 48   # PREVIEW_TOKEN_SECRET
openssl rand -base64 32   # ENCRYPTION_KEY (32 bytes)
```

PowerShell equivalent:

```powershell
[Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }))
```

Never commit `.env`. The compose defaults for local Postgres/MinIO are
deliberately weak and must not be reused in production. GSTIN, seller state,
invoice prefixes, and theme settings live in the database `settings` table, not
in env.

---

## What Phase 0 delivers

- A stack decision with verified reasons (Medusa v2 uses MikroORM and has no
  official Razorpay provider; the brief requires Prisma/Drizzle and integer
  minor units).
- A modular-monolith boundary map where every module owns tables, routes, admin
  pages, permissions, and events.
- A Tier 1 schema contract (86 tables across all tiers) with ER diagrams,
  append-only ledger/audit rules, GST/rounding rules, and indexing strategy.
- A transactional outbox + BullMQ event design with at-least-once semantics and
  idempotent consumers.
- Razorpay/COD payment flows including duplicate and out-of-order webhooks.
- Theme-pack schema, preview tokens, publish/rollback/schedule, overlap
  prevention, kill switch, animation whitelist, contrast gate.
- QR/per-unit inventory, scan-to-add/POS/stock-adjust flows, and reconciliation.
- Provider interfaces with mocks and honest status for unselected vendors.
- A docs integrity checker (see below) and local infra compose.

## Testing status

| Suite | Status |
|-------|--------|
| Documentation integrity | Available: `node scripts/check-docs.mjs` |
| Unit (money/tax/discount/stock) | Not yet written (Phase 1) |
| Integration (webhooks, RBAC, outbox) | Not yet written (Phase 1) |
| Playwright e2e | Not yet written (Phase 1) |
| Lighthouse | Not yet measured (Phase 3 gate) |

No product behavior is claimed as working.

## Roadmap

| Phase | Scope |
|-------|-------|
| 0 | Architecture (this) |
| 1 | Catalog, cart, checkout, Razorpay/COD, orders, customers, GST invoices, ledger write path, flat shipping, emails, owner admin + audit |
| 2 | Ledger operations UI, QR/POS, discounts, zone/weight shipping rates, dashboard, staff roles |
| 3 | Themes (preview/publish/schedule/rollback/kill switch), SEO, CMS |
| 4 | Abandoned carts, reviews, wishlist, RMA, purchase orders, webhooks/API, feeds |
| 5 | AI listing drafts, semantic search, insights, grounded support chat |
| 6 | Security/performance/load hardening, deploy guide, backup-restore drill |
| 7+ | Tier 3 only on request |

Each phase stops for review with: what was built, one-command run, manual
checklist, test output, known limitations, and an updated `FEATURES.md`.

## Security posture

- No card data ever touches this server (Razorpay Standard Checkout).
- Money is integer minor units; tax and rounding live in one tested module.
- Admin routes are permission-guarded, audited, and `noindex`; 2FA supported.
- Webhooks are signature-verified on raw bytes and are idempotent.
- Secrets are environment-only; local defaults are not production defaults.
- Full OWASP review, rate-limit tuning, CSP, and backup drill are Phase 6 gates.

## License

No license has been chosen. Until the owner adds one, treat this repository as
all rights reserved.
