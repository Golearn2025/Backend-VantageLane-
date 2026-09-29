# Vantage OS — Integrations API v1

Server-to-server pricing for Vantage OS. Does **not** replace `/api/pricing/*` used by the Vantage Lane website.

## Auth

```http
Authorization: Bearer <VANTAGE_OS_API_SECRET>
```

- Secret env: `VANTAGE_OS_API_SECRET` (required for `/integrations/v1/*`)
- If unset → **503** on integrations routes only; `/api/pricing/*` unchanged
- Owner org: `DEFAULT_ORGANIZATION_ID` (quote/booking tenant)
- `pricingOrgId` in body optional → defaults to owner (retail VL)

## POST `/integrations/v1/quotes`

Same trip payload as website `QuoteRequest` / `PricingRequestData` (`bookingType`, `pickup`, `dropoff`, `dateTime`, etc.).

### Mode: `preview` (200)

**When:** no `vehicleType`, and not a complete fleet (`fleetConfig` with quantities).

**Behavior:** parallel price for `executive`, `luxury`, `suv`, `mpv` — **no DB write**.

```json
{
  "success": true,
  "mode": "preview",
  "data": {
    "prices": { "executive": 120.5, "luxury": 180, "suv": 165, "mpv": 140 },
    "currency": "GBP",
    "ownerOrganizationId": "...",
    "pricingOrgId": "..."
  }
}
```

### Mode: `quoted` (201)

**When:** `vehicleType` set, **or** `bookingType: fleet` with non-empty `fleetConfig`.

**Behavior:** validate → engine → insert `client_booking_quotes` (independent quote).

```json
{
  "success": true,
  "mode": "quoted",
  "data": {
    "quoteId": "uuid",
    "pricing": { "finalPrice": 180, "currency": "GBP", "breakdown": {}, "legs": [] },
    "quote": { "id": "uuid", "type": "independent", "createdAt": "..." }
  }
}
```

## Examples (local)

```bash
export BASE=http://localhost:3000
export SECRET=your_vantage_os_api_secret

# Preview
curl -sS -X POST "$BASE/integrations/v1/quotes" \
  -H "Authorization: Bearer $SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "bookingType": "oneway",
    "dateTime": "2026-10-01T10:00:00.000Z",
    "pickup": { "address": "London Heathrow Airport" },
    "dropoff": { "address": "Mayfair, London" }
  }' | jq .

# Selected vehicle → quote
curl -sS -X POST "$BASE/integrations/v1/quotes" \
  -H "Authorization: Bearer $SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "bookingType": "oneway",
    "vehicleType": "luxury",
    "dateTime": "2026-10-01T10:00:00.000Z",
    "pickup": { "address": "London Heathrow Airport" },
    "dropoff": { "address": "Mayfair, London" }
  }' | jq .
```

## Render env (add)

```env
VANTAGE_OS_API_SECRET=<random 64 hex>
```

Generate: `openssl rand -hex 32`

## Next (not in v1)

- `POST /integrations/v1/bookings` (convert quote)
- Corporate `pricingOrgId` mapping from OS org
- Idempotency + `external_reference`
