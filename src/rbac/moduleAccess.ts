import type { RbacModule, RoleCode } from '../../functions/src/rbac';
import {
  isLiveWorkspaceModule,
  type LiveWorkspaceModule,
  type WorkspaceModule,
} from '../state/useHrmsStore';

export const MODULE_RBAC_MAP: Readonly<Record<LiveWorkspaceModule, RbacModule>> = {
  dashboard: 'dashboard',
  people: 'people',
  attendance: 'attendance',
  leave: 'leave',
  payroll: 'payroll',
};

/**
 * Modules strictly permitted for the Employee self-service portal.
 */
export const EMPLOYEE_PORTAL_MODULES: ReadonlySet<WorkspaceModule> = new Set<WorkspaceModule>([
  'dashboard',
  'attendance',
  'leave',
  'people',
  'payroll',
]);

export function isEmployeeSelfServiceRole(role: RoleCode | null | undefined): boolean {
  return role === 'EMPLOYEE';
}

export function isWorkspaceModuleAuthorized(
  moduleId: WorkspaceModule,
  canAccessRbacModule: (rbacModule: RbacModule) => boolean,
  role?: RoleCode | null
): boolean {
  if (isEmployeeSelfServiceRole(role) && !EMPLOYEE_PORTAL_MODULES.has(moduleId)) {
    return false;
  }
  if (!isLiveWorkspaceModule(moduleId)) {
    return !isEmployeeSelfServiceRole(role);
  }
  return canAccessRbacModule(MODULE_RBAC_MAP[moduleId]);
}
