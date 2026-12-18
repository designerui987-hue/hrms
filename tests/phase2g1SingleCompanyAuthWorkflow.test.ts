import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { assertSafeEnvironmentTarget } from '../src/lib/supabase';
import {
  MIN_PASSWORD_LENGTH,
  getAssignableRoles,
  validatePasswordStrength,
} from '../src/services/provisioningPolicy';

const migrationSql = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261218100000_phase_2g1_single_company_installation.sql'),
  'utf8'
);
const bootstrapFn = readFileSync(
  resolve(process.cwd(), 'supabase/functions/bootstrapCompanyInstallation/index.ts'),
  'utf8'
);
const statusFn = readFileSync(
  resolve(process.cwd(), 'supabase/functions/getInstallationStatus/index.ts'),
  'utf8'
);
const inviteFn = readFileSync(
  resolve(process.cwd(), 'supabase/functions/inviteEmployee/index.ts'),
  'utf8'
);
const resendFn = readFileSync(
  resolve(process.cwd(), 'supabase/functions/resendEmployeeInvitation/index.ts'),
  'utf8'
);
const provisionFn = readFileSync(
  resolve(process.cwd(), 'supabase/functions/provisionEmployeeAccount/index.ts'),
  'utf8'
);
const statusUpdateFn = readFileSync(
  resolve(process.cwd(), 'supabase/functions/updateEmployeeAccountStatus/index.ts'),
  'utf8'
);
const configToml = readFileSync(resolve(process.cwd(), 'supabase/config.toml'), 'utf8');

test('assertSafeEnvironmentTarget blocks production target in local dev unless explicitly allowed', () => {
  assert.throws(
    () =>
      assertSafeEnvironmentTarget('https://umbvibudlumrbhpewgcd.supabase.co', {
        isDev: true,
        allowProduction: false,
      }),
    /umbvibudlumrbhpewgcd/
  );
  assert.doesNotThrow(() =>
    assertSafeEnvironmentTarget('https://tqphoygneegkuvrruxxf.supabase.co', {
      isDev: true,
      allowProduction: false,
    })
  );
});

test('validatePasswordStrength enforces 12+ character policy and rejects weak passphrases', () => {
  assert.equal(MIN_PASSWORD_LENGTH, 12);
  assert.notEqual(validatePasswordStrength('Short123'), null);
  assert.notEqual(validatePasswordStrength('onlyletterslongenough'), null);
  assert.notEqual(validatePasswordStrength('admin123456789'), null);
  assert.equal(validatePasswordStrength('Vetan0s!Secure2026'), null);
});

test('getAssignableRoles prevents HR_ADMIN from assigning TENANT_ADMIN and excludes SUPER_ADMIN', () => {
  const tenantAdminRoles = getAssignableRoles('TENANT_ADMIN');
  assert.equal(tenantAdminRoles.includes('HR_ADMIN'), true);
  assert.equal(tenantAdminRoles.includes('SUPER_ADMIN'), false);

  const hrAdminRoles = getAssignableRoles('HR_ADMIN');
  assert.equal(hrAdminRoles.includes('TENANT_ADMIN'), false);
  assert.equal(hrAdminRoles.includes('SUPER_ADMIN'), false);
  assert.equal(hrAdminRoles.includes('EMPLOYEE'), true);

  assert.deepEqual(getAssignableRoles('MANAGER'), []);
  assert.deepEqual(getAssignableRoles('EMPLOYEE'), []);
  assert.deepEqual(getAssignableRoles('PAYROLL_ADMIN'), []);
  assert.deepEqual(getAssignableRoles('PAYROLL_REVIEWER'), []);
});

test('Phase 2G.1 migration enforces singleton installation, bootstrap locking, and last-admin protection', () => {
  assert.equal(migrationSql.includes('singleton_id boolean primary key default true'), true);
  assert.equal(migrationSql.includes('BOOTSTRAP_ALREADY_CONFIGURED'), true);
  assert.equal(migrationSql.includes('BOOTSTRAP_TOKEN_REPLAYED'), true);
  assert.equal(migrationSql.includes('SINGLE_COMPANY_CONSTRAINT'), true);
  assert.equal(migrationSql.includes('LAST_TENANT_ADMIN_PROTECTED'), true);
  assert.equal(migrationSql.includes('rpc_begin_company_bootstrap'), true);
  assert.equal(migrationSql.includes('rpc_mark_bootstrap_recovery'), true);
  assert.equal(migrationSql.includes('rpc_complete_employee_activation_atomic'), true);
  assert.equal(migrationSql.includes('rpc_guard_account_status_change'), true);
  assert.equal(
    migrationSql.includes('revoke all on table public.installation_state from public, anon, authenticated;'),
    true
  );
});

test('Edge Functions enforce real Auth email invitations, retire temp passwords, and revoke sessions', () => {
  assert.equal(statusFn.includes("from('installation_state')"), true);
  assert.equal(statusFn.includes('bootstrap_token_hash'), false);

  assert.equal(bootstrapFn.includes('VETANOS_INSTALL_BOOTSTRAP_SECRET'), true);
  assert.equal(bootstrapFn.includes('timingSafeEqualHex'), true);
  assert.equal(bootstrapFn.includes('deliverAuthInvitationOrRecovery'), true);
  assert.equal(bootstrapFn.includes('rpc_mark_bootstrap_recovery'), true);

  assert.equal(inviteFn.includes('deliverAuthInvitationOrRecovery'), true);
  assert.equal(inviteFn.includes('resolveAllowListedRedirectUrl'), true);
  assert.equal(resendFn.includes('deliverAuthInvitationOrRecovery'), true);

  assert.equal(provisionFn.includes('410'), true);
  assert.equal(provisionFn.includes('initialPassword'), false);

  assert.equal(statusUpdateFn.includes('rpc_guard_account_status_change'), true);
  assert.equal(statusUpdateFn.includes('auth.admin.signOut('), false);
  assert.equal(statusUpdateFn.includes('refreshSessionsRevoked: false'), true);
  assert.equal(statusUpdateFn.includes('refreshBlockedViaBan: authDisabled'), true);

  assert.equal(bootstrapFn.includes('buildOriginScopedCorsHeaders'), true);
  assert.equal(bootstrapFn.includes('cf-connecting-ip'), true);
  assert.equal(bootstrapFn.includes('x-forwarded-for'), false);
  assert.equal(bootstrapFn.includes('ALLOWED_WORKWEEKS'), true);
  assert.equal(bootstrapFn.includes('isValidIanaTimezone'), true);
  assert.equal(bootstrapFn.includes('MAX_BOOTSTRAP_BODY_BYTES'), true);

  assert.match(configToml, /\[functions\.getInstallationStatus\]\r?\nverify_jwt = false/);
  assert.match(configToml, /\[functions\.bootstrapCompanyInstallation\]\r?\nverify_jwt = false/);
});
