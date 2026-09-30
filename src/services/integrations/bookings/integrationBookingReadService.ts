import { supabase } from '../../../config/supabase';

export type IntegrationBookingReadModel = {
  bookingId: string;
  reference: string;
  status: string;
  amount: number;
  currency: string;
  externalReference: string | null;
  quoteId: string | null;
  billingMode: string | null;
};

export async function readIntegrationBooking(
  bookingId: string
): Promise<IntegrationBookingReadModel | null> {
  const { data: booking, error } = await supabase
    .from('bookings')
    .select('id, status, currency, reference')
    .eq('id', bookingId)
    .maybeSingle();

  if (error) {
    console.error('[Integrations] readIntegrationBooking bookings select failed:', error.message);
    return null;
  }
  if (!booking) {
    return null;
  }

  const { data: link } = await supabase
    .from('integration_booking_details')
    .select('external_reference, quote_id, billing_mode')
    .eq('booking_id', bookingId)
    .eq('source_system', 'vantage_os')
    .maybeSingle();

  const { data: quote } = link?.quote_id
    ? await supabase
        .from('client_booking_quotes')
        .select('total_pence, currency')
        .eq('id', link.quote_id)
        .maybeSingle()
    : { data: null };

  const reference = booking.reference ? String(booking.reference) : '';

  return {
    bookingId: booking.id,
    reference: String(reference),
    status: String(booking.status),
    amount: Number(quote?.total_pence ?? 0),
    currency: String(quote?.currency ?? booking.currency ?? 'GBP'),
    externalReference: link?.external_reference ?? null,
    quoteId: link?.quote_id ?? null,
    billingMode: link?.billing_mode ?? null,
  };
}
