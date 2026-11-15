/**
 * Phase 2A: Calculate pricing and create independent quote
 * 
 * DESIGN NOTES:
 * - Creates client-facing independent quotes (booking_id = NULL)
 * - VAT from organization_settings.vat_rate (0 = same client total as engine net)
 * - API response matches DB persistence exactly
 * 
 * This endpoint:
 * 1. Calculates pricing using PricingEngine
 * 2. Creates independent quote (booking_id = NULL)
 * 3. Returns quote_id + pricing breakdown
 */

import { Request, Response } from 'express';
import { PricingEngine } from '../../services/PricingEngine';
import { OrganizationSettingsService } from '../../services/OrganizationSettingsService';
import { QuoteAmountsMapper } from '../../services/mappers/quoteAmountsMapper';
import { QuotePersistenceService } from '../../services/quotes';
import { validatePricingRequest } from '../../validators/pricingRequestValidator';
import { parsePricingRequest } from '../../parsers/pricingRequestParser';
import { PricingRequestData } from '../../types/pricing.types';

export async function calculateAndQuote(req: Request, res: Response) {
  try {
    console.log('🎯 Phase 2A: Calculate and Quote request received');

    // Resolve organizationId: an explicit org in the request (e.g. a partner
    // kiosk booking on behalf of its venue) takes precedence, then the
    // x-organization-id header, then the authenticated context. This lets a
    // multi-tenant caller price against the correct org's active version.
    const organizationId =
      req.body?.organizationId ||
      (req.headers['x-organization-id'] as string) ||
      (req as any).user?.organizationId;
    if (!organizationId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required - organization ID missing from authenticated context'
      });
    }

    // Rate card selector, decoupled from the quote owner. A partner kiosk sends
    // `pricingOrgId` (its negotiated version) while `organizationId` stays the
    // platform tenant that OWNS the quote/booking/customer. Absent (public site)
    // → falls back to organizationId, so existing behaviour is byte-identical.
    const pricingOrgId =
      req.body?.pricingOrgId ||
      (req.headers['x-pricing-org-id'] as string) ||
      organizationId;

    // Build PricingRequestData from request body. The pricing engine selects the
    // active version by `organizationId`, so we feed it the RATE CARD org here.
    // The owner org is used separately when persisting the quote (below).
    const requestData: PricingRequestData = {
      ...req.body,
      organizationId: pricingOrgId
    };

    // Step 1: Validate request using new validator
    console.log('✅ Validating pricing request...');
    console.log('📋 Request data:', JSON.stringify(requestData, null, 2));
    const validationResult = validatePricingRequest(requestData);
    if (!validationResult.valid) {
      console.error('❌ VALIDATION FAILED:', JSON.stringify(validationResult.errors, null, 2));
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: validationResult.errors
      });
    }

    // Step 2: Parse and normalize request
    const parseResult = parsePricingRequest(requestData);

    if (!parseResult.success || !parseResult.data) {
      return res.status(400).json({
        success: false,
        error: 'Parse failed',
        details: parseResult.errors
      });
    }

    const normalizedRequest = parseResult.data;

    // LOG 1: Immediately after parser
    console.error('� LOG 1 - AFTER PARSER normalizedRequest =', JSON.stringify(normalizedRequest, null, 2));

    // Step 3: Calculate pricing using PricingEngine with normalized request
    console.log('📊 Calculating pricing...');
    const pricingResult = await PricingEngine.calculate(normalizedRequest);

    if (!pricingResult.success || !pricingResult.bookingBreakdown) {
      return res.status(400).json({
        success: false,
        error: 'Pricing calculation failed',
        details: pricingResult
      });
    }

    console.log('✅ Pricing calculated:', {
      finalPrice: pricingResult.finalPrice,
      currency: pricingResult.currency,
      breakdown: pricingResult.bookingBreakdown
    });

    // Step 4: Create independent quote (Phase 2A)
    console.log('📝 Creating independent quote...');

    // LOG 1: Immediately before createIndependentQuote
    console.error('🔴 LOG 1 - BEFORE createIndependentQuote normalizedRequest =', JSON.stringify(normalizedRequest, null, 2));

    const quoteResult = await QuotePersistenceService.createIndependentQuote(
      pricingResult,
      normalizedRequest,
      // OWNER org (platform tenant). Priced with pricingOrgId, owned by this org.
      organizationId
    );

    if (!quoteResult.success) {
      return res.status(500).json({
        success: false,
        error: 'Failed to create independent quote',
        details: quoteResult.error
      });
    }

    console.log('✅ Independent quote created:', quoteResult.booking_quote_id);

    const settings = await OrganizationSettingsService.getOrganizationSettings(organizationId);
    const clientAmounts = QuoteAmountsMapper.calculateIndependentQuoteAmounts(
      pricingResult,
      settings.vat_rate
    );
    const clientTotal =
      Math.round((clientAmounts.totalPence / 100) * 100) / 100;
    const priceBeforeVAT =
      Math.round((clientAmounts.netPence / 100) * 100) / 100;
    const vatAmount =
      Math.round((clientAmounts.vatPence / 100) * 100) / 100;

    // Step 5: Return success response (finalPrice = what client pays, incl. VAT if configured)
    const response = {
      success: true,
      data: {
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
          // Miles / minutes for admin New Job preview (also on each leg when set)
          routeMetrics: pricingResult.routeMetrics
            ? {
                fullDistance: pricingResult.routeMetrics.fullDistance ?? null,
                fullDuration: pricingResult.routeMetrics.fullDuration ?? null,
                directDistance: pricingResult.routeMetrics.directDistance ?? null,
                directDuration: pricingResult.routeMetrics.directDuration ?? null,
              }
            : null,
        },
        quote: {
          id: quoteResult.booking_quote_id,
          type: 'independent', // Phase 2A
          createdAt: new Date().toISOString()
        }
      }
    };

    console.log('🎉 Phase 2A Calculate and Quote completed successfully');
    return res.status(201).json(response);

  } catch (error) {
    console.error('❌ Error in calculateAndQuote:', error);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: error instanceof Error ? error.message : 'Unknown error'
    });
  }
}
