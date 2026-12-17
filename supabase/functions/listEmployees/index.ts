import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { errorResponse, handleCorsAndMethod, isHrOrAdmin, jsonResponse, verifyCaller, type VerifiedCaller } from '../_shared/auth.ts';
import { paginateKeysetRows, parseKeysetCursor, quotePostgrestValue } from '../_shared/keysetCursor.ts';

function toDto(row: Record<string, unknown>, caller: VerifiedCaller) {
  const isHr = isHrOrAdmin(caller.role) || caller.role === 'HR_EXECUTIVE';
  const isPayroll = caller.role === 'PAYROLL_ADMIN' || caller.role === 'PAYROLL_REVIEWER';
  const isSelf = String(row.employee_id) === caller.employeeId;

  const base: Record<string, unknown> = {
    id: row.id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    firstName: row.first_name,
    lastName: row.last_name,
    displayName: row.display_name,
    workEmail: row.work_email,
    department: row.department,
    designation: row.designation,
    joiningDate: row.joining_date,
    employmentType: row.employment_type,
    employmentStatus: row.employment_status,
    workLocation: row.work_location,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  if (!isPayroll || isSelf) {
    base.managerId = row.manager_id ?? null;
  }

  if (isHr || isSelf) {
    base.accountLinked = Boolean(row.user_uid);
    base.preferredName = row.preferred_name ?? null;
    base.personalEmail = row.personal_email ?? null;
    base.phone = row.phone ?? null;
    base.address = row.address ?? null;
    base.emergencyContact = row.emergency_contact ?? null;
  }

  if (isSelf) {
    base.photoPath = row.photo_path ?? null;
  }

  return base;
}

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
  const department = typeof body.department === 'string' && body.department.trim() ? body.department.trim() : null;
  const employmentStatus =
    typeof body.employmentStatus === 'string' && body.employmentStatus !== 'ALL'
      ? body.employmentStatus
      : null;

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

  let query = adminClient
    .from('employees')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('display_name', { ascending: true })
    .order('id', { ascending: true })
    .limit(pageSize + 1);

  if (scope === 'self') {
    query = query.eq('employee_id', caller.employeeId);
  } else if (scope === 'team') {
    query = query.or(`employee_id.eq.${caller.employeeId},manager_id.eq.${caller.employeeId}`);
  }

  if (department) query = query.eq('department', department);
  if (employmentStatus) query = query.eq('employment_status', employmentStatus);

  if (body.cursor !== undefined && body.cursor !== null && String(body.cursor).trim() !== '') {
    const parsed = parseKeysetCursor(body.cursor, 'text');
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const quotedName = quotePostgrestValue(parsed.cursor.sortValue);
    query = query.or(
      `display_name.gt.${quotedName},and(display_name.eq.${quotedName},id.gt.${parsed.cursor.id})`
    );
  }

  const { data, error } = await query;
  if (error) return errorResponse('Unable to list employees.', 400);

  const rows = (data ?? []) as Array<Record<string, unknown> & { id: string }>;
  const { items, nextCursor, hasMore } = paginateKeysetRows(rows, pageSize, (r) => String(r.display_name ?? ''));

  return jsonResponse({
    employees: items.map((row) => toDto(row, caller)),
    nextCursor,
    hasMore,
    scope,
  });
});
