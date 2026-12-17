import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, handleCorsAndMethod, isHrOrAdmin, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { getServerIstDate, isValidIsoDate, mapAttendanceRow } from '../_shared/ist.ts';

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

  const pageSize = Math.min(Math.max(Number(body.pageSize ?? 50), 1), 100);
  const fromDate = isValidIsoDate(body.fromDate) ? body.fromDate : null;
  const toDate = isValidIsoDate(body.toDate) ? body.toDate : null;
  const status = typeof body.status === 'string' && body.status !== 'ALL' ? body.status : null;
  const requestedEmployeeId =
    typeof body.employeeId === 'string' && body.employeeId.trim() ? body.employeeId.trim() : null;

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
  let teamHierarchyReady = true;
  if (scope === 'team') {
    const { data: reports } = await adminClient
      .from('employees')
      .select('employee_id')
      .eq('tenant_id', caller.tenantId)
      .eq('manager_id', caller.employeeId);
    const reportIds = (reports ?? []).map((r) => String(r.employee_id));
    teamIds = Array.from(new Set([caller.employeeId, ...reportIds]));
    teamHierarchyReady = reportIds.length > 0;
  }

  let query = adminClient
    .from('attendance_records')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('work_date', { ascending: false })
    .limit(pageSize + 1);

  if (scope === 'self') {
    query = query.eq('employee_id', caller.employeeId);
  } else if (scope === 'team') {
    query = query.in('employee_id', teamIds);
  }

  if (requestedEmployeeId) {
    if (scope === 'self' && requestedEmployeeId !== caller.employeeId) {
      return errorResponse('Employees can only view their own attendance records.', 403);
    }
    if (scope === 'team' && !teamIds.includes(requestedEmployeeId)) {
      return errorResponse('Requested employee is outside your reporting team.', 403);
    }
    query = query.eq('employee_id', requestedEmployeeId);
  }

  if (fromDate) query = query.gte('work_date', fromDate);
  if (toDate) query = query.lte('work_date', toDate);
  if (status) query = query.eq('attendance_status', status);

  const { data, error } = await query;
  if (error) return errorResponse('Unable to list attendance records.', 400);

  const rows = (data ?? []) as Record<string, unknown>[];
  return jsonResponse({
    records: rows.slice(0, pageSize).map(mapAttendanceRow),
    nextCursor: null,
    scope,
    serverWorkDate: getServerIstDate(),
    teamHierarchyReady,
  });
});
