import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { errorResponse, handleCorsAndMethod, isHrOrAdmin, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { getServerIstDate, isValidIsoDate, mapAttendanceRow } from '../_shared/ist.ts';
import { paginateKeysetRows, parseKeysetCursor } from '../_shared/keysetCursor.ts';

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

  const pageSize = Math.min(Math.max(Math.trunc(Number(body.pageSize ?? 50)) || 50, 1), 100);
  const fromDate = isValidIsoDate(body.fromDate) ? body.fromDate : null;
  const toDate = isValidIsoDate(body.toDate) ? body.toDate : null;
  const status = typeof body.status === 'string' && body.status !== 'ALL' ? body.status : null;
  const requestedEmployeeId =
    typeof body.employeeId === 'string' && body.employeeId.trim() ? body.employeeId.trim() : null;

  const isPayrollOnly = caller.role === 'PAYROLL_ADMIN' || caller.role === 'PAYROLL_REVIEWER';
  let scope: 'organization' | 'team' | 'self' = 'self';
  if (isHrOrAdmin(caller.role) || caller.role === 'HR_EXECUTIVE' || isPayrollOnly) {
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
    .order('id', { ascending: false })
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

  if (body.cursor !== undefined && body.cursor !== null && String(body.cursor).trim() !== '') {
    const parsed = parseKeysetCursor(body.cursor, 'iso_date');
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const { sortValue, id } = parsed.cursor;
    query = query.or(`work_date.lt.${sortValue},and(work_date.eq.${sortValue},id.lt.${id})`);
  }

  const { data, error } = await query;
  if (error) return errorResponse('Unable to list attendance records.', 400);

  const rows = (data ?? []) as Array<Record<string, unknown> & { id: string }>;
  const { items, nextCursor, hasMore } = paginateKeysetRows(rows, pageSize, (r) => String(r.work_date ?? ''));

  return jsonResponse({
    records: items.map((row) =>
      mapAttendanceRow(row, { minimalPayroll: isPayrollOnly && String(row.employee_id) !== caller.employeeId })
    ),
    nextCursor,
    hasMore,
    scope,
    serverWorkDate: getServerIstDate(),
    teamHierarchyReady,
  });
});
