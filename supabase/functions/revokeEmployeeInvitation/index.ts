import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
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
    return errorResponse('Only HR/Tenant Administrators can revoke invitations.', 403);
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
  if (inv.status === 'ACCEPTED') {
    return errorResponse('Cannot revoke an already accepted invitation.', 400);
  }

  const { data: updated, error: updErr } = await adminClient
    .from('invitations')
    .update({ status: 'REVOKED', revoked_at: new Date().toISOString() })
    .eq('id', invitationId)
    .eq('tenant_id', caller.tenantId)
    .select('*')
    .single();

  if (updErr || !updated) return errorResponse('Unable to revoke invitation.', 400);

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'EMPLOYEE_INVITATION_REVOKED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'invitations',
      targetResourceId: invitationId,
      targetEmployeeId: updated.employee_id,
    });
  } catch (auditErr) {
    console.error('[revokeEmployeeInvitation] audit write failed:', auditErr);
    return auditFailureResponse('Invitation revocation', 'invitations', invitationId);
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
