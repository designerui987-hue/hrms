import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  auditFailureResponse,
  errorResponse,
  handleCorsAndMethod,
  jsonResponse,
  sanitizeDbError,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { isPayrollReviewerRole, mapPayrollRunRow } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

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

  const { data: updated, error: rpcErr } = await adminClient.rpc('rpc_review_payroll_run', {
    p_tenant_id: caller.tenantId,
    p_run_id: runId,
    p_actor_uid: caller.uid,
    p_actor_role: caller.role,
    p_decision: decision,
    p_comment: reviewComment,
  });

  if (rpcErr || !updated) {
    const msg = rpcErr?.message ?? '';
    if (/MAKER_CHECKER_VIOLATION/i.test(msg)) {
      try {
        await writeAuditLog(adminClient, {
          tenantId: caller.tenantId,
          eventType: 'PAYROLL_REVIEW_DENIED_MAKER_CHECKER',
          outcome: 'DENIED',
          actorUid: caller.uid,
          actorRole: caller.role,
          actorEmployeeId: caller.employeeId,
          targetResourceType: 'payroll_runs',
          targetResourceId: runId,
          metadata: { decision },
        });
      } catch (auditErr) {
        console.error('[reviewPayrollRun] denied audit write failed:', auditErr);
      }
      const safeMc = sanitizeDbError(rpcErr, 'Separation of duties violation.', 403);
      return errorResponse(safeMc.message, 403);
    }
    const safe = sanitizeDbError(rpcErr, 'Failed to record payroll review decision.', 500);
    return errorResponse(safe.message, safe.status);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: decision === 'APPROVED' ? 'PAYROLL_APPROVED' : 'PAYROLL_REJECTED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'payroll_runs',
      targetResourceId: runId,
      metadata: {
        periodCode: String((updated as Record<string, unknown>).period_code ?? ''),
        decision,
        nextStage: String((updated as Record<string, unknown>).stage ?? ''),
      },
    });
  } catch (auditErr) {
    console.error('[reviewPayrollRun] audit write failed:', auditErr);
    return auditFailureResponse('Payroll review', 'payroll_runs', runId);
  }

  return jsonResponse(mapPayrollRunRow(updated as Record<string, unknown>));
});
