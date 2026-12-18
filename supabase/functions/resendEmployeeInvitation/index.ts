import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  deliverAuthInvitationOrRecovery,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  resolveAllowListedRedirectUrl,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can resend invitations.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const invitationId = String(body.invitationId ?? '').trim();
  if (!invitationId) return errorResponse('invitationId is required.', 400);

  const { data: inv, error: fetchErr } = await adminClient
    .from('invitations')
    .select('*')
    .eq('id', invitationId)
    .eq('tenant_id', caller.tenantId)
    .maybeSingle();

  if (fetchErr || !inv) return errorResponse('Invitation not found.', 404);
  if (inv.status === 'ACCEPTED' || inv.status === 'REVOKED') {
    return errorResponse(`Cannot resend invitation in status ${inv.status}.`, 400);
  }

  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: updated, error: updErr } = await adminClient
    .from('invitations')
    .update({
      status: 'INVITED',
      sent_at: nowIso,
      expires_at: expiresAt,
      attempt_count: (inv.attempt_count ?? 1) + 1,
      last_error_code: null,
    })
    .eq('id', invitationId)
    .eq('tenant_id', caller.tenantId)
    .select('*')
    .single();

  if (updErr || !updated) return errorResponse('Unable to resend invitation.', 400);

  const redirectTo = resolveAllowListedRedirectUrl(req, '/?mode=activate');
  const delivery = await deliverAuthInvitationOrRecovery(adminClient, {
    email: String(updated.email),
    redirectTo,
    data: {
      tenant_id: caller.tenantId,
      employee_id: updated.employee_id,
      role: updated.role,
    },
  });

  if (!delivery.ok) {
    await adminClient
      .from('invitations')
      .update({
        status: 'FAILED',
        last_error_code: delivery.code,
      })
      .eq('id', invitationId)
      .eq('tenant_id', caller.tenantId);
    return errorResponse(
      delivery.code === 'USER_ALREADY_ACTIVE'
        ? delivery.message
        : 'Failed to deliver Supabase Auth invitation email. Invitation marked FAILED for safe retry.',
      delivery.code === 'USER_ALREADY_ACTIVE' ? 409 : 502
    );
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'EMPLOYEE_INVITATION_RESENT',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'invitations',
      targetResourceId: invitationId,
      targetEmployeeId: updated.employee_id,
    });
  } catch (auditErr) {
    console.error('[resendEmployeeInvitation] audit write failed:', auditErr);
    return auditFailureResponse('Invitation resend', 'invitations', invitationId);
  }

  return jsonResponse({
    invitationId: updated.id,
    tenantId: updated.tenant_id,
    employeeId: updated.employee_id,
    workEmail: updated.email,
    role: updated.role,
    status: updated.status,
    expiresAt: updated.expires_at,
    sentAt: updated.sent_at ?? null,
    attemptCount: updated.attempt_count ?? 1,
    acceptedAt: updated.accepted_at ?? null,
    revokedAt: updated.revoked_at ?? null,
    lastErrorCode: updated.last_error_code ?? null,
    createdAt: updated.created_at,
    updatedAt: updated.updated_at,
  });
});
