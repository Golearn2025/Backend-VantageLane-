import { PricingDataService } from '../../PricingDataService';
import type { BookingConfigPolicies } from './types';

export async function buildPoliciesSection(pricingOrgId: string): Promise<BookingConfigPolicies> {
  const version = await PricingDataService.getActivePricingVersion(pricingOrgId);

  let hourlyMinimumHours: number | null = null;
  try {
    const hourlyRules = await PricingDataService.getHourlyRules('executive', pricingOrgId);
    if (hourlyRules?.minimum_hours != null) {
      hourlyMinimumHours = Number(hourlyRules.minimum_hours);
    }
  } catch {
    hourlyMinimumHours = null;
  }

  const tier1Min = version?.fleet_tier1_min ?? 3;
  const tier1Discount = version?.fleet_tier1_discount ?? 0.05;
  const tier2Min = version?.fleet_tier2_min ?? 5;
  const tier2Discount = version?.fleet_tier2_discount ?? 0.1;

  return {
    multiStopFeeGbp: version?.multi_stop_fee_pence
      ? Number(version.multi_stop_fee_pence) / 100
      : 15,
    minimumDistanceMiles: Number(version?.minimum_distance_miles) || 0,
    minimumTimeMinutes: Number(version?.minimum_time_minutes) || 0,
    hourlyMinimumHours,
    hourlyMaxHours: 24,
    dailyMinDays: 1,
    dailyMaxDays: 30,
    fleetMaxVehiclesPerType: 10,
    fleetMaxTotalVehicles: 20,
    fleetTiers: [
      { minVehicles: Number(tier1Min), discountRate: Number(tier1Discount) },
      { minVehicles: Number(tier2Min), discountRate: Number(tier2Discount) },
    ],
  };
}
