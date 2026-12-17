import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { auditFailureResponse, errorResponse, handleCorsAndMethod, jsonResponse, sanitizeDbError, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { isValidIsoDate } from '../_shared/ist.ts';
import { isPayrollMakerRole, mapPayrollRunRow } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Only Payroll Admin or Tenant Owner can prepare payroll runs.', 403);
  }

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; } catch { return errorResponse('Invalid JSON body.', 400); }

  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    return errorResponse('Cross-tenant payroll run creation is prohibited.', 403);
  }

  const periodCode = String(body.periodCode ?? '').trim();
  const periodStart = String(body.periodStart ?? '').trim();
  const periodEnd = String(body.periodEnd ?? '').trim();

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periodCode)) return errorResponse('Valid periodCode (YYYY-MM) is required.', 400);
  if (!isValidIsoDate(periodStart) || !isValidIsoDate(periodEnd) || periodEnd < periodStart) {
    return errorResponse('Valid periodStart and periodEnd are required.', 400);
  }

  const { data: existing } = await adminClient
    .from('payroll_runs')
    .select('run_id')
    .eq('tenant_id', caller.tenantId)
    .eq('period_code', periodCode)
    .maybeSingle();

  if (existing) return errorResponse(`Payroll run for period ${periodCode} already exists.`, 409);

  const runId = `run_${caller.tenantId}_${periodCode}`;
  const { data: inserted, error: insErr } = await adminClient
    .from('payroll_runs')
    .insert({
      run_id: runId,
      tenant_id: caller.tenantId,
      period_code: periodCode,
      period_start: periodStart,
      period_end: periodEnd,
      stage: 'DRAFT',
      currency: 'INR',
      prepared_by_uid: caller.uid,
      modified_by_uids: [caller.uid],
    })
    .select('*')
    .single();

  if (insErr || !inserted) {
    const safe = sanitizeDbError(insErr, 'Unable to prepare payroll run.');
    return errorResponse(safe.message, safe.status);
  }

  const { error: histErr } = await adminClient.from('payroll_approval_history').insert({
    tenant_id: caller.tenantId,
    run_id: runId,
    actor_uid: caller.uid,
    actor_role: caller.role,
    action: 'PREPARED',
  });

  if (histErr) {
    return errorResponse('Payroll run created, but approval history recording failed.', 500);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'PAYROLL_RUN_PREPARED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'payroll_runs',
      targetResourceId: runId,
      metadata: { periodCode },
    });
  } catch (auditErr) {
    console.error('[preparePayrollRun] audit write failed:', auditErr);
    return auditFailureResponse('Payroll run preparation', 'payroll_runs', runId);
  }

  return jsonResponse(mapPayrollRunRow(inserted));
});
