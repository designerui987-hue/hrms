import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  createServiceRoleAdminClient,
  errorResponse,
  handleCorsAndMethod,
  jsonResponse,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const adminClient = createServiceRoleAdminClient();
  if (!adminClient) {
    return errorResponse('Server Supabase environment variables are not configured.', 500);
  }

  const { data, error } = await adminClient
    .from('installation_state')
    .select('status, company_name, tenant_id')
    .eq('singleton_id', true)
    .maybeSingle();

  if (error) {
    return errorResponse('Unable to verify installation status.', 500);
  }

  const status = (data?.status as string | undefined) ?? 'NOT_CONFIGURED';
  const configured = status === 'CONFIGURED';

  return jsonResponse({
    status,
    configured,
    requiresSetup: !configured,
    companyName: data?.company_name ?? null,
    tenantId: configured ? data?.tenant_id ?? null : null,
  });
});
