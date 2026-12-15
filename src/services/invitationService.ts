import type { RoleCode } from '../data/vetanosSeed';
import { invokeSupabaseFunction } from '../lib/supabase';

export type InvitationStatus =
  | 'INVITED'
  | 'ACCEPTED'
  | 'EXPIRED'
  | 'REVOKED'
  | 'FAILED';

export interface InvitationDto {
  invitationId: string;
  tenantId: string;
  employeeId: string;
  workEmail: string;
  role: RoleCode;
  status: InvitationStatus;
  expiresAt: string;
  sentAt: string | null;
  attemptCount: number;
  acceptedAt: string | null;
  revokedAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InviteEmployeeRequest {
  employeeId: string;
  role: RoleCode;
}

export interface ResendInvitationRequest {
  invitationId: string;
}

export interface RevokeInvitationRequest {
  invitationId: string;
}

export interface ListInvitationsRequest {
  status?: InvitationStatus | 'ALL';
  employeeId?: string;
  pageSize?: number;
  cursor?: string | null;
}

export interface ListInvitationsResponse {
  invitations: InvitationDto[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface CompleteEmployeeActivationResponse {
  activated: boolean;
  tenantId: string;
  employeeId: string;
  role: RoleCode;
}

export function formatInvitationError(error: unknown, operation = 'invitation'): string {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const message = error instanceof Error ? error.message : '';

  if (code === 'functions/not-found' || code === 'functions/unavailable') {
    return message || `The ${operation} service is currently unavailable. Please try again later.`;
  }
  if (code === 'functions/permission-denied') {
    return message || 'You do not have permission to manage employee invitations.';
  }
  if (code === 'functions/already-exists') {
    return message || 'An active invitation or linked account already exists for this employee.';
  }
  if (code === 'functions/failed-precondition') {
    return message || 'Invitation preconditions were not satisfied. Please refresh and retry.';
  }
  if (code === 'functions/invalid-argument') {
    return message || 'Please verify the employee ID and role before sending an invitation.';
  }
  if (code === 'functions/unauthenticated') {
    return 'Your session has expired. Please sign in again.';
  }
  return message || `Unable to complete ${operation}.`;
}

export async function callInviteEmployee(
  input: InviteEmployeeRequest
): Promise<InvitationDto> {
  return invokeSupabaseFunction<InviteEmployeeRequest, InvitationDto>('inviteEmployee', input);
}

export async function callResendInvitation(
  input: ResendInvitationRequest
): Promise<InvitationDto> {
  return invokeSupabaseFunction<ResendInvitationRequest, InvitationDto>(
    'resendEmployeeInvitation',
    input
  );
}

export async function callRevokeInvitation(
  input: RevokeInvitationRequest
): Promise<InvitationDto> {
  return invokeSupabaseFunction<RevokeInvitationRequest, InvitationDto>(
    'revokeEmployeeInvitation',
    input
  );
}

export async function callListInvitations(
  input: ListInvitationsRequest = {}
): Promise<ListInvitationsResponse> {
  return invokeSupabaseFunction<ListInvitationsRequest, ListInvitationsResponse>(
    'listEmployeeInvitations',
    input
  );
}

export async function callCompleteEmployeeActivation(): Promise<CompleteEmployeeActivationResponse> {
  return invokeSupabaseFunction<Record<string, never>, CompleteEmployeeActivationResponse>(
    'completeEmployeeActivation',
    {}
  );
}
