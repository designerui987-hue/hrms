import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  jsonResponse,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { isPayrollReviewerRole, mapPayrollRunRow } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { caller, adminClient } = verified;

  if (!isPayrollReviewerRole(caller.role)) {
    return errorResponse('Insufficient permissions to review payroll runs.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const runId = typeof body?.runId === 'string' ? body.runId.trim() : '';
  const decision = body?.decision === 'APPROVED' || body?.decision === 'REJECTED' ? body.decision : null;
  const reviewComment =
    typeof body?.reviewComment === 'string' ? body.reviewComment.trim().slice(0, 500) : null;

  if (!runId || !decision) {
    return errorResponse('runId and decision (APPROVED or REJECTED) are required.', 400);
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
      `Only CALCULATED payroll runs can be reviewed (current: ${run.stage}).`,
      409
    );
  }

  // Strict Maker/Checker separation of duties
  const modifiedBy = Array.isArray(run.modified_by_uids)
    ? (run.modified_by_uids as string[])
    : [];
  if (run.prepared_by_uid === caller.uid || modifiedBy.includes(caller.uid)) {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'PAYROLL_REVIEW_DENIED_MAKER_CHECKER',
      outcome: 'DENIED',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'payroll_runs',
      targetResourceId: run.id,
      metadata: { periodCode: run.period_code, decision },
    });
    return errorResponse(
      'Maker/Checker violation: the preparer or modifier of a payroll run cannot review or approve it.',
      403
    );
  }

  const nowIso = new Date().toISOString();
  const nextStage = decision === 'APPROVED' ? 'REVIEWED' : 'DRAFT';

  const { data: updated, error: updateErr } = await adminClient
    .from('payroll_runs')
    .update({
      stage: nextStage,
      review_status: decision,
      review_comment: reviewComment,
      reviewed_by_uid: caller.uid,
      reviewed_at: nowIso,
      ...(decision === 'REJECTED' ? { submitted_for_review_at: null } : {}),
    })
    .eq('id', run.id)
    .eq('tenant_id', caller.tenantId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    return errorResponse('Failed to record payroll review decision.', 500);
  }

  await adminClient
    .from('payslips')
    .update({ stage: nextStage })
    .eq('run_id', run.id)
    .eq('tenant_id', caller.tenantId);

  await adminClient.from('payroll_approval_history').insert({
    tenant_id: caller.tenantId,
    run_id: run.id,
    action: decision === 'APPROVED' ? 'REVIEW_APPROVED' : 'REVIEW_REJECTED',
    actor_uid: caller.uid,
    actor_email: caller.email,
    actor_role: caller.role,
    previous_stage: run.stage,
    next_stage: nextStage,
    comment: reviewComment,
  });

  await writeAuditLog(adminClient, {
    tenantId: caller.tenantId,
    eventType: decision === 'APPROVED' ? 'PAYROLL_APPROVED' : 'PAYROLL_REJECTED',
    outcome: 'SUCCESS',
    actorUid: caller.uid,
    actorRole: caller.role,
    actorEmployeeId: caller.employeeId,
    targetResourceType: 'payroll_runs',
    targetResourceId: run.id,
    metadata: { periodCode: run.period_code, decision, nextStage },
  });

  return jsonResponse(mapPayrollRunRow(updated));
});
