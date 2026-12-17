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
