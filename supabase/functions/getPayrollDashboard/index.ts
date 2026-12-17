import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { errorResponse, handleCorsAndMethod, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { canViewAllPayrollRole, roundCurrency } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!canViewAllPayrollRole(caller.role)) {
    return errorResponse('Insufficient permissions to view payroll dashboard.', 403);
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const periodCode =
    typeof body.periodCode === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(body.periodCode.trim())
      ? body.periodCode.trim()
      : null;

  const [{ data: employees }, { data: structures }, { data: runs }, { data: history }] = await Promise.all([
    adminClient
      .from('employees')
      .select('employee_id, display_name, department, designation, employment_status')
      .eq('tenant_id', caller.tenantId),
    adminClient
      .from('salary_structures')
      .select('employee_id, is_active, net_base_monthly, gross_monthly, effective_from')
      .eq('tenant_id', caller.tenantId)
      .eq('is_active', true),
    adminClient
      .from('payroll_runs')
      .select('*')
      .eq('tenant_id', caller.tenantId)
      .order('period_code', { ascending: false })
      .limit(24),
    adminClient
      .from('payroll_approval_history')
      .select('*')
      .eq('tenant_id', caller.tenantId)
      .order('created_at', { ascending: false })
      .limit(15),
  ]);

  const activeEmployees = (employees ?? []).filter((e) => e.employment_status === 'ACTIVE');
  const assignedIds = new Set((structures ?? []).map((s) => s.employee_id));
  const missingAssignmentExceptions = activeEmployees
    .filter((e) => !assignedIds.has(e.employee_id))
    .map((e) => ({
      employeeId: e.employee_id,
      displayName: e.display_name,
      department: e.department,
      designation: e.designation,
      reason: 'Missing active salary structure assignment',
    }));

  const allRuns = runs ?? [];
  const selectedRun = periodCode ? allRuns.find((r) => r.period_code === periodCode) ?? null : allRuns[0] ?? null;

  const draftRunsCount = allRuns.filter((r) => r.stage === 'DRAFT').length;
  const pendingApprovalCount = allRuns.filter((r) => r.stage === 'CALCULATED').length;
  const approvedRunsCount = allRuns.filter((r) => r.stage === 'REVIEWED' || r.stage === 'LOCKED' || r.stage === 'EXPORTED').length;

  const configuredMonthlyTotal = roundCurrency(
    (structures ?? []).reduce((sum, s) => sum + Number(s.net_base_monthly ?? 0), 0)
  );

  return jsonResponse({
    currentMonth: selectedRun?.period_code ?? periodCode ?? new Date().toISOString().slice(0, 7),
    totalActiveEmployees: activeEmployees.length,
    eligibleEmployeesCount: activeEmployees.length - missingAssignmentExceptions.length,
    payrollRunsCount: allRuns.length,
    draftRunsCount,
    pendingApprovalCount,
    approvedRunsCount,
    exceptionsCount: missingAssignmentExceptions.length,
    monthlyPayrollAmount: selectedRun ? Number(selectedRun.total_net ?? 0) : configuredMonthlyTotal,
    exceptions: missingAssignmentExceptions,
    recentActivity: history ?? [],
  });
});
