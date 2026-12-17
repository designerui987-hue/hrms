import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, handleCorsAndMethod, isHrOrAdmin, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { getServerIstDate } from '../_shared/ist.ts';
import { mapHolidayRow, mapLeaveBalanceRow, mapLeaveRequestRow } from '../_shared/leaveMappers.ts';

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

  const serverDate = getServerIstDate();
  const leaveYear = Number(body.leaveYear ?? serverDate.slice(0, 4));
  let targetEmployeeId = caller.employeeId;

  let scope: 'organization' | 'team' | 'self' = 'self';
  if (isHrOrAdmin(caller.role) || caller.role === 'HR_EXECUTIVE') {
    scope = 'organization';
  } else if (caller.role === 'MANAGER') {
    scope = 'team';
  }

  if (typeof body.employeeId === 'string' && body.employeeId.trim() && body.employeeId.trim() !== caller.employeeId) {
    const reqEmp = body.employeeId.trim();
    if (scope === 'self') return errorResponse('Employees can only view their own leave dashboard.', 403);
    if (scope === 'team') {
      const { data: emp } = await adminClient
        .from('employees')
        .select('manager_id')
        .eq('tenant_id', caller.tenantId)
        .eq('employee_id', reqEmp)
        .maybeSingle();
      if (!emp || emp.manager_id !== caller.employeeId) {
        return errorResponse('Employee is outside your reporting team.', 403);
      }
    }
    targetEmployeeId = reqEmp;
  }

  const { data: bal } = await adminClient
    .from('leave_balances')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', targetEmployeeId)
    .eq('leave_year', leaveYear)
    .maybeSingle();

  const { data: holidays } = await adminClient
    .from('tenant_holidays')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('date', { ascending: true });

  let onLeaveQuery = adminClient
    .from('leave_requests')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('status', 'APPROVED')
    .lte('from_date', serverDate)
    .gte('to_date', serverDate);

  if (scope === 'self') {
    onLeaveQuery = onLeaveQuery.eq('employee_id', caller.employeeId);
  } else if (scope === 'team') {
    const { data: reports } = await adminClient
      .from('employees')
      .select('employee_id')
      .eq('tenant_id', caller.tenantId)
      .eq('manager_id', caller.employeeId);
    const ids = [caller.employeeId, ...(reports ?? []).map((r) => String(r.employee_id))];
    onLeaveQuery = onLeaveQuery.in('employee_id', ids);
  }

  const { data: onLeaveRows } = await onLeaveQuery;

  return jsonResponse({
    serverDate,
    leaveYear,
    scope,
    employeeId: targetEmployeeId,
    balance: bal ? mapLeaveBalanceRow(bal) : null,
    balanceConfigured: Boolean(bal),
    holidays: (holidays ?? []).map(mapHolidayRow),
    onLeaveToday: (onLeaveRows ?? []).map(mapLeaveRequestRow),
  });
});
