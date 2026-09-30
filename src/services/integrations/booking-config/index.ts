import { OrganizationSettingsService } from '../../OrganizationSettingsService';
import {
  buildAvailabilityByBookingType,
  buildBookingTypesSection,
} from './bookingTypesSection';
import { buildExtrasSection } from './extrasSection';
import { buildMapsSection } from './mapsSection';
import { buildPoliciesSection } from './policiesSection';
import type { BookingConfigData } from './types';
import { buildVehicleCategoriesSection } from './vehiclesSection';

const CONFIG_VERSION = '1';

export async function buildBookingConfig(
  ownerOrganizationId: string,
  pricingOrgId: string
): Promise<BookingConfigData> {
  const settings = await OrganizationSettingsService.getOrganizationSettings(pricingOrgId);

  const [extras, policies] = await Promise.all([
    buildExtrasSection(),
    buildPoliciesSection(pricingOrgId),
  ]);

  return {
    version: CONFIG_VERSION,
    ownerOrganizationId,
    pricingOrgId,
    currency: settings.currency || 'GBP',
    bookingTypes: buildBookingTypesSection(),
    vehicleCategories: buildVehicleCategoriesSection(),
    availabilityByBookingType: buildAvailabilityByBookingType(),
    extras,
    policies,
    maps: buildMapsSection(),
    quoteApi: {
      path: '/integrations/v1/quotes',
      previewHint: 'Omit vehicleType (and fleetConfig for fleet) for mode preview.',
      quotedHint: 'Set vehicleType or non-empty fleetConfig for mode quoted + quoteId.',
    },
  };
}
