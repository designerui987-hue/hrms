import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

export function errorResponse(message: string, status = 400): Response {
  return jsonResponse({ error: message }, status);
}

export function handleCorsAndMethod(req: Request): Response | null {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return errorResponse('Method not allowed. Use POST.', 405);
  }
  return null;
}

export function sanitizeDbError(
  err: { message?: string } | null | undefined,
  fallbackMessage: string,
  fallbackStatus = 400
): { message: string; status: number } {
  const raw = err?.message ?? '';
  if (/MAKER_CHECKER_VIOLATION/i.test(raw)) {
    return { message: 'Separation of duties violation: preparer/modifier cannot approve or reject this payroll run.', status: 403 };
  }
  if (/SELF_APPROVAL_PROHIBITED/i.test(raw)) {
    return { message: 'Self-approval of attendance corrections is prohibited.', status: 403 };
  }
  if (/MANAGER_SCOPE_VIOLATION/i.test(raw)) {
    return { message: 'Managers can only review corrections for their direct reports.', status: 403 };
  }
  if (/UNAUTHORIZED_ROLE/i.test(raw)) {
    return { message: 'Only Managers or HR/Tenant Administrators can review attendance corrections.', status: 403 };
  }
  if (/CORRECTION_ALREADY_DECIDED/i.test(raw)) {
    return { message: 'Correction has already been reviewed.', status: 409 };
  }
  if (/INVALID_DECISION/i.test(raw)) {
    return { message: 'decision must be APPROVED or REJECTED.', status: 400 };
  }
  if (/PLATFORM_ROLE_PROHIBITED/i.test(raw)) {
    return { message: 'Platform Super Admin role cannot be activated via tenant invitation.', status: 403 };
  }
  if (/TENANT_INACTIVE/i.test(raw)) {
    return { message: 'Tenant is inactive or suspended.', status: 403 };
  }
  if (/INVITATION_NOT_FOUND/i.test(raw)) {
    return { message: 'No active invitation found for this email.', status: 404 };
  }
  if (/EMPLOYEE_NOT_FOUND/i.test(raw)) {
    return { message: 'Invited employee record not found in tenant.', status: 404 };
  }
  if (/INVITATION_EMAIL_MISMATCH/i.test(raw)) {
    return { message: 'Invitation email does not match employee record.', status: 403 };
  }
  if (/EMPLOYEE_ALREADY_LINKED|USER_EMAIL_ALREADY_ACTIVE/i.test(raw)) {
    return { message: 'This employee account has already been activated.', status: 409 };
  }
  if (/INVALID_ACTIVATION_IDENTITY/i.test(raw)) {
    return { message: 'Verified authentication is required for activation.', status: 401 };
  }
  if (/BOOTSTRAP_ALREADY_CONFIGURED/i.test(raw)) {
    return { message: 'VetanOS installation is already configured. Initial setup is permanently disabled.', status: 409 };
  }
  if (/BOOTSTRAP_TOKEN_REPLAYED/i.test(raw)) {
    return { message: 'This bootstrap authorization code has already been consumed.', status: 403 };
  }
  if (/SINGLE_COMPANY_CONSTRAINT/i.test(raw)) {
    return { message: 'Single-company installation constraint: only one company tenant is permitted.', status: 409 };
  }
  if (/LAST_TENANT_ADMIN_PROTECTED/i.test(raw)) {
    return { message: 'Cannot deactivate or suspend the last active Tenant Administrator.', status: 409 };
  }
  if (/INVALID_BOOTSTRAP_TOKEN|INVALID_BOOTSTRAP_PAYLOAD|INVALID_TENANT_ID|INVALID_EMPLOYEE_ID/i.test(raw)) {
    return { message: 'Invalid company installation bootstrap details.', status: 400 };
  }
  if (/INVALID_STAGE/i.test(raw)) {
    return { message: 'Operation is not permitted in the current payroll stage.', status: 409 };
  }
  if (/NOT_FOUND/i.test(raw)) {
    return { message: 'Requested record was not found in your tenant.', status: 404 };
  }
  if (/LEAVE_BALANCE_NOT_CONFIGURED/i.test(raw)) {
    return { message: 'Leave entitlement is not configured for this year.', status: 400 };
  }
  if (/OVERLAPPING_LEAVE_REQUEST/i.test(raw)) {
    return { message: 'An overlapping PENDING or APPROVED leave request already exists.', status: 409 };
  }
  if (/INSUFFICIENT_LEAVE_BALANCE/i.test(raw)) {
    return { message: 'Insufficient available leave balance.', status: 400 };
  }
  if (/INVALID_LEAVE_STATE_TRANSITION/i.test(raw)) {
    return { message: 'Leave request is not in a valid state for this action.', status: 409 };
  }
  if (/duplicate|unique/i.test(raw)) {
    return { message: 'A conflicting record already exists.', status: 409 };
  }
  if (/overlapping/i.test(raw)) {
    return { message: 'Date range overlaps with an existing record.', status: 409 };
  }
  return { message: fallbackMessage, status: fallbackStatus };
}

export function auditFailureResponse(
  operationLabel: string,
  targetResourceType: string,
  targetResourceId: string
): Response {
  return jsonResponse(
    {
      error: `${operationLabel} committed, but required audit logging failed.`,
      committed: true,
      auditRecorded: false,
      targetResourceType,
      targetResourceId,
      recoveryAction: 'Verify the committed record and record a manual compliance/audit reconciliation note.',
    },
    500
  );
}

export type RoleCode =
  | 'TENANT_OWNER'
  | 'SUPER_ADMIN'
  | 'TENANT_ADMIN'
  | 'HR_ADMIN'
  | 'HR_EXECUTIVE'
  | 'MANAGER'
  | 'PAYROLL_ADMIN'
  | 'PAYROLL_REVIEWER'
  | 'EMPLOYEE';

export const SUPPORTED_ROLES: readonly RoleCode[] = [
  'TENANT_OWNER',
  'SUPER_ADMIN',
  'TENANT_ADMIN',
  'HR_ADMIN',
  'HR_EXECUTIVE',
  'MANAGER',
  'PAYROLL_ADMIN',
  'PAYROLL_REVIEWER',
  'EMPLOYEE',
];

const TENANT_ASSIGNABLE_ROLES: readonly RoleCode[] = [
  'TENANT_OWNER',
  'TENANT_ADMIN',
  'HR_ADMIN',
  'HR_EXECUTIVE',
  'MANAGER',
  'PAYROLL_ADMIN',
  'PAYROLL_REVIEWER',
  'EMPLOYEE',
];

const ASSIGNABLE_ROLES_BY_CALLER: Record<string, readonly RoleCode[]> = {
  TENANT_OWNER: TENANT_ASSIGNABLE_ROLES,
  TENANT_ADMIN: ['HR_ADMIN', 'HR_EXECUTIVE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER', 'EMPLOYEE'],
  HR_ADMIN: ['MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER', 'EMPLOYEE'],
};

export function canCallerAssignRole(callerRole: RoleCode, targetRole: RoleCode): boolean {
  if (targetRole === 'SUPER_ADMIN') return false;
  const allowed = ASSIGNABLE_ROLES_BY_CALLER[callerRole];
  return Array.isArray(allowed) && allowed.includes(targetRole);
}

/**
 * Tenant-scoped HR/Admin authorization.
 * Platform SUPER_ADMIN is strictly excluded from implicit tenant HR/admin privileges.
 */
export function isHrOrAdmin(role: RoleCode): boolean {
  return role === 'TENANT_OWNER' || role === 'TENANT_ADMIN' || role === 'HR_ADMIN';
}

/**
 * Tenant-scoped Owner/Admin authorization.
 * Platform SUPER_ADMIN is strictly excluded from implicit tenant owner/audit privileges.
 */
export function isTenantOwnerOrAdmin(role: RoleCode): boolean {
  return role === 'TENANT_OWNER' || role === 'TENANT_ADMIN';
}

export function isPlatformSuperAdmin(role: RoleCode): boolean {
  return role === 'SUPER_ADMIN';
}

export interface VerifiedCaller {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  status: 'ACTIVE' | 'INACTIVE' | 'SUSPENDED';
}

export interface CallerVerificationResult {
  adminClient: SupabaseClient;
  caller: VerifiedCaller;
}

export async function verifyCaller(req: Request): Promise<CallerVerificationResult | Response> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return errorResponse('Missing or invalid Authorization header.', 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return errorResponse('Server Supabase environment variables are not configured.', 500);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authErr } = await userClient.auth.getUser();
  if (authErr || !authData?.user) {
    return errorResponse('Authentication required. Please sign in again.', 401);
  }

  const authUser = authData.user;
  if (!authUser.email_confirmed_at || !authUser.email) {
    return errorResponse('Verified company email is required.', 403);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: profile, error: profErr } = await adminClient
    .from('users')
    .select('uid, email, display_name, tenant_id, employee_id, role, status')
    .eq('uid', authUser.id)
    .maybeSingle();

  if (profErr || !profile) {
    return errorResponse('Provisioned HRMS user profile not found.', 403);
  }

  if (profile.status !== 'ACTIVE') {
    return errorResponse('Your VetanOS account is not ACTIVE.', 403);
  }

  if (profile.email.trim().toLowerCase() !== authUser.email.trim().toLowerCase()) {
    return errorResponse('Authenticated email does not match provisioned profile.', 403);
  }

  const { data: tenant, error: tenantErr } = await adminClient
    .from('tenants')
    .select('id, status')
    .eq('id', profile.tenant_id)
    .maybeSingle();

  if (tenantErr || !tenant || tenant.status !== 'ACTIVE') {
    return errorResponse('Tenant is inactive or suspended.', 403);
  }

  return {
    adminClient,
    caller: {
      uid: profile.uid,
      email: profile.email,
      displayName: profile.display_name,
      tenantId: profile.tenant_id,
      employeeId: profile.employee_id,
      role: profile.role as RoleCode,
      status: profile.status,
    },
  };
}

const SENSITIVE_META_KEYS = /password|token|secret|pan|aadhaar|bank/i;

export async function writeAuditLog(
  adminClient: SupabaseClient,
  params: {
    tenantId: string;
    eventType: string;
    outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
    actorUid: string;
    actorRole: string;
    actorEmployeeId: string | null;
    targetResourceType: string;
    targetResourceId: string;
    targetEmployeeId?: string | null;
    metadata?: Record<string, string | number | boolean | null>;
  }
): Promise<void> {
  const safeMeta: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(params.metadata ?? {})) {
    if (!SENSITIVE_META_KEYS.test(k)) {
      safeMeta[k] = v;
    }
  }

  const { error } = await adminClient.from('audit_logs').insert({
    tenant_id: params.tenantId,
    event_type: params.eventType,
    outcome: params.outcome,
    actor_uid: params.actorUid,
    actor_role: params.actorRole,
    actor_employee_id: params.actorEmployeeId,
    target_resource_type: params.targetResourceType,
    target_resource_id: params.targetResourceId,
    target_employee_id: params.targetEmployeeId ?? null,
    metadata: safeMeta,
  });

  if (error) {
    throw new Error(`Audit log write failed: ${error.message}`);
  }
}

export function createServiceRoleAdminClient(): SupabaseClient | null {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function resolveAllowListedRedirectUrl(
  req: Request,
  pathSuffix = '/',
  allowedOriginsOverride?: string
): string | undefined {
  const rawAllowed =
    allowedOriginsOverride !== undefined
      ? allowedOriginsOverride
      : (Deno.env.get('VETANOS_ALLOWED_APP_ORIGINS') ?? '');
  const allowedOrigins = rawAllowed
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const reqOrigin = (req.headers.get('origin') ?? '').trim().replace(/\/+$/, '');

  if (allowedOrigins.length > 0) {
    if (reqOrigin && allowedOrigins.includes(reqOrigin)) {
      return `${reqOrigin}${pathSuffix}`;
    }
    return `${allowedOrigins[0]}${pathSuffix}`;
  }

  if (reqOrigin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin)) {
    return `${reqOrigin}${pathSuffix}`;
  }

  return undefined;
}

export function parseAllowedAppOrigins(override?: string): string[] {
  const raw = override !== undefined ? override : (Deno.env.get('VETANOS_ALLOWED_APP_ORIGINS') ?? '');
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function buildOriginScopedCorsHeaders(
  req: Request,
  allowedOrigins: readonly string[]
): Record<string, string> | null {
  const reqOrigin = (req.headers.get('origin') ?? '').trim().replace(/\/+$/, '');
  if (!reqOrigin || !allowedOrigins.includes(reqOrigin)) {
    return null;
  }
  return {
    'Access-Control-Allow-Origin': reqOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

export function scopedJsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      'Content-Type': 'application/json',
    },
  });
}

export async function deliverAuthInvitationOrRecovery(
  adminClient: SupabaseClient,
  params: {
    email: string;
    redirectTo?: string;
    data: Record<string, unknown>;
  }
): Promise<
  | { ok: true; deliveryMethod: 'invite' | 'recovery_resend' }
  | { ok: false; code: 'USER_ALREADY_ACTIVE' | 'AUTH_INVITE_DELIVERY_FAILED'; message: string }
> {
  const cleanEmail = params.email.trim().toLowerCase();
  const { error: inviteErr } = await adminClient.auth.admin.inviteUserByEmail(cleanEmail, {
    ...(params.redirectTo ? { redirectTo: params.redirectTo } : {}),
    data: params.data,
  });

  if (!inviteErr) {
    return { ok: true, deliveryMethod: 'invite' };
  }

  const errCode = String((inviteErr as { code?: unknown }).code ?? '').toLowerCase();
  const errMsg = String(inviteErr.message ?? '').toLowerCase();
  const alreadyRegistered =
    errCode === 'email_exists' ||
    errCode === 'user_already_exists' ||
    /already been registered|already exists/i.test(errMsg);

  if (!alreadyRegistered) {
    return {
      ok: false,
      code: 'AUTH_INVITE_DELIVERY_FAILED',
      message: 'Supabase Auth invitation email could not be delivered.',
    };
  }

  const { data: existingUser } = await adminClient
    .from('users')
    .select('uid')
    .ilike('email', cleanEmail)
    .maybeSingle();

  if (existingUser) {
    return {
      ok: false,
      code: 'USER_ALREADY_ACTIVE',
      message: 'An activated VetanOS user profile already exists for this email.',
    };
  }

  const { error: resetErr } = await adminClient.auth.resetPasswordForEmail(
    cleanEmail,
    params.redirectTo ? { redirectTo: params.redirectTo } : undefined
  );
  if (resetErr) {
    return {
      ok: false,
      code: 'AUTH_INVITE_DELIVERY_FAILED',
      message: 'Existing unactivated Auth identity found, but retry email delivery failed.',
    };
  }

  return { ok: true, deliveryMethod: 'recovery_resend' };
}
