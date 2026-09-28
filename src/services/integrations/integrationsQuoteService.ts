/**
 * Vantage OS integrations — quote preview (no DB) and persist (independent quote).
 * Mirrors preview-all-categories and calculate-and-quote orchestration without editing those handlers.
 */

import { PricingEngine } from '../PricingEngine';
import { OrganizationSettingsService } from '../OrganizationSettingsService';
import { QuoteAmountsMapper } from '../mappers/quoteAmountsMapper';
import { QuotePersistenceService } from '../quotes';
import { validatePricingRequest } from '../../validators/pricingRequestValidator';
import { parsePricingRequest } from '../../parsers/pricingRequestParser';
import { BookingType, PricingRequestData, VehicleType } from '../../types/pricing.types';
import { IntegrationsOrgContext } from './integrationsOrgContext';

const ALL_VEHICLE_TYPES = [
  VehicleType.EXECUTIVE,
  VehicleType.LUXURY,
  VehicleType.SUV,
  VehicleType.MPV,
];

export function shouldPersistQuote(body: Record<string, unknown>): boolean {
  const bookingType = String(body.bookingType ?? '');
  if (bookingType === BookingType.FLEET || bookingType === 'fleet') {
    const fleetConfig = body.fleetConfig;
    if (!fleetConfig || typeof fleetConfig !== 'object') {
      return false;
    }
    return Object.values(fleetConfig as Record<string, unknown>).some(
      v => typeof v === 'number' && v > 0
    );
  }
  const vehicleType = body.vehicleType;
  return typeof vehicleType === 'string' && vehicleType.length > 0;
}

function preparePreviewBody(body: Record<string, unknown>): Record<string, unknown> {
  let prepared = { ...body };
  if (prepared.bookingType === BookingType.FLEET || prepared.bookingType === 'fleet') {
    const hours = prepared.hours as number | undefined;
    const days = prepared.days as number | undefined;
    const base =
      prepared.baseServiceType ||
      (hours != null && hours > 0 ? 'hourly' : days != null && days > 0 ? 'daily' : 'oneway');
    prepared = { ...prepared, bookingType: base };
  }
  return prepared;
}

export async function integrationsPreviewAllCategories(
  body: Record<string, unknown>,
  context: IntegrationsOrgContext
): Promise<{ success: true; prices: Record<string, number | null>; currency: string } | { success: false; status: number; error: string; details?: unknown }> {
  const previewBody = preparePreviewBody(body);
  const { pricingOrgId } = context;

  const settings = await OrganizationSettingsService.getOrganizationSettings(pricingOrgId);
  const vatRate = settings.vat_rate;

  const results = await Promise.allSettled(
    ALL_VEHICLE_TYPES.map(async vehicleType => {
      const requestData: PricingRequestData = {
        ...(previewBody as unknown as PricingRequestData),
        vehicleType,
        organizationId: pricingOrgId,
      };

      const parseResult = parsePricingRequest(requestData);
      if (!parseResult.success || !parseResult.data) {
        throw new Error(`Parse failed for ${vehicleType}: ${JSON.stringify(parseResult.errors)}`);
      }

      const pricingResult = await PricingEngine.calculate(parseResult.data);
      if (!pricingResult.success || pricingResult.finalPrice == null) {
        throw new Error(`Pricing failed for ${vehicleType}`);
      }

      const price = QuoteAmountsMapper.applyVatToNetPricePounds(pricingResult.finalPrice, vatRate);
      return { vehicleType, price, currency: pricingResult.currency || 'GBP' };
    })
  );

  const prices: Record<string, number | null> = {};
  let currency = 'GBP';
  for (let idx = 0; idx < results.length; idx++) {
    const result = results[idx];
    const category = ALL_VEHICLE_TYPES[idx];
    if (result.status === 'fulfilled') {
      prices[result.value.vehicleType] = result.value.price;
      currency = result.value.currency;
    } else {
      prices[category] = null;
      console.error(`⚠️ [Integrations] Preview failed for ${category}:`, result.reason);
    }
  }

  return { success: true, prices, currency };
}

export async function integrationsCreateQuote(
  body: Record<string, unknown>,
  context: IntegrationsOrgContext
): Promise<
  | {
      success: true;
      quoteId: string;
      pricing: {
        finalPrice: number;
        priceBeforeVAT: number;
        vatAmount: number;
        vatRate: number;
        currency: string;
        breakdown: unknown;
        legs: unknown;
        details: unknown;
      };
      quote: { id: string; type: string; createdAt: string };
    }
  | { success: false; status: number; error: string; details?: unknown }
> {
  const { ownerOrganizationId, pricingOrgId } = context;

  const requestData: PricingRequestData = {
    ...(body as unknown as PricingRequestData),
    organizationId: pricingOrgId,
  };

  const validationResult = validatePricingRequest(requestData);
  if (!validationResult.valid) {
    return {
      success: false,
      status: 400,
      error: 'Validation failed',
      details: validationResult.errors,
    };
  }

  const parseResult = parsePricingRequest(requestData);
  if (!parseResult.success || !parseResult.data) {
    return {
      success: false,
      status: 400,
      error: 'Parse failed',
      details: parseResult.errors,
    };
  }

  const normalizedRequest = parseResult.data;
  const pricingResult = await PricingEngine.calculate(normalizedRequest);

  if (!pricingResult.success || !pricingResult.bookingBreakdown) {
    return {
      success: false,
      status: 400,
      error: 'Pricing calculation failed',
      details: pricingResult,
    };
  }

  const quoteResult = await QuotePersistenceService.createIndependentQuote(
    pricingResult,
    normalizedRequest,
    ownerOrganizationId
  );

  if (!quoteResult.success) {
    return {
      success: false,
      status: 500,
      error: 'Failed to create independent quote',
      details: quoteResult.error,
    };
  }

  const settings = await OrganizationSettingsService.getOrganizationSettings(ownerOrganizationId);
  const clientAmounts = QuoteAmountsMapper.calculateIndependentQuoteAmounts(
    pricingResult,
    settings.vat_rate
  );
  const clientTotal = Math.round((clientAmounts.totalPence / 100) * 100) / 100;
  const priceBeforeVAT = Math.round((clientAmounts.netPence / 100) * 100) / 100;
  const vatAmount = Math.round((clientAmounts.vatPence / 100) * 100) / 100;

  return {
    success: true,
    quoteId: quoteResult.booking_quote_id,
    pricing: {
      finalPrice: clientTotal,
      priceBeforeVAT,
      vatAmount,
      vatRate: clientAmounts.vatRate,
      currency: pricingResult.currency || 'GBP',
      breakdown: pricingResult.bookingBreakdown,
      legs: pricingResult.legs,
      details: pricingResult.bookingBreakdown?.details,
    },
    quote: {
      id: quoteResult.booking_quote_id,
      type: 'independent',
      createdAt: new Date().toISOString(),
    },
  };
}
