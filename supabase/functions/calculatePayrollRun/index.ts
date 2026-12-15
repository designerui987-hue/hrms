import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, jsonResponse, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { isPayrollMakerRole, mapPayrollRunRow, roundCurrency } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Only Payroll Admin, Super Admin, or Tenant Owner can calculate payroll.', 403);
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

  const { data: emps } = await adminClient
    .from('employees')
    .select('employee_id, employment_status')
    .eq('tenant_id', caller.tenantId)
    .in('employment_status', ['ACTIVE', 'PROBATION', 'ON_NOTICE']);

  const { data: structs } = await adminClient
    .from('salary_structures')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .lte('effective_from', run.period_end)
    .order('version', { ascending: false });

  const latestByEmp = new Map<string, Record<string, unknown>>();
  for (const s of (structs ?? []) as Record<string, unknown>[]) {
    const eid = String(s.employee_id);
    if (!latestByEmp.has(eid)) latestByEmp.set(eid, s);
  }

  const ineligibleEmployeeIds: string[] = [];
  const payslipRows: Record<string, unknown>[] = [];
  let totalGross = 0;
  let totalDeductions = 0;
  let totalNet = 0;

  for (const emp of emps ?? []) {
    const eid = String(emp.employee_id);
    const s = latestByEmp.get(eid);
    if (!s) {
      ineligibleEmployeeIds.push(eid);
      continue;
    }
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
      run_id: runId,
      tenant_id: caller.tenantId,
      employee_id: eid,
      period_code: run.period_code,
      period_start: run.period_start,
      period_end: run.period_end,
      stage: 'CALCULATED',
      currency: 'INR',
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

  await adminClient.from('payslips').delete().eq('tenant_id', caller.tenantId).eq('run_id', runId);
  if (payslipRows.length > 0) {
    const { error: psErr } = await adminClient.from('payslips').insert(payslipRows);
    if (psErr) return errorResponse(psErr.message || 'Unable to generate payslips.', 400);
  }

  const modSet = new Set<string>(Array.isArray(run.modified_by_uids) ? run.modified_by_uids : []);
  modSet.add(caller.uid);

  const { data: updated, error: updErr } = await adminClient
    .from('payroll_runs')
    .update({
      stage: 'CALCULATED',
      employee_count: payslipRows.length,
      ineligible_count: ineligibleEmployeeIds.length,
      total_gross: totalGross,
      total_deductions: totalDeductions,
      total_net: totalNet,
      modified_by_uids: Array.from(modSet),
      calculation_count: Number(run.calculation_count ?? 0) + 1,
      last_calculated_at: new Date().toISOString(),
      last_calculated_by_uid: caller.uid,
    })
    .eq('id', run.id)
    .select('*')
    .single();

  if (updErr || !updated) return errorResponse(updErr?.message || 'Unable to update payroll run.', 400);

  await adminClient.from('payroll_approval_history').insert({
    tenant_id: caller.tenantId,
    run_id: runId,
    actor_uid: caller.uid,
    actor_role: caller.role,
    action: 'CALCULATED',
  });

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

  return jsonResponse({
    run: mapPayrollRunRow(updated),
    payslipsGenerated: payslipRows.length,
    ineligibleEmployeeIds,
  });
});
