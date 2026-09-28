/**
 * Vantage OS integrations — Bearer auth only (VANTAGE_OS_API_SECRET).
 * Fail-closed: missing env → 503 on /integrations/v1/* only.
 */

import { Request, Response, NextFunction } from 'express';

const OS_API_SECRET = process.env.VANTAGE_OS_API_SECRET ?? '';

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export function integrationsBearerAuth(req: Request, res: Response, next: NextFunction): void {
  if (!OS_API_SECRET) {
    console.error('❌ [Integrations] VANTAGE_OS_API_SECRET not set — blocking /integrations/v1');
    res.status(503).json({
      success: false,
      error: 'Integrations not configured',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  const token = extractBearerToken(req);
  if (!token || token !== OS_API_SECRET) {
    res.status(401).json({
      success: false,
      error: 'Unauthorized',
      timestamp: new Date().toISOString(),
    });
    return;
  }

  next();
}
