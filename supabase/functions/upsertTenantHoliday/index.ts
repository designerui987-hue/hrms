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
import { mapHolidayRow } from '../_shared/leaveMappers.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can manage tenant holidays.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const date = String(body.date ?? '').trim();
  const name = String(body.name ?? '').trim();
  const state = typeof body.state === 'string' && body.state.trim() ? body.state.trim() : 'ALL';
  const optional = Boolean(body.optional ?? false);

  if (!isValidIsoDate(date)) return errorResponse('Valid holiday date (YYYY-MM-DD) is required.', 400);
  if (name.length < 1 || name.length > 120) return errorResponse('Holiday name is required.', 400);

  const holidayId = `${caller.tenantId}__${date}`;
  const { data: saved, error: upsertErr } = await adminClient
    .from('tenant_holidays')
    .upsert(
      {
        holiday_id: holidayId,
        tenant_id: caller.tenantId,
        date,
        name,
        state,
        optional,
        created_by_uid: caller.uid,
      },
      { onConflict: 'tenant_id,date' }
    )
    .select('*')
    .single();

  if (upsertErr || !saved) return errorResponse('Unable to save holiday.', 400);

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'TENANT_HOLIDAY_UPSERTED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'tenant_holidays',
      targetResourceId: holidayId,
      metadata: { date, name, optional },
    });
  } catch (auditErr) {
    console.error('[upsertTenantHoliday] audit write failed:', auditErr);
    return auditFailureResponse('Tenant holiday update', 'tenant_holidays', holidayId);
  }

  return jsonResponse(mapHolidayRow(saved));
});
