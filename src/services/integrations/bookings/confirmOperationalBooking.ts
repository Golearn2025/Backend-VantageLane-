import { supabase } from '../../../config/supabase';

/** INVOICE_TERMS: confirm operationally without payment (dispatch-eligible). */
export async function confirmOperationalBookingForInvoiceTerms(
  bookingId: string
): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from('bookings')
    .update({
      status: 'CONFIRMED',
      updated_at: new Date().toISOString(),
    })
    .eq('id', bookingId)
    .in('status', ['NEW', 'PENDING_PAYMENT', 'PAYMENT_FAILED'])
    .select('id, status');

  if (error) {
    return { ok: false, error: error.message };
  }

  if (data && data.length > 0) {
    return { ok: true, status: data[0].status };
  }

  const { data: current } = await supabase
    .from('bookings')
    .select('status')
    .eq('id', bookingId)
    .maybeSingle();

  if (!current) {
    return { ok: false, error: 'Booking not found after convert' };
  }

  if (['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(current.status)) {
    return { ok: true, status: current.status };
  }

  return {
    ok: false,
    error: `Booking ${bookingId} could not be confirmed from status ${current.status}`,
  };
}
