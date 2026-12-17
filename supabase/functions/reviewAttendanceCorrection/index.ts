import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { mapCorrectionRow } from '../_shared/ist.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role) && caller.role !== 'MANAGER') {
    return errorResponse('Only Managers or HR/Tenant Administrators can review attendance corrections.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const correctionId = String(body.correctionId ?? '').trim();
  const decision = String(body.decision ?? '').trim();
  const reviewReason = typeof body.reviewReason === 'string' && body.reviewReason.trim() ? body.reviewReason.trim() : null;

  if (!correctionId) return errorResponse('correctionId is required.', 400);
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    return errorResponse('decision must be APPROVED or REJECTED.', 400);
  }

  const { data: corr, error: fetchErr } = await adminClient
    .from('attendance_corrections')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('correction_id', correctionId)
    .maybeSingle();

  if (fetchErr || !corr) return errorResponse('Attendance correction not found.', 404);
  if (corr.requester_uid === caller.uid || corr.employee_id === caller.employeeId) {
    return errorResponse('Self-approval of attendance corrections is prohibited.', 403);
  }
  if (corr.status !== 'PENDING') {
    return errorResponse(`Correction is already ${corr.status}.`, 400);
  }

  if (caller.role === 'MANAGER') {
    const { data: emp } = await adminClient
      .from('employees')
      .select('manager_id')
      .eq('tenant_id', caller.tenantId)
      .eq('employee_id', corr.employee_id)
      .maybeSingle();
    if (!emp || emp.manager_id !== caller.employeeId) {
      return errorResponse('Managers can only review corrections for their direct reports.', 403);
    }
  }

  let appliedSnapshot = null;
  if (decision === 'APPROVED') {
    const inMs = new Date(corr.requested_check_in_at).getTime();
    const outMs = new Date(corr.requested_check_out_at).getTime();
    const workedMinutes = Math.max(0, Math.round((outMs - inMs) / 60000));

    appliedSnapshot = {
      checkInAt: corr.requested_check_in_at,
      checkOutAt: corr.requested_check_out_at,
      workedMinutes,
      attendanceStatus: corr.requested_status,
      checkInState: 'CHECKED_OUT',
    };
  }

  // Atomically claim PENDING status before mutating attendance_records to prevent TOCTOU races
  const { data: updated, error: updErr } = await adminClient
    .from('attendance_corrections')
    .update({
      status: decision,
      reviewed_by_uid: caller.uid,
      reviewed_by_role: caller.role,
      reviewed_at: new Date().toISOString(),
      review_reason: reviewReason,
      applied_snapshot: appliedSnapshot,
    })
    .eq('id', corr.id)
    .eq('tenant_id', caller.tenantId)
    .eq('status', 'PENDING')
    .select('*')
    .maybeSingle();

  if (updErr) return errorResponse('Unable to update attendance correction.', 500);
  if (!updated) return errorResponse('Correction has already been reviewed.', 409);

  if (decision === 'APPROVED' && appliedSnapshot) {
    const { data: existingAtt } = await adminClient
      .from('attendance_records')
      .select('id')
      .eq('tenant_id', caller.tenantId)
      .eq('attendance_id', corr.attendance_id)
      .maybeSingle();

    if (existingAtt) {
      const { error: attUpdErr } = await adminClient
        .from('attendance_records')
        .update({
          check_in_at: corr.requested_check_in_at,
          check_out_at: corr.requested_check_out_at,
          worked_minutes: appliedSnapshot.workedMinutes,
          attendance_status: corr.requested_status,
          check_in_state: 'CHECKED_OUT',
          source: 'CORRECTION_APPROVED',
          latest_correction_id: correctionId,
          latest_correction_status: 'APPROVED',
          updated_by_uid: caller.uid,
        })
        .eq('id', existingAtt.id)
        .eq('tenant_id', caller.tenantId);
      if (attUpdErr) return errorResponse('Correction claimed, but failed to update attendance record.', 500);
    } else {
      const { error: attInsErr } = await adminClient.from('attendance_records').insert({
        attendance_id: corr.attendance_id,
        tenant_id: caller.tenantId,
        employee_id: corr.employee_id,
        user_uid: corr.requester_uid,
        work_date: corr.work_date,
        check_in_at: corr.requested_check_in_at,
        check_out_at: corr.requested_check_out_at,
        worked_minutes: appliedSnapshot.workedMinutes,
        attendance_status: corr.requested_status,
        check_in_state: 'CHECKED_OUT',
        source: 'CORRECTION_APPROVED',
        latest_correction_id: correctionId,
        latest_correction_status: 'APPROVED',
        created_by_uid: caller.uid,
        updated_by_uid: caller.uid,
      });
      if (attInsErr) return errorResponse('Correction claimed, but failed to insert attendance record.', 500);
    }
  } else {
    await adminClient
      .from('attendance_records')
      .update({
        latest_correction_id: correctionId,
        latest_correction_status: 'REJECTED',
        updated_by_uid: caller.uid,
      })
      .eq('tenant_id', caller.tenantId)
      .eq('attendance_id', corr.attendance_id);
  }

  await adminClient.from('attendance_approval_history').insert({
    tenant_id: caller.tenantId,
    correction_id: correctionId,
    actor_uid: caller.uid,
    actor_role: caller.role,
    action: decision,
    comment: reviewReason,
    snapshot: appliedSnapshot ?? corr.original_snapshot,
  });

  await writeAuditLog(adminClient, {
    tenantId: caller.tenantId,
    eventType: `ATTENDANCE_CORRECTION_${decision}`,
    outcome: 'SUCCESS',
    actorUid: caller.uid,
    actorRole: caller.role,
    actorEmployeeId: caller.employeeId,
    targetResourceType: 'attendance_corrections',
    targetResourceId: correctionId,
    targetEmployeeId: corr.employee_id,
    metadata: { workDate: corr.work_date, decision },
  });

  return jsonResponse(mapCorrectionRow(updated));
});
