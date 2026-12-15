import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  jsonResponse,
  verifyCaller,
} from '../_shared/auth.ts';
import { canViewAllPayrollRole, mapPayrollRunRow } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { caller, adminClient } = verified;

  if (!canViewAllPayrollRole(caller.role)) {
    return errorResponse('Insufficient permissions to list payroll runs.', 403);
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const stage = typeof body?.stage === 'string' && body.stage.trim() ? body.stage.trim() : null;
  const pageSize = Math.min(Math.max(Number(body?.pageSize ?? 50), 1), 100);

  let query = adminClient
    .from('payroll_runs')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('period_code', { ascending: false })
    .limit(pageSize);

  if (stage) {
    query = query.eq('stage', stage);
  }

  const { data, error } = await query;
  if (error) {
    return errorResponse('Failed to list payroll runs.', 500);
  }

  return jsonResponse({
    runs: (data ?? []).map((row) => mapPayrollRunRow(row)),
    nextCursor: null,
    scope: 'tenant',
  });
});
