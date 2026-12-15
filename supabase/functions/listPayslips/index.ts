import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  jsonResponse,
  verifyCaller,
} from '../_shared/auth.ts';
import { canViewAllPayrollRole, mapPayslipRow } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { caller, adminClient } = verified;

  const isPayrollAdmin = canViewAllPayrollRole(caller.role);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const runId = typeof body?.runId === 'string' && body.runId.trim() ? body.runId.trim() : null;
  const employeeId =
    typeof body?.employeeId === 'string' && body.employeeId.trim() ? body.employeeId.trim() : null;
  const pageSize = Math.min(Math.max(Number(body?.pageSize ?? 100), 1), 200);

  let query = adminClient
    .from('payslips')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('period_code', { ascending: false })
    .limit(pageSize);

  if (runId) {
    query = query.eq('run_id', runId);
  }

  if (isPayrollAdmin) {
    if (employeeId) {
      query = query.eq('employee_id', employeeId);
    }
  } else {
    // Self-service: employees and managers only view their own released (LOCKED/EXPORTED) payslips
    query = query
      .eq('employee_id', caller.employeeId)
      .in('stage', ['LOCKED', 'EXPORTED']);
  }

  const { data, error } = await query;
  if (error) {
    return errorResponse('Failed to list payslips.', 500);
  }

  return jsonResponse({
    payslips: (data ?? []).map((row) => mapPayslipRow(row)),
    nextCursor: null,
    scope: isPayrollAdmin ? 'tenant' : 'self',
  });
});
