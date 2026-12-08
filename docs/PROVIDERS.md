# Provider interfaces

Every third-party dependency sits behind a narrow interface with a deterministic
mock. Application code never imports a vendor SDK directly. The adapter is the
only file that knows the vendor's field names and signatures.

Rules:

- Interfaces use domain types (integer minor units, ISO timestamps, E.164 phones).
- Calls have a timeout (default 10s) and bounded retries (2) only when the
  operation is idempotent. Webhooks are acknowledged fast and processed in a job.
- Every request carries an `idempotencyKey` where the vendor supports it, and a
  local `provider_events` / delivery row regardless.
- Adapters translate vendor errors into `ProviderError` with a stable
  `code`, `retryable`, and `safeMessage` (never leak secrets or raw payloads to
  the customer).
- Mocks are selected by env (`PAYMENT_PROVIDER=mock`, etc.) and are used in unit
  tests and local dev. Contract tests run the same suite against mock and, when
  credentials are present, against the sandbox.
- No raw card data. Razorpay Standard Checkout renders the payment UI; our server
  only creates orders, verifies signatures, and consumes webhooks.

## Selected and candidate providers

| Capability | Interface | Now | Production target | Status |
|------------|-----------|-----|-------------------|--------|
| Payments | `PaymentProvider` | Mock + Razorpay sandbox | Razorpay Standard Checkout (UPI/cards/netbanking/wallet) | Adapter built in Phase 1; no official Medusa dependency |
| COD | none (order/payment method) | Internal | Same | Implemented as `payments.method = cod`, not a gateway |
| Shipping | `ShippingProvider` | Stub | Shiprocket **or** Delhivery, decided after account review | Stub in Phase 1; live adapter Phase 2 |
| Email | `EmailProvider` | Console | Resend (SES adapter optional) | Phase 1 |
| SMS | `MessagingProvider` | Console | MSG91 (DLT-registered templates) | Phase 1 interface; live when DLT is ready |
| WhatsApp | `MessagingProvider` | Console | Meta WhatsApp Cloud API | Phase 2 interface; live when approved |
| Object storage | `ObjectStorage` | MinIO | Cloudflare R2 | Phase 1 |
| Barcode lookup | `BarcodeLookupProvider` | Stub + manual entry | Candidate: UPCitemdb or similar | **Not selected.** India coverage and cost unverified; manual entry always available |
| AI | `AiProvider` | Mock | OpenAI or equivalent, model chosen per feature | Phase 5 |
| Search | `SearchProvider` | Postgres FTS + pg_trgm | Same until scale demands otherwise | Phase 1 |
| PDF/labels | `DocumentRenderer` | Internal | `@react-pdf/renderer`, `qrcode`, `bwip-js` | Phase 1 |
| Images | `ImageProcessor` | Internal | `sharp` in worker | Phase 1 |
| Error tracking | `ErrorReporter` | Console | Sentry-compatible DSN | Phase 1 hooks, Phase 6 integration |

Notes:

- `@sgftech/payment-razorpay` and `medusa-plugin-razorpay-v2` exist but are
  community packages with documented untested capture/refund paths. We are not
  using Medusa, so a direct Razorpay adapter is simpler and fully owned.
- Shipping rates are computed internally from zones/weights/prices; the carrier
  adapter is used for shipment creation, labels, tracking, and optional live
  rate quotes. The store must work with a stub provider from day one.

## Payments

```ts
export type CurrencyCode = string; // ISO 4217, 'INR' at launch

export interface PaymentCustomer {
  id?: string;
  name: string;
  email: string;
  phone: string; // E.164
}

export interface CreatePaymentIntentInput {
  orderId: string;
  orderNumber: string;
  amountMinor: bigint;
  currency: CurrencyCode;
  customer: PaymentCustomer;
  method: "upi" | "card" | "netbanking" | "wallet";
  idempotencyKey: string;
  notes?: Record<string, string>;
}

export interface PaymentIntent {
  providerOrderId: string;
  publicKey: string;
  amountMinor: bigint;
  currency: CurrencyCode;
  expiresAt?: Date;
}

export type PaymentState =
  | "created"
  | "authorized"
  | "captured"
  | "failed"
  | "cancelled";

export interface PaymentSnapshot {
  providerPaymentId: string;
  providerOrderId?: string;
  state: PaymentState;
  amountMinor: bigint;
  currency: CurrencyCode;
  method: string;
  failureCode?: string;
  failureReason?: string;
}

export interface RefundInput {
  providerPaymentId: string;
  amountMinor: bigint;
  currency: CurrencyCode;
  idempotencyKey: string;
  reason?: string;
  notes?: Record<string, string>;
}

export interface RefundSnapshot {
  providerRefundId: string;
  state: "pending" | "processed" | "failed";
  amountMinor: bigint;
  processedAt?: Date;
}

export interface WebhookRequest {
  rawBody: Buffer; // exact bytes, before JSON parsing
  headers: Record<string, string | undefined>;
}

export type NormalizedPaymentEventType =
  | "authorized"
  | "captured"
  | "failed"
  | "refunded"
  | "unknown";

export interface NormalizedPaymentEvent {
  providerEventId: string;
  type: NormalizedPaymentEventType;
  providerPaymentId?: string;
  providerOrderId?: string;
  amountMinor?: bigint;
  currency?: CurrencyCode;
  occurredAt: Date;
  raw: unknown; // stored encrypted-at-rest only if it contains PII
}

export interface PaymentProvider {
  readonly id: string;
  createIntent(input: CreatePaymentIntentInput): Promise<PaymentIntent>;
  fetchPayment(providerPaymentId: string): Promise<PaymentSnapshot>;
  capture?(
    providerPaymentId: string,
    amountMinor: bigint,
    idempotencyKey: string,
  ): Promise<PaymentSnapshot>;
  refund(input: RefundInput): Promise<RefundSnapshot>;
  /** Verifies the signature over rawBody and returns a normalized event. */
  verifyAndParseWebhook(request: WebhookRequest): Promise<NormalizedPaymentEvent>;
  /** Razorpay client callback: HMAC(order_id|payment_id, key_secret). */
  verifyCheckoutSignature?(input: {
    providerOrderId: string;
    providerPaymentId: string;
    signature: string;
  }): boolean;
}
```

COD does not implement this interface. `payments.method = "cod"` creates a local
payment row in `pending`; it becomes `captured` on delivery/collection with the
collecting staff member in the audit trail.

## Shipping

```ts
export interface ShippingAddress {
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  stateCode: string; // GST state code, e.g. 'KA'
  pincode: string;
  countryCode: "IN";
}

export interface ShippingQuoteInput {
  destination: ShippingAddress;
  items: Array<{
    variantId: string;
    quantity: number;
    weightGrams: number;
    priceMinor: bigint;
  }>;
  subtotalMinor: bigint;
  cod: boolean;
}

export interface ShippingQuote {
  providerRateId: string;
  carrier: string;
  serviceName: string;
  amountMinor: bigint;
  etaDaysMin: number;
  etaDaysMax: number;
  codAvailable: boolean;
  codFeeMinor?: bigint;
}

export interface CreateShipmentInput {
  orderId: string;
  orderNumber: string;
  destination: ShippingAddress;
  items: Array<{ sku: string; quantity: number; priceMinor: bigint }>;
  weightGrams: number;
  codAmountMinor?: bigint;
  idempotencyKey: string;
}

export interface ShipmentSnapshot {
  providerShipmentId: string;
  awb: string;
  carrier: string;
  labelUrl?: string;
  trackingUrl?: string;
}

export type TrackingState =
  | "created"
  | "picked_up"
  | "in_transit"
  | "out_for_delivery"
  | "delivered"
  | "rto_in_transit"
  | "rto_delivered"
  | "exception";

export interface TrackingUpdate {
  awb: string;
  state: TrackingState;
  occurredAt: Date;
  location?: string;
  description?: string;
}

export interface ShippingProvider {
  readonly id: string;
  quote(input: ShippingQuoteInput): Promise<ShippingQuote[]>;
  createShipment(input: CreateShipmentInput): Promise<ShipmentSnapshot>;
  cancelShipment(providerShipmentId: string): Promise<void>;
  track(awb: string): Promise<TrackingUpdate[]>;
  verifyAndParseWebhook(request: WebhookRequest): Promise<TrackingUpdate[]>;
}
```

## Email and messaging

```ts
export interface EmailAttachment {
  filename: string;
  content: Buffer;
  contentType: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  from?: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
  tags?: Record<string, string>;
}

export interface SendResult {
  providerMessageId?: string;
  state: "sent" | "queued" | "failed";
  errorCode?: string;
  errorMessage?: string;
}

export interface EmailProvider {
  readonly id: string;
  send(message: EmailMessage, options: { idempotencyKey: string }): Promise<SendResult>;
}

export type MessagingChannel = "sms" | "whatsapp";

export interface MessagingMessage {
  to: string; // E.164
  templateKey: string; // our key, mapped to DLT/WhatsApp-approved template id
  variables: Record<string, string>;
  mediaUrl?: string;
}

export interface MessagingProvider {
  readonly id: string;
  readonly channel: MessagingChannel;
  send(message: MessagingMessage, options: { idempotencyKey: string }): Promise<SendResult>;
}
```

Templates are stored in `notification_templates` and rendered locally. Providers
only receive an approved template id plus variables. SMS delivery in India
requires DLT registration; until it exists, the console provider is used and the
UI shows "SMS disabled".

## Object storage

```ts
export interface PutObjectOptions {
  contentType: string;
  cacheControl?: string;
  metadata?: Record<string, string>;
}

export interface SignedUpload {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: Date;
}

export interface ObjectStorage {
  readonly id: string;
  putObject(key: string, body: Buffer | Uint8Array, options: PutObjectOptions): Promise<{ key: string; etag: string }>;
  getSignedDownloadUrl(key: string, ttlSeconds: number): Promise<string>;
  createSignedUpload(key: string, options: PutObjectOptions & { maxBytes: number }): Promise<SignedUpload>;
  deleteObject(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}
```

Keys are content-addressed or immutable (`products/<productId>/<sha256>.<ext>`)
so CDN caching is safe. Uploads go browser -> storage via a short-lived signed
URL; the API validates ownership and the worker re-encodes images with `sharp`.

## Barcode lookup

```ts
export interface BarcodeProduct {
  barcode: string;
  title: string;
  brand?: string;
  description?: string;
  category?: string;
  attributes?: Record<string, string>;
  imageUrls?: string[];
  source: string;
  fetchedAt: Date;
}

export interface BarcodeLookupProvider {
  readonly id: string;
  /** Returns null when the code is valid but unknown. Throws ProviderError on outage. */
  lookup(barcode: string): Promise<BarcodeProduct | null>;
}
```

Lookups are cached in `barcode_lookups` by barcode + provider. A failed or unknown
lookup never blocks product creation; the form starts blank and asks only for
cost price, selling price, and quantity. The provider is not selected yet.

## AI

```ts
export interface ListingDraft {
  title: string;
  descriptionHtml: string;
  categorySuggestion?: string;
  attributes: Record<string, string>;
  seoTags: string[];
}

export interface AiProvider {
  readonly id: string;
  capabilities(): { vision: boolean; text: boolean; embeddings: boolean; backgroundRemoval: boolean };
  generateListing(input: {
    imageUrls: string[];
    hints?: { category?: string; brand?: string; language?: "en" };
    promptVersion: string;
  }): Promise<ListingDraft>;
  generateText(input: {
    system: string;
    user: string;
    maxOutputTokens: number;
    promptVersion: string;
  }): Promise<{ text: string; inputTokens: number; outputTokens: number }>;
  embed(input: { texts: string[]; model: string }): Promise<number[][]>;
  removeBackground?(input: { imageUrl: string }): Promise<{ url: string }>;
}
```

All AI calls are server-side, cached by input hash, capped per feature per day,
and write to `ai_generations`. Nothing generated is published without an explicit
admin action (`ai:review`).

## Provider tests

Every adapter must pass the same contract suite:

1. Happy path maps all fields correctly.
2. Timeout and 5xx produce a retryable `ProviderError`.
3. 4xx validation errors are non-retryable and do not leak vendor payloads.
4. Idempotency: repeated call with the same key produces one effect.
5. Webhook: valid signature accepted; tampered body rejected; duplicate event id
   returns the same normalized event; amounts are parsed as minor units exactly.
6. Mock and live adapter satisfy the same TypeScript interface and fixtures.
