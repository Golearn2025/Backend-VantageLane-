/**
 * Invoice Expiry Service
 *
 * An unpaid card invoice (invoice_first_charge) is valid until the EARLIEST of:
 *   - 24 hours after it was created, and
 *   - the pickup time of the booking.
 * After that the invoice is voided in Stripe. The existing `invoice.voided`
 * webhook then cancels the payment row and the booking, so this service does
 * not write to the database itself.
 *
 * Corporate invoices (send_invoice) are never touched: they keep their own
 * days_until_due.
 */

import Stripe from 'stripe';
import { supabase } from '../config/supabase';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: '2026-02-25.clover',
});

export const PAYMENT_WINDOW_HOURS = 24;
const CARD_FLOW = 'invoice_first_charge';
const BATCH_SIZE = 100;

/** Latest moment an unpaid card invoice can still be paid. */
export function payByOf(createdAt: Date, pickupAt: Date | null): Date {
  const window = new Date(createdAt.getTime() + PAYMENT_WINDOW_HOURS * 3_600_000);
  return pickupAt && pickupAt < window ? pickupAt : window;
}

export interface ExpiryResult {
  checked: number;
  voided: string[];
  skipped: number;
  failed: number;
}

interface PendingRow {
  stripe_invoice_id: string;
  created_at: string;
  bookings: { start_at: string | null; status: string } | null;
}

export class InvoiceExpiryService {
  static async voidExpiredInvoices(now: Date = new Date()): Promise<ExpiryResult> {
    const tag = '[InvoiceExpiry]';
    const result: ExpiryResult = { checked: 0, voided: [], skipped: 0, failed: 0 };

    const { data, error } = await supabase
      .from('booking_payments')
      .select('stripe_invoice_id, created_at, bookings!inner(start_at, status)')
      .eq('status', 'pending')
      .eq('stripe_invoice_status', 'open')
      .eq('bookings.status', 'AWAITING_INVOICE_CONFIRM')
      .not('stripe_invoice_id', 'is', null)
      .limit(BATCH_SIZE);

    if (error) {
      console.error(`${tag} Could not list pending payments:`, error.message);
      return result;
    }

    for (const row of (data ?? []) as unknown as PendingRow[]) {
      result.checked += 1;
      const pickup = row.bookings?.start_at ? new Date(row.bookings.start_at) : null;
      if (payByOf(new Date(row.created_at), pickup) > now) {
        result.skipped += 1;
        continue;
      }
      try {
        const invoice = await stripe.invoices.retrieve(row.stripe_invoice_id);
        const isCardFlow =
          invoice.status === 'open' &&
          invoice.collection_method === 'charge_automatically' &&
          invoice.metadata?.flow === CARD_FLOW;
        if (!isCardFlow) {
          result.skipped += 1;
          continue;
        }
        await stripe.invoices.voidInvoice(invoice.id);
        result.voided.push(invoice.id);
        console.log(`${tag} Voided ${invoice.id}`);
      } catch (err: any) {
        result.failed += 1;
        console.error(`${tag} Failed for ${row.stripe_invoice_id}:`, err?.message ?? err);
      }
    }
    return result;
  }

  /** Runs the check on a timer. Off unless INVOICE_EXPIRY_JOB=on. */
  static start(): void {
    if (process.env.INVOICE_EXPIRY_JOB !== 'on') return;
    const minutes = Number(process.env.INVOICE_EXPIRY_INTERVAL_MIN ?? 10);
    const run = () => {
      this.voidExpiredInvoices().catch(err =>
        console.error('[InvoiceExpiry] Run failed:', err?.message ?? err)
      );
    };
    setInterval(run, minutes * 60_000).unref();
    console.log(`[InvoiceExpiry] Job on, every ${minutes} min`);
  }
}
