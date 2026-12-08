# Event catalog

Modules communicate through an internal event bus, never by calling each other's
internals. The database is the source of truth: a domain transaction writes its
state change **and** an `outbox_events` row atomically. A dispatcher claims
outbox rows with `FOR UPDATE SKIP LOCKED`, enqueues BullMQ jobs, and marks them
dispatched. Handlers subscribe by event name; emails, webhooks, analytics, feed
regeneration, and search indexing are all subscribers.

## Envelope

```json
{
  "id": "0190f2c1-7a2e-7d3b-9a10-2c5c2f5f9d11",
  "name": "order.paid",
  "version": 1,
  "occurred_at": "2026-12-08T09:31:22.145Z",
  "actor": { "type": "webhook", "id": "razorpay" },
  "subject": { "type": "order", "id": "0190f2c1-..." },
  "correlation_id": "0190f2c1-...",
  "causation_id": "0190f2c1-...",
  "payload": {}
}
```

Delivery semantics:

- **At least once.** Consumers must be idempotent; dedupe on `event.id` with a
  unique `(consumer, event_id)` marker table or by writing the handler's effect
  in a transaction with the marker.
- **No global ordering.** Per-aggregate ordering is not guaranteed across
  retries. State machines use guards ("only pending -> paid"), not event order.
- **Retries with backoff**, max 8 attempts, then dead-letter with an alert and
  an admin-visible failed job (`job:read`, `job:retry`).
- **Versioned names.** Breaking payload changes bump `version`; subscribers
  declare the versions they accept. Additive fields do not bump it.
- **No secrets in payloads.** Payloads carry IDs and safe snapshots; handlers
  re-read sensitive data.
- **Outbox retention**: dispatched rows kept 30 days, then archived.

Naming: `<domain>.<past_tense>`.

<!-- EVENT_TABLE_START -->
| Event | Phase | Publisher | Payload (key fields) | Primary consumers |
|-------|:-----:|-----------|----------------------|-------------------|
| `catalog.product.created` | 1 | catalog | productId, status, handle | search index, sitemap revalidate |
| `catalog.product.updated` | 1 | catalog | productId, changedFields, variantIds | search index, sitemap revalidate, cache purge |
| `catalog.product.published` | 1 | catalog | productId, publishedAt | sitemap, feeds, search index |
| `catalog.product.archived` | 1 | catalog | productId, archivedAt | sitemap, search index, redirect check |
| `catalog.variant.updated` | 1 | catalog | variantId, productId, priceChanged, taxChanged | feed rebuild, price cache purge |
| `catalog.collection.updated` | 1 | catalog | collectionId, type | collection cache purge |
| `catalog.import.completed` | 1 | catalog | importId, created, updated, failed, reportKey | admin notification, audit |
| `catalog.media.processed` | 1 | catalog | fileId, variants, width, height | product cache purge |
| `inventory.adjusted` | 1 | inventory | variantId, locationId, delta, reason, ledgerId, afterQuantity | low-stock check, unit reconciliation, audit |
| `inventory.low` | 2 | inventory | variantId, locationId, available, threshold | admin alert, restock suggestion |
| `inventory.out_of_stock` | 2 | inventory | variantId, locationId | storefront cache purge, back-in-stock list |
| `inventory.reconciled` | 2 | inventory | variantId, locationId, ledgerQuantity, storedQuantity, drift | admin alert, audit |
| `inventory.stock.reserved` | 1 | inventory | reservationId, orderId, variantId, quantity, expiresAt | checkout metrics |
| `inventory.reservation.released` | 1 | inventory | reservationId, orderId, reason | checkout recovery |
| `inventory.reservation.expired` | 1 | inventory | reservationId, orderId | abandoned-cart flow |
| `cart.created` | 1 | cart | cartId, anonymousId, source | analytics |
| `cart.updated` | 1 | cart | cartId, itemCount, subtotalMinor, currency | abandoned-cart scheduling |
| `cart.abandoned` | 4 | cart | cartId, customerId, email, totalMinor, checkoutUrl | recovery email/WhatsApp |
| `checkout.started` | 1 | checkout | cartId, orderDraftId, paymentMethod | funnel analytics |
| `checkout.completed` | 1 | checkout | orderId, cartId, totalMinor | funnel analytics, cache purge |
| `order.placed` | 1 | orders | orderId, orderNumber, customerId, email, totalMinor, paymentMethod, source | confirmation email, admin alert, audit, analytics |
| `order.paid` | 1 | orders | orderId, paymentId, amountMinor, method | invoice job, confirmation email, stock commit, analytics |
| `order.updated` | 1 | orders | orderId, changedFields | timeline, cache purge |
| `order.cancelled` | 1 | orders | orderId, reason, actorId, refundRequired | stock release, email, analytics |
| `order.fulfilled` | 1 | orders | orderId, fulfillmentId, itemCount | packing slip, email, analytics |
| `order.shipped` | 1 | orders | orderId, fulfillmentId, carrier, awb, trackingUrl | shipped email/SMS, analytics |
| `order.delivered` | 1 | orders | orderId, fulfillmentId, deliveredAt | delivered email, COD capture, review request |
| `order.refunded` | 1 | orders | orderId, refundId, amountMinor, full | credit note job, refund email, analytics |
| `order.note_added` | 1 | orders | orderId, noteId, actorId, visibility | timeline |
| `payment.authorized` | 1 | payments | paymentId, orderId, provider, amountMinor | order state projection |
| `payment.captured` | 1 | payments | paymentId, orderId, provider, providerPaymentId, amountMinor | order.paid workflow, invoice |
| `payment.failed` | 1 | payments | paymentId, orderId, provider, reasonCode | checkout recovery email, cart reopen |
| `payment.refunded` | 1 | payments | paymentId, refundId, orderId, amountMinor | order.refunded workflow |
| `payment.webhook.received` | 1 | payments | provider, providerEventId, eventType, paymentId | webhook audit |
| `payment.webhook.rejected` | 1 | payments | provider, providerEventId, reason, ip | security alert, audit |
| `invoice.issued` | 1 | invoicing | invoiceId, orderId, invoiceNumber, grandTotalMinor, pdfKey | email attachment, download link, audit |
| `invoice.cancelled` | 1 | invoicing | invoiceId, orderId, reason, creditNoteId | credit note, email, audit |
| `credit_note.issued` | 1 | invoicing | creditNoteId, orderId, refundId, amountMinor, pdfKey | refund email, audit |
| `customer.created` | 1 | customers | customerId, source, emailVerified | welcome email, analytics |
| `customer.updated` | 1 | customers | customerId, changedFields | cache purge |
| `customer.deleted` | 1 | customers | customerId, anonymized | analytics exclusion, audit |
| `discount.created` | 2 | discounts | discountId, code, type, startsAt, endsAt | cache purge |
| `discount.updated` | 2 | discounts | discountId, changedFields | cache purge |
| `discount.redeemed` | 2 | discounts | discountId, orderId, customerId, amountMinor | usage counters, analytics |
| `shipping.shipment.created` | 1 | shipping | shipmentId, orderId, carrier, awb | order.shipped workflow |
| `shipping.tracking.updated` | 1 | shipping | shipmentId, awb, status, occurredAt | order timeline, notifications |
| `theme.draft.created` | 3 | themes | themeId, versionId, basedOnVersionId, actorId | audit |
| `theme.preview.link_created` | 3 | themes | themeId, versionId, actorId, expiresAt | audit |
| `theme.published` | 3 | themes | themeId, versionId, previousVersionId, scheduled | storefront cache revalidate, audit, sitemap |
| `theme.scheduled` | 3 | themes | scheduleId, themeVersionId, startsAt, endsAt | calendar, audit |
| `theme.schedule.cancelled` | 3 | themes | scheduleId, actorId, reason | calendar, audit |
| `theme.rolled_back` | 3 | themes | themeId, fromVersionId, toVersionId, newVersionId | storefront revalidate, audit |
| `theme.kill_switch.enabled` | 3 | themes | actorId, forceDefault | storefront revalidate, audit, alert |
| `theme.kill_switch.disabled` | 3 | themes | actorId | storefront revalidate, audit |
| `content.page.published` | 3 | content | pageId, slug, publishedAt | sitemap, cache purge |
| `content.redirect.created` | 3 | content | redirectId, fromPath, toPath, statusCode | edge cache purge |
| `pos.session.opened` | 2 | pos | sessionId, locationId, openedBy, openingCashMinor | shift report |
| `pos.session.closed` | 2 | pos | sessionId, expectedCashMinor, countedCashMinor, varianceMinor | cash reconciliation, audit |
| `pos.sale.completed` | 2 | pos | orderId, sessionId, paymentMethod, totalMinor | invoice job, stock ledger, email (if customer) |
| `review.submitted` | 4 | reviews | reviewId, productId, customerId, rating | moderation queue |
| `review.approved` | 4 | reviews | reviewId, productId, rating | product cache purge, rating aggregate |
| `review.rejected` | 4 | reviews | reviewId, reason | customer email |
| `returns.requested` | 4 | returns | returnId, orderId, reason, itemCount | admin alert, customer email |
| `returns.approved` | 4 | returns | returnId, orderId, instructions | customer email, label job |
| `returns.received` | 4 | returns | returnId, restockLines, damagedLines | inventory ledger, refund eligibility |
| `returns.refunded` | 4 | returns | returnId, orderId, refundId, amountMinor | credit note, email |
| `back_in_stock.subscribed` | 4 | catalog | variantId, email, customerId | notification job |
| `back_in_stock.notified` | 4 | catalog | variantId, subscriberCount | analytics |
| `gift_card.issued` | 4 | giftcards | giftCardId, amountMinor, expiresAt | email |
| `store_credit.adjusted` | 4 | giftcards | customerId, deltaMinor, reason, referenceId | customer email, audit |
| `purchase_order.created` | 4 | purchasing | purchaseOrderId, supplierId, totalMinor | audit |
| `purchase_order.received` | 4 | purchasing | purchaseOrderId, locationId, lines | inventory.adjusted, audit |
| `webhook.delivery.failed` | 4 | integrations | endpointId, deliveryId, eventName, attempts, lastError | admin alert, retry UI |
| `feed.generated` | 4 | feeds | feedType, fileKey, productCount, generatedAt | admin notification, CDN publish |
| `ai.generation.requested` | 5 | ai | generationId, feature, inputHash, actorId | worker |
| `ai.generation.completed` | 5 | ai | generationId, feature, outputKey, costMinor, latencyMs | admin review queue |
| `ai.generation.failed` | 5 | ai | generationId, feature, errorCode, retryable | admin alert, fallback |
| `ai.listing.approved` | 5 | ai | generationId, productId, actorId | audit, product update |
| `job.failed` | 1 | platform | queue, jobId, jobName, attempts, errorClass | alerting, admin failed-jobs |
| `backup.completed` | 6 | platform | backupId, sizeBytes, durationMs, destination | ops alert, audit |
| `backup.restore_tested` | 6 | platform | backupId, targetDatabase, verifiedAt, rowChecks | ops report |
<!-- EVENT_TABLE_END -->

## Consumers and side effects

| Consumer | Subscribes to | Side effect |
|----------|---------------|-------------|
| `notifications` | order.*, payment.failed, invoice.issued, customer.created, returns.* | Renders template, sends email/SMS/WhatsApp, records delivery |
| `invoicing` | order.paid, order.refunded, invoice.cancelled | Creates invoice/credit note, renders PDF, stores file |
| `inventory` | order.placed, order.cancelled, returns.received, purchase_order.received | Commits/releases reservations, writes ledger |
| `search` | catalog.*, inventory.out_of_stock | Updates FTS/embeddings, purges cached listings |
| `themes` | theme.published, theme.kill_switch.* | Revalidates storefront theme tag, rebuilds CSS variables |
| `analytics` | order.*, checkout.*, cart.*, payment.*, discount.redeemed | Writes funnel/revenue facts, updates daily rollups |
| `integrations` | order.*, invoice.issued, theme.published | Delivers outgoing webhooks and feeds with retries |
| `abandoned-carts` | cart.updated, checkout.started, order.placed | Schedules and cancels recovery messages |
| `ai` | catalog.product.updated | Queues embedding refresh when enabled |

## Testing requirements

- Unit: envelope validation, outbox claim/release, retry backoff, subscriber
  registration duplicates.
- Integration: a transaction rollback writes no outbox row; a duplicate dispatch
  does not produce duplicate side effects; a handler failure lands in the DLQ.
- Payment webhooks: duplicate event, out-of-order event, invalid signature,
  amount mismatch, unknown order — each has a fixture and a test.
- Theme: publish produces exactly one revalidation, schedule start/end produces a
  published and a reverted event, kill switch produces immediate invalidation.
