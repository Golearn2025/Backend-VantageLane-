import { supabase } from '../../../config/supabase';
import { QuoteToBookingService } from '../../quoteToBookingService';
import { confirmOperationalBookingForInvoiceTerms } from './confirmOperationalBooking';
import {
  findIntegrationBookingByReference,
  saveIntegrationBookingDetails,
} from './integrationIdempotencyStore';
import { readIntegrationBooking } from './integrationBookingReadService';
import { resolveOsIntegrationBookerAuthUserId } from './osIntegrationCustomerResolver';
import type {
  CreateIntegrationBookingInput,
  IntegrationBookingResponseData,
} from './types';

async function buildResponseFromBookingId(
  bookingId: string,
  externalReference: string,
  quoteId: string,
  billingMode: CreateIntegrationBookingInput['billingMode']
): Promise<IntegrationBookingResponseData | null> {
  const read = await readIntegrationBooking(bookingId);
  if (!read) return null;

  return {
    bookingId: read.bookingId,
    reference: read.reference,
    status: read.status,
    amount: read.amount,
    currency: read.currency,
    externalReference: read.externalReference ?? externalReference,
    quoteId: read.quoteId ?? quoteId,
    billingMode,
    payment: {
      required: billingMode === 'PAY_NOW',
      type: billingMode === 'PAY_NOW' ? 'payment_intent' : 'none',
    },
  };
}

export async function createIntegrationBooking(
  ownerOrganizationId: string,
  input: CreateIntegrationBookingInput
): Promise<
  | { success: true; status: 200 | 201; data: IntegrationBookingResponseData }
  | { success: false; status: number; error: string; details?: unknown }
> {
  const externalReference = input.externalReference.trim();
  if (!externalReference) {
    return { success: false, status: 400, error: 'externalReference is required' };
  }

  const existing = await findIntegrationBookingByReference(externalReference);
  if (existing) {
    const data = await buildResponseFromBookingId(
      existing.booking_id,
      externalReference,
      existing.quote_id ?? input.quoteId,
      (existing.billing_mode as CreateIntegrationBookingInput['billingMode']) ||
        input.billingMode
    );
    if (!data) {
      return { success: false, status: 500, error: 'Idempotent booking row corrupt' };
    }
    return { success: true, status: 200, data };
  }

  const { data: quoteRow } = await supabase
    .from('client_booking_quotes')
    .select('organization_id')
    .eq('id', input.quoteId)
    .maybeSingle();

  const resolvedOrgId = quoteRow?.organization_id || ownerOrganizationId;

  const passenger = input.passenger ?? {};
  const firstName = passenger.firstName?.trim() || 'Guest';
  const lastName = passenger.lastName?.trim() || 'Passenger';

  let authUserId: string;
  try {
    authUserId = await resolveOsIntegrationBookerAuthUserId(
      ownerOrganizationId,
      input.osOrganisationId
    );
  } catch (e) {
    return {
      success: false,
      status: 503,
      error: e instanceof Error ? e.message : 'Integration booker setup failed',
    };
  }

  const convertResult = await QuoteToBookingService.convertQuoteToBooking(
    input.quoteId,
    resolvedOrgId,
    {
      customerId: authUserId,
      firstName,
      lastName,
      email: passenger.email,
      phone: passenger.phone,
    },
    {
      passengerCount: input.passengerCount ?? 1,
      bagCount: input.bagCount ?? 0,
      notes: input.notes,
    }
  );

  if (!convertResult.success || !convertResult.bookingId) {
    return {
      success: false,
      status: 400,
      error: convertResult.error ?? 'Convert quote to booking failed',
    };
  }

  const bookingId = convertResult.bookingId;

  if (input.billingMode === 'INVOICE_TERMS') {
    const confirmed = await confirmOperationalBookingForInvoiceTerms(bookingId);
    if (!confirmed.ok) {
      const message = 'error' in confirmed ? confirmed.error : 'Confirm failed';
      console.error('[Integrations] INVOICE_TERMS confirm failed:', message);
      return { success: false, status: 500, error: message };
    }
  }

  await supabase
    .from('bookings')
    .update({ source: 'vantage_os', updated_at: new Date().toISOString() })
    .eq('id', bookingId)
    .then(({ error }) => {
      if (error) {
        console.warn('[Integrations] bookings.source update skipped:', error.message);
      }
    });

  try {
    await saveIntegrationBookingDetails({
      externalReference,
      idempotencyKey: input.idempotencyKey,
      bookingId,
      quoteId: input.quoteId,
      organizationId: resolvedOrgId,
      osOrganisationId: input.osOrganisationId,
      osServiceOrderId: input.osServiceOrderId,
      passenger: passenger as Record<string, unknown>,
      procurement: (input.procurement ?? {}) as Record<string, unknown>,
      billingMode: input.billingMode,
    });
  } catch (e) {
    console.error('[Integrations] metadata save failed after booking created:', e);
  }

  const data = await buildResponseFromBookingId(
    bookingId,
    externalReference,
    input.quoteId,
    input.billingMode
  );

  if (!data) {
    return { success: false, status: 500, error: 'Booking created but could not be read back' };
  }

  return { success: true, status: 201, data };
}

export async function getIntegrationBooking(bookingId: string): Promise<
  | { success: true; data: IntegrationBookingResponseData }
  | { success: false; status: number; error: string }
> {
  const read = await readIntegrationBooking(bookingId);
  if (!read) {
    return { success: false, status: 404, error: 'Booking not found' };
  }

  const billingMode =
    (read.billingMode as CreateIntegrationBookingInput['billingMode']) || 'PAY_NOW';

  return {
    success: true,
    data: {
      bookingId: read.bookingId,
      reference: read.reference,
      status: read.status,
      amount: read.amount,
      currency: read.currency,
      externalReference: read.externalReference ?? '',
      quoteId: read.quoteId ?? '',
      billingMode,
      payment: {
        required: billingMode === 'PAY_NOW' && read.status === 'PENDING_PAYMENT',
        type: billingMode === 'PAY_NOW' ? 'payment_intent' : 'none',
      },
    },
  };
}
