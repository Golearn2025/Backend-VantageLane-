import { supabase } from '../../../config/supabase';
import type { IntegrationBillingMode } from './types';

const SOURCE_SYSTEM = 'vantage_os';

export type StoredIntegrationBooking = {
  booking_id: string;
  quote_id: string | null;
  external_reference: string;
  billing_mode: string | null;
};

export async function findIntegrationBookingByReference(
  externalReference: string
): Promise<StoredIntegrationBooking | null> {
  const { data, error } = await supabase
    .from('integration_booking_details')
    .select('booking_id, quote_id, external_reference, billing_mode')
    .eq('source_system', SOURCE_SYSTEM)
    .eq('external_reference', externalReference)
    .maybeSingle();

  if (error) {
    if (error.code === '42P01') {
      throw new Error(
        'integration_booking_details table missing — apply migration 20260929_integration_booking_details.sql'
      );
    }
    throw new Error(error.message);
  }

  return data as StoredIntegrationBooking | null;
}

export async function saveIntegrationBookingDetails(args: {
  externalReference: string;
  idempotencyKey?: string;
  bookingId: string;
  quoteId: string;
  organizationId: string;
  osOrganisationId?: string;
  osServiceOrderId?: string;
  passenger: Record<string, unknown>;
  procurement: Record<string, unknown>;
  billingMode: IntegrationBillingMode;
}): Promise<void> {
  const { error } = await supabase.from('integration_booking_details').insert({
    source_system: SOURCE_SYSTEM,
    external_reference: args.externalReference,
    idempotency_key: args.idempotencyKey ?? null,
    booking_id: args.bookingId,
    quote_id: args.quoteId,
    organization_id: args.organizationId,
    os_organisation_id: args.osOrganisationId ?? null,
    os_service_order_id: args.osServiceOrderId ?? null,
    passenger: args.passenger,
    procurement: args.procurement,
    billing_mode: args.billingMode,
  });

  if (error) {
    if (error.code === '23505') {
      return;
    }
    throw new Error(`Failed to store integration booking details: ${error.message}`);
  }
}
