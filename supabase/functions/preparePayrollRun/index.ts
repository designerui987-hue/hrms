import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, jsonResponse, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { isValidIsoDate } from '../_shared/ist.ts';
import { isPayrollMakerRole, mapPayrollRunRow } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Only Payroll Admin, Super Admin, or Tenant Owner can prepare payroll runs.', 403);
  }

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; } catch { return errorResponse('Invalid JSON body.', 400); }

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

  if (insErr || !inserted) return errorResponse(insErr?.message || 'Unable to prepare payroll run.', 400);

  await adminClient.from('payroll_approval_history').insert({
    tenant_id: caller.tenantId,
    run_id: runId,
    actor_uid: caller.uid,
    actor_role: caller.role,
    action: 'PREPARED',
  });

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

  return jsonResponse(mapPayrollRunRow(inserted));
});
