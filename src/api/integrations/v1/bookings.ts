/**
 * POST /integrations/v1/bookings
 * GET  /integrations/v1/bookings/:id
 */

import { Request, Response } from 'express';
import { resolveIntegrationsOrgContext } from '../../../services/integrations/integrationsOrgContext';
import {
  createIntegrationBooking,
  getIntegrationBooking,
} from '../../../services/integrations/bookings/integrationBookingService';
import type {
  CreateIntegrationBookingInput,
  IntegrationBillingMode,
} from '../../../services/integrations/bookings/types';

function bookingsEnabled(): boolean {
  const flag = process.env.INTEGRATIONS_V1_BOOKINGS_ENABLED;
  return flag !== 'false' && flag !== '0';
}

function parseBillingMode(raw: unknown): IntegrationBillingMode | null {
  if (raw === 'PAY_NOW' || raw === 'INVOICE_TERMS') return raw;
  return null;
}

function parseCreateBody(body: Record<string, unknown>): CreateIntegrationBookingInput | string {
  const quoteId = typeof body.quoteId === 'string' ? body.quoteId.trim() : '';
  const externalReference =
    typeof body.externalReference === 'string' ? body.externalReference.trim() : '';
  const billingMode = parseBillingMode(body.billingMode);

  if (!quoteId) return 'quoteId is required';
  if (!externalReference) return 'externalReference is required';
  if (!billingMode) return 'billingMode must be PAY_NOW or INVOICE_TERMS';

  const passengerRaw = body.passenger;
  const passenger =
    passengerRaw && typeof passengerRaw === 'object' && !Array.isArray(passengerRaw)
      ? (passengerRaw as CreateIntegrationBookingInput['passenger'])
      : undefined;

  const procurementRaw = body.procurement;
  const procurement =
    procurementRaw && typeof procurementRaw === 'object' && !Array.isArray(procurementRaw)
      ? (procurementRaw as CreateIntegrationBookingInput['procurement'])
      : undefined;

  return {
    quoteId,
    externalReference,
    billingMode,
    idempotencyKey:
      typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : undefined,
    osOrganisationId:
      typeof body.osOrganisationId === 'string' ? body.osOrganisationId.trim() : undefined,
    osServiceOrderId:
      typeof body.osServiceOrderId === 'string' ? body.osServiceOrderId.trim() : undefined,
    passenger,
    passengerCount:
      typeof body.passengerCount === 'number' ? body.passengerCount : undefined,
    bagCount: typeof body.bagCount === 'number' ? body.bagCount : undefined,
    notes: typeof body.notes === 'string' ? body.notes : undefined,
    procurement,
  };
}

export async function handleIntegrationsV1CreateBooking(
  req: Request,
  res: Response
): Promise<void> {
  try {
    if (!bookingsEnabled()) {
      res.status(503).json({
        success: false,
        error: 'Integrations bookings disabled',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const orgResult = resolveIntegrationsOrgContext((req.body ?? {}) as Record<string, unknown>);
    if (!orgResult.ok) {
      res.status(orgResult.status).json({
        success: false,
        error: orgResult.error,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const parsed = parseCreateBody((req.body ?? {}) as Record<string, unknown>);
    if (typeof parsed === 'string') {
      res.status(400).json({
        success: false,
        error: parsed,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const headerIdempotency = req.headers['idempotency-key'];
    if (typeof headerIdempotency === 'string' && headerIdempotency.trim()) {
      parsed.idempotencyKey = parsed.idempotencyKey ?? headerIdempotency.trim();
    }

    const result = await createIntegrationBooking(orgResult.context.ownerOrganizationId, parsed);

    if (!result.success) {
      res.status(result.status).json({
        success: false,
        error: result.error,
        details: result.details,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    res.status(result.status).json({
      success: true,
      data: result.data,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('❌ [Integrations] POST /bookings error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: error instanceof Error ? error.message : 'Unknown error',
      timestamp: new Date().toISOString(),
    });
  }
}

export async function handleIntegrationsV1GetBooking(
  req: Request,
  res: Response
): Promise<void> {
  try {
    if (!bookingsEnabled()) {
      res.status(503).json({
        success: false,
        error: 'Integrations bookings disabled',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const bookingId = req.params.id?.trim();
    if (!bookingId) {
      res.status(400).json({
        success: false,
        error: 'Booking id is required',
        timestamp: new Date().toISOString(),
      });
      return;
    }

    const result = await getIntegrationBooking(bookingId);
    if (!result.success) {
      res.status(result.status).json({
        success: false,
        error: result.error,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    res.status(200).json({
      success: true,
      data: result.data,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('❌ [Integrations] GET /bookings/:id error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      timestamp: new Date().toISOString(),
    });
  }
}
