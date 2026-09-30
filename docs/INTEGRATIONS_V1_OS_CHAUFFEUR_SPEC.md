# Vantage OS ↔ Vantage Lane — Chauffeur integration spec

**Status:** binding architecture for integrations v1+.  
**Audience:** VL backend team, Vantage Foundation (OS) agents, ops.  
**Canonical repo:** `Backend-VantageLane-` (this file). OS mirror: `vantage-foundation/docs/VL_CHAUFFEUR_INTEGRATION_SPEC.md`.

Website B2C flow (`/api/pricing/*`, Next.js, Stripe in browser) **must remain unchanged**. All OS traffic uses **`/integrations/v1/*`** only.

---

## 1. Purpose

Vantage OS is a multi-service corporate platform (chauffeur, security, flowers, aviation, …).  
When **Vantage Lane** executes chauffeur, the **VL database and operational stack** (dispatch, drivers, messages, triggers) remain the **only operational source of truth**.

OS stores a **commercial mirror**: journey, service order, quote to client, billing mode, payment status — linked by IDs, not duplicated legs/drivers.

| Executor | Operational DB | Pricing engine |
|----------|----------------|----------------|
| Vantage Lane (London fleet) | VL Supabase | VL backend integrations API |
| Network partner (e.g. Birmingham) | OS Supabase | OS `rates` / sourcing — **no VL writes** |

---

## 2. Decisions (product / ops)

### 2.1 Billing mode (from OS organisation settings)

Each **client organisation** in OS has a billing profile. OS sends `billingMode` on booking create (derived from org settings, not per-click user choice unless staff overrides):

| OS setting | `billingMode` sent to VL | Expected behaviour |
|------------|--------------------------|--------------------|
| Pay now (card) | `PAY_NOW` | VL booking → payment session (Stripe PI or invoice-first charge) → **`CONFIRMED`** when paid |
| Invoice on terms (NET 7/14/30, etc.) | `INVOICE_TERMS` | VL booking → **`CONFIRMED` operationally without immediate payment**; OS `payment_status` = `INVOICE_PENDING`; VL may record receivable / later Stripe invoice |

**Corporate billing (full checklist):** [`CORPORATE_B2B_BILLING_REQUIREMENTS.md`](./CORPORATE_B2B_BILLING_REQUIREMENTS.md)

**Flow A (approved):** For `INVOICE_TERMS`, OS **must pass credit/limit checks first** (billing profile: exposure, `ON_HOLD`, overdue). Only then call VL `POST /bookings`. VL confirms operationally immediately; payment stays pending in OS. VL does **not** compute credit limit in v1.

**Separate concepts (mandatory):**

- **Booking status (operational):** DRAFT → QUOTED → PENDING → CONFIRMED → IN_PROGRESS → COMPLETED → CANCELLED  
- **Payment status (financial, mainly OS + VL payment rows):** NOT_REQUIRED_YET, PENDING, PAID, INVOICE_PENDING, INVOICED, OVERDUE, REFUNDED  

Do **not** use “paid” as synonym for “confirmed” for corporate invoice accounts.

### 2.2 Stripe customer mapping

**Decision:** one **`stripe_customer_id` per OS organisation** (billing profile on OS; VL resolves/creates matching Stripe customer on booking/payment — cache on VL `customers.stripe_customer_id` where applicable).

OS never stores card numbers; only Stripe IDs and payment state.

### 2.3 Corporate events (multi-date, multi-vehicle)

**Decision (phased):**

- **Phase 1 (industry-aligned, lower risk):** OS models an event as **one `journey` + N `service_orders`**. Each VL line = one trip (date/time/route) → **one quote + one booking** API call. Multi-vehicle **same trip** uses existing VL **`bookingType: fleet`** + `fleetConfig`.
- **Phase 2 (optional):** VL **`POST /integrations/v1/programmes/*`** batch (one idempotency key → N quotes/bookings) if UX/ops need a single atomic programme reference.

Industry pattern: DMC/corporate tools usually use **line items per movement** with a parent “programme” ID in the buyer system — not one monolithic supplier booking. Phase 1 matches that.

### 2.4 Travellers without VL login

Users authenticate in **OS** (not on the public VL website). Passengers may have no VL `auth.users`. VL integrations use a **service booker customer** (pattern: kiosk synthetic auth + `customers` row) plus **passenger name/contact** in integration metadata — not a B2C VL account per traveller.

### 2.5 OS user personas (not only “big company HR”)

Vantage OS is **B2B2C**: many logged-in users are not “employee of Acme Corp with a contract”.

| Persona | Typical case | Organisation in OS | Billing / VL `billingMode` |
|---------|--------------|--------------------|----------------------------|
| **Corporate client** | Company books via account team | Client **organisation** with billing profile | `INVOICE_TERMS` or `PAY_NOW` per profile; PO, credit limit, Flow A |
| **Individual OS user** | Personal account, no company | No client org, or personal org — product choice | Usually **`PAY_NOW`** (card); no credit limit / PO |
| **Concierge / booker** | PA, hotel, family office books **for someone else** | May act for a client org or as individual | Inherits org profile if booking **on behalf of** that org; else PAY_NOW |
| **Platform staff** | VL ops creates journey for client | Owner org + selected client org | Per client org billing profile |

Rules:

- **Booker (OS login) ≠ passenger (traveller).** Always send passenger to VL; booker is OS audit + optional metadata.
- **Integrations API** is still **OS server → VL server** (Bearer). End users never call `/integrations/v1/*` from the browser.
- **Retail website** (`vantagelane.com`, VL login, `/api/pricing/*`) remains a **separate channel** for classic B2C. Same person could use both products; do not merge auth without an explicit product decision.
- **Full corporate billing doc** applies when a **client organisation billing profile** exists. Solo / concierge-without-contract uses the simpler PAY_NOW path unless linked to an org with terms.

Chauffeur execution for VL London is **identical** for all personas: quote/book via integrations → real row in VL DB.

---

## 3. API surface (VL backend — to implement)

Base: `{VL_PRICING_BASE_URL}/integrations/v1`  
Auth: `Authorization: Bearer {VANTAGE_OS_API_SECRET}`

| Method | Path | Status | Purpose |
|--------|------|--------|---------|
| POST | `/quotes` | **Live** | Preview / quoted (`quoteId`) |
| GET | `/booking-config` | Planned | Capabilities for OS UI (no duplicated business rules in OS) |
| POST | `/bookings` | Planned | Convert quote → VL booking + idempotency |
| GET | `/bookings/:id` | Planned | Operational status for OS |
| POST | `/bookings/:id/payment-session` | Planned | PAY_NOW: Stripe client secret / PI ref |
| POST | `/bookings/:id/confirm-operational` | **Not planned v1** | Prefer single `POST /bookings` + `billingMode` (simpler API) |
| POST | `/bookings/:id/cancel` | Later | |
| POST | `/programmes/quotes` | Later | Optional batch |
| POST | `/programmes/bookings` | Later | Optional batch |

Internal reuse (do not expose as breaking changes to website):

- `QuoteToBookingService.convertQuoteToBooking` + RPC `convert_quote_to_booking_atomic`
- `PricingEngine`, `QuotePersistenceService`, validators/parsers
- `PaymentService`, `InvoiceFlowService`, Stripe webhooks (existing)

---

## 4. Request / response contracts (sketch)

### 4.1 GET `/booking-config`

Returns everything OS needs to render chauffeur (VL-backed) without copying `vehicle.data.ts` / `service-config.ts`:

- `bookingTypes[]` with required fields per type  
- `vehicleCategories[]`, `vehicleModels[]`, `availabilityByBookingType`  
- `extras[]` from `service_items` (ids → `servicePackages` in quote)  
- `policies` (min hours, fleet tier discounts, multi-stop)  
- `maps`: note that **distance/duration** are computed client-side (Google) and sent on quote  

### 4.2 POST `/quotes` (existing)

Same payload as website `PricingRequestData` / OS `VlIntegrationQuoteRequest`:

- `bookingType`, `dateTime`, `pickup`, `dropoff`, optional `returnDateTime`, `hours`, `days`  
- `vehicleType` / `vehicleModel` OR `fleetConfig: { executive: 2, luxury: 1 }`  
- `servicePackages`, `distance`, `duration`, `passengers`, `luggage`, `flightNumber`  
- Optional later: `pricingOrgId`, `osOrganisationId` (audit)

Modes: `preview` (no DB) | `quoted` (`quoteId`).

### 4.3 POST `/bookings`

```json
{
  "quoteId": "uuid",
  "externalReference": "VL-10482-01",
  "billingMode": "PAY_NOW | INVOICE_TERMS",
  "osOrganisationId": "uuid",
  "osServiceOrderId": "uuid",
  "passenger": { "firstName": "…", "lastName": "…", "phone": "…", "email": "…" },
  "passengerCount": 2,
  "bagCount": 1,
  "notes": "…",
  "procurement": {
    "poNumber": "PO-2026-4412",
    "costCentreCode": "CC-LON-EXEC",
    "projectCode": "EVT-GALA-MAR",
    "clientInternalReference": "Acme board visit"
  }
}
```

See [`CORPORATE_B2B_BILLING_REQUIREMENTS.md`](./CORPORATE_B2B_BILLING_REQUIREMENTS.md) for billing profile, credit, and invoicing rules.

Headers: `Idempotency-Key` (recommended = `externalReference`).

Response:

```json
{
  "success": true,
  "data": {
    "bookingId": "uuid",
    "reference": "VL-…",
    "status": "PENDING_PAYMENT | CONFIRMED | …",
    "amount": 180,
    "currency": "GBP",
    "externalReference": "VL-10482-01",
    "payment": {
      "required": true,
      "type": "payment_intent | none",
      "clientSecret": "…"
    }
  }
}
```

**Idempotency:** same `externalReference` (+ provider) must return the same booking, not create duplicates.

### 4.4 GET `/bookings/:id`

Operational summary for OS sync: `status`, `reference`, schedule/legs summary, amounts, optional `externalReference`, VL payment row summary (not card data).

---

## 5. VL database changes (minimal)

- Idempotency: unique `(source_system, external_reference)` on bookings or table `integration_booking_details` (link + passenger + OS ids).  
- Optional: `bookings.source = 'vantage_os'`.  
- RPC/metadata: pass source + external ref where possible without breaking website convert.

OS DB changes stay in **Foundation** (`external_service_links` already exists).

---

## 6. OS mirror (no operational duplication)

On OS, for `provider_code = 'vantage_lane'`:

| OS | Role |
|----|------|
| `journeys` | Corporate trip / event container |
| `service_orders` | Commercial line; `reference` → VL `externalReference` |
| `external_service_links` | `external_quote_id`, `external_booking_id`, `external_status`, `pricing_snapshot` |
| Future `billing_profiles` | `billing_mode`, `stripe_customer_id`, terms |
| Future `payment_status` on order/journey | Financial state separate from VL `bookings.status` |

OS **does not** write to VL Supabase. VL **does not** own Birmingham partner operational rows.

---

## 7. Safe implementation (VL backend)

Step-by-step plan, regression gates, and industry alignment:  
[`INTEGRATIONS_V1_IMPLEMENTATION_PLAN.md`](./INTEGRATIONS_V1_IMPLEMENTATION_PLAN.md)

## 8. Implementation phases (VL backend)

| Phase | Deliverable | OS can |
|-------|-------------|--------|
| **0** | This spec + quotes (done) | Preview / quoted |
| **1** | `GET /booking-config` | Replace static manifest; render all chauffeur scenarios |
| **2** | `POST/GET /bookings` + idempotency + integration customer | E2E: quote → booking in VL DB → dispatch path |
| **3** | `billingMode` + PAY_NOW payment session + INVOICE_TERMS confirm | Corporate billing from org settings |
| **4** | Webhooks or poll contract | Status sync |
| **5** | Programme batch API | Single-shot multi-date events (optional) |

---

## 9. Files (VL — expected touch list)

- `src/routes/integrations/v1.ts` — mount new routes  
- `src/api/integrations/v1/booking-config.ts`  
- `src/api/integrations/v1/bookings.ts`  
- `src/services/integrations/*` — adapters only  
- `docs/INTEGRATIONS_V1.md` — index link to this spec  
- Supabase migration (VL project): idempotency / integration details  

**Do not** change website-facing `/api/pricing/convert-quote-to-booking` validation unless required; prefer calling shared services from integrations handlers.

---

## 10. References

- `docs/INTEGRATIONS_V1.md` — quotes v1  
- OS: `vantage-foundation/docs/VL_PRICING_INTEGRATIONS_V1.md`  
- Kiosk precedent: `vantage-lane-2.0/src/app/api/kiosk/book/route.ts`  
- OS link table: `vantage-foundation/database/migrations/0064_external_service_links.sql`
