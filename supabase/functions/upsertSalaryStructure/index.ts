import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { auditFailureResponse, errorResponse, handleCorsAndMethod, jsonResponse, sanitizeDbError, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { isValidIsoDate } from '../_shared/ist.ts';
import {
  dateRangesOverlap,
  isPayrollMakerRole,
  mapSalaryStructureRow,
  roundCurrency,
} from '../_shared/payrollMappers.ts';

function dayBeforeIso(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Only Payroll Admin or Tenant Owner can manage salary structures.', 403);
  }

  let body: Record<string, unknown>;
  try { body = (await req.json()) as Record<string, unknown>; } catch { return errorResponse('Invalid JSON body.', 400); }

  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    return errorResponse('Cross-tenant compensation updates are prohibited.', 403);
  }

  const employeeId = String(body.employeeId ?? '').trim();
  const effectiveFrom = String(body.effectiveFrom ?? '').trim();
  const effectiveTo =
    typeof body.effectiveTo === 'string' && body.effectiveTo.trim() ? body.effectiveTo.trim() : null;
  const basicMonthly = roundCurrency(Number(body.basicMonthly ?? -1));
  const allowancesMonthly = roundCurrency(Number(body.allowancesMonthly ?? 0));
  const otherEarningsMonthly = roundCurrency(Number(body.otherEarningsMonthly ?? 0));
  const fixedDeductionsMonthly = roundCurrency(Number(body.fixedDeductionsMonthly ?? 0));
  const notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 300) : null;

  if (!employeeId || !/^[a-zA-Z0-9_-]{1,64}$/.test(employeeId)) return errorResponse('Valid employeeId is required.', 400);
  if (!isValidIsoDate(effectiveFrom)) return errorResponse('Valid effectiveFrom (YYYY-MM-DD) is required.', 400);
  if (effectiveTo && (!isValidIsoDate(effectiveTo) || effectiveTo < effectiveFrom)) {
    return errorResponse('effectiveTo must be a valid YYYY-MM-DD date on or after effectiveFrom.', 400);
  }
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

  const { data: existingRows, error: existingErr } = await adminClient
    .from('salary_structures')
    .select('id, version, effective_from, effective_to, is_active')
    .eq('tenant_id', caller.tenantId)
    .eq('employee_id', employeeId)
    .order('version', { ascending: false });

  if (existingErr) {
    return errorResponse('Unable to verify existing salary assignments.', 500);
  }

  const rows = existingRows ?? [];
  const nextVersion = rows.length > 0 ? Number(rows[0].version) + 1 : 1;

  // Reject any overlapping or ambiguous assignment except a strictly prior open-ended assignment we can cleanly close
  const priorOpenEndedToClose: Array<{ id: string }> = [];
  for (const existing of rows) {
    const overlaps = dateRangesOverlap(
      existing.effective_from,
      existing.effective_to,
      effectiveFrom,
      effectiveTo
    );
    if (!overlaps) continue;

    if (existing.effective_to === null && existing.effective_from < effectiveFrom) {
      priorOpenEndedToClose.push({ id: existing.id });
    } else {
      return errorResponse(
        `Overlapping salary assignment conflict with version v${existing.version} (${existing.effective_from} to ${existing.effective_to ?? 'open-ended'}).`,
        409
      );
    }
  }

  for (const prev of priorOpenEndedToClose) {
    const { error: closeErr } = await adminClient
      .from('salary_structures')
      .update({
        is_active: false,
        effective_to: dayBeforeIso(effectiveFrom),
      })
      .eq('id', prev.id)
      .eq('tenant_id', caller.tenantId);

    if (closeErr) {
      return errorResponse('Failed to close prior salary structure assignment.', 500);
    }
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
      effective_to: effectiveTo,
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

  if (insErr || !inserted) {
    const safe = sanitizeDbError(insErr, 'Unable to save salary structure.');
    return errorResponse(safe.message, safe.status);
  }

  try {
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
      metadata: { version: nextVersion, effectiveFrom, effectiveTo },
    });
  } catch (auditErr) {
    console.error('[upsertSalaryStructure] audit write failed:', auditErr);
    return auditFailureResponse('Salary structure save', 'salary_structures', structureId);
  }

  return jsonResponse(mapSalaryStructureRow(inserted));
});
