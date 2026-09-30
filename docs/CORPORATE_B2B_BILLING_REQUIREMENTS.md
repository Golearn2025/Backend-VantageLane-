# Corporate B2B — billing, payments & procurement requirements

**Status:** binding product/finance requirements for Vantage OS ↔ Vantage Lane chauffeur.  
**Audience:** OS, VL backend, finance, ops.  
**Related:** [`INTEGRATIONS_V1_OS_CHAUFFEUR_SPEC.md`](./INTEGRATIONS_V1_OS_CHAUFFEUR_SPEC.md), [`INTEGRATIONS_V1_IMPLEMENTATION_PLAN.md`](./INTEGRATIONS_V1_IMPLEMENTATION_PLAN.md)

OS mirror for agents: `vantage-foundation/docs/CORPORATE_B2B_BILLING_REQUIREMENTS.md`

---

## 1. Principle: “by the book” corporate

Corporate clients expect **procurement controls**, **clear payment terms**, **audit trails**, and **invoice reconciliation** — not only a card checkout.

**Scope:** This document applies when an OS **client organisation** has a **billing profile** (contract / account).  
**Individual OS users** and **concierges paying by card** without org terms use **`PAY_NOW`** — no PO/credit limit required. See integration spec §2.5 (OS user personas).

We implement this in **layers**:

| Layer | System | Role |
|-------|--------|------|
| Commercial relationship | **Vantage OS** | Org, billing profile, credit, PO/cost centre, approvals, client quotes, payment_status |
| Chauffeur execution (VL London) | **Vantage Lane backend + VL DB** | Bookings, dispatch, operational status |
| Payment processor | **Stripe** | Customers, payment methods, PaymentIntents, Invoices — no raw card data in OS/VL app DB |

**Operational status ≠ payment status** (mandatory everywhere).

---

## 2. Merchant of record (decision)

### Chauffeur executed by Vantage Lane — **Model A (default)**

- **Vantage Lane** is merchant of record for chauffeur services invoiced to the client.
- **OS** is the corporate portal: journeys, service orders, policies, credit checks, metadata (PO, cost centre).
- **Stripe Customer** represents the **client organisation** (one per OS org on billing profile).
- Invoices / card charges for chauffeur run through **existing VL Stripe infrastructure**, with metadata linking OS references.

### Other OS services (flowers, security, network Birmingham chauffeur)

- Operational and billing source of truth remains **OS** (or that provider’s integration).
- A **single consolidated client invoice across all services** from OS only is a **later phase** (Model B-style umbrella invoicing). Until then: chauffeur VL lines may appear on VL-issued invoices; other lines on OS or separate invoices — finance must reconcile via references.

---

## 3. Billing profile (per client organisation in OS)

Each **client organisation** must have a **Billing profile** (dedicated table / entity — to be implemented in Foundation).

### 3.1 Required fields (target)

| Field | Purpose |
|-------|---------|
| `billing_mode` | `PAY_NOW` \| `INVOICE_TERMS` |
| `payment_terms` | `DUE_ON_RECEIPT`, `NET_7`, `NET_14`, `NET_30`, `NET_45`, `NET_60`, … |
| `billing_cycle` | For consolidated invoicing: `PER_BOOKING`, `WEEKLY`, `MONTHLY` |
| `billing_email` | Accounts payable inbox |
| `billing_legal_name` | Invoice header |
| `billing_address` | Structured address (Stripe-compatible) |
| `vat_number` | UK/EU B2B where applicable |
| `company_registration_number` | UK Companies House ref where applicable |
| `stripe_customer_id` | Stripe `cus_*` — **one per org** |
| `default_payment_method_id` | Optional, for PAY_NOW / auto-charge |
| `credit_limit_minor` | Nullable = unlimited or manual-only |
| `credit_currency` | `GBP` (phase 1) |
| `account_status` | `ACTIVE`, `ON_HOLD`, `BLOCKED` |
| `requires_po_number` | Boolean — block confirm if missing |
| `approval_threshold_minor` | Optional — orders above need approver |

### 3.2 Derived / computed (OS)

| Metric | Purpose |
|--------|---------|
| `credit_exposure_minor` | Open confirmed bookings not invoiced + invoiced unpaid + overdue |
| `available_credit_minor` | `credit_limit - exposure` when limit set |

---

## 4. Payment & booking status (canonical enums)

### 4.1 OS — `service_order` / journey level (commercial)

**Booking / fulfilment status (examples):**  
`DRAFT`, `QUOTED`, `PENDING_APPROVAL`, `CONFIRMED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`

**Payment status (financial — separate column(s)):**  
`NOT_REQUIRED_YET`, `PENDING`, `PAID`, `INVOICE_PENDING`, `INVOICED`, `PARTIALLY_PAID`, `OVERDUE`, `REFUNDED`, `CREDITED`

Rules:

- `INVOICE_TERMS` + Flow A: after credit OK and VL book → OS fulfilment **CONFIRMED**, payment **`INVOICE_PENDING`**.
- `PAY_NOW`: fulfilment **CONFIRMED** only when Stripe succeeds (or same rule as B2C VL).
- Never set payment `PAID` because booking is `CONFIRMED` on terms.

### 4.2 VL — `bookings.status` (operational)

Maps from existing VL lifecycle (`PENDING_PAYMENT`, `CONFIRMED`, `IN_PROGRESS`, …).  
OS caches mapped value in `external_service_links.external_status`.

---

## 5. Flow A — credit before VL booking (approved)

For `billing_mode = INVOICE_TERMS`:

1. User/staff confirms in OS.
2. OS validates: `account_status`, PO if required, approvals, **`credit_exposure + order ≤ credit_limit`** (if limit set).
3. If fail → stay `PENDING_APPROVAL` / `QUOTED`; **no** VL `POST /bookings`.
4. If pass → VL `POST /bookings` with `billingMode: INVOICE_TERMS` → VL operational **CONFIRMED**; OS `payment_status = INVOICE_PENDING`.

VL **does not** compute credit exposure in v1.

For `PAY_NOW`:

1. OS credit check optional (or always allow).
2. VL booking → `PENDING_PAYMENT` until payment session completes.

---

## 6. Procurement metadata (standard corporate asks)

Stored on **OS** `service_orders` / journey `details`; copied to VL on booking create for invoice/audit.

| Field | Required when | Propagate to VL |
|-------|---------------|-----------------|
| `po_number` | Org `requires_po_number` | Stripe + booking metadata |
| `cost_centre_code` | Client policy | metadata |
| `project_code` | Optional | metadata |
| `department` | Optional | metadata |
| `internal_reference` | Optional client ref | metadata |
| `traveller_name` / passenger | Always for chauffeur | integration passenger block |
| `booked_by_user_id` | Always | OS audit only |
| `approved_by_user_id` | If over threshold | OS audit + optional metadata |

VL integrations request body (extension):

```json
{
  "procurement": {
    "poNumber": "PO-2026-4412",
    "costCentreCode": "CC-LON-EXEC",
    "projectCode": "EVT-GALA-MAR",
    "clientInternalReference": "Acme board visit"
  }
}
```

---

## 7. Invoicing patterns

### 7.1 Per booking

- Each eligible booking becomes one invoice line (or one invoice) when billed.
- Required for clients who match **each trip to a PO line**.

### 7.2 Consolidated (weekly / monthly)

- During cycle: bookings accumulate with `payment_status = INVOICE_PENDING`.
- At cycle end: OS (or VL batch job) selects uninvoiced eligible lines → **one Stripe Invoice** with **many line items**.
- Each line item **must** reference: `os_service_order_id`, `vl_booking_id`, `vl_reference`, `po_number`, amount.
- After issue: lines → `INVOICED`; when Stripe `invoice.paid` → `PAID`.
- Past due → `OVERDUE` on OS; optional `account_status = ON_HOLD`.

### 7.3 Traceability (non-negotiable)

```
invoice (Stripe in_xxx)
  ├── line → booking A (VL uuid + reference)
  ├── line → booking B
  └── line → booking C
```

Required for refunds, partial credits, cancellations, accounting audit.

---

## 8. Stripe (standard B2B usage)

| Concern | Practice |
|---------|----------|
| Customer | One Stripe Customer per **client organisation** |
| Payment methods | Stored on Stripe Customer only |
| PAY_NOW | PaymentIntent or invoice `charge_automatically` (reuse VL paths) |
| INVOICE_TERMS | Invoice `send_invoice` or internal AR + later Stripe invoice; booking confirmed before payment |
| Metadata | `os_organisation_id`, `os_service_order_id`, `external_reference`, `po_number`, `vl_booking_id` |
| Webhooks | Source of truth for `PAID` / failed / void — OS syncs mirror |
| Credit notes | VL/Stripe on cancellation/adjustment; OS updates payment_status |

No PAN/CVC in OS or VL databases.

---

## 9. Tax & legal (UK phase 1)

- Store **VAT number** and legal name on billing profile.
- Invoice PDF / Stripe invoice must show supplier (VL) legal entity and client billing address.
- B2B reverse charge / EU rules — configure in Stripe Tax or manual review when expanding markets.
- GBP only in phase 1; amounts always **minor units + currency code** in DB.

---

## 10. Audit & compliance

OS must record (immutable or append-only audit log):

- Billing profile changes (who, when, old/new).
- Price overrides on client quote.
- Approval granted/denied.
- Credit limit changes.
- Booking confirm/cancel with user id.

VL retains operational audit (status changes, dispatch). Cross-link via ids in metadata.

---

## 11. Approvals (standard corporate)

| Rule | Behaviour |
|------|-----------|
| `approval_threshold_minor` set | Orders above require approver role before VL book |
| Multi-step | Phase 2 — single approver sufficient for v1 |
| Emergency override | Staff permission + audit only |

---

## 12. API implications (VL integrations)

On `POST /integrations/v1/bookings`:

| Field | Notes |
|-------|--------|
| `billingMode` | From OS billing profile |
| `osOrganisationId` | Required |
| `externalReference` | Idempotency + reconciliation |
| `procurement` | PO, cost centre, … |
| `stripeCustomerId` | Optional if VL resolves from org mapping table later |
| `passenger` | Traveller display / ops |

Response should expose enough for OS finance mirror without VL DB access.

---

## 13. Implementation phases

### Phase 1 — Minimum credible corporate

- [ ] OS: `billing_profiles` table + UI admin
- [ ] OS: credit check + Flow A before VL book
- [ ] OS: PO / cost centre on service order
- [ ] VL: integrations bookings + metadata persistence
- [ ] Stripe Customer per org (create on first book)
- [ ] PAY_NOW + INVOICE_TERMS on single `POST /bookings`

### Phase 2 — Finance grade

- [ ] Consolidated billing cycles (WEEKLY/MONTHLY)
- [ ] Invoice line ↔ booking linkage table (OS + Stripe metadata)
- [ ] OVERDUE → ON_HOLD automation
- [ ] Approval workflow above threshold
- [ ] Export / Xero-QBO (per OS integrations roadmap)

### Phase 3 — Enterprise

- [ ] Multi-entity billing (subsidiaries)
- [ ] Policy engine (vehicle class, route)
- [ ] Umbrella invoice across service types (Model B)

---

## 14. B2C website (unchanged scope)

Retail site flow remains individual customer, auth user, existing `/api/pricing/*` and Stripe checkout. Corporate rules above apply to **OS + `/integrations/v1/*` only**, unless the same org later uses both (separate Stripe customer strategy — avoid merging B2C person with B2B org without explicit linking).

---

## 15. References

- Stripe Invoicing: https://stripe.com/docs/invoicing  
- Stripe Customers & payment methods: https://stripe.com/docs/billing/customer  
- OS architecture: `vantage-foundation/docs/SYSTEM_ARCHITECTURE.md`  
- Chauffeur integration: [`INTEGRATIONS_V1_OS_CHAUFFEUR_SPEC.md`](./INTEGRATIONS_V1_OS_CHAUFFEUR_SPEC.md)
