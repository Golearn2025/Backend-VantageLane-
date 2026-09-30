# Integrations v1 — VL backend implementation plan (safe, step-by-step)

**Goal:** Add OS chauffeur API **without changing B2C website behaviour.**  
**Architecture spec:** [`INTEGRATIONS_V1_OS_CHAUFFEUR_SPEC.md`](./INTEGRATIONS_V1_OS_CHAUFFEUR_SPEC.md)  
**Quotes (already live):** [`INTEGRATIONS_V1.md`](./INTEGRATIONS_V1.md)

**Status (2026-09-30):**

| Step | Item | Code | Deploy / DB |
| --- | --- | --- | --- |
| — | `POST /integrations/v1/quotes` | **On `main`** | Render (verify env) |
| 1 | `GET /integrations/v1/booking-config` | **Implemented locally** | Pending deploy |
| 2–3 | Idempotency + `POST/GET /integrations/v1/bookings` | **Implemented locally** | Apply `migrations/20260929_integration_booking_details.sql` + deploy |
| 4+ | PAY_NOW Stripe for integrations | Not started | — |

OS companion status: `../vantage-foundation/docs/PROJECT_STATUS.md`

---

## 0. Is this “industry standard” or are we inventing?

What we propose matches common **B2B buyer ↔ supplier** integration patterns (corporate travel, logistics, payment APIs):

| Pattern | Our approach | Typical in industry |
|---------|--------------|---------------------|
| Separate **partner/integration API** from public/consumer API | `/integrations/v1/*` vs `/api/pricing/*` | Yes (Stripe Connect, airline NDC, hotel channel managers) |
| **Quote then book** (two-step commit) | `POST /quotes` → `POST /bookings` with `quoteId` | Yes (GDS, many chauffeur white-label APIs) |
| **Idempotency** on create | `Idempotency-Key` / `externalReference` | Yes (Stripe, many REST APIs) |
| **Buyer holds credit/terms**; supplier executes | Credit limit + billing mode in **OS**; VL confirms ops when OS calls book | Yes (TMC / corporate portals vs ground handler) |
| **Config/capabilities endpoint** for partner UI | `GET /booking-config` | Yes (often OpenAPI + catalog feed; one JSON config is normal) |
| Reuse **same pricing/booking engine** behind adapter | Call existing services/RPC from integrations handlers only | Yes — adapter layer, not second engine |

### Simpler alternatives (and why we don’t use them as primary)

| Alternative | Simpler? | Why not primary |
|-------------|----------|-----------------|
| OS calls existing **`POST /api/pricing/convert-quote-to-booking`** with a shared secret | Fewer new routes | Mixes B2C contract (auth user `customerId`), no idempotency, harder to audit; **breaks isolation** |
| One mega **`POST /book`** (price + book + pay) | One call | Harder retries, worse idempotency, couples pricing to payment; industry still separates quote/book |
| OS reads **VL Supabase directly** | No VL API work | Violates security boundary; two products already split DB |
| Skip **booking-config**; keep copied manifest in OS | Less VL code | Drift vs website; exactly what OS spec avoids |
| **Programme/batch API** on day one | One click for events | More VL complexity; **Phase 1 = N lines** is simpler and standard for v1 |

**Conclusion:** The plan is **standard adapter + quote/book + idempotency**. We are not inventing a new integration model; we are **not over-building** batch/programme or extra confirm endpoints until needed.

**Simplification we adopt:** **`billingMode` on a single `POST /bookings`** handles PAY_NOW vs INVOICE_TERMS (no separate `/confirm-operational` unless implementation forces a split).

---

## 1. Non-negotiable safety rules

1. **No edits** to public route signatures under `/api/pricing/*` unless a shared bugfix is required — and then regression-test website flows.
2. **All OS traffic** under `/integrations/v1` + `integrationsBearerAuth` (already mounted in `server.ts`).
3. **New code** lives under `src/api/integrations/v1/` and `src/services/integrations/` — thin handlers, fat **existing** services.
4. **Database:** additive migrations only for v1 (new table/columns/indexes). **No** change to `convert_quote_to_booking_atomic` until Step 4 and only with optional parameters + website regression test.
5. **Stripe webhooks** (`/api/stripe/webhook`): do not change event handling for B2C; integrations PAY_NOW should reuse `PaymentService` paths where possible.
6. **Feature flags (optional but recommended):** env `INTEGRATIONS_V1_BOOKINGS_ENABLED=false` until Step 3 tested — 503 on new routes if disabled.

---

## 2. Product decisions locked for implementation

| Topic | Decision |
|-------|----------|
| Invoice terms confirm | **Flow A:** OS runs credit/limit check → if OK, VL booking **CONFIRMED** immediately; OS `payment_status = INVOICE_PENDING` |
| Credit limit | **OS only** (billing profile). VL does not calculate exposure in v1. |
| Stripe customer | One **`stripe_customer_id` per OS organisation** (passed or resolved on integrations booking). |
| Multi-date events | OS: N service orders; N quote/book calls. No VL batch in v1. |

---

## 3. What we create vs what we must not break

### Create (new)

```
src/api/integrations/v1/booking-config.ts
src/api/integrations/v1/bookings.ts
src/services/integrations/integrationsBookingConfigService.ts
src/services/integrations/integrationsBookingService.ts
src/services/integrations/osIntegrationCustomerResolver.ts   # synthetic booker, like kiosk
src/services/integrations/integrationIdempotencyStore.ts       # DB or table wrapper
docs/INTEGRATIONS_V1_IMPLEMENTATION_PLAN.md                  # this file
```

Extend:

```
src/routes/integrations/v1.ts          # register GET booking-config, POST/GET bookings
docs/INTEGRATIONS_V1.md                # link + endpoint list
```

VL Supabase (additive):

```
integration_booking_details (or equivalent)
  - source_system, external_reference UNIQUE
  - booking_id, os_organisation_id, passenger jsonb, idempotency_key
```

### Call but do not rewrite (shared engine)

- `QuoteToBookingService.convertQuoteToBooking`
- `PricingEngine`, `QuotePersistenceService`, validators/parsers (booking-config reads enums + catalog)
- `CatalogController` / `ConfigController` logic (extract to shared helper if needed, **same output**)
- `PaymentService` (Step 5, PAY_NOW only)

### Do not touch in v1 (website path)

- `src/routes/pricing.ts` — route list unchanged
- `src/api/pricing/convert-quote-to-booking.ts` — behaviour unchanged
- `src/middleware/devAuthMiddleware.ts` — unchanged
- `vantage-lane-2.0` — no requirement to change for Steps 1–3

---

## 4. Regression checklist (run before every deploy)

**B2C smoke (staging/prod):**

1. `POST /api/pricing/preview-all-categories` — 200 + prices  
2. `POST /api/pricing/calculate-and-quote` — 201 + `quoteId`  
3. `POST /api/pricing/convert-quote-to-booking` — test user — booking id  
4. Payment intent + webhook path — unchanged (manual or existing test)

**Integrations smoke:**

1. `POST /integrations/v1/quotes` preview + quoted — unchanged  
2. New endpoints per step below  

**Failure criterion:** any B2C step fails → **rollback deploy**, fix in integrations-only code or revert migration.

---

## 5. Implementation steps (gates)

Each step: implement → test locally → integrations smoke → B2C regression → merge → Render deploy.

### Step 1 — `GET /integrations/v1/booking-config` (read-only) — **implemented**

**Risk:** Very low (no writes, no RPC, no Stripe).

**Behaviour:**

- Aggregate: booking types, vehicle categories, fleet rules summary, active `service_items` (extras), validation hints (min hours, etc.).
- Implement by **reading same sources** as site (enums, DB catalog, org settings if needed).

**Gate:** B2C regression green; OS can replace static manifest.

**Do not:** Change pricing calculation or quote persistence.

#### Step 1 — What we touch vs risk (modular layout)

**Touched (add-only):**

| File | ~lines target | Role |
|------|----------------|------|
| `src/routes/integrations/v1.ts` | +2 | One line: `router.get('/booking-config', handler)` |
| `src/api/integrations/v1/booking-config.ts` | ~40–80 | HTTP only: auth already on router, call service, map errors to JSON |
| `src/services/integrations/booking-config/` | folder | Split by concern — see below |
| `docs/INTEGRATIONS_V1.md` | +20 | curl example |

**Not touched:** `server.ts` (mount exists), `/api/pricing/*`, Stripe, RPC, SQL, `quotes.ts`, shared validators used read-only.

**Suggested folder (keep files small, same pattern as quotes ~100-line handler + service):**

```
src/services/integrations/booking-config/
  index.ts                 # buildBookingConfig(pricingOrgId) → DTO
  bookingTypesSection.ts   # enums + requiredFields (read validators, don’t duplicate rules)
  vehiclesSection.ts       # categories + availabilityByBookingType
  extrasSection.ts         # wraps catalog read (service_items)
  policiesSection.ts       # min hours, fleet tiers — read PricingDataService
  types.ts                 # response TypeScript types
```

Each section file **&lt; ~120 lines**. Handler stays dumb; **no business logic in route file**.

**Risk:** Low. Worst case: wrong JSON shape → OS UI wrong, **site unaffected**. No writes.

**Rollback:**

1. Git revert the PR (only integrations files + doc).  
2. Render rollback deploy.  
3. OS keeps using static manifest until config endpoint returns.

**Branch:** `feat/integrations-v1-booking-config` off `main`; single PR; no mixed Step 2/3.

**Optional kill switch:** env `INTEGRATIONS_V1_BOOKING_CONFIG_ENABLED=false` → 503 on GET only (quotes still work).

---

### Step 2 — Idempotency storage (VL DB migration)

**Risk:** Low if table is new and unused by website.

**Behaviour:**

- Table keyed by `(source_system='vantage_os', external_reference)`.
- Stores `booking_id` once created.

**Gate:** Migration applied; website unaffected (no FK to bookings required on hot path until Step 3).

---

### Step 3 — `POST /integrations/v1/bookings` + `GET /integrations/v1/bookings/:id`

**Risk:** Medium (RPC + customer resolution).

**Behaviour:**

- Validate Bearer + body (`quoteId`, `externalReference`, passenger, `billingMode`).
- **Idempotency:** if external_reference exists → return stored booking (200/201 consistent).
- Resolve integration customer (kiosk-style); call **`QuoteToBookingService`** only.
- Post-RPC: write idempotency row + integration details (passenger, OS ids).
- **`INVOICE_TERMS`:** set booking **CONFIRMED** via controlled update **integrations-only** (allow-list statuses); do not expose this on public convert.
- **`PAY_NOW`:** leave **PENDING_PAYMENT** (same as today) until Step 5 payment session.
- **GET:** read booking + legs summary for OS.

**Gate:**

- E2E: quote → book → row in `bookings` → dispatch-eligible when CONFIRMED (INVOICE_TERMS test).
- B2C convert still works on same quote type (independent quote).
- Retry same `externalReference` → single booking.

**Do not:** Change RPC signature until necessary; prefer post-RPC SQL update for `source` / CONFIRMED for INVOICE_TERMS.

---

### Step 4 — RPC/metadata hardening (optional)

**Risk:** Medium–high.

Only if post-RPC patches are insufficient:

- Add **optional** RPC params: `p_source`, `p_external_reference`, `p_initial_status`.
- Defaults preserve website behaviour.

**Gate:** Full B2C + integrations regression.

---

### Step 5 — Payment for integrations `PAY_NOW`

**Risk:** Medium (Stripe).

- `POST /integrations/v1/bookings/:id/payment-session` or include in create response.
- Reuse `PaymentService`; Stripe customer from OS org mapping.
- Webhooks unchanged; booking confirms on payment success as today.

**Gate:** Test PI without touching website checkout.

---

### Step 6 — Cancel + webhooks (later)

- Cancel endpoint; optional VL → OS status webhook.

---

## 6. OS responsibilities (parallel, not in this repo)

Documented in:

- `vantage-foundation/docs/VL_CHAUFFEUR_INTEGRATION_SPEC.md`
- [`CORPORATE_B2B_BILLING_REQUIREMENTS.md`](./CORPORATE_B2B_BILLING_REQUIREMENTS.md) (billing profile, PO, credit, invoicing phases)

- Billing profile + **credit limit / exposure** before calling Step 3 (Flow A).
- Procurement metadata (`poNumber`, cost centre) on `POST /bookings`.
- Mirror in `external_service_links`.
- No VL DB access.

---

## 7. Rollback

- **Code:** revert merge on `Backend-VantageLane-`; `/integrations/v1/quotes` still works on previous commit.
- **Render:** rollback deploy to last green.
- **DB:** additive tables can stay empty; do not drop in panic without ops review.

---

## 8. Next action

Start **Step 1 only** (`booking-config`) in `Backend-VantageLane-` on a feature branch. No Step 3 until Step 1–2 merged and B2C checklist documented in PR.
