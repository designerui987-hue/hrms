import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { auditFailureResponse, errorResponse, handleCorsAndMethod, jsonResponse, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { getServerIstDate, isValidIsoDate, mapAttendanceRow } from '../_shared/ist.ts';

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
    return errorResponse('Cross-tenant check-out is prohibited.', 403);
  }
  if (body.employeeId && String(body.employeeId).trim() !== caller.employeeId) {
    return errorResponse('You can only check out for your own employee account.', 403);
  }

  const now = new Date();
  const workDate =
    body.workDate && isValidIsoDate(body.workDate) ? body.workDate : getServerIstDate(now);

  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(body.idempotencyKey)
      ? body.idempotencyKey
      : null;

  const { data: existing, error: fetchErr } = await adminClient
    .from('attendance_records')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', caller.employeeId)
    .eq('work_date', workDate)
    .maybeSingle();

  if (fetchErr || !existing) {
    return errorResponse('No open check-in found for this work date.', 404);
  }

  if (existing.check_in_state === 'CHECKED_OUT') {
    if (idempotencyKey && existing.check_out_idempotency_key === idempotencyKey) {
      return jsonResponse({ record: mapAttendanceRow(existing), idempotentReplay: true });
    }
    return errorResponse('Already checked out for this work date.', 409);
  }

  if (existing.check_in_state !== 'CHECKED_IN' || !existing.check_in_at) {
    return errorResponse('Cannot check out without an active check-in.', 400);
  }

  const checkInMs = new Date(existing.check_in_at).getTime();
  const workedMinutes = Math.max(0, Math.round((now.getTime() - checkInMs) / 60000));
  const nowIso = now.toISOString();

  const { data: updated, error: updErr } = await adminClient
    .from('attendance_records')
    .update({
      check_out_at: nowIso,
      worked_minutes: workedMinutes,
      check_in_state: 'CHECKED_OUT',
      is_early_departure: workedMinutes < 240,
      check_out_idempotency_key: idempotencyKey,
      updated_by_uid: caller.uid,
    })
    .eq('id', existing.id)
    .eq('tenant_id', caller.tenantId)
    .select('*')
    .single();

  if (updErr || !updated) {
    return errorResponse('Unable to record check-out.', 400);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'ATTENDANCE_CHECK_OUT',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'attendance_records',
      targetResourceId: existing.attendance_id,
      targetEmployeeId: caller.employeeId,
      metadata: { workDate, workedMinutes },
    });
  } catch (auditErr) {
    console.error('[attendanceCheckOut] audit write failed:', auditErr);
    return auditFailureResponse('Attendance check-out', 'attendance_records', existing.attendance_id);
  }

  return jsonResponse({ record: mapAttendanceRow(updated), idempotentReplay: false });
});
