export function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function isPayrollMakerRole(role: string): boolean {
  return role === 'PAYROLL_ADMIN' || role === 'SUPER_ADMIN' || role === 'TENANT_OWNER';
}

export function isPayrollReviewerRole(role: string): boolean {
  return role === 'PAYROLL_REVIEWER' || role === 'SUPER_ADMIN' || role === 'TENANT_OWNER';
}

export function canViewAllPayrollRole(role: string): boolean {
  return isPayrollMakerRole(role) || isPayrollReviewerRole(role);
}

export function mapSalaryStructureRow(row: Record<string, unknown>) {
  return {
    structureId: row.structure_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    version: Number(row.version),
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to ?? null,
    currency: 'INR' as const,
    basicMonthly: Number(row.basic_monthly),
    allowancesMonthly: Number(row.allowances_monthly),
    otherEarningsMonthly: Number(row.other_earnings_monthly),
    fixedDeductionsMonthly: Number(row.fixed_deductions_monthly),
    grossMonthly: Number(row.gross_monthly),
    netBaseMonthly: Number(row.net_base_monthly),
    notes: row.notes ?? null,
    updatedAt: row.updated_at,
    updatedByUid: row.updated_by_uid,
  };
}

export function mapPayrollRunRow(row: Record<string, unknown>) {
  return {
    runId: row.run_id,
    tenantId: row.tenant_id,
    periodCode: row.period_code,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    stage: row.stage,
    currency: 'INR' as const,
    employeeCount: Number(row.employee_count ?? 0),
    ineligibleCount: Number(row.ineligible_count ?? 0),
    totalGross: Number(row.total_gross ?? 0),
    totalDeductions: Number(row.total_deductions ?? 0),
    totalNet: Number(row.total_net ?? 0),
    preparedByUid: row.prepared_by_uid,
    modifiedByUids: Array.isArray(row.modified_by_uids) ? row.modified_by_uids : [],
    calculationCount: Number(row.calculation_count ?? 0),
    lastCalculatedAt: row.last_calculated_at ?? null,
    lastCalculatedByUid: row.last_calculated_by_uid ?? null,
    submittedForReviewAt: row.submitted_for_review_at ?? null,
    submittedForReviewByUid: row.submitted_for_review_by_uid ?? null,
    approvedByUid: row.approved_by_uid ?? null,
    approvedAt: row.approved_at ?? null,
    rejectedByUid: row.rejected_by_uid ?? null,
    rejectedAt: row.rejected_at ?? null,
    reviewComment: row.review_comment ?? null,
    lockedByUid: row.locked_by_uid ?? null,
    lockedAt: row.locked_at ?? null,
    exportedByUid: row.exported_by_uid ?? null,
    exportedAt: row.exported_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapPayslipRow(row: Record<string, unknown>) {
  return {
    payslipId: row.payslip_id,
    runId: row.run_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    periodCode: row.period_code,
    periodStart: row.period_start,
    periodEnd: row.period_end,
    stage: row.stage,
    currency: 'INR' as const,
    salaryStructureId: row.salary_structure_id,
    salaryStructureVersion: Number(row.salary_structure_version),
    basicMonthly: Number(row.basic_monthly),
    allowancesMonthly: Number(row.allowances_monthly),
    otherEarningsMonthly: Number(row.other_earnings_monthly),
    grossMonthly: Number(row.gross_monthly),
    fixedDeductionsMonthly: Number(row.fixed_deductions_monthly),
    netPay: Number(row.net_pay),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
