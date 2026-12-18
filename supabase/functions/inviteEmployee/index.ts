import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  canCallerAssignRole,
  deliverAuthInvitationOrRecovery,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  resolveAllowListedRedirectUrl,
  sanitizeDbError,
  SUPPORTED_ROLES,
  verifyCaller,
  writeAuditLog,
  type RoleCode,
} from '../_shared/auth.ts';

function toDto(row: Record<string, unknown>) {
  return {
    invitationId: row.id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    workEmail: row.email,
    role: row.role,
    status: row.status,
    expiresAt: row.expires_at,
    sentAt: row.sent_at ?? null,
    attemptCount: row.attempt_count ?? 1,
    acceptedAt: row.accepted_at ?? null,
    revokedAt: row.revoked_at ?? null,
    lastErrorCode: row.last_error_code ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can invite employees.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const employeeId = String(body.employeeId ?? '').trim();
  const role = String(body.role ?? '').trim() as RoleCode;

  if (!employeeId || !/^[a-zA-Z0-9_-]{1,64}$/.test(employeeId)) {
    return errorResponse('Invalid employeeId.', 400);
  }
  if (!SUPPORTED_ROLES.includes(role) || !canCallerAssignRole(caller.role, role)) {
    return errorResponse(`Role ${caller.role} cannot invite with role ${role}.`, 403);
  }

  const { data: emp, error: empErr } = await adminClient
    .from('employees')
    .select('employee_id, work_email, user_uid, display_name')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', employeeId)
    .maybeSingle();

  if (empErr || !emp) {
    return errorResponse('Employee record not found in your tenant.', 404);
  }
  if (emp.user_uid) {
    return errorResponse('This employee already has a linked user account.', 409);
  }

  const { data: existingInv } = await adminClient
    .from('invitations')
    .select('id, status, expires_at, attempt_count')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', employeeId)
    .in('status', ['INVITED', 'FAILED', 'EXPIRED'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (
    existingInv &&
    existingInv.status === 'INVITED' &&
    new Date(String(existingInv.expires_at)).getTime() > Date.now()
  ) {
    return errorResponse('An active invitation already exists for this employee.', 409);
  }

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date().toISOString();

  const { data: inviteRow, error: insErr } = existingInv
    ? await adminClient
        .from('invitations')
        .update({
          email: emp.work_email,
          role,
          status: 'INVITED',
          invited_by_uid: caller.uid,
          expires_at: expiresAt,
          sent_at: nowIso,
          attempt_count: Number(existingInv.attempt_count ?? 1) + 1,
          last_error_code: null,
        })
        .eq('id', existingInv.id)
        .eq('tenant_id', caller.tenantId)
        .select('*')
        .single()
    : await adminClient
        .from('invitations')
        .insert({
          tenant_id: caller.tenantId,
          employee_id: employeeId,
          email: emp.work_email,
          role,
          status: 'INVITED',
          invited_by_uid: caller.uid,
          expires_at: expiresAt,
          sent_at: nowIso,
          attempt_count: 1,
        })
        .select('*')
        .single();

  if (insErr || !inviteRow) {
    const safe = sanitizeDbError(insErr, 'Failed to create invitation.');
    return errorResponse(safe.message, safe.status);
  }

  const redirectTo = resolveAllowListedRedirectUrl(req, '/?mode=activate');
  const delivery = await deliverAuthInvitationOrRecovery(adminClient, {
    email: String(emp.work_email),
    redirectTo,
    data: {
      tenant_id: caller.tenantId,
      employee_id: employeeId,
      role,
      display_name: emp.display_name,
    },
  });

  if (!delivery.ok) {
    await adminClient
      .from('invitations')
      .update({
        status: 'FAILED',
        last_error_code: delivery.code,
      })
      .eq('id', inviteRow.id)
      .eq('tenant_id', caller.tenantId);

    try {
      await writeAuditLog(adminClient, {
        tenantId: caller.tenantId,
        eventType: 'EMPLOYEE_INVITED',
        outcome: 'FAILED',
        actorUid: caller.uid,
        actorRole: caller.role,
        actorEmployeeId: caller.employeeId,
        targetResourceType: 'invitations',
        targetResourceId: inviteRow.id,
        targetEmployeeId: employeeId,
        metadata: { assignedRole: role, reasonCode: delivery.code },
      });
    } catch {
      // ignore secondary audit error on failed delivery
    }

    return errorResponse(
      delivery.code === 'USER_ALREADY_ACTIVE'
        ? delivery.message
        : 'Invitation record was saved as FAILED because the Supabase Auth invitation email could not be delivered. You may retry using Resend Invitation.',
      delivery.code === 'USER_ALREADY_ACTIVE' ? 409 : 502
    );
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'EMPLOYEE_INVITED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'invitations',
      targetResourceId: inviteRow.id,
      targetEmployeeId: employeeId,
      metadata: { assignedRole: role },
    });
  } catch (auditErr) {
    console.error('[inviteEmployee] audit write failed:', auditErr);
    return auditFailureResponse('Employee invitation', 'invitations', String(inviteRow.id));
  }

  return jsonResponse(toDto(inviteRow as Record<string, unknown>));
});
