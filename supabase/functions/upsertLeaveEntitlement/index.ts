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
import { mapLeaveBalanceRow } from '../_shared/leaveMappers.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can configure leave entitlements.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const employeeId = String(body.employeeId ?? '').trim();
  const leaveYear = Number(body.leaveYear ?? new Date().getUTCFullYear());
  const allocated = (body.allocated ?? {}) as Record<string, unknown>;

  if (!employeeId || !/^[a-zA-Z0-9_-]{1,64}$/.test(employeeId)) {
    return errorResponse('Valid employeeId is required.', 400);
  }
  if (!Number.isInteger(leaveYear) || leaveYear < 2020 || leaveYear > 2100) {
    return errorResponse('Valid leaveYear (2020-2100) is required.', 400);
  }

  const { data: existing } = await adminClient
    .from('leave_balances')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', employeeId)
    .eq('leave_year', leaveYear)
    .maybeSingle();

  const baseEntitlements: Record<string, { allocated: number; used: number; pending: number; available: number }> =
    (existing?.entitlements as Record<string, { allocated: number; used: number; pending: number; available: number }>) ?? {
      PL: { allocated: 0, used: 0, pending: 0, available: 0 },
      CL: { allocated: 0, used: 0, pending: 0, available: 0 },
      SL: { allocated: 0, used: 0, pending: 0, available: 0 },
      CO: { allocated: 0, used: 0, pending: 0, available: 0 },
    };

  for (const code of ['PL', 'CL', 'SL', 'CO']) {
    if (allocated[code] !== undefined) {
      const nextAlloc = Number(allocated[code]);
      if (!Number.isFinite(nextAlloc) || nextAlloc < 0 || nextAlloc > 365) {
        return errorResponse(`Invalid allocation for ${code}.`, 400);
      }
      const cur = baseEntitlements[code] ?? { allocated: 0, used: 0, pending: 0, available: 0 };
      baseEntitlements[code] = {
        allocated: nextAlloc,
        used: cur.used,
        pending: cur.pending,
        available: nextAlloc - cur.used - cur.pending,
      };
    }
  }

  const balanceId = `${caller.tenantId}__${employeeId}__${leaveYear}`;
  const { data: saved, error: upsertErr } = await adminClient
    .from('leave_balances')
    .upsert(
      {
        balance_id: balanceId,
        tenant_id: caller.tenantId,
        employee_id: employeeId,
        leave_year: leaveYear,
        entitlements: baseEntitlements,
        updated_by_uid: caller.uid,
      },
      { onConflict: 'tenant_id,employee_id,leave_year' }
    )
    .select('*')
    .single();

  if (upsertErr || !saved) {
    const safe = sanitizeDbError(upsertErr, 'Unable to upsert leave entitlement.');
    return errorResponse(safe.message, safe.status);
  }

  await adminClient.from('leave_balance_ledger').insert({
    tenant_id: caller.tenantId,
    employee_id: employeeId,
    leave_year: leaveYear,
    leave_type: 'ALL',
    delta_allocated: 0,
    delta_used: 0,
    delta_pending: 0,
    balance_after: baseEntitlements,
    reason: 'ENTITLEMENT_CONFIGURED',
    actor_uid: caller.uid,
  });

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'LEAVE_ENTITLEMENT_UPSERTED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'leave_balances',
      targetResourceId: balanceId,
      targetEmployeeId: employeeId,
      metadata: { leaveYear },
    });
  } catch (auditErr) {
    console.error('[upsertLeaveEntitlement] audit write failed:', auditErr);
    return auditFailureResponse('Leave entitlement update', 'leave_balances', balanceId);
  }

  return jsonResponse({ balance: mapLeaveBalanceRow(saved) });
});
