import { BookingType } from '../../../types/pricing.types';
import type { BookingConfigAvailabilityRule, BookingConfigBookingType } from './types';

const ALL_CATEGORIES = ['executive', 'luxury', 'suv', 'mpv'];

/** Static field hints aligned with pricingRequestValidator / bookingTypeValidators. */
export function buildBookingTypesSection(): BookingConfigBookingType[] {
  return [
    {
      id: BookingType.ONE_WAY,
      name: 'One way',
      supported: true,
      requiredFields: ['bookingType', 'dateTime', 'pickup', 'dropoff'],
      optionalFields: [
        'vehicleType',
        'vehicleModel',
        'distance',
        'duration',
        'passengers',
        'luggage',
        'flightNumber',
        'servicePackages',
        'additionalStops',
      ],
    },
    {
      id: BookingType.RETURN,
      name: 'Return',
      supported: true,
      requiredFields: [
        'bookingType',
        'dateTime',
        'returnDateTime',
        'pickup',
        'dropoff',
        'returnPickup',
        'returnDropoff',
      ],
      optionalFields: [
        'vehicleType',
        'vehicleModel',
        'distance',
        'duration',
        'servicePackages',
        'additionalStops',
        'returnAdditionalStops',
      ],
    },
    {
      id: BookingType.HOURLY,
      name: 'Hourly',
      supported: true,
      requiredFields: ['bookingType', 'dateTime', 'pickup', 'hours'],
      optionalFields: [
        'vehicleType',
        'vehicleModel',
        'dropoff',
        'distance',
        'duration',
        'servicePackages',
      ],
    },
    {
      id: BookingType.DAILY,
      name: 'Daily',
      supported: true,
      requiredFields: ['bookingType', 'dateTime', 'pickup', 'days'],
      optionalFields: ['vehicleType', 'vehicleModel', 'dropoff', 'servicePackages'],
    },
    {
      id: BookingType.FLEET,
      name: 'Fleet',
      supported: true,
      requiredFields: ['bookingType', 'dateTime', 'pickup', 'fleetConfig'],
      optionalFields: [
        'dropoff',
        'baseServiceType',
        'hours',
        'days',
        'distance',
        'duration',
        'servicePackages',
      ],
    },
  ];
}

export function buildAvailabilityByBookingType(): BookingConfigAvailabilityRule[] {
  const types: BookingConfigBookingType['id'][] = [
    BookingType.ONE_WAY,
    BookingType.RETURN,
    BookingType.HOURLY,
    BookingType.DAILY,
    BookingType.FLEET,
  ];
  return types.map((bookingType) => ({
    bookingType,
    categories: [...ALL_CATEGORIES],
  }));
}
