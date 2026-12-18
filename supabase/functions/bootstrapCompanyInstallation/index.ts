import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  createServiceRoleAdminClient,
  errorResponse,
  handleCorsAndMethod,
  jsonResponse,
  resolveAllowListedRedirectUrl,
  sanitizeDbError,
  sha256Hex,
  timingSafeEqualHex,
} from '../_shared/auth.ts';

function generateBootstrapEmployeeId(): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const suffix = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `ADM-${suffix}`;
}

function slugifyTenantId(companyName: string): string {
  const base = companyName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (base.length >= 3) return base;
  return `company-${base || 'vetanos'}`;
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const adminClient = createServiceRoleAdminClient();
  if (!adminClient) {
    return errorResponse('Server Supabase environment variables are not configured.', 500);
  }

  const expectedSecret = (Deno.env.get('VETANOS_INSTALL_BOOTSTRAP_SECRET') ?? '').trim();
  if (!expectedSecret) {
    return errorResponse(
      'Installation bootstrap secret is not configured on the server. Set VETANOS_INSTALL_BOOTSTRAP_SECRET before running initial setup.',
      503
    );
  }

  // Enforce origin allow-list when configured
  const rawAllowed = Deno.env.get('VETANOS_ALLOWED_APP_ORIGINS') ?? '';
  const allowedOrigins = rawAllowed
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const reqOrigin = (req.headers.get('origin') ?? '').trim().replace(/\/+$/, '');
  if (allowedOrigins.length > 0 && reqOrigin && !allowedOrigins.includes(reqOrigin)) {
    return errorResponse('Request origin is not allow-listed for installation bootstrap.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const bootstrapCode = String(body.bootstrapCode ?? '').trim();
  const companyName = String(body.companyName ?? '').trim();
  const officialEmail = String(body.officialEmail ?? '').trim().toLowerCase();
  const contactPhone = String(body.contactPhone ?? '').trim();
  const address = String(body.address ?? '').trim();
  const timezone = String(body.timezone ?? 'Asia/Kolkata').trim() || 'Asia/Kolkata';
  const workweek = String(body.workweek ?? 'MON_FRI').trim() || 'MON_FRI';
  const fiscalYearStartMonth = Math.trunc(Number(body.fiscalYearStartMonth ?? 4));
  const adminFullName = String(body.adminFullName ?? '').trim();
  const adminEmail = String(body.adminEmail ?? '').trim().toLowerCase();
  const requestedEmployeeId = String(body.adminEmployeeId ?? '').trim();
  const adminEmployeeId = requestedEmployeeId || generateBootstrapEmployeeId();
  const tenantId = slugifyTenantId(companyName);

  // Rate limit failed bootstrap attempts (max 5 failures in 15 minutes)
  const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count: recentFailures } = await adminClient
    .from('installation_audit_logs')
    .select('id', { count: 'exact', head: true })
    .eq('event_type', 'COMPANY_BOOTSTRAP_FAILED')
    .gte('occurred_at', fifteenMinsAgo);

  if ((recentFailures ?? 0) >= 5) {
    return errorResponse('Too many failed bootstrap attempts. Please wait 15 minutes before retrying.', 429);
  }

  if (!bootstrapCode) {
    return errorResponse('One-time installer bootstrap code is required.', 400);
  }

  const [providedHash, expectedHash] = await Promise.all([
    sha256Hex(bootstrapCode),
    sha256Hex(expectedSecret),
  ]);

  if (!timingSafeEqualHex(providedHash, expectedHash)) {
    await adminClient.from('installation_audit_logs').insert({
      event_type: 'COMPANY_BOOTSTRAP_FAILED',
      outcome: 'DENIED',
      tenant_id: tenantId,
      actor_email: adminEmail || null,
      reason_code: 'INVALID_BOOTSTRAP_CODE',
    });
    return errorResponse('Invalid installer bootstrap code.', 403);
  }

  if (!companyName || companyName.length > 120) {
    return errorResponse('Valid company name (1-120 characters) is required.', 400);
  }
  if (!officialEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(officialEmail)) {
    return errorResponse('A valid official company email is required.', 400);
  }
  if (!adminFullName || adminFullName.length > 120) {
    return errorResponse('First administrator full name is required.', 400);
  }
  if (!adminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
    return errorResponse('A valid administrator work email is required.', 400);
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(adminEmployeeId)) {
    return errorResponse('Invalid administrator employee ID format.', 400);
  }
  if (!Number.isInteger(fiscalYearStartMonth) || fiscalYearStartMonth < 1 || fiscalYearStartMonth > 12) {
    return errorResponse('Fiscal year start month must be between 1 and 12.', 400);
  }

  const { data: rpcRes, error: rpcErr } = await adminClient.rpc('rpc_begin_company_bootstrap', {
    p_tenant_id: tenantId,
    p_company_name: companyName,
    p_official_email: officialEmail,
    p_contact_phone: contactPhone,
    p_address: address,
    p_timezone: timezone,
    p_workweek: workweek,
    p_fiscal_year_start_month: fiscalYearStartMonth,
    p_admin_full_name: adminFullName,
    p_admin_email: adminEmail,
    p_admin_employee_id: adminEmployeeId,
    p_bootstrap_token_hash: providedHash,
  });

  if (rpcErr || !rpcRes) {
    const safe = sanitizeDbError(rpcErr, 'Unable to initialize company installation.', 400);
    await adminClient.from('installation_audit_logs').insert({
      event_type: 'COMPANY_BOOTSTRAP_FAILED',
      outcome: 'FAILED',
      tenant_id: tenantId,
      actor_email: adminEmail,
      reason_code: safe.status === 409 ? 'ALREADY_CONFIGURED_OR_CONFLICT' : 'BOOTSTRAP_RPC_ERROR',
    });
    return errorResponse(safe.message, safe.status);
  }

  const redirectTo = resolveAllowListedRedirectUrl(req, '/?mode=activate');
  const { error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(adminEmail, {
    ...(redirectTo ? { redirectTo } : {}),
    data: {
      tenant_id: tenantId,
      employee_id: adminEmployeeId,
      role: 'TENANT_ADMIN',
      display_name: adminFullName,
    },
  });

  if (inviteErr) {
    await adminClient.rpc('rpc_mark_bootstrap_recovery', {
      p_error_code: 'INVITE_DELIVERY_FAILED',
      p_actor_email: adminEmail,
    });
    return errorResponse(
      'Company record was initialized in recovery-safe pending state, but the administrator invitation email failed to send. You may safely retry setup with the same details.',
      502
    );
  }

  return jsonResponse({
    status: 'BOOTSTRAP_PENDING',
    tenantId,
    companyName,
    employeeId: adminEmployeeId,
    adminEmail,
    invitationSent: true,
    message:
      'Company installation initialized. Check the administrator inbox to verify email, set a password, and activate VetanOS.',
  });
});
