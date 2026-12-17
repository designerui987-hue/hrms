import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { auditFailureResponse, errorResponse, handleCorsAndMethod, jsonResponse, sanitizeDbError, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { getServerIstDate, getServerIstMinutesOfDay, mapAttendanceRow } from '../_shared/ist.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    return errorResponse('Cross-tenant check-in is prohibited.', 403);
  }
  if (body.employeeId && String(body.employeeId).trim() !== caller.employeeId) {
    return errorResponse('You can only check in for your own employee account.', 403);
  }

  const now = new Date();
  const workDate = getServerIstDate(now);
  if (body.expectedWorkDate && String(body.expectedWorkDate).trim() !== workDate) {
    return errorResponse(`Work date mismatch. Server IST date is ${workDate}.`, 400);
  }

  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(body.idempotencyKey)
      ? body.idempotencyKey
      : null;

  const attendanceId = `${caller.tenantId}__${caller.employeeId}__${workDate}`;

  const { data: existing } = await adminClient
    .from('attendance_records')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', caller.employeeId)
    .eq('work_date', workDate)
    .maybeSingle();

  if (existing) {
    if (idempotencyKey && existing.check_in_idempotency_key === idempotencyKey) {
      return jsonResponse({ record: mapAttendanceRow(existing), idempotentReplay: true });
    }
    return errorResponse('Already checked in for today.', 409);
  }

  // Determine shift & late status from tenant default shift
  const { data: shift } = await adminClient
    .from('shifts')
    .select('id, start_time_ist, grace_minutes')
    .eq('tenant_id', caller.tenantId)
    .eq('is_default', true)
    .maybeSingle();

  let isLate = false;
  if (shift?.start_time_ist) {
    const [hh, mm] = String(shift.start_time_ist).split(':').map(Number);
    const shiftStartMin = hh * 60 + mm + Number(shift.grace_minutes ?? 15);
    isLate = getServerIstMinutesOfDay(now) > shiftStartMin;
  }

  const nowIso = now.toISOString();
  const status = isLate ? 'LATE' : 'PRESENT';

  const { data: inserted, error: insErr } = await adminClient
    .from('attendance_records')
    .insert({
      attendance_id: attendanceId,
      tenant_id: caller.tenantId,
      employee_id: caller.employeeId,
      user_uid: caller.uid,
      shift_id: shift?.id ?? null,
      work_date: workDate,
      check_in_at: nowIso,
      worked_minutes: 0,
      attendance_status: status,
      check_in_state: 'CHECKED_IN',
      is_late: isLate,
      source: 'WEB_SELF_SERVICE',
      check_in_idempotency_key: idempotencyKey,
      created_by_uid: caller.uid,
      updated_by_uid: caller.uid,
    })
    .select('*')
    .single();

  if (insErr || !inserted) {
    const safe = sanitizeDbError(insErr, 'Unable to record check-in.');
    return errorResponse(safe.message, safe.status);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'ATTENDANCE_CHECK_IN',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'attendance_records',
      targetResourceId: attendanceId,
      targetEmployeeId: caller.employeeId,
      metadata: { workDate, status, isLate },
    });
  } catch (auditErr) {
    console.error('[attendanceCheckIn] audit write failed:', auditErr);
    return auditFailureResponse('Attendance check-in', 'attendance_records', attendanceId);
  }

  return jsonResponse({ record: mapAttendanceRow(inserted), idempotentReplay: false });
});
