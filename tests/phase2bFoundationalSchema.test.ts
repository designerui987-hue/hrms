import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');

function readMig(name: string): string {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, name), 'utf8');
}

describe('VetanOS Phase 2B — Foundational Database Recovery Verification', () => {
  it('1. Orders all migrations deterministically with foundational schemas preceding payroll/import', () => {
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    assert.deepEqual(files, [
      '20261214120000_tenant_identity_and_rbac_foundation.sql',
      '20261214130000_employee_master_invitations_and_storage.sql',
      '20261214140000_audit_logs_append_only.sql',
      '20261214150000_attendance_shifts_and_leave_foundation.sql',
      '20261215120000_payroll_and_bulk_import_schema_rls.sql',
      '20261215150000_payroll_components_and_templates.sql',
      '20261215170000_task0753_payroll_remediation.sql',
      '20261215180000_task07531_bulk_import_atomic.sql',
      '20261217133000_fix_payroll_rls_policies.sql',
      '20261217150000_phase_2f1_atomic_correction_and_activation_rpcs.sql',
      '20261217170000_add_leave_types_is_paid.sql',
      '20261218100000_phase_2g1_single_company_installation.sql',
    ]);
  });

  it('2. Recovers all private helpers and foundational tables referenced by payroll/import migrations', () => {
    const m1 = readMig('20261214120000_tenant_identity_and_rbac_foundation.sql');
    const m2 = readMig('20261214130000_employee_master_invitations_and_storage.sql');
    const m3 = readMig('20261214140000_audit_logs_append_only.sql');
    const m4 = readMig('20261214150000_attendance_shifts_and_leave_foundation.sql');

    assert.match(m1, /create or replace function private\.set_updated_at\(\)/i);
    assert.match(m1, /create or replace function private\.current_user_tenant_admin\(target_tenant text\)/i);
    assert.match(m1, /create or replace function private\.is_platform_super_admin\(\)/i);
    assert.match(m2, /create or replace function private\.owns_employee_record\(target_tenant text, target_employee_id text\)/i);

    // Every table required by Edge Functions is declared exactly once
    const allSql = `${m1}\n${m2}\n${m3}\n${m4}`;
    for (const tbl of [
      'public.tenants',
      'public.users',
      'public.employees',
      'public.invitations',
      'public.audit_logs',
      'public.shifts',
      'public.employee_shift_assignments',
      'public.attendance_records',
      'public.attendance_corrections',
      'public.attendance_approval_history',
      'public.leave_types',
      'public.leave_policies',
      'public.tenant_holidays',
      'public.leave_balances',
      'public.leave_requests',
      'public.leave_balance_ledger',
      'public.leave_approval_history',
    ]) {
      const matches = allSql.match(new RegExp(`create table if not exists ${tbl.replace('.', '\\.')}\\b`, 'gi')) ?? [];
      assert.equal(matches.length, 1, `Expected exactly 1 CREATE TABLE for ${tbl}`);
    }
  });

  it('3. Enforces least-privilege RLS, platform SUPER_ADMIN separation, and search_path hardening', () => {
    const m1 = readMig('20261214120000_tenant_identity_and_rbac_foundation.sql');
    const m2 = readMig('20261214130000_employee_master_invitations_and_storage.sql');
    const m3 = readMig('20261214140000_audit_logs_append_only.sql');
    const m4 = readMig('20261214150000_attendance_shifts_and_leave_foundation.sql');

    // SUPER_ADMIN must NOT be inside private.current_user_tenant_admin
    const adminFn = m1.match(/create or replace function private\.current_user_tenant_admin[\s\S]*?\$\$;/i)?.[0] ?? '';
    assert.ok(adminFn.length > 0);
    assert.doesNotMatch(adminFn, /SUPER_ADMIN/);

    // Every SECURITY DEFINER function sets search_path = ''
    for (const sql of [m1, m2, m3, m4]) {
      const defCount = (sql.match(/security definer/gi) ?? []).length;
      const spCount = (sql.match(/set search_path = ''/gi) ?? []).length;
      assert.equal(spCount, defCount, 'Every SECURITY DEFINER function must set search_path = \'\'');
      assert.match(sql, /revoke all on table[\s\S]*?from anon, public/i);
    }

    // Check role-scoped policies for Manager, HR/Admin, Payroll, Employee
    assert.match(m2, /u\.role = 'MANAGER' and public\.employees\.manager_id = u\.employee_id/);
    assert.match(m4, /u\.role in \('HR_EXECUTIVE', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER'\)/);
  });

  it('4. Enforces audit_logs append-only immutability, Storage isolation, and service_role-only Leave RPCs', () => {
    const m2 = readMig('20261214130000_employee_master_invitations_and_storage.sql');
    const m3 = readMig('20261214140000_audit_logs_append_only.sql');
    const m4 = readMig('20261214150000_attendance_shifts_and_leave_foundation.sql');

    assert.match(m3, /before update or delete on public\.audit_logs/i);
    assert.match(m3, /IMMUTABLE_AUDIT_LOG/);

    assert.match(m2, /'profile-photos'/);
    assert.match(m2, /false,\s*2097152/);
    assert.match(m2, /split_part\(storage\.objects\.name, '\/', 2\) = u\.tenant_id/);
    assert.match(m2, /split_part\(storage\.objects\.name, '\/', 4\) = u\.employee_id/);

    for (const rpc of ['rpc_apply_leave_atomic', 'rpc_review_leave_atomic', 'rpc_cancel_leave_atomic']) {
      assert.match(m4, new RegExp(`create or replace function public\\.${rpc}\\b`, 'i'));
      assert.match(m4, new RegExp(`revoke all on function public\\.${rpc}.*from public, anon, authenticated`, 'i'));
      assert.match(m4, new RegExp(`grant execute on function public\\.${rpc}.*to service_role`, 'i'));
    }
  });
});
