import type {
  AttendanceCheckInInput,
  AttendanceCheckOutInput,
  AttendanceCorrectionDoc,
  AttendanceCorrectionStatus,
  AttendancePunchResult,
  AttendanceRecordDoc,
  AttendanceScopeKind,
  AttendanceStatus,
  CorrectableAttendanceStatus,
  ListAttendanceCorrectionsInput,
  ListAttendanceCorrectionsResult,
  ListAttendanceInput,
  ListAttendanceResult,
  RequestAttendanceCorrectionInput,
  ReviewAttendanceCorrectionInput,
} from '../../functions/src/attendance/types';
import {
  ATTENDANCE_TIMEZONE,
  CORRECTABLE_TARGET_STATUSES,
  VALID_ATTENDANCE_STATUSES,
  VALID_CORRECTION_STATUSES,
  buildAttendanceId,
  formatUtcIsoToIstTime,
  isCorrectableAttendanceStatus,
  isValidAttendanceStatus,
  isValidBusinessDate,
  isValidCorrectionStatus,
  istDateAndTimeToUtcIso,
  resolveIstDateTime,
} from '../../functions/src/attendance/types';
import { invokeSupabaseFunction } from '../lib/supabase';
import {
  TrustedAuthPrincipal,
  roleHasPermission,
  validatePrincipalIntegrity,
} from '../rbac';

export {
  ATTENDANCE_TIMEZONE,
  CORRECTABLE_TARGET_STATUSES,
  VALID_ATTENDANCE_STATUSES,
  VALID_CORRECTION_STATUSES,
  buildAttendanceId,
  formatUtcIsoToIstTime,
  isCorrectableAttendanceStatus,
  isValidAttendanceStatus,
  isValidBusinessDate,
  isValidCorrectionStatus,
  istDateAndTimeToUtcIso,
  resolveIstDateTime,
};

export type {
  AttendanceCheckInInput,
  AttendanceCheckOutInput,
  AttendanceCorrectionDoc,
  AttendanceCorrectionStatus,
  AttendancePunchResult,
  AttendanceRecordDoc,
  AttendanceScopeKind,
  AttendanceStatus,
  CorrectableAttendanceStatus,
  ListAttendanceCorrectionsInput,
  ListAttendanceCorrectionsResult,
  ListAttendanceInput,
  ListAttendanceResult,
  RequestAttendanceCorrectionInput,
  ReviewAttendanceCorrectionInput,
};

export interface LiveAttendanceBackendError {
  unavailable: boolean;
  code: string;
  message: string;
}

export function classifyAttendanceCallableError(
  error: unknown,
  functionName: string
): LiveAttendanceBackendError {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const rawMessage = error instanceof Error ? error.message : '';

  if (
    code === 'functions/not-found' ||
    code === 'functions/unavailable' ||
    code === 'functions/deadline-exceeded' ||
    rawMessage.toLowerCase().includes('cors') ||
    rawMessage.toLowerCase().includes('failed to fetch')
  ) {
    return {
      unavailable: true,
      code: code || 'functions/unavailable',
      message: `Live Attendance Cloud Function (${functionName}) is not yet deployed or reachable in this Firebase project. No demo records or fabricated metrics are shown.`,
    };
  }

  if (code === 'functions/permission-denied') {
    return {
      unavailable: false,
      code,
      message: rawMessage || 'You are not authorized to perform this attendance action.',
    };
  }
  if (code === 'functions/already-exists') {
    return {
      unavailable: false,
      code,
      message: rawMessage || 'An attendance entry or pending correction already exists for this work date.',
    };
  }
  if (code === 'functions/failed-precondition') {
    return {
      unavailable: false,
      code,
      message: rawMessage || 'Attendance state preconditions were not satisfied. Refresh and try again.',
    };
  }
  if (code === 'functions/invalid-argument') {
    return {
      unavailable: false,
      code,
      message: rawMessage || 'Please verify the attendance date, times, and reason and retry.',
    };
  }
  if (code === 'functions/unauthenticated') {
    return {
      unavailable: false,
      code,
      message: 'Your Firebase session expired. Sign in again to access Live attendance.',
    };
  }

  return {
    unavailable: false,
    code: code || 'functions/internal',
    message: rawMessage || `Unable to complete ${functionName}. Please retry.`,
  };
}

/** Resolves the caller's authorized Live attendance view scope via TASK 04.1 RBAC. */
export function resolveLiveAttendanceScope(
  principal: TrustedAuthPrincipal | null | undefined
): AttendanceScopeKind {
  const integrity = validatePrincipalIntegrity(principal, 'live');
  if (!integrity.allowed || !principal) return 'none';
  if (roleHasPermission(principal.role, 'attendance.view_all')) return 'organization';
  if (roleHasPermission(principal.role, 'attendance.view_team')) return 'team';
  if (roleHasPermission(principal.role, 'attendance.view_own')) return 'self';
  return 'none';
}

export function generateClientIdempotencyKey(prefix: 'ci' | 'co', workDate: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${workDate.replace(/-/g, '')}_${rand}`;
}

export async function callAttendanceCheckIn(
  payload: AttendanceCheckInInput
): Promise<AttendancePunchResult> {
  return invokeSupabaseFunction<AttendanceCheckInInput, AttendancePunchResult>(
    'attendanceCheckIn',
    payload
  );
}

export async function callAttendanceCheckOut(
  payload: AttendanceCheckOutInput
): Promise<AttendancePunchResult> {
  return invokeSupabaseFunction<AttendanceCheckOutInput, AttendancePunchResult>(
    'attendanceCheckOut',
    payload
  );
}

export async function callListAttendanceRecords(
  payload: ListAttendanceInput
): Promise<ListAttendanceResult> {
  return invokeSupabaseFunction<ListAttendanceInput, ListAttendanceResult>(
    'listAttendanceRecords',
    payload
  );
}

export async function callRequestAttendanceCorrection(
  payload: RequestAttendanceCorrectionInput
): Promise<AttendanceCorrectionDoc> {
  return invokeSupabaseFunction<RequestAttendanceCorrectionInput, AttendanceCorrectionDoc>(
    'requestAttendanceCorrection',
    payload
  );
}

export async function callReviewAttendanceCorrection(
  payload: ReviewAttendanceCorrectionInput
): Promise<AttendanceCorrectionDoc> {
  return invokeSupabaseFunction<ReviewAttendanceCorrectionInput, AttendanceCorrectionDoc>(
    'reviewAttendanceCorrection',
    payload
  );
}

export async function callListAttendanceCorrections(
  payload: ListAttendanceCorrectionsInput
): Promise<ListAttendanceCorrectionsResult> {
  return invokeSupabaseFunction<ListAttendanceCorrectionsInput, ListAttendanceCorrectionsResult>(
    'listAttendanceCorrections',
    payload
  );
}

export function formatMinutesAsHours(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0.0h';
  return `${(minutes / 60).toFixed(1)}h`;
}

export interface EmployeeMetaSummary {
  displayName: string;
  department: string;
}

export function filterAndSortLiveAttendance(
  records: readonly AttendanceRecordDoc[],
  employeeMeta: ReadonlyMap<string, EmployeeMetaSummary>,
  params: {
    query?: string;
    department?: string;
  }
): AttendanceRecordDoc[] {
  const q = (params.query ?? '').trim().toLowerCase();
  const dept = params.department && params.department !== 'ALL' ? params.department : null;

  return records
    .filter((r) => {
      const meta = employeeMeta.get(r.employeeId);
      if (dept && meta?.department !== dept) return false;
      if (!q) return true;
      return (
        r.employeeId.toLowerCase().includes(q) ||
        (meta?.displayName.toLowerCase().includes(q) ?? false) ||
        (meta?.department.toLowerCase().includes(q) ?? false)
      );
    })
    .sort((a, b) => {
      const dateCmp = b.workDate.localeCompare(a.workDate);
      return dateCmp !== 0 ? dateCmp : a.employeeId.localeCompare(b.employeeId);
    });
}
