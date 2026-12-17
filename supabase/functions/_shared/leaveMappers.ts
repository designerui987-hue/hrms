export function mapLeaveBalanceRow(row: Record<string, unknown>) {
  return {
    balanceId: row.balance_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    leaveYear: Number(row.leave_year),
    entitlements: row.entitlements,
    updatedAt: row.updated_at,
  };
}

export function mapLeaveRequestRow(
  row: Record<string, unknown>,
  options: { includeCancellationReason?: boolean; includeReviewComment?: boolean } = {}
) {
  const dto: Record<string, unknown> = {
    leaveId: row.leave_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    leaveType: row.leave_type,
    fromDate: row.from_date,
    toDate: row.to_date,
    dayUnit: row.day_unit,
    halfDaySession: row.half_day_session ?? null,
    days: Number(row.days),
    leaveYear: Number(row.leave_year),
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reviewedByRole: row.reviewed_by_role ?? null,
    reviewedAt: row.reviewed_at ?? null,
    cancelledAt: row.cancelled_at ?? null,
  };
  if (options.includeReviewComment !== false) {
    dto.reviewComment = row.review_comment ?? null;
  }
  if (options.includeCancellationReason !== false) {
    dto.cancellationReason = row.cancellation_reason ?? null;
  }
  return dto;
}

export function mapOnLeaveTodaySummary(row: Record<string, unknown>) {
  return {
    leaveId: row.leave_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    leaveType: row.leave_type,
    fromDate: row.from_date,
    toDate: row.to_date,
    dayUnit: row.day_unit,
    halfDaySession: row.half_day_session ?? null,
    days: Number(row.days),
    status: row.status,
  };
}

export function mapHolidayRow(row: Record<string, unknown>) {
  return {
    holidayId: row.holiday_id,
    tenantId: row.tenant_id,
    date: row.date,
    name: row.name,
    state: row.state,
    optional: Boolean(row.optional),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
