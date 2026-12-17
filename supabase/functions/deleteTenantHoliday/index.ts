import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { isValidIsoDate } from '../_shared/ist.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can delete tenant holidays.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const date = String(body.date ?? '').trim();
  if (!isValidIsoDate(date)) return errorResponse('Valid holiday date (YYYY-MM-DD) is required.', 400);

  const { error } = await adminClient
    .from('tenant_holidays')
    .delete()
    .eq('tenant_id', caller.tenantId)
    .eq('date', date);

  if (error) return errorResponse('Unable to delete holiday.', 400);

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'TENANT_HOLIDAY_DELETED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'tenant_holidays',
      targetResourceId: `${caller.tenantId}__${date}`,
      metadata: { date },
    });
  } catch (auditErr) {
    console.error('[deleteTenantHoliday] audit write failed:', auditErr);
    return auditFailureResponse('Tenant holiday deletion', 'tenant_holidays', `${caller.tenantId}__${date}`);
  }

  return jsonResponse({ deleted: true, date });
});
