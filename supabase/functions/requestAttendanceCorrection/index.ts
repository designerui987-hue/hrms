import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { auditFailureResponse, errorResponse, handleCorsAndMethod, jsonResponse, sanitizeDbError, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { isValidIsoDate, isValidIstTime, istDateAndTimeToUtcIso, mapCorrectionRow } from '../_shared/ist.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    return errorResponse('Cross-tenant attendance correction is prohibited.', 403);
  }
  if (body.employeeId && String(body.employeeId).trim() !== caller.employeeId) {
    return errorResponse('You can only request corrections for your own attendance.', 403);
  }

  const workDate = String(body.workDate ?? '').trim();
  const checkInTime = String(body.requestedCheckInTimeIst ?? '').trim();
  const checkOutTime = String(body.requestedCheckOutTimeIst ?? '').trim();
  const requestedStatus = String(body.requestedStatus ?? 'PRESENT').trim();
  const reason = String(body.reason ?? '').trim();

  if (!isValidIsoDate(workDate)) return errorResponse('Valid workDate (YYYY-MM-DD) is required.', 400);
  if (!isValidIstTime(checkInTime) || !isValidIstTime(checkOutTime)) {
    return errorResponse('Valid IST 24h times (HH:mm) are required.', 400);
  }
  if (!['PRESENT', 'LATE', 'HALF_DAY'].includes(requestedStatus)) {
    return errorResponse('Invalid requestedStatus.', 400);
  }
  if (reason.length < 3 || reason.length > 500) {
    return errorResponse('Reason must be between 3 and 500 characters.', 400);
  }

  const requestedCheckInAt = istDateAndTimeToUtcIso(workDate, checkInTime);
  const requestedCheckOutAt = istDateAndTimeToUtcIso(workDate, checkOutTime);
  if (new Date(requestedCheckOutAt).getTime() <= new Date(requestedCheckInAt).getTime()) {
    return errorResponse('Requested check-out time must be after check-in time.', 400);
  }

  const attendanceId = `${caller.tenantId}__${caller.employeeId}__${workDate}`;
  const { data: existingAtt } = await adminClient
    .from('attendance_records')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', caller.employeeId)
    .eq('work_date', workDate)
    .maybeSingle();

  const { data: pendingCorr } = await adminClient
    .from('attendance_corrections')
    .select('correction_id')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', caller.employeeId)
    .eq('work_date', workDate)
    .eq('status', 'PENDING')
    .maybeSingle();

  if (pendingCorr) {
    return errorResponse('A pending correction already exists for this work date.', 409);
  }

  const originalSnapshot = existingAtt
    ? {
        checkInAt: existingAtt.check_in_at,
        checkOutAt: existingAtt.check_out_at,
        workedMinutes: existingAtt.worked_minutes,
        attendanceStatus: existingAtt.attendance_status,
        checkInState: existingAtt.check_in_state,
      }
    : {
        checkInAt: null,
        checkOutAt: null,
        workedMinutes: 0,
        attendanceStatus: 'ABSENT',
        checkInState: 'NOT_CHECKED_IN',
      };

  const correctionId = `corr_${crypto.randomUUID().replace(/-/g, '')}`;

  const { data: inserted, error: insErr } = await adminClient
    .from('attendance_corrections')
    .insert({
      correction_id: correctionId,
      attendance_id: attendanceId,
      tenant_id: caller.tenantId,
      employee_id: caller.employeeId,
      requester_uid: caller.uid,
      work_date: workDate,
      original_snapshot: originalSnapshot,
      requested_check_in_at: requestedCheckInAt,
      requested_check_out_at: requestedCheckOutAt,
      requested_status: requestedStatus,
      reason,
      status: 'PENDING',
    })
    .select('*')
    .single();

  if (insErr || !inserted) {
    const safe = sanitizeDbError(insErr, 'Failed to submit attendance correction.');
    return errorResponse(safe.message, safe.status);
  }

  if (existingAtt) {
    await adminClient
      .from('attendance_records')
      .update({
        latest_correction_id: correctionId,
        latest_correction_status: 'PENDING',
        updated_by_uid: caller.uid,
      })
      .eq('id', existingAtt.id);
  }

  await adminClient.from('attendance_approval_history').insert({
    tenant_id: caller.tenantId,
    correction_id: correctionId,
    actor_uid: caller.uid,
    actor_role: caller.role,
    action: 'SUBMITTED',
    comment: reason,
  });

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'ATTENDANCE_CORRECTION_SUBMITTED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'attendance_corrections',
      targetResourceId: correctionId,
      targetEmployeeId: caller.employeeId,
      metadata: { workDate, requestedStatus },
    });
  } catch (auditErr) {
    console.error('[requestAttendanceCorrection] audit write failed:', auditErr);
    return auditFailureResponse('Attendance correction submission', 'attendance_corrections', correctionId);
  }

  return jsonResponse(mapCorrectionRow(inserted));
});
