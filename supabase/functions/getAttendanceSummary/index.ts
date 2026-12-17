import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, handleCorsAndMethod, isHrOrAdmin, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { getServerIstDate, isValidIsoDate } from '../_shared/ist.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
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

  const today = getServerIstDate();
  const fromDate = isValidIsoDate(body.fromDate) ? body.fromDate : `${today.slice(0, 7)}-01`;
  const toDate = isValidIsoDate(body.toDate) ? body.toDate : today;

  let scope: 'organization' | 'team' | 'self' = 'self';
  if (
    isHrOrAdmin(caller.role) ||
    caller.role === 'HR_EXECUTIVE' ||
    caller.role === 'PAYROLL_ADMIN' ||
    caller.role === 'PAYROLL_REVIEWER'
  ) {
    scope = 'organization';
  } else if (caller.role === 'MANAGER') {
    scope = 'team';
  }

  let teamIds: string[] = [caller.employeeId];
  if (scope === 'team') {
    const { data: reports } = await adminClient
      .from('employees')
      .select('employee_id')
      .eq('tenant_id', caller.tenantId)
      .eq('manager_id', caller.employeeId);
    teamIds = Array.from(new Set([caller.employeeId, ...(reports ?? []).map((r) => String(r.employee_id))]));
  }

  let query = adminClient
    .from('attendance_records')
    .select('attendance_status, worked_minutes, is_late')
    .eq('tenant_id', caller.tenantId)
    .gte('work_date', fromDate)
    .lte('work_date', toDate);

  if (scope === 'self') query = query.eq('employee_id', caller.employeeId);
  else if (scope === 'team') query = query.in('employee_id', teamIds);

  const { data, error } = await query;
  if (error) return errorResponse('Unable to compute attendance summary.', 400);

  const rows = data ?? [];
  let presentCount = 0;
  let lateCount = 0;
  let halfDayCount = 0;
  let totalWorkedMinutes = 0;
  for (const r of rows) {
    if (r.attendance_status === 'PRESENT') presentCount += 1;
    if (r.attendance_status === 'LATE' || r.is_late) lateCount += 1;
    if (r.attendance_status === 'HALF_DAY') halfDayCount += 1;
    totalWorkedMinutes += Number(r.worked_minutes ?? 0);
  }

  return jsonResponse({
    scope,
    fromDate,
    toDate,
    totalRecords: rows.length,
    presentCount,
    lateCount,
    halfDayCount,
    totalWorkedMinutes,
  });
});
