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
