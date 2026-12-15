import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  ROLE_PERMISSION_MATRIX,
  RoleCode,
  TrustedAuthPrincipal,
  canAccessModule,
  roleHasPermission,
} from '../functions/src/rbac';
import {
  EMPLOYEE_PORTAL_MODULES,
  MODULE_RBAC_MAP,
  isWorkspaceModuleAuthorized,
} from '../src/rbac/moduleAccess';

function makePrincipal(role: RoleCode): TrustedAuthPrincipal {
  return {
    uid: `uid-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@vetanos.test`,
    emailVerified: true,
    tenantId: 'tenant-1',
    employeeId: 'EMP-1001',
    role,
    status: 'ACTIVE',
    sessionMode: 'live',
  };
}

describe('TASK 06.7 — Role-Based Experience, Navigation & Data Visibility', () => {
  it('enforces canonical Maker/Checker separation and HR vs Payroll boundaries', () => {
    // Payroll Maker cannot review or approve
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.prepare'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.lock'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.review'), false);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.approve'), false);

    // Payroll Checker cannot prepare, calculate, lock, or export
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.review'), true);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.approve'), true);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.lock'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.export'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'compensation.manage'), false);

    // HR Admin cannot prepare or approve payroll
    assert.equal(roleHasPermission('HR_ADMIN', 'people.create'), true);
    assert.equal(roleHasPermission('HR_ADMIN', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('HR_ADMIN', 'payroll.approve'), false);

    // Engineering Manager has team scope only, never org-wide directory or admin
    assert.equal(roleHasPermission('MANAGER', 'people.view_team'), true);
    assert.equal(roleHasPermission('MANAGER', 'leave.approve'), true);
    assert.equal(roleHasPermission('MANAGER', 'people.view_all'), false);
    assert.equal(roleHasPermission('MANAGER', 'attendance.view_all'), false);
    assert.equal(roleHasPermission('MANAGER', 'leave.view_all'), false);
    assert.equal(roleHasPermission('MANAGER', 'administration.view_users'), false);

    // Employee is strictly self-service
    assert.equal(roleHasPermission('EMPLOYEE', 'people.view_own'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'leave.apply'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'people.view_directory'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'people.view_team'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'leave.approve'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'payroll.view_all'), false);
  });

  it('authorizes core live modules according to RBAC and restricts EMPLOYEE to self-service modules', () => {
    const ownerLive = makePrincipal('TENANT_OWNER');
    const empLive = makePrincipal('EMPLOYEE');

    for (const mod of ['dashboard', 'people', 'attendance', 'leave', 'payroll'] as const) {
      assert.equal(
        isWorkspaceModuleAuthorized(mod, (m) => canAccessModule(ownerLive, m, 'live'), 'TENANT_OWNER'),
        true,
        `Expected ${mod} to be authorized for TENANT_OWNER`
      );
      assert.equal(
        isWorkspaceModuleAuthorized(mod, (m) => canAccessModule(empLive, m, 'live'), 'EMPLOYEE'),
        EMPLOYEE_PORTAL_MODULES.has(mod)
      );
    }

    assert.equal(MODULE_RBAC_MAP.payroll, 'payroll');
    assert.ok(ROLE_PERMISSION_MATRIX.EMPLOYEE.length < ROLE_PERMISSION_MATRIX.SUPER_ADMIN.length);
  });

  it('verifies App.tsx gates module mounting on activeModuleAuthorized', () => {
    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    assert.ok(appSrc.includes('isWorkspaceModuleAuthorized('));
    assert.ok(appSrc.includes('{!activeModuleAuthorized ? null :'));
  });
});
