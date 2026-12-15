import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { RoleCode } from '../src/data/vetanosSeed';
import { SUPPORTED_ROLES, TrustedAuthPrincipal } from '../src/rbac';
import {
  buildLiveDashboardModel,
  filterLiveUserProfiles,
  loadLiveTenantProfilesForPrincipal,
  resolveDashboardScope,
  resolveLivePeopleScope,
  validateLiveProfileEditRequest,
} from '../src/services/peopleDashboardService';
import { UserProfile } from '../src/services/userProfileService';

function makeLivePrincipal(overrides: Partial<TrustedAuthPrincipal> = {}): TrustedAuthPrincipal {
  return {
    uid: 'uid-actor-1',
    email: 'actor@meridiancloud.in',
    emailVerified: true,
    tenantId: 'meridian-cloud',
    employeeId: 'emp-actor-1',
    role: 'EMPLOYEE',
    status: 'ACTIVE',
    sessionMode: 'live',
    ...overrides,
  };
}

function makeUserProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: 'uid-emp-1',
    email: 'ananya.iyer@meridiancloud.in',
    displayName: 'Ananya Iyer',
    role: 'EMPLOYEE',
    tenantId: 'meridian-cloud',
    employeeId: 'EMP-101',
    status: 'ACTIVE',
    createdAt: '2026-01-10T09:00:00.000Z',
    updatedAt: '2026-01-10T09:00:00.000Z',
    ...overrides,
  };
}

describe('VetanOS TASK 04.2 — Live Dashboard & People Foundation', () => {
  it('1. Enforces Dashboard permission visibility across all roles in Live mode', () => {
    const profiles: UserProfile[] = [
      makeUserProfile({ uid: 'u1', role: 'SUPER_ADMIN', status: 'ACTIVE' }),
      makeUserProfile({ uid: 'u2', role: 'HR_ADMIN', status: 'ACTIVE' }),
      makeUserProfile({ uid: 'u3', role: 'EMPLOYEE', status: 'INACTIVE' }),
      makeUserProfile({ uid: 'u4', role: 'MANAGER', status: 'SUSPENDED' }),
    ];

    const expected: Record<
      RoleCode,
      {
        scope: 'organization' | 'team' | 'self';
        canViewTenantAccounts: boolean;
        canProvisionAccounts: boolean;
        canViewOrgPayrollMetrics: boolean;
      }
    > = {
      TENANT_OWNER: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: true,
        canViewOrgPayrollMetrics: true,
      },
      SUPER_ADMIN: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: true,
        canViewOrgPayrollMetrics: true,
      },
      TENANT_ADMIN: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: true,
        canViewOrgPayrollMetrics: false,
      },
      HR_ADMIN: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: true,
        canViewOrgPayrollMetrics: false,
      },
      HR_EXECUTIVE: {
        scope: 'organization',
        canViewTenantAccounts: true,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: false,
      },
      MANAGER: {
        scope: 'team',
        canViewTenantAccounts: false,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: false,
      },
      PAYROLL_ADMIN: {
        scope: 'organization',
        canViewTenantAccounts: false,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: true,
      },
      PAYROLL_REVIEWER: {
        scope: 'organization',
        canViewTenantAccounts: false,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: true,
      },
      EMPLOYEE: {
        scope: 'self',
        canViewTenantAccounts: false,
        canProvisionAccounts: false,
        canViewOrgPayrollMetrics: false,
      },
    };

    for (const role of SUPPORTED_ROLES) {
      const principal = makeLivePrincipal({ role });
      const model = buildLiveDashboardModel(principal, profiles);
      const exp = expected[role];

      assert.equal(model.authorized, true, `${role} should be authorized for dashboard`);
      assert.equal(model.scope, exp.scope, `${role} scope mismatch`);
      assert.equal(model.canViewTenantAccounts, exp.canViewTenantAccounts);
      assert.equal(model.canProvisionAccounts, exp.canProvisionAccounts);
      assert.equal(model.canViewOrgPayrollMetrics, exp.canViewOrgPayrollMetrics);

      if (exp.canViewTenantAccounts) {
        assert.ok(model.tenantAccountSummary, `${role} should receive tenantAccountSummary`);
        assert.equal(model.tenantAccountSummary.totalAccounts, 4);
        assert.equal(model.tenantAccountSummary.activeAccounts, 2);
        assert.equal(model.tenantAccountSummary.inactiveAccounts, 1);
        assert.equal(model.tenantAccountSummary.suspendedAccounts, 1);
      } else {
        assert.equal(model.tenantAccountSummary, null, `${role} must not receive tenant account metrics`);
      }
    }

    assert.equal(
      resolveDashboardScope(makeLivePrincipal({ role: 'SUPER_ADMIN', status: 'SUSPENDED' }), 'live'),
      'none'
    );
    assert.equal(
      resolveDashboardScope(makeLivePrincipal({ role: 'HR_ADMIN', status: 'INACTIVE' }), 'live'),
      'none'
    );
    assert.equal(
      resolveDashboardScope(makeLivePrincipal({ role: 'EMPLOYEE', emailVerified: false }), 'live'),
      'none'
    );
  });

  it('2. Enforces strict Dashboard tenant isolation (including SUPER_ADMIN)', () => {
    const superAdmin = makeLivePrincipal({
      uid: 'uid-super',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
    });

    const mixedTenantProfiles: UserProfile[] = [
      makeUserProfile({ uid: 'm-1', tenantId: 'meridian-cloud', status: 'ACTIVE' }),
      makeUserProfile({ uid: 'm-2', tenantId: 'meridian-cloud', status: 'INACTIVE' }),
      makeUserProfile({ uid: 'a-1', tenantId: 'apex-fintech', status: 'ACTIVE' }),
      makeUserProfile({ uid: 'a-2', tenantId: 'apex-fintech', status: 'SUSPENDED' }),
    ];

    const liveModel = buildLiveDashboardModel(superAdmin, mixedTenantProfiles);
    assert.ok(liveModel.tenantAccountSummary);
    assert.equal(liveModel.tenantAccountSummary.tenantId, 'meridian-cloud');
    assert.equal(liveModel.tenantAccountSummary.totalAccounts, 2);
    assert.equal(liveModel.tenantAccountSummary.activeAccounts, 1);
    assert.equal(liveModel.tenantAccountSummary.inactiveAccounts, 1);
    assert.equal(liveModel.tenantAccountSummary.suspendedAccounts, 0);
  });

  it('3. Enforces People directory tenant isolation and search/filtering in Live mode', () => {
    const superAdmin = makeLivePrincipal({
      uid: 'uid-super',
      role: 'SUPER_ADMIN',
      tenantId: 'meridian-cloud',
    });

    const profiles: UserProfile[] = [
      makeUserProfile({
        uid: 'u-1',
        displayName: 'Aarav Sharma',
        email: 'aarav@meridiancloud.in',
        employeeId: 'EMP-101',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
      }),
      makeUserProfile({
        uid: 'u-2',
        displayName: 'Meera Nair',
        email: 'meera@meridiancloud.in',
        employeeId: 'EMP-102',
        role: 'HR_ADMIN',
        status: 'SUSPENDED',
      }),
      makeUserProfile({
        uid: 'u-3',
        tenantId: 'apex-fintech',
        displayName: 'Cross Tenant User',
        email: 'cross@apexfintech.in',
      }),
    ];

    const allMeridian = filterLiveUserProfiles(superAdmin, profiles, {
      query: '',
      role: 'ALL',
      status: 'ALL',
    });
    assert.equal(allMeridian.length, 2);
    assert.ok(allMeridian.every((p) => p.tenantId === 'meridian-cloud'));

    const filtered = filterLiveUserProfiles(superAdmin, profiles, {
      query: 'meera',
      role: 'HR_ADMIN',
      status: 'SUSPENDED',
    });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].uid, 'u-2');
  });

  it('4. Prevents role escalation, self privileged edits, and cross-tenant profile updates in Live mode', () => {
    const hrAdmin = makeLivePrincipal({
      uid: 'uid-hr',
      role: 'HR_ADMIN',
      tenantId: 'meridian-cloud',
    });
    const targetEmp = makeUserProfile({
      uid: 'uid-target',
      role: 'EMPLOYEE',
      tenantId: 'meridian-cloud',
    });
    const crossTenantTarget = makeUserProfile({
      uid: 'uid-cross',
      role: 'EMPLOYEE',
      tenantId: 'apex-fintech',
    });

    assert.equal(
      validateLiveProfileEditRequest(hrAdmin, targetEmp, {
        displayName: 'Updated Name',
        role: 'MANAGER',
      }).allowed,
      true
    );

    assert.equal(
      validateLiveProfileEditRequest(hrAdmin, targetEmp, {
        displayName: 'Escalated',
        role: 'SUPER_ADMIN',
      }).allowed,
      false
    );

    assert.equal(
      validateLiveProfileEditRequest(hrAdmin, crossTenantTarget, {
        displayName: 'Cross Tenant',
      }).allowed,
      false
    );

    assert.equal(resolveLivePeopleScope(makeLivePrincipal({ role: 'EMPLOYEE' })), 'self_only');
    assert.equal(resolveLivePeopleScope(makeLivePrincipal({ role: 'HR_ADMIN' })), 'tenant_accounts');
  });

  it('5. Handles empty, error, and permission-restricted Live states without silent fallback', async () => {
    const hrAdmin = makeLivePrincipal({ role: 'HR_ADMIN', tenantId: 'meridian-cloud' });

    const emptyRes = await loadLiveTenantProfilesForPrincipal(hrAdmin, async () => []);
    assert.equal(emptyRes.status, 'loaded');
    assert.deepEqual(emptyRes.profiles, []);
    assert.equal(emptyRes.error, null);
    const emptyDash = buildLiveDashboardModel(hrAdmin, emptyRes.profiles);
    assert.equal(emptyDash.tenantAccountSummary?.totalAccounts, 0);

    const errRes = await loadLiveTenantProfilesForPrincipal(hrAdmin, async () => {
      throw new Error('Supabase permission-denied');
    });
    assert.equal(errRes.status, 'error');
    assert.deepEqual(errRes.profiles, []);
    assert.equal(errRes.error, 'Supabase permission-denied');

    for (const role of ['EMPLOYEE', 'MANAGER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER'] as RoleCode[]) {
      let queryAttempts = 0;
      const res = await loadLiveTenantProfilesForPrincipal(
        makeLivePrincipal({ role }),
        async () => {
          queryAttempts += 1;
          return [makeUserProfile()];
        }
      );
      assert.equal(queryAttempts, 0, `Role ${role} must not trigger /users list query`);
      assert.equal(res.status, 'restricted');
      assert.deepEqual(res.profiles, []);
      assert.equal(res.error, null);
    }
  });
});
