import type { RoleCode } from '../data/vetanosSeed';
import type {
  AttendanceCorrectionDoc,
  AttendanceRecordDoc,
  AttendanceStatus,
  CorrectableAttendanceStatus,
} from './attendanceService';
import {
  calculateLeaveDays,
  type HalfDaySession,
  type LeaveDayUnit,
  type LeaveRequestDoc,
  type LeaveTypeCode,
  type TenantHolidayDoc,
} from './leaveService';

export type CalendarDayKind =
  | AttendanceStatus
  | 'WFH'
  | 'UNRECORDED';

export interface CalendarDayCell {
  isoDate: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  kind: CalendarDayKind;
  record?: AttendanceRecordDoc;
  holiday?: TenantHolidayDoc;
  leave?: LeaveRequestDoc;
}

export interface CalendarMonthSummary {
  year: number;
  month: number; // 1-12
  days: CalendarDayCell[];
  totals: {
    present: number;
    late: number;
    absent: number;
    wfh: number;
    leave: number;
    holiday: number;
    weekOff: number;
    workedMinutes: number;
  };
}

function toIsoDateUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildAttendanceCalendarMonth(params: {
  year: number;
  month: number; // 1-12
  records: readonly AttendanceRecordDoc[];
  holidays?: readonly TenantHolidayDoc[];
  leaveRequests?: readonly LeaveRequestDoc[];
  todayIso?: string;
}): CalendarMonthSummary {
  const { year, month, records, holidays = [], leaveRequests = [], todayIso = '' } = params;
  const firstOfMonth = new Date(Date.UTC(year, month - 1, 1));
  // Monday = 0 ... Sunday = 6
  const startDow = (firstOfMonth.getUTCDay() + 6) % 7;
  const gridStart = new Date(Date.UTC(year, month - 1, 1 - startDow));

  const recordMap = new Map<string, AttendanceRecordDoc>();
  for (const r of records) {
    recordMap.set(r.workDate, r);
  }
  const holidayMap = new Map<string, TenantHolidayDoc>();
  for (const h of holidays) {
    holidayMap.set(h.date, h);
  }

  const days: CalendarDayCell[] = [];
  const totals = {
    present: 0,
    late: 0,
    absent: 0,
    wfh: 0,
    leave: 0,
    holiday: 0,
    weekOff: 0,
    workedMinutes: 0,
  };

  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart.getTime() + i * 86_400_000);
    const isoDate = toIsoDateUtc(d);
    const inCurrentMonth = d.getUTCMonth() + 1 === month;
    const dow = d.getUTCDay(); // 0=Sun, 6=Sat
    const record = recordMap.get(isoDate);
    const holiday = holidayMap.get(isoDate);
    const leave = leaveRequests.find(
      (lr) => lr.status === 'APPROVED' && lr.fromDate <= isoDate && lr.toDate >= isoDate
    );

    let kind: CalendarDayKind = 'UNRECORDED';
    const recordMode = (record as (AttendanceRecordDoc & { workMode?: string }) | undefined)?.workMode;
    if (record) {
      if ((recordMode === 'REMOTE' || recordMode === 'WFH') && (record.attendanceStatus === 'PRESENT' || record.attendanceStatus === 'LATE')) {
        kind = 'WFH';
      } else {
        kind = record.attendanceStatus;
      }
    } else if (holiday) {
      kind = 'HOLIDAY';
    } else if (leave) {
      kind = 'ON_LEAVE';
    } else if (dow === 0 || dow === 6) {
      kind = 'WEEK_OFF';
    } else if (todayIso && isoDate < todayIso && inCurrentMonth) {
      kind = 'ABSENT';
    }

    if (inCurrentMonth) {
      if (kind === 'PRESENT') totals.present += 1;
      else if (kind === 'LATE') totals.late += 1;
      else if (kind === 'ABSENT') totals.absent += 1;
      else if (kind === 'WFH') totals.wfh += 1;
      else if (kind === 'ON_LEAVE') totals.leave += 1;
      else if (kind === 'HOLIDAY') totals.holiday += 1;
      else if (kind === 'WEEK_OFF') totals.weekOff += 1;
      if (record?.workedMinutes) totals.workedMinutes += record.workedMinutes;
    }

    days.push({
      isoDate,
      dayOfMonth: d.getUTCDate(),
      inCurrentMonth,
      kind,
      record,
      holiday,
      leave,
    });
  }

  return { year, month, days, totals };
}

export function computeAttendanceDashboardMetrics(
  records: readonly AttendanceRecordDoc[],
  corrections: readonly AttendanceCorrectionDoc[],
  todayIso: string
) {
  const todayRecords = records.filter((r) => r.workDate === todayIso);
  let presentToday = 0;
  let absentToday = 0;
  let lateArrivals = 0;
  let workingRemotely = 0;
  let onLeave = 0;

  for (const r of todayRecords) {
    if (r.attendanceStatus === 'PRESENT') presentToday += 1;
    else if (r.attendanceStatus === 'LATE') {
      presentToday += 1;
      lateArrivals += 1;
    } else if (r.attendanceStatus === 'ABSENT') absentToday += 1;
    else if (r.attendanceStatus === 'ON_LEAVE') onLeave += 1;

    const mode = (r as AttendanceRecordDoc & { workMode?: string }).workMode;
    if (mode === 'REMOTE' || mode === 'WFH') workingRemotely += 1;
  }

  const pendingCorrections = corrections.filter((c) => c.status === 'PENDING').length;

  return {
    presentToday,
    absentToday,
    lateArrivals,
    workingRemotely,
    onLeave,
    pendingCorrections,
  };
}

export function validateCorrectionRequestInput(params: {
  workDate: string;
  requestedStatus: CorrectableAttendanceStatus;
  requestedCheckInTime?: string;
  requestedCheckOutTime?: string;
  reason: string;
}): { valid: boolean; error: string | null } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.workDate.trim())) {
    return { valid: false, error: 'Please select a valid attendance date (YYYY-MM-DD).' };
  }
  if (params.reason.trim().length < 5) {
    return { valid: false, error: 'Please provide a clear reason (at least 5 characters).' };
  }
  if (
    params.requestedCheckInTime &&
    params.requestedCheckOutTime &&
    params.requestedCheckOutTime <= params.requestedCheckInTime
  ) {
    return { valid: false, error: 'Requested check-out time must be after check-in time.' };
  }
  return { valid: true, error: null };
}

export function validateLeaveApplicationInput(params: {
  leaveType: LeaveTypeCode;
  fromDate: string;
  toDate: string;
  dayUnit: LeaveDayUnit;
  halfDaySession?: HalfDaySession;
  reason: string;
  availableBalance: number | null;
  holidays?: readonly TenantHolidayDoc[];
}): { valid: boolean; requestedDays: number; error: string | null } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(params.fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(params.toDate)) {
    return { valid: false, requestedDays: 0, error: 'Select valid start and end dates.' };
  }
  if (params.toDate < params.fromDate) {
    return { valid: false, requestedDays: 0, error: 'End date cannot be earlier than start date.' };
  }
  if (params.dayUnit === 'HALF_DAY' && params.fromDate !== params.toDate) {
    return { valid: false, requestedDays: 0, error: 'Half-day leave must be for a single date.' };
  }
  if (params.reason.trim().length < 5) {
    return { valid: false, requestedDays: 0, error: 'Please enter a leave reason (at least 5 characters).' };
  }

  const holidayDates = new Set((params.holidays ?? []).map((h) => h.date));
  const requestedDays = calculateLeaveDays(
    params.fromDate,
    params.toDate,
    params.dayUnit,
    holidayDates
  );

  if (requestedDays <= 0) {
    return {
      valid: false,
      requestedDays: 0,
      error: 'Selected dates fall entirely on holidays or weekends.',
    };
  }

  if (params.availableBalance !== null && requestedDays > params.availableBalance) {
    return {
      valid: false,
      requestedDays,
      error: `Requested ${requestedDays} day(s) exceeds available balance (${params.availableBalance}).`,
    };
  }

  return { valid: true, requestedDays, error: null };
}

export function canReviewRequest(params: {
  callerRole: RoleCode;
  callerEmployeeId: string;
  targetEmployeeId: string;
}): boolean {
  if (params.callerEmployeeId === params.targetEmployeeId) {
    return false;
  }
  return (
    params.callerRole === 'TENANT_OWNER' ||
    params.callerRole === 'TENANT_ADMIN' ||
    params.callerRole === 'HR_ADMIN' ||
    params.callerRole === 'HR_EXECUTIVE' ||
    params.callerRole === 'MANAGER'
  );
}
