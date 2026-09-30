-- Vantage OS integrations — idempotency + metadata for POST /integrations/v1/bookings
-- Apply to VL Supabase (production) before enabling bookings integration.

BEGIN;

CREATE TABLE IF NOT EXISTS public.integration_booking_details (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_system       TEXT NOT NULL DEFAULT 'vantage_os',
  external_reference  TEXT NOT NULL,
  idempotency_key     TEXT NULL,
  booking_id          UUID NOT NULL REFERENCES public.bookings(id) ON DELETE RESTRICT,
  quote_id            UUID NULL,
  organization_id     UUID NULL,
  os_organisation_id  TEXT NULL,
  os_service_order_id TEXT NULL,
  passenger           JSONB NOT NULL DEFAULT '{}'::jsonb,
  procurement         JSONB NOT NULL DEFAULT '{}'::jsonb,
  billing_mode        TEXT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT integration_booking_details_source_ref_unique
    UNIQUE (source_system, external_reference)
);

CREATE UNIQUE INDEX IF NOT EXISTS integration_booking_details_idempotency_key_idx
  ON public.integration_booking_details (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS integration_booking_details_booking_id_idx
  ON public.integration_booking_details (booking_id);

COMMENT ON TABLE public.integration_booking_details IS
  'OS integrations idempotency and audit metadata; operational booking remains on bookings.';

COMMIT;
