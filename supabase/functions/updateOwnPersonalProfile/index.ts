import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { auditFailureResponse, errorResponse, handleCorsAndMethod, jsonResponse, verifyCaller, writeAuditLog } from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const photoPath = typeof body.photoPath === 'string' && body.photoPath.trim() ? body.photoPath.trim() : null;
  if (photoPath) {
    const expectedPrefix = `tenants/${caller.tenantId}/employees/${caller.employeeId}/profile/`;
    if (
      !photoPath.startsWith(expectedPrefix) ||
      photoPath.includes('..') ||
      photoPath.includes('\\') ||
      photoPath.includes('%') ||
      photoPath.includes('\0')
    ) {
      return errorResponse('Unauthorized profile photo path.', 403);
    }
  }

  const patch: Record<string, unknown> = {};
  if ('preferredName' in body) patch.preferred_name = body.preferredName ? String(body.preferredName).trim().slice(0, 80) : null;
  if ('phone' in body) patch.phone = body.phone ? String(body.phone).trim().slice(0, 32) : null;
  if ('address' in body) patch.address = body.address ? String(body.address).trim().slice(0, 300) : null;
  if ('emergencyContact' in body) patch.emergency_contact = body.emergencyContact ? String(body.emergencyContact).trim().slice(0, 120) : null;
  if ('photoPath' in body) patch.photo_path = photoPath;

  if (Object.keys(patch).length === 0) {
    return errorResponse('No valid profile fields provided for update.', 400);
  }

  const { data: updated, error: updErr } = await adminClient
    .from('employees')
    .update(patch)
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', caller.employeeId)
    .select('*')
    .maybeSingle();

  if (updErr || !updated) {
    return errorResponse('Employee profile not found for self-update.', 404);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'EMPLOYEE_SELF_PROFILE_UPDATED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'employees',
      targetResourceId: updated.id,
      targetEmployeeId: caller.employeeId,
    });
  } catch (auditErr) {
    console.error('[updateOwnPersonalProfile] audit write failed:', auditErr);
    return auditFailureResponse('Self-profile update', 'employees', String(updated.id));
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
    preferredName: updated.preferred_name ?? null,
    personalEmail: updated.personal_email ?? null,
    phone: updated.phone ?? null,
    address: updated.address ?? null,
    emergencyContact: updated.emergency_contact ?? null,
    photoPath: updated.photo_path ?? null,
    createdAt: updated.created_at,
    updatedAt: updated.updated_at,
  });
});
