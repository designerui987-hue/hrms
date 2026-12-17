import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { errorResponse, handleCorsAndMethod, isHrOrAdmin, jsonResponse, verifyCaller, type VerifiedCaller } from '../_shared/auth.ts';
import {
  escapePostgrestIlikePattern,
  extractSortedDepartments,
  type KeysetSortKind,
  paginateKeysetRows,
  parseKeysetCursor,
  quotePostgrestValue,
} from '../_shared/keysetCursor.ts';

type EmployeeSortField = 'name_asc' | 'name_desc' | 'id_asc' | 'joining_desc';

const SORT_CONFIG: Record<
  EmployeeSortField,
  {
    column: string;
    ascending: boolean;
    cursorKind: KeysetSortKind;
    op: 'gt' | 'lt';
    getSortValue: (row: Record<string, unknown>) => string;
  }
> = {
  name_asc: {
    column: 'display_name',
    ascending: true,
    cursorKind: 'text',
    op: 'gt',
    getSortValue: (r) => String(r.display_name ?? ''),
  },
  name_desc: {
    column: 'display_name',
    ascending: false,
    cursorKind: 'text',
    op: 'lt',
    getSortValue: (r) => String(r.display_name ?? ''),
  },
  id_asc: {
    column: 'employee_id',
    ascending: true,
    cursorKind: 'text',
    op: 'gt',
    getSortValue: (r) => String(r.employee_id ?? ''),
  },
  joining_desc: {
    column: 'joining_date',
    ascending: false,
    cursorKind: 'iso_date',
    op: 'lt',
    getSortValue: (r) => String(r.joining_date ?? ''),
  },
};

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

  let search = '';
  if (body.search !== undefined && body.search !== null) {
    if (typeof body.search !== 'string') {
      return errorResponse('Invalid search parameter.', 400);
    }
    search = body.search.trim();
    if (search.length > 120) {
      return errorResponse('Search query exceeds maximum length of 120 characters.', 400);
    }
  }

  let sortField: EmployeeSortField = 'name_asc';
  if (body.sort !== undefined && body.sort !== null && String(body.sort).trim() !== '') {
    if (typeof body.sort !== 'string' || !(body.sort in SORT_CONFIG)) {
      return errorResponse('Invalid sort parameter.', 400);
    }
    sortField = body.sort as EmployeeSortField;
  }
  const sortCfg = SORT_CONFIG[sortField];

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
    .order(sortCfg.column, { ascending: sortCfg.ascending })
    .order('id', { ascending: sortCfg.ascending })
    .limit(pageSize + 1);

  if (scope === 'self') {
    query = query.eq('employee_id', caller.employeeId);
  } else if (scope === 'team') {
    query = query.or(`employee_id.eq.${caller.employeeId},manager_id.eq.${caller.employeeId}`);
  }

  let deptQuery = adminClient
    .from('employees')
    .select('department')
    .eq('tenant_id', caller.tenantId);

  if (scope === 'self') {
    deptQuery = deptQuery.eq('employee_id', caller.employeeId);
  } else if (scope === 'team') {
    deptQuery = deptQuery.or(`employee_id.eq.${caller.employeeId},manager_id.eq.${caller.employeeId}`);
  }

  if (department) query = query.eq('department', department);
  if (employmentStatus) query = query.eq('employment_status', employmentStatus);
  if (search) {
    const pattern = quotePostgrestValue(`%${escapePostgrestIlikePattern(search)}%`);
    query = query.or(
      `display_name.ilike.${pattern},employee_id.ilike.${pattern},work_email.ilike.${pattern},designation.ilike.${pattern},department.ilike.${pattern}`
    );
  }

  if (body.cursor !== undefined && body.cursor !== null && String(body.cursor).trim() !== '') {
    const parsed = parseKeysetCursor(body.cursor, sortCfg.cursorKind, sortField);
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const quotedVal = quotePostgrestValue(parsed.cursor.sortValue);
    query = query.or(
      `${sortCfg.column}.${sortCfg.op}.${quotedVal},and(${sortCfg.column}.eq.${quotedVal},id.${sortCfg.op}.${parsed.cursor.id})`
    );
  }

  const [{ data, error }, { data: deptData, error: deptError }] = await Promise.all([
    query,
    deptQuery,
  ]);
  if (error || deptError) return errorResponse('Unable to list employees.', 400);

  const rows = (data ?? []) as Array<Record<string, unknown> & { id: string }>;
  const { items, nextCursor, hasMore } = paginateKeysetRows(rows, pageSize, sortCfg.getSortValue, sortField);
  const departments = extractSortedDepartments((deptData ?? []) as Array<{ department?: unknown }>);

  return jsonResponse({
    employees: items.map((row) => toDto(row, caller)),
    departments,
    nextCursor,
    hasMore,
    scope,
  });
});
