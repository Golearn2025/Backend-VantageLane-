/**
 * GET /integrations/v1/booking-config
 * Read-only capabilities for Vantage OS chauffeur UI.
 */

import { Request, Response } from 'express';
import { buildBookingConfig } from '../../../services/integrations/booking-config';
import { resolveIntegrationsOrgContext } from '../../../services/integrations/integrationsOrgContext';

function isBookingConfigEnabled(): boolean {
  const flag = process.env.INTEGRATIONS_V1_BOOKING_CONFIG_ENABLED;
  return flag !== 'false' && flag !== '0';
}

export async function handleIntegrationsV1BookingConfig(
  req: Request,
  res: Response
): Promise<void> {
  try {
    if (!isBookingConfigEnabled()) {
      res.status(503).json({
        success: false,
        error: 'Booking config endpoint disabled',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const query = req.query as Record<string, unknown>;
    const pricingOrgIdFromQuery =
      typeof query.pricingOrgId === 'string' ? query.pricingOrgId : undefined;

    const orgResult = resolveIntegrationsOrgContext({
      pricingOrgId: pricingOrgIdFromQuery,
    });

    if (!orgResult.ok) {
      res.status(orgResult.status).json({
        success: false,
        error: orgResult.error,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const { ownerOrganizationId, pricingOrgId } = orgResult.context;
    const data = await buildBookingConfig(ownerOrganizationId, pricingOrgId);

    res.status(200).json({
      success: true,
      data,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('❌ [Integrations] GET /booking-config error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString(),
    });
  }
}
