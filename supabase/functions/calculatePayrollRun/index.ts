import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, jsonResponse, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import {
  isPayrollMakerRole,
  mapPayrollRunRow,
  roundCurrency,
  selectSalaryStructureForPeriod,
} from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Only Payroll Admin or Tenant Owner can calculate payroll.', 403);
  }

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; } catch { return errorResponse('Invalid JSON body.', 400); }
  const runId = String(body.runId ?? '').trim();
  if (!runId) return errorResponse('runId is required.', 400);

  const { data: run, error: fetchErr } = await adminClient
    .from('payroll_runs')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .eq('run_id', runId)
    .maybeSingle();

  if (fetchErr || !run) return errorResponse('Payroll run not found.', 404);
  if (run.stage !== 'DRAFT' && run.stage !== 'CALCULATED') {
    return errorResponse(`Cannot calculate payroll run in stage ${run.stage}.`, 409);
  }

  const { data: emps, error: empErr } = await adminClient
    .from('employees')
    .select('employee_id, employment_status')
    .eq('tenant_id', caller.tenantId)
    .in('employment_status', ['ACTIVE', 'PROBATION', 'ON_NOTICE']);

  if (empErr) return errorResponse('Failed to load tenant employees.', 500);

  const { data: structs, error: structErr } = await adminClient
    .from('salary_structures')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .lte('effective_from', run.period_end)
    .order('version', { ascending: false });

  if (structErr) return errorResponse('Failed to load salary structures.', 500);

  const structsByEmp = new Map<string, Array<Record<string, unknown> & { effective_from: string; effective_to?: string | null }>>();
  for (const s of (structs ?? []) as Array<Record<string, unknown> & { effective_from: string; effective_to?: string | null }>) {
    const eid = String(s.employee_id);
    const arr = structsByEmp.get(eid) ?? [];
    arr.push(s);
    structsByEmp.set(eid, arr);
  }

  const ineligibleEmployeeIds: string[] = [];
  const ambiguousEmployeeIds: string[] = [];
  const payslipRows: Record<string, unknown>[] = [];
  let totalGross = 0;
  let totalDeductions = 0;
  let totalNet = 0;

  for (const emp of emps ?? []) {
    const eid = String(emp.employee_id);
    const empStructs = structsByEmp.get(eid) ?? [];
    const selected = selectSalaryStructureForPeriod(empStructs, run.period_start, run.period_end);

    if (selected.status === 'AMBIGUOUS') {
      ambiguousEmployeeIds.push(eid);
      continue;
    }
    if (selected.status === 'MISSING') {
      ineligibleEmployeeIds.push(eid);
      continue;
    }

    const s = selected.structure;
    const basic = roundCurrency(Number(s.basic_monthly));
    const allow = roundCurrency(Number(s.allowances_monthly));
    const other = roundCurrency(Number(s.other_earnings_monthly));
    const gross = roundCurrency(basic + allow + other);
    const ded = roundCurrency(Number(s.fixed_deductions_monthly));
    const net = roundCurrency(Math.max(0, gross - ded));

    totalGross = roundCurrency(totalGross + gross);
    totalDeductions = roundCurrency(totalDeductions + ded);
    totalNet = roundCurrency(totalNet + net);

    payslipRows.push({
      payslip_id: `ps_${runId}_${eid}`,
      employee_id: eid,
      salary_structure_id: s.structure_id,
      salary_structure_version: s.version,
      basic_monthly: basic,
      allowances_monthly: allow,
      other_earnings_monthly: other,
      gross_monthly: gross,
      fixed_deductions_monthly: ded,
      net_pay: net,
    });
  }

  if (ambiguousEmployeeIds.length > 0) {
    return errorResponse(
      `Ambiguous overlapping salary structures detected for employee(s): ${ambiguousEmployeeIds.join(', ')}. Resolve overlapping dates before calculating.`,
      409
    );
  }

  const { data: updated, error: rpcErr } = await adminClient.rpc('rpc_calculate_payroll_run', {
    p_tenant_id: caller.tenantId,
    p_run_id: runId,
    p_actor_uid: caller.uid,
    p_actor_role: caller.role,
    p_ineligible_count: ineligibleEmployeeIds.length,
    p_total_gross: totalGross,
    p_total_deductions: totalDeductions,
    p_total_net: totalNet,
    p_payslips: payslipRows,
  });

  if (rpcErr || !updated) {
    const msg = rpcErr?.message ?? 'Unable to calculate payroll run.';
    const status = /INVALID_STAGE/i.test(msg) ? 409 : /NOT_FOUND/i.test(msg) ? 404 : 500;
    return errorResponse(msg, status);
  }

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'PAYROLL_RUN_CALCULATED',
      outcome: 'SUCCESS',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'payroll_runs',
      targetResourceId: runId,
      metadata: { payslipsGenerated: payslipRows.length, ineligibleCount: ineligibleEmployeeIds.length },
    });
  } catch (auditErr) {
    console.error('[calculatePayrollRun] audit write failed:', auditErr);
    return errorResponse('Payroll calculation completed, but required audit logging failed.', 500);
  }

  return jsonResponse({
    run: mapPayrollRunRow(updated as Record<string, unknown>),
    payslipsGenerated: payslipRows.length,
    ineligibleEmployeeIds,
  });
});
