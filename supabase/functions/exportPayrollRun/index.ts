import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  jsonResponse,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { isPayrollMakerRole, mapPayrollRunRow } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { caller, adminClient } = verified;

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Insufficient permissions to export payroll runs.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const runId = typeof body?.runId === 'string' ? body.runId.trim() : '';
  if (!runId) {
    return errorResponse('runId is required.', 400);
  }

  const { data: run, error: runErr } = await adminClient
    .from('payroll_runs')
    .select('*')
    .eq('id', runId)
    .eq('tenant_id', caller.tenantId)
    .maybeSingle();

  if (runErr || !run) {
    return errorResponse('Payroll run not found.', 404);
  }

  if (run.stage !== 'LOCKED') {
    return errorResponse(
      `Payroll run must be LOCKED before exporting (current: ${run.stage}).`,
      409
    );
  }

  const nowIso = new Date().toISOString();
  const { data: updated, error: updateErr } = await adminClient
    .from('payroll_runs')
    .update({
      stage: 'EXPORTED',
      exported_by_uid: caller.uid,
      exported_at: nowIso,
    })
    .eq('id', run.id)
    .eq('tenant_id', caller.tenantId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return errorResponse('Failed to mark payroll run exported.', 500);
  }

  await adminClient
    .from('payslips')
    .update({ stage: 'EXPORTED' })
    .eq('run_id', run.id)
    .eq('tenant_id', caller.tenantId);

  await adminClient.from('payroll_approval_history').insert({
    tenant_id: caller.tenantId,
    run_id: run.id,
    action: 'EXPORTED',
    actor_uid: caller.uid,
    actor_email: caller.email,
    actor_role: caller.role,
    previous_stage: run.stage,
    next_stage: 'EXPORTED',
    comment: 'Payroll run exported',
  });

  await writeAuditLog(adminClient, {
    tenantId: caller.tenantId,
    eventType: 'PAYROLL_EXPORTED',
    outcome: 'SUCCESS',
    actorUid: caller.uid,
    actorRole: caller.role,
    actorEmployeeId: caller.employeeId,
    targetResourceType: 'payroll_runs',
    targetResourceId: run.id,
    metadata: { periodCode: run.period_code },
  });

  return jsonResponse(mapPayrollRunRow(updated));
});
