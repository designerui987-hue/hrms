import type { RoleCode } from '../data/vetanosSeed';
import { invokeSupabaseFunction } from '../lib/supabase';
import type { UserAccountStatus } from './userProfileService';

export interface ProvisionEmployeeRequest {
  email: string;
  displayName: string;
  employeeId: string;
  role: RoleCode;
  tenantId: string;
  status?: 'ACTIVE' | 'INACTIVE';
  initialPassword?: string;
}

export interface ProvisionEmployeeResponse {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  status: 'ACTIVE' | 'INACTIVE';
  /** One-time display only. Never persist to localStorage, Firestore, or logs. */
  initialPassword: string;
  passwordGenerated: boolean;
}

export interface UpdateEmployeeAccountStatusRequest {
  targetUid: string;
  nextStatus: UserAccountStatus;
  reason?: string;
}

export interface UpdateEmployeeAccountStatusResponse {
  uid: string;
  email: string;
  displayName: string;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
  previousStatus: UserAccountStatus;
  status: UserAccountStatus;
  authDisabled: boolean;
}

export function formatProvisioningError(
  error: unknown,
  functionName: 'provisionEmployeeAccount' | 'updateEmployeeAccountStatus' = 'provisionEmployeeAccount'
): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const message = error instanceof Error ? error.message : '';

  if (code === 'functions/not-found' || code === 'functions/unavailable') {
    return `The ${functionName} Edge Function is not deployed or unreachable. Deploy Supabase Edge Functions before managing live accounts.`;
  }
  if (code === 'functions/permission-denied') {
    return message || 'You do not have permission to manage this account, role, or tenant.';
  }
  if (code === 'functions/already-exists') {
    return message || 'Operation blocked by an existing conflict (or last active Tenant Admin protection).';
  }
  if (code === 'functions/failed-precondition') {
    return message || 'Account verification preconditions were not satisfied. Please refresh and retry.';
  }
  if (code === 'functions/invalid-argument') {
    return message || 'Please verify all required employee account fields and try again.';
  }
  if (code === 'functions/unauthenticated') {
    return 'Your administrator session expired. Please sign in again.';
  }
  return (
    message ||
    `Unable to reach the ${functionName} Edge Function. Confirm Supabase Edge Functions have been deployed.`
  );
}

export async function provisionEmployeeViaCloudFunction(
  payload: ProvisionEmployeeRequest
): Promise<ProvisionEmployeeResponse> {
  return invokeSupabaseFunction<ProvisionEmployeeRequest, ProvisionEmployeeResponse>(
    'provisionEmployeeAccount',
    payload
  );
}

export async function updateEmployeeAccountStatusViaCloudFunction(
  payload: UpdateEmployeeAccountStatusRequest
): Promise<UpdateEmployeeAccountStatusResponse> {
  return invokeSupabaseFunction<
    UpdateEmployeeAccountStatusRequest,
    UpdateEmployeeAccountStatusResponse
  >('updateEmployeeAccountStatus', payload);
}
