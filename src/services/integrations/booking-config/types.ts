/**
 * GET /integrations/v1/booking-config response shapes (OS UI).
 */

export type BookingConfigBookingTypeId =
  | 'oneway'
  | 'return'
  | 'hourly'
  | 'daily'
  | 'fleet';

export interface BookingConfigBookingType {
  id: BookingConfigBookingTypeId;
  name: string;
  supported: boolean;
  requiredFields: string[];
  optionalFields: string[];
}

export interface BookingConfigVehicleCategory {
  id: string;
  vehicleType: string;
  name: string;
}

export interface BookingConfigAvailabilityRule {
  bookingType: BookingConfigBookingTypeId;
  categories: string[];
}

export interface BookingConfigExtra {
  id: string;
  name: string;
  pricePence: number;
  itemGroup: string | null;
  pricingMode: string | null;
}

export interface BookingConfigFleetTier {
  minVehicles: number;
  discountRate: number;
}

export interface BookingConfigPolicies {
  multiStopFeeGbp: number;
  minimumDistanceMiles: number;
  minimumTimeMinutes: number;
  hourlyMinimumHours: number | null;
  hourlyMaxHours: number;
  dailyMinDays: number;
  dailyMaxDays: number;
  fleetMaxVehiclesPerType: number;
  fleetMaxTotalVehicles: number;
  fleetTiers: BookingConfigFleetTier[];
}

export interface BookingConfigMaps {
  provider: 'client_google_maps';
  note: string;
  quoteFields: string[];
}

export interface BookingConfigQuoteApi {
  path: '/integrations/v1/quotes';
  previewHint: string;
  quotedHint: string;
}

export interface BookingConfigData {
  version: string;
  ownerOrganizationId: string;
  pricingOrgId: string;
  currency: string;
  bookingTypes: BookingConfigBookingType[];
  vehicleCategories: BookingConfigVehicleCategory[];
  availabilityByBookingType: BookingConfigAvailabilityRule[];
  extras: BookingConfigExtra[];
  policies: BookingConfigPolicies;
  maps: BookingConfigMaps;
  quoteApi: BookingConfigQuoteApi;
}
