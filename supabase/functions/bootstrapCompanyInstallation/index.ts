import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  buildOriginScopedCorsHeaders,
  createServiceRoleAdminClient,
  deliverAuthInvitationOrRecovery,
  parseAllowedAppOrigins,
  resolveAllowListedRedirectUrl,
  sanitizeDbError,
  scopedJsonResponse,
  sha256Hex,
  timingSafeEqualHex,
} from '../_shared/auth.ts';

const ALLOWED_WORKWEEKS = new Set(['MON_FRI', 'MON_SAT', 'MON_ALT_SAT']);
const MAX_BOOTSTRAP_BODY_BYTES = 16_384;

function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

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
  const allowedOrigins = parseAllowedAppOrigins();
  if (allowedOrigins.length === 0) {
    return scopedJsonResponse(
      { error: 'VETANOS_ALLOWED_APP_ORIGINS must be configured on the server before company bootstrap.' },
      503
    );
  }

  const originHeaders = buildOriginScopedCorsHeaders(req, allowedOrigins);
  if (!originHeaders) {
    return scopedJsonResponse(
      { error: 'Missing or unapproved Origin header for installation bootstrap.' },
      403
    );
  }

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: originHeaders });
  }
  if (req.method !== 'POST') {
    return scopedJsonResponse({ error: 'Method not allowed. Use POST.' }, 405, originHeaders);
  }

  const adminClient = createServiceRoleAdminClient();
  if (!adminClient) {
    return scopedJsonResponse(
      { error: 'Server Supabase environment variables are not configured.' },
      500,
      originHeaders
    );
  }

  const expectedSecret = (Deno.env.get('VETANOS_INSTALL_BOOTSTRAP_SECRET') ?? '').trim();
  if (!expectedSecret) {
    return scopedJsonResponse(
      {
        error:
          'Installation bootstrap secret is not configured on the server. Set VETANOS_INSTALL_BOOTSTRAP_SECRET before running initial setup.',
      },
      503,
      originHeaders
    );
  }

  const rawBody = await req.text();
  if (new TextEncoder().encode(rawBody).length > MAX_BOOTSTRAP_BODY_BYTES) {
    return scopedJsonResponse({ error: 'Bootstrap payload exceeds maximum size.' }, 413, originHeaders);
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return scopedJsonResponse({ error: 'Invalid JSON request body.' }, 400, originHeaders);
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

  // Derive rate-limit key strictly from platform-provided metadata (never trust arbitrary forwarding headers)
  const platformIp = (req.headers.get('cf-connecting-ip') ?? '').trim();
  const rateLimitSource = platformIp
    ? `ip:${platformIp}`
    : `email:${adminEmail || 'anonymous'}`;
  const rateLimitKey = await sha256Hex(rateLimitSource);

  const fifteenMinsAgo = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  const { count: recentFailures } = await adminClient
    .from('installation_audit_logs')
    .select('id', { count: 'exact', head: true })
    .eq('event_type', 'COMPANY_BOOTSTRAP_FAILED')
    .contains('metadata', { rateLimitKey })
    .gte('occurred_at', fifteenMinsAgo);

  if ((recentFailures ?? 0) >= 5) {
    return scopedJsonResponse(
      { error: 'Too many failed bootstrap attempts from this source. Please wait 15 minutes before retrying.' },
      429,
      originHeaders
    );
  }

  if (!bootstrapCode) {
    return scopedJsonResponse({ error: 'One-time installer bootstrap code is required.' }, 400, originHeaders);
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
      metadata: { rateLimitKey },
    });
    return scopedJsonResponse({ error: 'Invalid installer bootstrap code.' }, 403, originHeaders);
  }

  if (!companyName || companyName.length > 120) {
    return scopedJsonResponse({ error: 'Valid company name (1-120 characters) is required.' }, 400, originHeaders);
  }
  if (!officialEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(officialEmail)) {
    return scopedJsonResponse({ error: 'A valid official company email is required.' }, 400, originHeaders);
  }
  if (contactPhone.length > 32) {
    return scopedJsonResponse({ error: 'Contact phone must be 32 characters or fewer.' }, 400, originHeaders);
  }
  if (address.length > 300) {
    return scopedJsonResponse({ error: 'Address must be 300 characters or fewer.' }, 400, originHeaders);
  }
  if (!isValidIanaTimezone(timezone)) {
    return scopedJsonResponse({ error: 'Invalid IANA timezone.' }, 400, originHeaders);
  }
  if (!ALLOWED_WORKWEEKS.has(workweek)) {
    return scopedJsonResponse({ error: 'Invalid workweek selection.' }, 400, originHeaders);
  }
  if (!adminFullName || adminFullName.length > 120) {
    return scopedJsonResponse({ error: 'First administrator full name is required.' }, 400, originHeaders);
  }
  if (!adminEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
    return scopedJsonResponse({ error: 'A valid administrator work email is required.' }, 400, originHeaders);
  }
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(adminEmployeeId)) {
    return scopedJsonResponse({ error: 'Invalid administrator employee ID format.' }, 400, originHeaders);
  }
  if (!Number.isInteger(fiscalYearStartMonth) || fiscalYearStartMonth < 1 || fiscalYearStartMonth > 12) {
    return scopedJsonResponse({ error: 'Fiscal year start month must be between 1 and 12.' }, 400, originHeaders);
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
      metadata: { rateLimitKey },
    });
    return scopedJsonResponse({ error: safe.message }, safe.status, originHeaders);
  }

  const redirectTo = resolveAllowListedRedirectUrl(req, '/?mode=activate');
  const delivery = await deliverAuthInvitationOrRecovery(adminClient, {
    email: adminEmail,
    redirectTo,
    data: {
      tenant_id: tenantId,
      employee_id: adminEmployeeId,
      role: 'TENANT_ADMIN',
      display_name: adminFullName,
    },
  });

  if (!delivery.ok) {
    await adminClient.rpc('rpc_mark_bootstrap_recovery', {
      p_error_code: delivery.code,
      p_actor_email: adminEmail,
    });
    return scopedJsonResponse(
      {
        error:
          'Company record was initialized in recovery-safe pending state, but the administrator invitation email failed to send. You may safely retry setup with the same details.',
      },
      delivery.code === 'USER_ALREADY_ACTIVE' ? 409 : 502,
      originHeaders
    );
  }

  return scopedJsonResponse(
    {
      status: 'BOOTSTRAP_PENDING',
      tenantId,
      companyName,
      employeeId: adminEmployeeId,
      adminEmail,
      invitationSent: true,
      deliveryMethod: delivery.deliveryMethod,
      message:
        'Company installation initialized. Check the administrator inbox to verify email, set a password, and activate VetanOS.',
    },
    200,
    originHeaders
  );
});
