import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, isHrOrAdmin, jsonResponse, verifyCaller } from '../_shared/auth.ts';

function toDto(row: Record<string, unknown>) {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    firstName: row.first_name,
    lastName: row.last_name,
    displayName: row.display_name,
    workEmail: row.work_email,
    department: row.department,
    designation: row.designation,
    managerId: row.manager_id ?? null,
    joiningDate: row.joining_date,
    employmentType: row.employment_type,
    employmentStatus: row.employment_status,
    workLocation: row.work_location,
    userUid: row.user_uid ?? null,
    preferredName: row.preferred_name ?? null,
    personalEmail: row.personal_email ?? null,
    phone: row.phone ?? null,
    address: row.address ?? null,
    emergencyContact: row.emergency_contact ?? null,
    photoPath: row.photo_path ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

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
  const department = typeof body.department === 'string' && body.department.trim() ? body.department.trim() : null;
  const employmentStatus =
    typeof body.employmentStatus === 'string' && body.employmentStatus !== 'ALL'
      ? body.employmentStatus
      : null;

  let scope: 'organization' | 'team' | 'self' = 'self';
  if (isHrOrAdmin(caller.role) || caller.role === 'HR_EXECUTIVE' || caller.role === 'PAYROLL_ADMIN' || caller.role === 'PAYROLL_REVIEWER') {
    scope = 'organization';
  } else if (caller.role === 'MANAGER') {
    scope = 'team';
  }

  let query = adminClient
    .from('employees')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('display_name', { ascending: true })
    .limit(pageSize + 1);

  if (scope === 'self') {
    query = query.eq('employee_id', caller.employeeId);
  } else if (scope === 'team') {
    query = query.or(`employee_id.eq.${caller.employeeId},manager_id.eq.${caller.employeeId}`);
  }

  if (department) query = query.eq('department', department);
  if (employmentStatus) query = query.eq('employment_status', employmentStatus);

  const { data, error } = await query;
  if (error) return errorResponse(error.message || 'Unable to list employees.', 400);

  const rows = (data ?? []) as Record<string, unknown>[];
  const hasMore = rows.length > pageSize;

  return jsonResponse({
    employees: rows.slice(0, pageSize).map(toDto),
    nextCursor: null,
    hasMore,
    scope,
  });
});
