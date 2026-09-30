import { supabase } from '../../../config/supabase';
import type { BookingConfigExtra } from './types';

export async function buildExtrasSection(): Promise<BookingConfigExtra[]> {
  const { data, error } = await supabase
    .from('service_items')
    .select('id, name, price_pence, item_group, pricing_mode')
    .eq('is_active', true)
    .order('item_group', { ascending: true })
    .order('id', { ascending: true });

  if (error) {
    console.error('[booking-config] service_items error:', error.message);
    return [];
  }

  return (data ?? []).map((row) => ({
    id: String(row.id),
    name: String(row.name),
    pricePence: Number(row.price_pence) || 0,
    itemGroup: row.item_group != null ? String(row.item_group) : null,
    pricingMode: row.pricing_mode != null ? String(row.pricing_mode) : null,
  }));
}
