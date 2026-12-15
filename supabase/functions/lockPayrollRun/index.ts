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
    return errorResponse('Insufficient permissions to lock payroll runs.', 403);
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

  const { data: updated, error: rpcErr } = await adminClient.rpc('rpc_lock_payroll_run', {
    p_tenant_id: caller.tenantId,
    p_run_id: runId,
    p_actor_uid: caller.uid,
    p_actor_role: caller.role,
  });

  if (rpcErr || !updated) {
    const msg = rpcErr?.message ?? 'Failed to lock payroll run.';
    const status = /NOT_FOUND/i.test(msg) ? 404 : /INVALID_STAGE/i.test(msg) ? 409 : 500;
    return errorResponse(msg, status);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'PAYROLL_LOCKED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'payroll_runs',
      targetResourceId: runId,
      metadata: {
        periodCode: String((updated as Record<string, unknown>).period_code ?? ''),
        employeeCount: Number((updated as Record<string, unknown>).employee_count ?? 0),
      },
    });
  } catch (auditErr) {
    console.error('[lockPayrollRun] audit write failed:', auditErr);
    return errorResponse('Payroll locked, but required audit logging failed.', 500);
  }

  return jsonResponse(mapPayrollRunRow(updated as Record<string, unknown>));
});
