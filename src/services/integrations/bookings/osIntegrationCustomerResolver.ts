import { supabase } from '../../../config/supabase';

const DEFAULT_BOOKER_EMAIL = 'vantage-os-integration@integrations.vantagelane.com';

/**
 * Stable integration booker (auth user id) for Vantage OS — no B2C account per passenger.
 * Pattern aligned with kiosk guest customer creation.
 */
export async function resolveOsIntegrationBookerAuthUserId(
  ownerOrganizationId: string,
  osOrganisationId?: string
): Promise<string> {
  const envAuthId = process.env.INTEGRATIONS_OS_BOOKER_AUTH_USER_ID?.trim();
  if (envAuthId) {
    return envAuthId;
  }

  const email =
    osOrganisationId && osOrganisationId.length > 0
      ? `os+${osOrganisationId.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40)}@integrations.vantagelane.com`
      : DEFAULT_BOOKER_EMAIL;

  const { data: existing } = await supabase
    .from('customers')
    .select('auth_user_id')
    .eq('organization_id', ownerOrganizationId)
    .eq('email', email)
    .is('deleted_at', null)
    .maybeSingle();

  if (existing?.auth_user_id) {
    return existing.auth_user_id;
  }

  const { data: authData, error: authError } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: {
      is_vantage_os_integration: true,
      os_organisation_id: osOrganisationId ?? null,
    },
  });

  let authUserId = authData?.user?.id ?? null;

  if (!authUserId && authError?.message?.includes('already')) {
    const { data: list } = await supabase.auth.admin.listUsers({ perPage: 1000 });
    authUserId = list?.users?.find((u) => u.email === email)?.id ?? null;
  }

  if (!authUserId) {
    throw new Error(`Could not create or resolve integration booker auth user for ${email}`);
  }

  const { error: insertErr } = await supabase.from('customers').insert({
    auth_user_id: authUserId,
    organization_id: ownerOrganizationId,
    email,
    first_name: 'Vantage',
    last_name: 'OS',
    is_active: true,
  });

  if (insertErr && insertErr.code !== '23505') {
    throw new Error(`Failed to create integration customer row: ${insertErr.message}`);
  }

  return authUserId;
}
