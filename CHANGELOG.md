# Changelog

All notable changes are recorded here. Format loosely follows Keep a Changelog;
versions are phase-based until the first release.

## [Unreleased]

### Phase 0 — Architecture (2026-12-08)

Added:

- `ARCHITECTURE.md`: stack decision, module map, repository layout, data flows,
  money/GST/discount/inventory rules, 86-table schema contract with four ER
  diagrams, API surface, theme/QR/POS/AI architecture, testing/CI, hosting,
  risks, phase gates, definition of done.
- `docs/DECISIONS.md`: top 5 assumptions, 3 owner decisions with defaults,
  internal decisions, open questions.
- `docs/EVENTS.md`: event envelope, outbox/at-least-once semantics, 81-event
  catalog, consumer map, testing requirements.
- `docs/PERMISSIONS.md`: 79 granular permission keys, role defaults, audit
  contract, permission-addition checklist.
- `docs/PROVIDERS.md`: TypeScript interfaces for payments, shipping, email,
  SMS/WhatsApp, storage, barcode lookup, AI; selected vs unverified vendors.
- `FEATURES.md`: Shopify-parity tracker across Tiers 1–3, out-of-scope reasons,
  honest Phase 0 gaps.
- `README.md`: current status, Phase 0 commands, environment setup, roadmap,
  security posture.
- `docker-compose.yml`: local infrastructure only (Postgres 16 + pgvector,
  Redis 7, MinIO, Mailpit). Application services deliberately deferred to
  Phase 1 with their Dockerfiles.
- `.env.example`, `.gitignore`.
- `scripts/check-docs.mjs`: documentation integrity check (links, table catalog,
  ER coverage, event/permission uniqueness, feature status vocabulary, env keys).
- `docs-site/`: read-only static documentation site (Markdown to HTML with
  sidebar, per-page TOC, responsive layout, Mermaid ER/flow diagrams) plus
  `publish.mjs`, which copies only the generated HTML to the public
  `acharyanandusaji/RareFinds-docs` repository. The source repository stays
  private. Published at <https://acharyanandusaji.github.io/RareFinds-docs/>.
- Repository made public and Pages enabled on the main repository at
  <https://acharyanandusaji.github.io/RareFinds/>. The `RareFinds-docs` mirror
  is now optional; the main repo's Pages workflow is the primary docs site.

Changed after review:

- Phase alignment: the append-only inventory ledger **write path** ships in
  Phase 1 (operations UI, QR/units, POS, and reconciliation in Phase 2); flat
  shipping and owner admin + audit stay in Phase 1, while discounts, zone/weight
  shipping rates, and granular staff roles/permissions move to Phase 2. Schema,
  events, README roadmap, and `docs/DECISIONS.md` updated to match.

Verified:

- Documentation check passes; see the Phase 0 report for exact output.
- Docker Compose configuration validates.

Not verified / not included (not claimed as working):

- Compose runtime startup was not verified because the Docker engine was not
  running during this phase; `docker compose config -q` passed.
- No application code, migrations, seed data, API, storefront, tests, or CI
  workflow yet. These start in Phase 1.
