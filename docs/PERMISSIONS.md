# Permissions

Every admin mutation has a permission key, an audit-log entry, and a documented
endpoint. Permissions are declared by each module's `permissions.ts` manifest and
seeded into `role_permissions`; the guard checks the union of the user's roles.
The `owner` role is a superadmin and implicitly has every key.

Enforcement rules:

- Deny by default. A route with no `@RequirePermission` is a bug, not a public route.
- Storefront and customer routes never use staff permissions.
- Read keys do not imply write keys.
- Destructive or financially irreversible actions (`order:refund`, `invoice:cancel`,
  `theme:publish`, `theme:kill_switch`, `staff:manage`, `settings:manage`,
  `backup:run`) are owner/manager only and always audited.
- Permission changes take effect on the next request (roles cached for at most 60s,
  invalidated on role/user change).
- 403 responses do not reveal whether the resource exists.

Role defaults: **Owner** = all. **Manager** = operations lead, no staff/role/global
settings/kill switch/backup. **Staff** = day-to-day catalog drafts, orders,
fulfilment, stock adjustments. **Read-only** = every `:read` key plus reports,
no mutations. **POS** = mini-POS only.

<!-- PERMISSION_TABLE_START -->
| Key | What it allows | Manager | Staff | Read-only | POS |
|-----|----------------|:-------:|:-----:|:---------:|:---:|
| `product:read` | View products, variants, cost price | yes | yes | yes | yes |
| `product:create` | Create product drafts | yes | yes | no | no |
| `product:update` | Edit products, variants, prices, media | yes | yes | no | no |
| `product:delete` | Archive/delete products | yes | no | no | no |
| `product:publish` | Move products to active/published | yes | no | no | no |
| `collection:read` | View collections and rules | yes | yes | yes | no |
| `collection:manage` | Create/edit manual and automated collections | yes | no | no | no |
| `category:manage` | Manage the category tree | yes | no | no | no |
| `media:manage` | Upload, replace, delete media | yes | yes | no | no |
| `catalog:import` | Run CSV product import | yes | no | no | no |
| `catalog:export` | Export catalog CSV | yes | yes | yes | no |
| `inventory:read` | View stock, ledger, units | yes | yes | yes | yes |
| `inventory:adjust` | Stock in/out/damage adjustments | yes | yes | no | no |
| `inventory:transfer` | Transfer stock between locations | yes | no | no | no |
| `inventory:reconcile` | Run and resolve ledger reconciliation | yes | no | no | no |
| `location:manage` | Create/edit locations | yes | no | no | no |
| `unit:manage` | Register/retire serialized inventory units | yes | no | no | no |
| `label:print` | Generate QR/barcode label PDFs | yes | yes | no | yes |
| `order:read` | View orders, customers on orders, margins | yes | yes | yes | yes |
| `order:create` | Create draft/manual/POS orders | yes | yes | no | yes |
| `order:update` | Edit addresses, notes, tags, line changes | yes | yes | no | no |
| `order:cancel` | Cancel orders and release stock | yes | yes | no | no |
| `order:fulfill` | Create fulfilments, pack, mark shipped | yes | yes | no | no |
| `order:refund` | Issue full/partial refunds | yes | no | no | no |
| `order:note` | Add staff notes to the order timeline | yes | yes | no | no |
| `order:export` | Export orders CSV | yes | no | yes | no |
| `payment:read` | View payments and gateway events | yes | yes | yes | no |
| `payment:capture` | Manually capture an authorized payment | yes | no | no | no |
| `payment:reconcile` | Resolve gateway/settlement mismatches | yes | no | no | no |
| `customer:read` | View customer profiles and history | yes | yes | yes | yes |
| `customer:update` | Edit tags, notes, addresses | yes | yes | no | no |
| `customer:delete` | Anonymize/delete a customer (GDPR) | yes | no | no | no |
| `customer:export` | Export customer data | yes | no | yes | no |
| `discount:read` | View discount codes and redemptions | yes | yes | yes | yes |
| `discount:manage` | Create/edit discounts and stacking rules | yes | no | no | no |
| `shipping:read` | View zones, rates, shipments | yes | yes | yes | no |
| `shipping:manage` | Edit zones, rates, carrier config | yes | no | no | no |
| `shipment:create` | Create carrier shipment, print label | yes | yes | no | no |
| `tax:read` | View GST rates, HSN map, tax settings | yes | yes | yes | no |
| `tax:manage` | Edit GST rates, HSN map, seller GSTIN | yes | no | no | no |
| `invoice:read` | View and download invoices/credit notes | yes | yes | yes | no |
| `invoice:issue` | Manually issue or regenerate an invoice | yes | no | no | no |
| `invoice:cancel` | Cancel an invoice (with credit note rules) | yes | no | no | no |
| `credit_note:issue` | Issue a credit note | yes | no | no | no |
| `page:read` | View CMS pages and policies | yes | yes | yes | no |
| `page:manage` | Create/edit pages and policies | yes | no | no | no |
| `page:publish` | Publish/unpublish pages | yes | no | no | no |
| `redirect:manage` | Manage 301/302 redirects | yes | no | no | no |
| `menu:manage` | Manage navigation menus | yes | no | no | no |
| `blog:manage` | Manage blog posts (Phase 4) | yes | no | no | no |
| `theme:read` | View themes and version history | yes | yes | yes | no |
| `theme:edit` | Create/edit theme drafts, tokens, animations | yes | no | no | no |
| `theme:preview` | Generate signed preview links | yes | no | no | no |
| `theme:publish` | Publish a theme version | yes | no | no | no |
| `theme:schedule` | Schedule/cancel theme windows | yes | no | no | no |
| `theme:rollback` | Roll back to a previous version | yes | no | no | no |
| `theme:kill_switch` | Toggle global animation/default-theme kill switch | no | no | no | no |
| `report:read` | View dashboard and analytics | yes | yes | yes | no |
| `report:export` | Export reports CSV | yes | no | yes | no |
| `audit:read` | View audit log | yes | no | yes | no |
| `staff:read` | View staff accounts and roles | yes | no | no | no |
| `staff:manage` | Invite/disable staff, reset 2FA | no | no | no | no |
| `role:manage` | Create roles and assign permissions | no | no | no | no |
| `settings:read` | View store/GST/feature settings | yes | no | yes | no |
| `settings:manage` | Edit store, GST, checkout, feature settings | no | no | no | no |
| `apikey:manage` | Create/revoke public API keys (Phase 4) | no | no | no | no |
| `webhook:manage` | Manage outgoing webhooks (Phase 4) | yes | no | no | no |
| `pos:operate` | Record POS sales | yes | yes | no | yes |
| `pos:session_manage` | Open/close POS sessions, cash reconciliation | yes | yes | no | yes |
| `review:read` | View reviews | yes | yes | yes | no |
| `review:moderate` | Approve/reject reviews and replies | yes | yes | no | no |
| `return:read` | View return/RMA requests | yes | yes | yes | no |
| `return:manage` | Approve/receive/close returns | yes | yes | no | no |
| `ai:use` | Run AI drafting and assistant tools | yes | yes | no | no |
| `ai:review` | Approve AI output into live content | yes | no | no | no |
| `ai:settings` | Change AI provider, caps, feature flags | no | no | no | no |
| `job:read` | View queue and failed jobs | yes | no | yes | no |
| `job:retry` | Retry/discard failed jobs | yes | no | no | no |
| `backup:run` | Trigger backup and restore drill | no | no | no | no |
<!-- PERMISSION_TABLE_END -->

## Audit log contract

`audit_logs` is append-only (UPDATE/DELETE blocked by trigger). Each row stores:

- `actor_type` / `actor_id` (staff, customer, system, webhook)
- `action` (e.g. `order.refund`, `theme.publish`)
- `entity_type` / `entity_id`
- `before_json` / `after_json` with secrets and full card data never present
- `ip`, `user_agent`, `request_id`, `created_at`

Mutations that touch money, stock, invoices, permissions, themes, or published
content are always audited. Failed permission checks are logged as security
events, not audit mutations.

## Adding a permission

1. Add the key to the module's `permissions.ts` and to this document.
2. Add it to the role seed defaults (or explicitly none).
3. Guard the route and add a permission test (403 for each role lacking it).
4. The migration/seed that adds the key runs in the same release as the route.
