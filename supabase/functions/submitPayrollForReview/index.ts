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
    return errorResponse('Insufficient permissions to submit payroll for review.', 403);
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

  if (run.stage !== 'CALCULATED') {
    return errorResponse(
      `Payroll run must be in CALCULATED stage to submit for review (current: ${run.stage}).`,
      409
    );
  }

  if (Number(run.employee_count ?? 0) <= 0) {
    return errorResponse('Cannot submit a payroll run with zero calculated employees.', 409);
  }

  const nowIso = new Date().toISOString();
  const currentModified = Array.isArray(run.modified_by_uids)
    ? (run.modified_by_uids as string[])
    : [];
  const nextModified = currentModified.includes(caller.uid)
    ? currentModified
    : [...currentModified, caller.uid];

  const { data: updated, error: updateErr } = await adminClient
    .from('payroll_runs')
    .update({
      submitted_for_review_at: nowIso,
      review_status: 'PENDING',
      modified_by_uids: nextModified,
    })
    .eq('id', run.id)
    .eq('tenant_id', caller.tenantId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return errorResponse('Failed to submit payroll run for review.', 500);
  }

  await adminClient.from('payroll_approval_history').insert({
    tenant_id: caller.tenantId,
    run_id: run.id,
    action: 'SUBMIT_FOR_REVIEW',
    actor_uid: caller.uid,
    actor_email: caller.email,
    actor_role: caller.role,
    previous_stage: run.stage,
    next_stage: updated.stage,
    comment: 'Submitted for independent Checker review',
  });

  await writeAuditLog(adminClient, {
    tenantId: caller.tenantId,
    eventType: 'PAYROLL_SUBMITTED_FOR_REVIEW',
    outcome: 'SUCCESS',
    actorUid: caller.uid,
    actorRole: caller.role,
    actorEmployeeId: caller.employeeId,
    targetResourceType: 'payroll_runs',
    targetResourceId: run.id,
    metadata: { periodCode: run.period_code, employeeCount: run.employee_count },
  });

  return jsonResponse(mapPayrollRunRow(updated));
});
