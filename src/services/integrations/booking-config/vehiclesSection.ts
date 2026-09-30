import { VehicleType } from '../../../types/pricing.types';
import type { BookingConfigVehicleCategory } from './types';

function titleCase(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1);
}

export function buildVehicleCategoriesSection(): BookingConfigVehicleCategory[] {
  return Object.values(VehicleType).map((vehicleType) => ({
    id: vehicleType,
    vehicleType,
    name: titleCase(vehicleType),
  }));
}
