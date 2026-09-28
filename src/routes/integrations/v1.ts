/**
 * Vantage OS — integrations API v1
 */

import { Router } from 'express';
import { handleIntegrationsV1Quotes } from '../../api/integrations/v1/quotes';

const router = Router();

/**
 * @route POST /integrations/v1/quotes
 * @desc Preview all categories or create independent quote (see mode in response)
 * @access Bearer VANTAGE_OS_API_SECRET
 */
router.post('/quotes', handleIntegrationsV1Quotes);

export default router;
