import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  isHrOrAdmin,
  jsonResponse,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { mapLeaveBalanceRow, mapLeaveRequestRow } from '../_shared/leaveMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const leaveId = String(body.leaveId ?? '').trim();
  const reason =
    typeof body.cancellationReason === 'string' && body.cancellationReason.trim()
      ? body.cancellationReason.trim()
      : null;

  if (!leaveId) return errorResponse('leaveId is required.', 400);

  const { data: leaveRow, error: fetchErr } = await adminClient
    .from('leave_requests')
    .select('employee_id, requester_uid')
    .eq('tenant_id', caller.tenantId)
    .eq('leave_id', leaveId)
    .maybeSingle();

  if (fetchErr || !leaveRow) return errorResponse('Leave request not found.', 404);

  const isOwner = leaveRow.requester_uid === caller.uid || leaveRow.employee_id === caller.employeeId;
  if (!isOwner && !isHrOrAdmin(caller.role)) {
    return errorResponse('You are not authorized to cancel this leave request.', 403);
  }

  const { data: rpcRes, error: rpcErr } = await adminClient.rpc('rpc_cancel_leave_atomic', {
    p_tenant_id: caller.tenantId,
    p_leave_id: leaveId,
    p_actor_uid: caller.uid,
    p_actor_role: caller.role,
    p_reason: reason,
  });

  if (rpcErr || !rpcRes) {
    const msg = rpcErr?.message ?? 'Unable to cancel leave request.';
    if (msg.includes('INVALID_LEAVE_STATE_TRANSITION')) {
      return errorResponse('Only PENDING or APPROVED leave requests can be cancelled.', 409);
    }
    return errorResponse(msg, 400);
  }

  const reqDto = mapLeaveRequestRow(rpcRes.request as Record<string, unknown>);
  const balDto = rpcRes.balance ? mapLeaveBalanceRow(rpcRes.balance as Record<string, unknown>) : null;

  await writeAuditLog(adminClient, {
    tenantId: caller.tenantId,
    eventType: 'LEAVE_CANCELLED',
    outcome: 'SUCCESS',
    actorUid: caller.uid,
    actorRole: caller.role,
    actorEmployeeId: caller.employeeId,
    targetResourceType: 'leave_requests',
    targetResourceId: leaveId,
    targetEmployeeId: String(reqDto.employeeId),
    metadata: { days: Number(reqDto.days), leaveType: String(reqDto.leaveType) },
  });

  return jsonResponse({ request: reqDto, balance: balDto });
});
