/**
 * Vantage OS — integrations API v1
 */

import { Router } from 'express';
import { handleIntegrationsV1BookingConfig } from '../../api/integrations/v1/booking-config';
import {
  handleIntegrationsV1CreateBooking,
  handleIntegrationsV1GetBooking,
} from '../../api/integrations/v1/bookings';
import { handleIntegrationsV1Quotes } from '../../api/integrations/v1/quotes';

const router = Router();

/**
 * @route GET /integrations/v1/booking-config
 * @desc Chauffeur capabilities for OS UI (read-only)
 * @access Bearer VANTAGE_OS_API_SECRET
 */
router.get('/booking-config', handleIntegrationsV1BookingConfig);

/**
 * @route POST /integrations/v1/bookings
 */
router.post('/bookings', handleIntegrationsV1CreateBooking);

/**
 * @route GET /integrations/v1/bookings/:id
 */
router.get('/bookings/:id', handleIntegrationsV1GetBooking);

/**
 * @route POST /integrations/v1/quotes
 * @desc Preview all categories or create independent quote (see mode in response)
 * @access Bearer VANTAGE_OS_API_SECRET
 */
router.post('/quotes', handleIntegrationsV1Quotes);

export default router;
