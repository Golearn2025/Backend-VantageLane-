/**
 * Org context for Vantage OS integrations v1.
 * Owner is always DEFAULT_ORGANIZATION_ID (platform tenant).
 * pricingOrgId optional — defaults to owner (retail VL); no corporate mapping yet.
 */

export interface IntegrationsOrgContext {
  ownerOrganizationId: string;
  pricingOrgId: string;
}

export type IntegrationsOrgResult =
  | { ok: true; context: IntegrationsOrgContext }
  | { ok: false; status: number; error: string };

export function resolveIntegrationsOrgContext(body: Record<string, unknown>): IntegrationsOrgResult {
  const ownerOrganizationId = process.env.DEFAULT_ORGANIZATION_ID?.trim();
  if (!ownerOrganizationId) {
    return {
      ok: false,
      status: 503,
      error: 'DEFAULT_ORGANIZATION_ID not configured',
    };
  }

  const rawPricingOrgId = body?.pricingOrgId;
  const pricingOrgId =
    typeof rawPricingOrgId === 'string' && rawPricingOrgId.length > 0
      ? rawPricingOrgId
      : ownerOrganizationId;

  return {
    ok: true,
    context: { ownerOrganizationId, pricingOrgId },
  };
}
