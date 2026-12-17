import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  sanitizeDbError,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { mapLeaveBalanceRow, mapLeaveRequestRow } from '../_shared/leaveMappers.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role) && caller.role !== 'MANAGER') {
    return errorResponse('Only Managers or HR/Tenant Administrators can review leave requests.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const leaveId = String(body.leaveId ?? '').trim();
  const decision = String(body.decision ?? '').trim();
  const reviewComment =
    typeof body.reviewComment === 'string' && body.reviewComment.trim() ? body.reviewComment.trim() : null;

  if (!leaveId) return errorResponse('leaveId is required.', 400);
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    return errorResponse('decision must be APPROVED or REJECTED.', 400);
  }

  const { data: leaveRow, error: fetchErr } = await adminClient
    .from('leave_requests')
    .select('employee_id, requester_uid')
    .eq('tenant_id', caller.tenantId)
    .eq('leave_id', leaveId)
    .maybeSingle();

  if (fetchErr || !leaveRow) return errorResponse('Leave request not found.', 404);
  if (leaveRow.requester_uid === caller.uid || leaveRow.employee_id === caller.employeeId) {
    return errorResponse('Self-approval or self-rejection of leave requests is prohibited.', 403);
  }

  if (caller.role === 'MANAGER') {
    const { data: emp } = await adminClient
      .from('employees')
      .select('manager_id')
      .eq('tenant_id', caller.tenantId)
      .eq('employee_id', leaveRow.employee_id)
      .maybeSingle();
    if (!emp || emp.manager_id !== caller.employeeId) {
      return errorResponse('Managers can only review leave requests for their direct reports.', 403);
    }
  }

  const { data: rpcRes, error: rpcErr } = await adminClient.rpc('rpc_review_leave_atomic', {
    p_tenant_id: caller.tenantId,
    p_leave_id: leaveId,
    p_reviewer_uid: caller.uid,
    p_reviewer_role: caller.role,
    p_decision: decision,
    p_comment: reviewComment,
  });

  if (rpcErr || !rpcRes) {
    const safe = sanitizeDbError(rpcErr, 'Unable to review leave request.');
    return errorResponse(safe.message, safe.status);
  }

  const reqDto = mapLeaveRequestRow(rpcRes.request as Record<string, unknown>);
  const balDto = rpcRes.balance ? mapLeaveBalanceRow(rpcRes.balance as Record<string, unknown>) : null;

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: `LEAVE_${decision}`,
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'leave_requests',
      targetResourceId: leaveId,
      targetEmployeeId: String(reqDto.employeeId),
      metadata: { decision, days: Number(reqDto.days), leaveType: String(reqDto.leaveType) },
    });
  } catch (auditErr) {
    console.error('[reviewLeaveRequest] audit write failed:', auditErr);
    return auditFailureResponse('Leave review', 'leave_requests', leaveId);
  }

  return jsonResponse({ request: reqDto, balance: balDto });
});
