import type { RoleCode } from '../data/vetanosSeed';
import {
  SUPPORTED_ROLES,
  TrustedAuthPrincipal,
  UserAccountStatus,
  authorizeAction,
  canCallerAssignRole,
  isSupportedRole,
  roleHasPermission,
  validatePrincipalIntegrity,
} from '../rbac';
import {
  ListTenantUserProfilesOptions,
  TenantUserProfilesPageResult,
  UserProfile,
  UserProfilePageCursor,
  listTenantUserProfiles,
} from './userProfileService';

/**
 * Centralized Dashboard & People Foundation service layer (TASK 04.2).
 *
 * Design guarantees:
 * - Reuses TASK 04.1 centralized RBAC (`src/rbac`) with zero duplicate role matrices.
 * - Strictly isolates Live mode from Demo Preview datasets.
 * - Never fabricates HR business metrics or queries locked Firestore collections
 *   (`/employees`, `/attendance`, `/leaves`, `/payroll`, `/compensation`, `/auditLogs`).
 * - Separates Employment Status (`ACTIVE` | `PROBATION` | `ON_LEAVE`) from
 *   Firebase Account Access Status (`ACTIVE` | `INACTIVE` | `SUSPENDED`).
 */

export type DashboardDataScope = 'organization' | 'team' | 'self' | 'none';
export type LivePeopleDirectoryScope = 'tenant_accounts' | 'self_only' | 'none';

export interface LiveTenantAccountSummary {
  tenantId: string;
  totalAccounts: number;
  activeAccounts: number;
  inactiveAccounts: number;
  suspendedAccounts: number;
  roleBreakdown: Array<{ role: RoleCode; count: number }>;
}

export interface LiveDashboardModel {
  authorized: boolean;
  scope: DashboardDataScope;
  canViewTenantAccounts: boolean;
  canProvisionAccounts: boolean;
  canViewOrgPayrollMetrics: boolean;
  tenantAccountSummary: LiveTenantAccountSummary | null;
}

export interface LivePeopleFilterInput {
  query: string;
  role: RoleCode | 'ALL';
  status: UserAccountStatus | 'ALL';
}

export interface LiveTenantProfilesLoadResult {
  status: 'loaded' | 'restricted' | 'error';
  profiles: UserProfile[];
  nextCursor?: UserProfilePageCursor | null;
  hasMore?: boolean;
  error: string | null;
}

export interface ProfileEditValidationInput {
  displayName: string;
  employeeId?: string;
  role?: RoleCode;
  /** Explicitly rejected if client attempts to smuggle tenantId or status changes. */
  tenantId?: string;
  status?: UserAccountStatus;
}

export interface ProfileEditValidationResult {
  allowed: boolean;
  reasonCode:
    | 'ALLOWED_SELF_DISPLAY_NAME'
    | 'ALLOWED_ADMIN_PROFILE_UPDATE'
    | 'UNAUTHENTICATED'
    | 'PERMISSION_DENIED'
    | 'CROSS_TENANT_DENIED'
    | 'TENANT_REASSIGNMENT_DENIED'
    | 'STATUS_DIRECT_EDIT_DENIED'
    | 'SELF_PRIVILEGED_FIELD_DENIED'
    | 'ROLE_HIERARCHY_DENIED'
    | 'INVALID_INPUT';
  message: string;
}

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

/**
 * Resolves the authorized Dashboard scope strictly from TASK 04.1 permissions.
 */
export function resolveDashboardScope(
  principal: TrustedAuthPrincipal | null | undefined,
  requiredEnvironment?: 'live' | 'demo_preview'
): DashboardDataScope {
  const integrity = validatePrincipalIntegrity(principal, requiredEnvironment);
  if (!integrity.allowed || !principal) {
    return 'none';
  }
  if (!roleHasPermission(principal.role, 'dashboard.view')) {
    return 'none';
  }
  if (roleHasPermission(principal.role, 'dashboard.view_organization')) {
    return 'organization';
  }
  if (roleHasPermission(principal.role, 'dashboard.view_team')) {
    return 'team';
  }
  return 'self';
}

/**
 * Resolves Live People directory scope aligned with both TASK 04.1 RBAC and `firestore.rules`.
 * Only roles with `administration.view_users` (`SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`)
 * are permitted to list `/users` in their tenant; all other active verified roles get `self_only`.
 */
export function resolveLivePeopleScope(
  principal: TrustedAuthPrincipal | null | undefined
): LivePeopleDirectoryScope {
  const integrity = validatePrincipalIntegrity(principal, 'live');
  if (!integrity.allowed || !principal) {
    return 'none';
  }
  if (
    roleHasPermission(principal.role, 'administration.view_users') &&
    roleHasPermission(principal.role, 'people.view_all')
  ) {
    return 'tenant_accounts';
  }
  if (roleHasPermission(principal.role, 'people.view_own')) {
    return 'self_only';
  }
  return 'none';
}

/**
 * Builds the authorized Live Dashboard summary strictly from real same-tenant `/users` profiles.
 * - Never fabricates HR metrics (headcount, attendance, leave, or payroll figures).
 * - Never leaks records from other tenants (even for `SUPER_ADMIN`).
 * - Never exposes tenant account totals to roles lacking `administration.view_users`.
 */
export function buildLiveDashboardModel(
  principal: TrustedAuthPrincipal | null | undefined,
  rawTenantProfiles: readonly UserProfile[]
): LiveDashboardModel {
  const scope = resolveDashboardScope(principal, 'live');
  if (scope === 'none' || !principal) {
    return {
      authorized: false,
      scope: 'none',
      canViewTenantAccounts: false,
      canProvisionAccounts: false,
      canViewOrgPayrollMetrics: false,
      tenantAccountSummary: null,
    };
  }

  const canViewTenantAccounts =
    authorizeAction(principal, 'administration.view_users', {
      tenantId: principal.tenantId,
      environment: 'live',
    }).allowed && scope === 'organization';

  const canProvisionAccounts =
    authorizeAction(principal, 'administration.provision_users', {
      tenantId: principal.tenantId,
      environment: 'live',
    }).allowed &&
    authorizeAction(principal, 'administration.assign_roles', {
      tenantId: principal.tenantId,
      environment: 'live',
    }).allowed;

  const canViewOrgPayrollMetrics = authorizeAction(principal, 'payroll.view_all', {
    tenantId: principal.tenantId,
    environment: 'live',
  }).allowed;

  if (!canViewTenantAccounts) {
    return {
      authorized: true,
      scope,
      canViewTenantAccounts: false,
      canProvisionAccounts: false,
      canViewOrgPayrollMetrics,
      tenantAccountSummary: null,
    };
  }

  // Strictly enforce tenant isolation on incoming profiles (defense in depth)
  const scopedProfiles = rawTenantProfiles.filter((p) => p.tenantId === principal.tenantId);

  let activeAccounts = 0;
  let inactiveAccounts = 0;
  let suspendedAccounts = 0;
  const countsByRole = new Map<RoleCode, number>();

  for (const profile of scopedProfiles) {
    if (profile.status === 'ACTIVE') activeAccounts += 1;
    else if (profile.status === 'INACTIVE') inactiveAccounts += 1;
    else if (profile.status === 'SUSPENDED') suspendedAccounts += 1;
    countsByRole.set(profile.role, (countsByRole.get(profile.role) ?? 0) + 1);
  }

  const roleBreakdown = SUPPORTED_ROLES.map((role) => ({
    role,
    count: countsByRole.get(role) ?? 0,
  })).filter((entry) => entry.count > 0);

  return {
    authorized: true,
    scope,
    canViewTenantAccounts: true,
    canProvisionAccounts,
    canViewOrgPayrollMetrics,
    tenantAccountSummary: {
      tenantId: principal.tenantId,
      totalAccounts: scopedProfiles.length,
      activeAccounts,
      inactiveAccounts,
      suspendedAccounts,
      roleBreakdown,
    },
  };
}

/**
 * Filters Live `/users` profiles strictly within authorized tenant & scope using only
 * fields that actually exist on `UserProfile` (`displayName`, `email`, `employeeId`, `role`, `status`).
 */
export function filterLiveUserProfiles(
  principal: TrustedAuthPrincipal | null | undefined,
  profiles: readonly UserProfile[],
  filters: LivePeopleFilterInput
): UserProfile[] {
  const scope = resolveLivePeopleScope(principal);
  if (scope === 'none' || !principal) {
    return [];
  }

  // Enforce tenant isolation first, then self-only boundary if caller cannot list tenant accounts
  const authorizedProfiles = profiles.filter((p) => {
    if (p.tenantId !== principal.tenantId) return false;
    if (scope === 'self_only') return p.uid === principal.uid;
    return true;
  });

  const q = filters.query.trim().toLowerCase();

  return authorizedProfiles.filter((p) => {
    if (filters.role !== 'ALL' && p.role !== filters.role) return false;
    if (filters.status !== 'ALL' && p.status !== filters.status) return false;
    if (!q) return true;
    return (
      p.displayName.toLowerCase().includes(q) ||
      p.email.toLowerCase().includes(q) ||
      p.employeeId.toLowerCase().includes(q)
    );
  });
}

/**
 * Validates a Live `/users/{uid}` profile edit request against TASK 04.1 RBAC and
 * `firestore.rules` before submitting to Firestore.
 *
 * Explicitly prevents:
 * - Cross-tenant edits (even by `SUPER_ADMIN`).
 * - Tenant reassignment (`tenantId` change).
 * - Direct client-side `status` modification (must use `updateEmployeeAccountStatus` Cloud Function).
 * - Self-escalation of `role` or self-modification of `employeeId`.
 * - Role hierarchy violations (e.g. `HR_ADMIN` editing/assigning `HR_ADMIN`, `TENANT_ADMIN`, `SUPER_ADMIN`).
 */
export function validateLiveProfileEditRequest(
  principal: TrustedAuthPrincipal | null | undefined,
  target: UserProfile,
  patch: ProfileEditValidationInput
): ProfileEditValidationResult {
  const integrity = validatePrincipalIntegrity(principal, 'live');
  if (!integrity.allowed || !principal) {
    return {
      allowed: false,
      reasonCode: 'UNAUTHENTICATED',
      message: integrity.message,
    };
  }

  if (target.tenantId !== principal.tenantId) {
    return {
      allowed: false,
      reasonCode: 'CROSS_TENANT_DENIED',
      message: 'Cross-tenant employee profile edits are strictly prohibited.',
    };
  }

  if (patch.tenantId !== undefined && patch.tenantId.trim() !== target.tenantId) {
    return {
      allowed: false,
      reasonCode: 'TENANT_REASSIGNMENT_DENIED',
      message: 'Tenant membership is immutable and cannot be changed through client edits.',
    };
  }

  if (patch.status !== undefined && patch.status !== target.status) {
    return {
      allowed: false,
      reasonCode: 'STATUS_DIRECT_EDIT_DENIED',
      message:
        'Account access status cannot be modified directly. Use the trusted updateEmployeeAccountStatus Cloud Function.',
    };
  }

  const cleanName = typeof patch.displayName === 'string' ? patch.displayName.trim() : '';
  if (!cleanName || cleanName.length > 120) {
    return {
      allowed: false,
      reasonCode: 'INVALID_INPUT',
      message: 'Employee full name is required and must be 120 characters or fewer.',
    };
  }

  const isSelf = principal.uid === target.uid;

  if (isSelf) {
    const triesRoleChange = patch.role !== undefined && patch.role !== target.role;
    const triesEmpIdChange =
      patch.employeeId !== undefined && patch.employeeId.trim() !== target.employeeId;
    if (triesRoleChange || triesEmpIdChange) {
      return {
        allowed: false,
        reasonCode: 'SELF_PRIVILEGED_FIELD_DENIED',
        message: 'Users can only update their own display name — role and employee ID are immutable to self.',
      };
    }
    return {
      allowed: true,
      reasonCode: 'ALLOWED_SELF_DISPLAY_NAME',
      message: 'Authorized to update own display name.',
    };
  }

  // Editing another user requires both people.update and administration.assign_roles within tenant
  const canUpdatePeople = authorizeAction(principal, 'people.update', {
    tenantId: target.tenantId,
    environment: 'live',
  });
  const canAssignRoles = authorizeAction(principal, 'administration.assign_roles', {
    tenantId: target.tenantId,
    environment: 'live',
  });
  if (!canUpdatePeople.allowed || !canAssignRoles.allowed) {
    return {
      allowed: false,
      reasonCode: 'PERMISSION_DENIED',
      message: `Role ${principal.role} is not authorized to edit other employee profiles.`,
    };
  }

  const nextEmployeeId = (patch.employeeId ?? target.employeeId).trim();
  if (!nextEmployeeId || nextEmployeeId.length > 64 || !VALID_ID_PATTERN.test(nextEmployeeId)) {
    return {
      allowed: false,
      reasonCode: 'INVALID_INPUT',
      message: 'Employee ID must be 1–64 alphanumeric, hyphen, or underscore characters.',
    };
  }

  const nextRole = patch.role ?? target.role;
  if (!isSupportedRole(nextRole)) {
    return {
      allowed: false,
      reasonCode: 'INVALID_INPUT',
      message: 'Requested role is not supported.',
    };
  }

  if (
    !canCallerAssignRole(principal.role, target.role) ||
    !canCallerAssignRole(principal.role, nextRole)
  ) {
    return {
      allowed: false,
      reasonCode: 'ROLE_HIERARCHY_DENIED',
      message: `Role ${principal.role} cannot edit ${target.role} accounts or assign role ${nextRole}.`,
    };
  }

  return {
    allowed: true,
    reasonCode: 'ALLOWED_ADMIN_PROFILE_UPDATE',
    message: 'Authorized to update employee profile within role hierarchy.',
  };
}

/**
 * Service abstraction for loading Live tenant `/users` profiles.
 * - Checks centralized RBAC before issuing ANY Firestore query (zero unauthorized queries).
 * - Never falls back to Demo Preview seed data on error or restriction.
 */
export async function loadLiveTenantProfilesForPrincipal(
  principal: TrustedAuthPrincipal | null | undefined,
  fetcher: (
    tenantId: string,
    options?: ListTenantUserProfilesOptions
  ) => Promise<UserProfile[] | TenantUserProfilesPageResult> = listTenantUserProfiles,
  options?: ListTenantUserProfilesOptions
): Promise<LiveTenantProfilesLoadResult> {
  const scope = resolveLivePeopleScope(principal);
  if (scope !== 'tenant_accounts' || !principal) {
    return {
      status: 'restricted',
      profiles: [],
      nextCursor: null,
      hasMore: false,
      error: null,
    };
  }

  try {
    const rawResult = await fetcher(principal.tenantId, options);
    const rawProfiles = Array.isArray(rawResult) ? rawResult : rawResult.profiles;
    const nextCursor = Array.isArray(rawResult) ? null : rawResult.nextCursor;
    const hasMore = Array.isArray(rawResult) ? false : rawResult.hasMore;

    // Enforce strict tenant isolation defensively even on returned items
    const tenantOnly = rawProfiles.filter((p) => p.tenantId === principal.tenantId);
    return {
      status: 'loaded',
      profiles: tenantOnly,
      nextCursor,
      hasMore,
      error: null,
    };
  } catch (err) {
    return {
      status: 'error',
      profiles: [],
      nextCursor: null,
      hasMore: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Unable to load tenant accounts from the directory service. Please retry.',
    };
  }
}

