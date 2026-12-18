import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  buildOriginScopedCorsHeaders,
  createServiceRoleAdminClient,
  handleCorsAndMethod,
  parseAllowedAppOrigins,
  scopedJsonResponse,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const allowedOrigins = parseAllowedAppOrigins();
  let responseHeaders: Record<string, string> | undefined;

  if (allowedOrigins.length > 0 && req.headers.get('origin')) {
    const scoped = buildOriginScopedCorsHeaders(req, allowedOrigins);
    if (!scoped) {
      return scopedJsonResponse({ error: 'Origin is not allow-listed.' }, 403);
    }
    responseHeaders = scoped;
    if (req.method === 'OPTIONS') {
      return new Response('ok', { headers: scoped });
    }
    if (req.method !== 'POST') {
      return scopedJsonResponse({ error: 'Method not allowed. Use POST.' }, 405, scoped);
    }
  } else {
    const preflight = handleCorsAndMethod(req);
    if (preflight) return preflight;
  }

  const adminClient = createServiceRoleAdminClient();
  if (!adminClient) {
    return scopedJsonResponse(
      { error: 'Server Supabase environment variables are not configured.' },
      500,
      responseHeaders ?? {}
    );
  }

  const { data, error } = await adminClient
    .from('installation_state')
    .select('status, company_name, tenant_id')
    .eq('singleton_id', true)
    .maybeSingle();

  if (error) {
    return scopedJsonResponse(
      { error: 'Unable to verify installation status.' },
      500,
      responseHeaders ?? {}
    );
  }

  const status = (data?.status as string | undefined) ?? 'NOT_CONFIGURED';
  const configured = status === 'CONFIGURED';

  return scopedJsonResponse(
    {
      status,
      configured,
      requiresSetup: !configured,
      companyName: data?.company_name ?? null,
      tenantId: configured ? data?.tenant_id ?? null : null,
    },
    200,
    responseHeaders ?? {}
  );
});
