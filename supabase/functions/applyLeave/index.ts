import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, jsonResponse, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { countWorkingDaysExcludingHolidays, isValidIsoDate } from '../_shared/ist.ts';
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

  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    return errorResponse('Cross-tenant leave application is prohibited.', 403);
  }
  if (body.employeeId && String(body.employeeId).trim() !== caller.employeeId) {
    return errorResponse('You can only apply leave for your own employee account.', 403);
  }

  const leaveType = String(body.leaveType ?? '').trim().toUpperCase();
  const fromDate = String(body.fromDate ?? '').trim();
  const toDate = String(body.toDate ?? '').trim();
  const dayUnit = body.dayUnit === 'HALF_DAY' ? 'HALF_DAY' : 'FULL_DAY';
  const halfDaySession = dayUnit === 'HALF_DAY' ? String(body.halfDaySession ?? 'FIRST_HALF') : null;
  const reason = String(body.reason ?? '').trim();
  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(body.idempotencyKey)
      ? body.idempotencyKey
      : null;

  if (!isValidIsoDate(fromDate) || !isValidIsoDate(toDate) || toDate < fromDate) {
    return errorResponse('Valid fromDate and toDate (toDate >= fromDate) are required.', 400);
  }
  if (dayUnit === 'HALF_DAY' && fromDate !== toDate) {
    return errorResponse('Half-day leave must have matching fromDate and toDate.', 400);
  }
  if (dayUnit === 'HALF_DAY' && halfDaySession !== 'FIRST_HALF' && halfDaySession !== 'SECOND_HALF') {
    return errorResponse('Invalid halfDaySession.', 400);
  }
  if (reason.length < 3 || reason.length > 500) {
    return errorResponse('Reason must be between 3 and 500 characters.', 400);
  }

  // Validate leave type against tenant leave_types (fallback to PL/CL/SL/CO if tenant hasn't customized)
  const { data: ltRow } = await adminClient
    .from('leave_types')
    .select('code, allow_half_day, allow_negative_balance, is_active')
    .eq('tenant_id', caller.tenantId)
    .eq('code', leaveType)
    .maybeSingle();

  if (ltRow && !ltRow.is_active) {
    return errorResponse(`Leave type ${leaveType} is inactive.`, 400);
  }
  if (!ltRow && !['PL', 'CL', 'SL', 'CO'].includes(leaveType)) {
    return errorResponse(`Invalid leave type: ${leaveType}.`, 400);
  }
  if (dayUnit === 'HALF_DAY' && ltRow && !ltRow.allow_half_day) {
    return errorResponse(`Half-day leave is not permitted for ${leaveType}.`, 400);
  }

  // Compute working days server-side excluding weekends and non-optional holidays
  const { data: holidays } = await adminClient
    .from('tenant_holidays')
    .select('date, optional')
    .eq('tenant_id', caller.tenantId)
    .gte('date', fromDate)
    .lte('date', toDate);

  const mandatoryHolidays = new Set(
    (holidays ?? []).filter((h) => !h.optional).map((h) => String(h.date))
  );

  const workingDays = countWorkingDaysExcludingHolidays(fromDate, toDate, mandatoryHolidays);
  const days = dayUnit === 'HALF_DAY' ? (workingDays > 0 ? 0.5 : 0) : workingDays;
  if (days <= 0) {
    return errorResponse('Selected date range contains zero working days.', 400);
  }

  const leaveYear = Number(fromDate.slice(0, 4));
  const allowNegative = Boolean(ltRow?.allow_negative_balance ?? false);

  const { data: rpcRes, error: rpcErr } = await adminClient.rpc('rpc_apply_leave_atomic', {
    p_tenant_id: caller.tenantId,
    p_employee_id: caller.employeeId,
    p_requester_uid: caller.uid,
    p_leave_type: leaveType,
    p_from_date: fromDate,
    p_to_date: toDate,
    p_day_unit: dayUnit,
    p_half_day_session: halfDaySession,
    p_days: days,
    p_leave_year: leaveYear,
    p_reason: reason,
    p_idempotency_key: idempotencyKey,
    p_allow_negative: allowNegative,
  });

  if (rpcErr || !rpcRes) {
    const msg = rpcErr?.message ?? 'Unable to apply leave.';
    if (msg.includes('LEAVE_BALANCE_NOT_CONFIGURED')) {
      return errorResponse('Leave entitlement is not configured for this year.', 400);
    }
    if (msg.includes('OVERLAPPING_LEAVE_REQUEST')) {
      return errorResponse('An overlapping PENDING or APPROVED leave request already exists.', 409);
    }
    if (msg.includes('INSUFFICIENT_LEAVE_BALANCE')) {
      return errorResponse('Insufficient available leave balance.', 400);
    }
    return errorResponse(msg, 400);
  }

  const reqDto = mapLeaveRequestRow(rpcRes.request as Record<string, unknown>);
  const balDto = mapLeaveBalanceRow(rpcRes.balance as Record<string, unknown>);

  if (!rpcRes.idempotentReplay) {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'LEAVE_APPLIED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'leave_requests',
      targetResourceId: String(reqDto.leaveId),
      targetEmployeeId: caller.employeeId,
      metadata: { leaveType, fromDate, toDate, days },
    });
  }

  return jsonResponse({
    request: reqDto,
    balance: balDto,
    idempotentReplay: Boolean(rpcRes.idempotentReplay),
  });
});
