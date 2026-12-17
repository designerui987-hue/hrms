export const IST_OFFSET_MS = 330 * 60 * 1000;

export function getServerIstDate(now = new Date()): string {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.toISOString().slice(0, 10);
}

export function getServerIstMinutesOfDay(now = new Date()): number {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function isValidIstTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function istDateAndTimeToUtcIso(workDate: string, timeHhMm: string): string {
  const [y, m, d] = workDate.split('-').map(Number);
  const [hh, mm] = timeHhMm.split(':').map(Number);
  const utcMs = Date.UTC(y, m - 1, d, hh, mm, 0, 0) - IST_OFFSET_MS;
  return new Date(utcMs).toISOString();
}

export function countWorkingDaysExcludingHolidays(
  fromDate: string,
  toDate: string,
  holidayDates: ReadonlySet<string>
): number {
  const start = new Date(`${fromDate}T00:00:00.000Z`);
  const end = new Date(`${toDate}T00:00:00.000Z`);
  let count = 0;
  for (let cur = new Date(start); cur <= end; cur.setUTCDate(cur.getUTCDate() + 1)) {
    const day = cur.getUTCDay(); // 0 = Sun, 6 = Sat
    if (day === 0 || day === 6) continue;
    const iso = cur.toISOString().slice(0, 10);
    if (holidayDates.has(iso)) continue;
    count += 1;
  }
  return count;
}

export function mapAttendanceRow(
  row: Record<string, unknown>,
  options: { minimalPayroll?: boolean } = {}
) {
  if (options.minimalPayroll) {
    return {
      attendanceId: row.attendance_id,
      tenantId: row.tenant_id,
      employeeId: row.employee_id,
      workDate: row.work_date,
      workedMinutes: Number(row.worked_minutes ?? 0),
      attendanceStatus: row.attendance_status,
      checkInState: row.check_in_state,
      isLate: Boolean(row.is_late ?? false),
      isEarlyDeparture: Boolean(row.is_early_departure ?? false),
    };
  }
  return {
    attendanceId: row.attendance_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    workDate: row.work_date,
    checkInAt: row.check_in_at ?? null,
    checkOutAt: row.check_out_at ?? null,
    workedMinutes: Number(row.worked_minutes ?? 0),
    attendanceStatus: row.attendance_status,
    checkInState: row.check_in_state,
    isLate: Boolean(row.is_late ?? false),
    isEarlyDeparture: Boolean(row.is_early_departure ?? false),
    source: row.source,
    latestCorrectionId: row.latest_correction_id ?? null,
    latestCorrectionStatus: row.latest_correction_status ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapCorrectionRow(
  row: Record<string, unknown>,
  options: {
    includeReviewReason?: boolean;
    includeOriginalSnapshot?: boolean;
    includeAppliedSnapshot?: boolean;
  } = {}
) {
  const dto: Record<string, unknown> = {
    correctionId: row.correction_id,
    attendanceId: row.attendance_id,
    tenantId: row.tenant_id,
    employeeId: row.employee_id,
    workDate: row.work_date,
    requestedCheckInAt: row.requested_check_in_at,
    requestedCheckOutAt: row.requested_check_out_at,
    requestedStatus: row.requested_status,
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reviewedByRole: row.reviewed_by_role ?? null,
    reviewedAt: row.reviewed_at ?? null,
  };
  if (options.includeOriginalSnapshot !== false) {
    dto.originalSnapshot = row.original_snapshot;
  }
  if (options.includeReviewReason !== false) {
    dto.reviewReason = row.review_reason ?? null;
  }
  if (options.includeAppliedSnapshot !== false) {
    dto.appliedSnapshot = row.applied_snapshot ?? null;
  }
  return dto;
}
