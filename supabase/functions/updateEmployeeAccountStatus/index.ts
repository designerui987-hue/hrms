import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  canCallerAssignRole,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  sanitizeDbError,
  verifyCaller,
  writeAuditLog,
  type RoleCode,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can update account status.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const targetUid = String(body.targetUid ?? '').trim();
  const nextStatus = String(body.nextStatus ?? '').trim();
  if (!targetUid) {
    return errorResponse('targetUid is required.', 400);
  }
  if (!['ACTIVE', 'INACTIVE', 'SUSPENDED'].includes(nextStatus)) {
    return errorResponse('Invalid nextStatus.', 400);
  }
  if (targetUid === caller.uid) {
    return errorResponse('You cannot change your own account status.', 403);
  }

  const { data: target, error: targetErr } = await adminClient
    .from('users')
    .select('uid, email, display_name, tenant_id, employee_id, role, status')
    .eq('uid', targetUid)
    .maybeSingle();

  if (targetErr || !target) {
    return errorResponse('Target user profile not found.', 404);
  }
  if (target.tenant_id !== caller.tenantId) {
    return errorResponse('Cross-tenant account management is prohibited.', 403);
  }
  if (!canCallerAssignRole(caller.role, target.role as RoleCode)) {
    return errorResponse(`Role ${caller.role} cannot manage ${target.role}.`, 403);
  }

  const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 240) : '';

  const { data: guarded, error: guardErr } = await adminClient.rpc('rpc_guard_account_status_change', {
    p_tenant_id: caller.tenantId,
    p_target_uid: targetUid,
    p_next_status: nextStatus,
  });

  if (guardErr || !guarded) {
    const safe = sanitizeDbError(guardErr, 'Failed to update profile status.', 400);
    return errorResponse(safe.message, safe.status);
  }

  const authDisabled = nextStatus !== 'ACTIVE';
  const { error: authErr } = await adminClient.auth.admin.updateUserById(targetUid, {
    ban_duration: authDisabled ? '876000h' : 'none',
  });
  if (authErr) {
    // Compensate profile status back to previous status
    await adminClient.rpc('rpc_guard_account_status_change', {
      p_tenant_id: caller.tenantId,
      p_target_uid: targetUid,
      p_next_status: target.status,
    });
    return errorResponse('Failed to update authentication status.', 400);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'USER_ACCOUNT_STATUS_UPDATED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'users',
      targetResourceId: targetUid,
      targetEmployeeId: target.employee_id,
      metadata: {
        previousStatus: target.status,
        nextStatus,
        authDisabled,
        refreshBlockedViaBan: authDisabled,
        ...(reason ? { reason } : {}),
      },
    });
  } catch (auditErr) {
    console.error('[updateEmployeeAccountStatus] audit write failed:', auditErr);
    return auditFailureResponse('Account status update', 'users', targetUid);
  }

  return jsonResponse({
    uid: target.uid,
    email: target.email,
    displayName: target.display_name,
    tenantId: target.tenant_id,
    employeeId: target.employee_id,
    role: target.role,
    previousStatus: target.status,
    status: nextStatus,
    authDisabled,
    refreshSessionsRevoked: false,
    refreshBlockedViaBan: authDisabled,
    immediateAccessBlocked: authDisabled,
    accessTokenNote: authDisabled
      ? 'Sign-in and token refresh are blocked immediately via Auth ban; all Edge Functions and RLS queries reject INACTIVE/SUSPENDED profiles immediately even before existing access tokens expire.'
      : 'Account reactivated and Auth ban cleared.',
  });
});
