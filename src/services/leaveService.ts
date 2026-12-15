import type {
  ApplyLeaveInput,
  ApplyLeaveResult,
  CancelLeaveInput,
  CancelLeaveResult,
  DeleteTenantHolidayInput,
  GetLeaveDashboardInput,
  GetLeaveDashboardResult,
  HalfDaySession,
  LeaveBalanceDoc,
  LeaveDayUnit,
  LeaveEntitlementBucket,
  LeaveEntitlementMap,
  LeaveRequestDoc,
  LeaveScopeKind,
  LeaveStatus,
  LeaveTypeCode,
  ListLeaveRequestsInput,
  ListLeaveRequestsResult,
  ReviewLeaveInput,
  ReviewLeaveResult,
  TenantHolidayDoc,
  UpsertLeaveEntitlementInput,
  UpsertLeaveEntitlementResult,
  UpsertTenantHolidayInput,
} from '../../functions/src/leave/types';
import {
  LEAVE_TIMEZONE,
  LEAVE_TYPE_LABELS,
  VALID_DAY_UNITS,
  VALID_HALF_DAY_SESSIONS,
  VALID_LEAVE_STATUSES,
  VALID_LEAVE_TYPES,
  calculateLeaveDays,
  isValidLeaveDate,
  resolveIstBusinessDate,
} from '../../functions/src/leave/types';
import { invokeSupabaseFunction } from '../lib/supabase';

export {
  LEAVE_TIMEZONE,
  LEAVE_TYPE_LABELS,
  VALID_DAY_UNITS,
  VALID_HALF_DAY_SESSIONS,
  VALID_LEAVE_STATUSES,
  VALID_LEAVE_TYPES,
  calculateLeaveDays,
  isValidLeaveDate,
  resolveIstBusinessDate,
};

export type {
  ApplyLeaveInput,
  ApplyLeaveResult,
  CancelLeaveInput,
  CancelLeaveResult,
  DeleteTenantHolidayInput,
  GetLeaveDashboardInput,
  GetLeaveDashboardResult,
  HalfDaySession,
  LeaveBalanceDoc,
  LeaveDayUnit,
  LeaveEntitlementBucket,
  LeaveEntitlementMap,
  LeaveRequestDoc,
  LeaveScopeKind,
  LeaveStatus,
  LeaveTypeCode,
  ListLeaveRequestsInput,
  ListLeaveRequestsResult,
  ReviewLeaveInput,
  ReviewLeaveResult,
  TenantHolidayDoc,
  UpsertLeaveEntitlementInput,
  UpsertLeaveEntitlementResult,
  UpsertTenantHolidayInput,
};

export interface LiveLeaveBackendError {
  unavailable: boolean;
  code: string;
  message: string;
}

export function classifyLeaveCallableError(
  error: unknown,
  functionName: string
): LiveLeaveBackendError {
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
      message: `Live leave service (${functionName}) is not reachable right now. Ensure Cloud Functions are deployed and try again.`,
    };
  }

  return {
    unavailable: false,
    code: code || 'unknown',
    message: rawMessage || `Leave operation (${functionName}) failed.`,
  };
}

export async function callGetLeaveDashboard(
  input: GetLeaveDashboardInput = {}
): Promise<GetLeaveDashboardResult> {
  return invokeSupabaseFunction<GetLeaveDashboardInput, GetLeaveDashboardResult>(
    'getLeaveDashboard',
    input
  );
}

export async function callApplyLeave(input: ApplyLeaveInput): Promise<ApplyLeaveResult> {
  return invokeSupabaseFunction<ApplyLeaveInput, ApplyLeaveResult>('applyLeave', input);
}

export async function callCancelLeave(input: CancelLeaveInput): Promise<CancelLeaveResult> {
  return invokeSupabaseFunction<CancelLeaveInput, CancelLeaveResult>('cancelLeave', input);
}

export async function callReviewLeaveRequest(
  input: ReviewLeaveInput
): Promise<ReviewLeaveResult> {
  return invokeSupabaseFunction<ReviewLeaveInput, ReviewLeaveResult>('reviewLeaveRequest', input);
}

export async function callListLeaveRequests(
  input: ListLeaveRequestsInput = {}
): Promise<ListLeaveRequestsResult> {
  return invokeSupabaseFunction<ListLeaveRequestsInput, ListLeaveRequestsResult>(
    'listLeaveRequests',
    input
  );
}

export async function callUpsertLeaveEntitlement(
  input: UpsertLeaveEntitlementInput
): Promise<UpsertLeaveEntitlementResult> {
  return invokeSupabaseFunction<UpsertLeaveEntitlementInput, UpsertLeaveEntitlementResult>(
    'upsertLeaveEntitlement',
    input
  );
}

export async function callUpsertTenantHoliday(
  input: UpsertTenantHolidayInput
): Promise<TenantHolidayDoc> {
  return invokeSupabaseFunction<UpsertTenantHolidayInput, TenantHolidayDoc>(
    'upsertTenantHoliday',
    input
  );
}

export async function callDeleteTenantHoliday(
  input: DeleteTenantHolidayInput
): Promise<{ deleted: true; date: string }> {
  return invokeSupabaseFunction<DeleteTenantHolidayInput, { deleted: true; date: string }>(
    'deleteTenantHoliday',
    input
  );
}

export function generateLeaveIdempotencyKey(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `lv_${Date.now().toString(36)}_${rand}`;
}

export interface LeaveFilterCriteria {
  search?: string;
  status?: LeaveStatus | 'ALL';
  leaveType?: LeaveTypeCode | 'ALL';
}

export function filterAndSortLiveLeaveRequests(
  requests: readonly LeaveRequestDoc[],
  criteria: LeaveFilterCriteria,
  employeeNamesById: ReadonlyMap<string, string> = new Map()
): LeaveRequestDoc[] {
  const query = (criteria.search ?? '').trim().toLowerCase();
  return requests
    .filter((r) => {
      if (criteria.status && criteria.status !== 'ALL' && r.status !== criteria.status) {
        return false;
      }
      if (criteria.leaveType && criteria.leaveType !== 'ALL' && r.leaveType !== criteria.leaveType) {
        return false;
      }
      if (query) {
        const empName = (employeeNamesById.get(r.employeeId) ?? '').toLowerCase();
        const matches =
          r.employeeId.toLowerCase().includes(query) ||
          empName.includes(query) ||
          r.reason.toLowerCase().includes(query) ||
          r.leaveType.toLowerCase().includes(query);
        if (!matches) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const byFrom = b.fromDate.localeCompare(a.fromDate);
      if (byFrom !== 0) return byFrom;
      return b.createdAt.localeCompare(a.createdAt);
    });
}
