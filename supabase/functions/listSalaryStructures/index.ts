import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { canViewAllPayrollRole, mapSalaryStructureRow } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  let body: Record<string, unknown> = {};
  try { body = (await req.json()) as Record<string, unknown>; } catch { body = {}; }

  const pageSize = Math.min(Math.max(Number(body.pageSize ?? 50), 1), 100);
  const canViewAll = canViewAllPayrollRole(caller.role);

  if (!canViewAll && caller.role !== 'EMPLOYEE') {
    return errorResponse('You are not authorized to view compensation structures.', 403);
  }

  let query = adminClient
    .from('salary_structures')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('effective_from', { ascending: false })
    .limit(pageSize);

  if (!canViewAll) {
    query = query.eq('employee_id', caller.employeeId);
  } else if (typeof body.employeeId === 'string' && body.employeeId.trim()) {
    query = query.eq('employee_id', body.employeeId.trim());
  }

  const { data, error } = await query;
  if (error) return errorResponse(error.message || 'Unable to list salary structures.', 400);

  return jsonResponse({
    structures: ((data ?? []) as Record<string, unknown>[]).map(mapSalaryStructureRow),
    nextCursor: null,
    scope: canViewAll ? 'organization' : 'self',
  });
});
