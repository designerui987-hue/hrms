import type { Permission, RoleCode } from '../../functions/src/rbac';

export type NavTabId =
  | 'overview'
  | 'people'
  | 'attendance'
  | 'leave'
  | 'payroll'
  | 'selfService'
  | 'settings';

export interface RoleScreenSpec {
  role: RoleCode;
  label: string;
  scope: 'Platform' | 'Tenant' | 'Direct Reports' | 'Self';
  visibleNavTabs: readonly NavTabId[];
  restrictedNavTabs: readonly NavTabId[];
  canBulkImportEmployees: boolean;
  canPreparePayroll: boolean;
  canApprovePayroll: boolean;
  canViewOwnPayslipsOnly: boolean;
  requiredPermissions: readonly Permission[];
}

/**
 * Canonical 8-role screen & permission matrix for TASK 07.5 verification.
 * Note: TENANT_OWNER and TENANT_ADMIN share tenant-admin capabilities while keeping
 * platform SUPER_ADMIN strictly separate from tenant roles.
 */
export const ROLE_SCREEN_MATRIX: readonly RoleScreenSpec[] = [
  {
    role: 'SUPER_ADMIN',
    label: 'Platform Super Admin',
    scope: 'Platform',
    visibleNavTabs: ['overview', 'people', 'attendance', 'leave', 'payroll', 'selfService', 'settings'],
    restrictedNavTabs: [],
    canBulkImportEmployees: true,
    canPreparePayroll: true,
    canApprovePayroll: true,
    canViewOwnPayslipsOnly: false,
    requiredPermissions: ['people.view_all', 'people.create', 'payroll.view_all', 'administration.view_audit_logs'],
  },
  {
    role: 'TENANT_OWNER',
    label: 'Tenant Owner / Tenant Admin',
    scope: 'Tenant',
    visibleNavTabs: ['overview', 'people', 'attendance', 'leave', 'payroll', 'selfService', 'settings'],
    restrictedNavTabs: [],
    canBulkImportEmployees: true,
    canPreparePayroll: true,
    canApprovePayroll: true,
    canViewOwnPayslipsOnly: false,
    requiredPermissions: ['people.view_all', 'people.create', 'payroll.view_all', 'administration.view_audit_logs'],
  },
  {
    role: 'HR_ADMIN',
    label: 'HR Admin',
    scope: 'Tenant',
    visibleNavTabs: ['overview', 'people', 'attendance', 'leave', 'selfService'],
    restrictedNavTabs: ['payroll', 'settings'],
    canBulkImportEmployees: true,
    canPreparePayroll: false,
    canApprovePayroll: false,
    canViewOwnPayslipsOnly: true,
    requiredPermissions: ['people.view_all', 'people.create', 'attendance.view_all', 'leave.view_all'],
  },
  {
    role: 'HR_EXECUTIVE',
    label: 'HR Executive',
    scope: 'Tenant',
    visibleNavTabs: ['overview', 'people', 'attendance', 'leave', 'selfService'],
    restrictedNavTabs: ['payroll', 'settings'],
    canBulkImportEmployees: false,
    canPreparePayroll: false,
    canApprovePayroll: false,
    canViewOwnPayslipsOnly: true,
    requiredPermissions: ['people.view_all', 'attendance.view_all', 'leave.view_all'],
  },
  {
    role: 'PAYROLL_ADMIN',
    label: 'Payroll Admin',
    scope: 'Tenant',
    visibleNavTabs: ['overview', 'payroll', 'attendance', 'selfService'],
    restrictedNavTabs: ['people', 'settings'],
    canBulkImportEmployees: false,
    canPreparePayroll: true,
    canApprovePayroll: false,
    canViewOwnPayslipsOnly: false,
    requiredPermissions: ['payroll.view_all', 'payroll.prepare', 'payroll.calculate', 'payroll.export'],
  },
  {
    role: 'PAYROLL_REVIEWER',
    label: 'Payroll Reviewer / Approver',
    scope: 'Tenant',
    visibleNavTabs: ['overview', 'payroll', 'selfService'],
    restrictedNavTabs: ['people', 'settings'],
    canBulkImportEmployees: false,
    canPreparePayroll: false,
    canApprovePayroll: true,
    canViewOwnPayslipsOnly: false,
    requiredPermissions: ['payroll.view_all', 'payroll.review', 'payroll.approve'],
  },
  {
    role: 'MANAGER',
    label: 'Manager',
    scope: 'Direct Reports',
    visibleNavTabs: ['overview', 'people', 'attendance', 'leave', 'selfService'],
    restrictedNavTabs: ['payroll', 'settings'],
    canBulkImportEmployees: false,
    canPreparePayroll: false,
    canApprovePayroll: false,
    canViewOwnPayslipsOnly: true,
    requiredPermissions: ['people.view_team', 'attendance.view_team', 'leave.view_team', 'leave.approve'],
  },
  {
    role: 'EMPLOYEE',
    label: 'Employee',
    scope: 'Self',
    visibleNavTabs: ['overview', 'attendance', 'leave', 'selfService'],
    restrictedNavTabs: ['people', 'payroll', 'settings'],
    canBulkImportEmployees: false,
    canPreparePayroll: false,
    canApprovePayroll: false,
    canViewOwnPayslipsOnly: true,
    requiredPermissions: ['attendance.view_own', 'leave.view_own', 'payroll.view_own'],
  },
];

export function getRoleScreenSpec(role: RoleCode): RoleScreenSpec | undefined {
  return ROLE_SCREEN_MATRIX.find((item) => item.role === role);
}
