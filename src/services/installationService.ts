import { invokePublicSupabaseFunction } from '../lib/supabase';

export type InstallationLifecycleStatus =
  | 'NOT_CONFIGURED'
  | 'BOOTSTRAP_PENDING'
  | 'CONFIGURED'
  | 'RECOVERY_REQUIRED';

export interface InstallationStatusResponse {
  status: InstallationLifecycleStatus;
  configured: boolean;
  requiresSetup: boolean;
  companyName: string | null;
  tenantId: string | null;
}

export interface BootstrapCompanyRequest {
  bootstrapCode: string;
  companyName: string;
  officialEmail: string;
  contactPhone?: string;
  address?: string;
  timezone: string;
  workweek: string;
  fiscalYearStartMonth: number;
  adminFullName: string;
  adminEmail: string;
  adminEmployeeId?: string;
}

export interface BootstrapCompanyResponse {
  status: 'BOOTSTRAP_PENDING';
  tenantId: string;
  companyName: string;
  employeeId: string;
  adminEmail: string;
  invitationSent: boolean;
  message: string;
}

export function formatInstallationError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return message || 'Unable to verify or initialize VetanOS installation.';
}

export async function callGetInstallationStatus(): Promise<InstallationStatusResponse> {
  return invokePublicSupabaseFunction<Record<string, never>, InstallationStatusResponse>(
    'getInstallationStatus',
    {}
  );
}

export async function callBootstrapCompanyInstallation(
  payload: BootstrapCompanyRequest
): Promise<BootstrapCompanyResponse> {
  return invokePublicSupabaseFunction<BootstrapCompanyRequest, BootstrapCompanyResponse>(
    'bootstrapCompanyInstallation',
    payload
  );
}
