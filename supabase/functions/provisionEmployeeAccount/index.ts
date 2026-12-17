import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  canCallerAssignRole,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  sanitizeDbError,
  SUPPORTED_ROLES,
  verifyCaller,
  writeAuditLog,
  type RoleCode,
} from '../_shared/auth.ts';

function generateTempPassword(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can provision accounts.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const email = String(body.email ?? '').trim().toLowerCase();
  const displayName = String(body.displayName ?? '').trim();
  const employeeId = String(body.employeeId ?? '').trim();
  const role = String(body.role ?? '').trim() as RoleCode;
  const tenantId = String(body.tenantId ?? '').trim();
  const status = body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  const rawPass = typeof body.initialPassword === 'string' ? body.initialPassword : '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return errorResponse('A valid company email address is required.', 400);
  }
  if (!displayName || displayName.length > 120) {
    return errorResponse('Display name must be between 1 and 120 characters.', 400);
  }
  if (!employeeId || !/^[a-zA-Z0-9_-]{1,64}$/.test(employeeId)) {
    return errorResponse('Invalid employeeId format.', 400);
  }
  if (!SUPPORTED_ROLES.includes(role)) {
    return errorResponse('Unsupported role.', 400);
  }
  if (tenantId !== caller.tenantId) {
    return errorResponse('Cross-tenant account provisioning is strictly prohibited.', 403);
  }
  if (!canCallerAssignRole(caller.role, role)) {
    return errorResponse(`Role ${caller.role} cannot assign role ${role}.`, 403);
  }

  const passwordGenerated = !rawPass;
  const initialPassword = rawPass || generateTempPassword();
  if (initialPassword.length < 8) {
    return errorResponse('Password must be at least 8 characters.', 400);
  }

  const { data: createdAuth, error: authErr } = await adminClient.auth.admin.createUser({
    email,
    password: initialPassword,
    email_confirm: status === 'ACTIVE',
    ban_duration: status === 'INACTIVE' ? '876000h' : 'none',
    user_metadata: { display_name: displayName },
  });

  if (authErr || !createdAuth.user) {
    const isDup = /already|exists|registered/i.test(authErr?.message ?? '');
    return errorResponse(
      isDup ? 'An account with this company email already exists.' : 'Unable to create authentication user.',
      isDup ? 409 : 400
    );
  }

  const newUid = createdAuth.user.id;
  const { error: insertErr } = await adminClient.from('users').insert({
    uid: newUid,
    email,
    display_name: displayName,
    tenant_id: caller.tenantId,
    employee_id: employeeId,
    role,
    status,
  });

  if (insertErr) {
    await adminClient.auth.admin.deleteUser(newUid);
    const safe = sanitizeDbError(insertErr, 'Failed to create user profile.');
    return errorResponse(safe.message, safe.status);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'USER_ACCOUNT_PROVISIONED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'users',
      targetResourceId: newUid,
      targetEmployeeId: employeeId,
      metadata: { assignedRole: role, status },
    });
  } catch (auditErr) {
    console.error('[provisionEmployeeAccount] audit write failed:', auditErr);
    return auditFailureResponse('Account provisioning', 'users', newUid);
  }

  return jsonResponse({
    uid: newUid,
    email,
    displayName,
    tenantId: caller.tenantId,
    employeeId,
    role,
    status,
    initialPassword,
    passwordGenerated,
  });
});
