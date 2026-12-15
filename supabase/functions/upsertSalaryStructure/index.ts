import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, jsonResponse, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { isValidIsoDate } from '../_shared/ist.ts';
import { isPayrollMakerRole, mapSalaryStructureRow, roundCurrency } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Only Payroll Admin, Super Admin, or Tenant Owner can manage salary structures.', 403);
  }

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; } catch { return errorResponse('Invalid JSON body.', 400); }

  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    return errorResponse('Cross-tenant compensation updates are prohibited.', 403);
  }

  const employeeId = String(body.employeeId ?? '').trim();
  const effectiveFrom = String(body.effectiveFrom ?? '').trim();
  const basicMonthly = roundCurrency(Number(body.basicMonthly ?? -1));
  const allowancesMonthly = roundCurrency(Number(body.allowancesMonthly ?? 0));
  const otherEarningsMonthly = roundCurrency(Number(body.otherEarningsMonthly ?? 0));
  const fixedDeductionsMonthly = roundCurrency(Number(body.fixedDeductionsMonthly ?? 0));
  const notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 300) : null;

  if (!employeeId || !/^[a-zA-Z0-9_-]{1,64}$/.test(employeeId)) return errorResponse('Valid employeeId is required.', 400);
  if (!isValidIsoDate(effectiveFrom)) return errorResponse('Valid effectiveFrom (YYYY-MM-DD) is required.', 400);
  if (basicMonthly < 0 || allowancesMonthly < 0 || otherEarningsMonthly < 0 || fixedDeductionsMonthly < 0) {
    return errorResponse('Compensation amounts must be non-negative.', 400);
  }

  const { data: emp } = await adminClient
    .from('employees')
    .select('employee_id')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', employeeId)
    .maybeSingle();
  if (!emp) return errorResponse('Employee not found in tenant.', 404);

  const grossMonthly = roundCurrency(basicMonthly + allowancesMonthly + otherEarningsMonthly);
  const netBaseMonthly = roundCurrency(Math.max(0, grossMonthly - fixedDeductionsMonthly));

  const { data: prevRows } = await adminClient
    .from('salary_structures')
    .select('id, version')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', employeeId)
    .order('version', { ascending: false })
    .limit(1);

  const nextVersion = prevRows && prevRows.length > 0 ? Number(prevRows[0].version) + 1 : 1;
  if (prevRows && prevRows.length > 0) {
    await adminClient
      .from('salary_structures')
      .update({ is_active: false, effective_to: effectiveFrom })
      .eq('tenant_id', caller.tenantId)
      .eq('employee_id', employeeId)
      .eq('is_active', true);
  }

  const structureId = `sal_${caller.tenantId}_${employeeId}_v${nextVersion}`;
  const { data: inserted, error: insErr } = await adminClient
    .from('salary_structures')
    .insert({
      structure_id: structureId,
      tenant_id: caller.tenantId,
      employee_id: employeeId,
      version: nextVersion,
      effective_from: effectiveFrom,
      is_active: true,
      currency: 'INR',
      basic_monthly: basicMonthly,
      allowances_monthly: allowancesMonthly,
      other_earnings_monthly: otherEarningsMonthly,
      fixed_deductions_monthly: fixedDeductionsMonthly,
      gross_monthly: grossMonthly,
      net_base_monthly: netBaseMonthly,
      notes,
      updated_by_uid: caller.uid,
    })
    .select('*')
    .single();

  if (insErr || !inserted) return errorResponse(insErr?.message || 'Unable to save salary structure.', 400);

  await writeAuditLog(adminClient, {
    tenantId: caller.tenantId,
    eventType: 'SALARY_STRUCTURE_UPSERTED',
    outcome: 'SUCCESS',
    actorUid: caller.uid,
    actorRole: caller.role,
    actorEmployeeId: caller.employeeId,
    targetResourceType: 'salary_structures',
    targetResourceId: structureId,
    targetEmployeeId: employeeId,
    metadata: { version: nextVersion, effectiveFrom },
  });

  return jsonResponse(mapSalaryStructureRow(inserted));
});
