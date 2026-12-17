import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  sanitizeDbError,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can create employees.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const firstName = String(body.firstName ?? '').trim();
  const lastName = String(body.lastName ?? '').trim();
  const workEmail = String(body.workEmail ?? '').trim().toLowerCase();
  const department = String(body.department ?? '').trim();
  const designation = String(body.designation ?? '').trim();
  const managerId = typeof body.managerId === 'string' && body.managerId.trim() ? body.managerId.trim() : null;
  const joiningDate = String(body.joiningDate ?? '').trim();
  const employmentType = String(body.employmentType ?? 'FULL_TIME').trim();
  const employmentStatus = String(body.employmentStatus ?? 'ACTIVE').trim();
  const workLocation = String(body.workLocation ?? '').trim();

  if (!firstName || !lastName || !workEmail || !department || !designation || !joiningDate || !workLocation) {
    return errorResponse('Missing required employee fields.', 400);
  }

  let employeeId = typeof body.employeeId === 'string' && body.employeeId.trim() ? body.employeeId.trim() : '';
  if (!employeeId) {
    const { count } = await adminClient
      .from('employees')
      .select('*', { count: 'exact', head: true })
      .eq('tenant_id', caller.tenantId);
    employeeId = `EMP-${String((count ?? 0) + 101).padStart(4, '0')}`;
  }

  if (managerId && managerId === employeeId) {
    return errorResponse('An employee cannot report to themselves.', 400);
  }

  const displayName = `${firstName} ${lastName}`.trim();

  const { data: row, error: insErr } = await adminClient
    .from('employees')
    .insert({
      tenant_id: caller.tenantId,
      employee_id: employeeId,
      first_name: firstName,
      last_name: lastName,
      display_name: displayName,
      work_email: workEmail,
      department,
      designation,
      manager_id: managerId,
      joining_date: joiningDate,
      employment_type: employmentType,
      employment_status: employmentStatus,
      work_location: workLocation,
    })
    .select('*')
    .single();

  if (insErr || !row) {
    const safe = sanitizeDbError(insErr, 'Failed to create employee.');
    return errorResponse(safe.message, safe.status);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'EMPLOYEE_CREATED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'employees',
      targetResourceId: row.id,
      targetEmployeeId: employeeId,
      metadata: { department, employmentStatus },
    });
  } catch (auditErr) {
    console.error('[createEmployee] audit write failed:', auditErr);
    return auditFailureResponse('Employee creation', 'employees', String(row.id));
  }

  return jsonResponse({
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
});
