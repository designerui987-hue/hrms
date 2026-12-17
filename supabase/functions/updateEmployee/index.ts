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
    return errorResponse('Only HR/Tenant Administrators can update employees.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const employeeId = String(body.employeeId ?? '').trim();
  if (!employeeId) return errorResponse('employeeId is required.', 400);

  const { data: existing, error: fetchErr } = await adminClient
    .from('employees')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', employeeId)
    .maybeSingle();

  if (fetchErr || !existing) return errorResponse('Employee not found.', 404);

  const firstName = typeof body.firstName === 'string' ? body.firstName.trim() : existing.first_name;
  const lastName = typeof body.lastName === 'string' ? body.lastName.trim() : existing.last_name;
  const managerId = body.managerId === undefined ? existing.manager_id : body.managerId ? String(body.managerId).trim() : null;
  if (managerId === employeeId) {
    return errorResponse('An employee cannot report to themselves.', 400);
  }

  const patch = {
    first_name: firstName,
    last_name: lastName,
    display_name: `${firstName} ${lastName}`.trim(),
    department: typeof body.department === 'string' ? body.department.trim() : existing.department,
    designation: typeof body.designation === 'string' ? body.designation.trim() : existing.designation,
    manager_id: managerId,
    employment_type: typeof body.employmentType === 'string' ? body.employmentType.trim() : existing.employment_type,
    employment_status: typeof body.employmentStatus === 'string' ? body.employmentStatus.trim() : existing.employment_status,
    work_location: typeof body.workLocation === 'string' ? body.workLocation.trim() : existing.work_location,
  };

  const { data: updated, error: updErr } = await adminClient
    .from('employees')
    .update(patch)
    .eq('id', existing.id)
    .eq('tenant_id', caller.tenantId)
    .select('*')
    .single();

  if (updErr || !updated) {
    const safe = sanitizeDbError(updErr, 'Failed to update employee.');
    return errorResponse(safe.message, safe.status);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'EMPLOYEE_UPDATED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'employees',
      targetResourceId: updated.id,
      targetEmployeeId: employeeId,
      metadata: { department: updated.department, employmentStatus: updated.employment_status },
    });
  } catch (auditErr) {
    console.error('[updateEmployee] audit write failed:', auditErr);
    return auditFailureResponse('Employee update', 'employees', String(updated.id));
  }

  return jsonResponse({
    id: updated.id,
    tenantId: updated.tenant_id,
    employeeId: updated.employee_id,
    firstName: updated.first_name,
    lastName: updated.last_name,
    displayName: updated.display_name,
    workEmail: updated.work_email,
    department: updated.department,
    designation: updated.designation,
    managerId: updated.manager_id ?? null,
    joiningDate: updated.joining_date,
    employmentType: updated.employment_type,
    employmentStatus: updated.employment_status,
    workLocation: updated.work_location,
    userUid: updated.user_uid ?? null,
    createdAt: updated.created_at,
    updatedAt: updated.updated_at,
  });
});
