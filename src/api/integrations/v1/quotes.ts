/**
 * POST /integrations/v1/quotes
 *
 * Mode preview: no vehicleType (fleet without fleetConfig) → calc all categories, no INSERT.
 * Mode quoted: vehicleType set, or fleet with fleetConfig → calc + persist independent quote.
 */

import { Request, Response } from 'express';
import { resolveIntegrationsOrgContext } from '../../../services/integrations/integrationsOrgContext';
import {
  integrationsCreateQuote,
  integrationsPreviewAllCategories,
  shouldPersistQuote,
} from '../../../services/integrations/integrationsQuoteService';

export async function handleIntegrationsV1Quotes(req: Request, res: Response): Promise<void> {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;

    if (!body.bookingType || !body.dateTime) {
      res.status(400).json({
        success: false,
        error: 'bookingType and dateTime are required',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const orgResult = resolveIntegrationsOrgContext(body);
    if (!orgResult.ok) {
      res.status(orgResult.status).json({
        success: false,
        error: orgResult.error,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const persist = shouldPersistQuote(body);

    if (!persist) {
      const preview = await integrationsPreviewAllCategories(body, orgResult.context);
      if (!preview.success) {
        res.status(preview.status).json({
          success: false,
          error: preview.error,
          details: preview.details,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      res.status(200).json({
        success: true,
        mode: 'preview',
        data: {
          prices: preview.prices,
          currency: preview.currency,
          ownerOrganizationId: orgResult.context.ownerOrganizationId,
          pricingOrgId: orgResult.context.pricingOrgId,
        },
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const quoted = await integrationsCreateQuote(body, orgResult.context);
    if (!quoted.success) {
      res.status(quoted.status).json({
        success: false,
        error: quoted.error,
        details: quoted.details,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    res.status(201).json({
      success: true,
      mode: 'quoted',
      data: {
        quoteId: quoted.quoteId,
        pricing: quoted.pricing,
        quote: quoted.quote,
        ownerOrganizationId: orgResult.context.ownerOrganizationId,
        pricingOrgId: orgResult.context.pricingOrgId,
      },
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('❌ [Integrations] POST /quotes error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString(),
    });
  }
}
