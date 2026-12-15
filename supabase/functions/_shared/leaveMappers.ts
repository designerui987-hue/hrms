export function mapLeaveBalanceRow(row: Record<string, unknown>) {
  return {
    balanceId: row.balance_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    leaveYear: Number(row.leave_year),
    entitlements: row.entitlements,
    updatedAt: row.updated_at,
    updatedByUid: row.updated_by_uid,
  };
}

export function mapLeaveRequestRow(row: Record<string, unknown>) {
  return {
    leaveId: row.leave_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    requesterUid: row.requester_uid,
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
    reviewedByUid: row.reviewed_by_uid ?? null,
    reviewedByRole: row.reviewed_by_role ?? null,
    reviewedAt: row.reviewed_at ?? null,
    reviewComment: row.review_comment ?? null,
    cancelledByUid: row.cancelled_by_uid ?? null,
    cancelledAt: row.cancelled_at ?? null,
    cancellationReason: row.cancellation_reason ?? null,
    idempotencyKey: row.idempotency_key ?? null,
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
    createdByUid: row.created_by_uid,
  };
}
