import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { getRoleScreenSpec } from '../src/rbac/roleScreenMatrix';
import { buildPrintablePayslipHtml, escapeHtml } from '../src/services/payrollCoreService';
import {
  canViewAllPayrollRole,
  dateRangesOverlap,
  isPayrollMakerRole,
  isPayrollReviewerRole,
  selectSalaryStructureForPeriod,
} from '../supabase/functions/_shared/payrollMappers';

describe('TASK 07.5.3: Payroll Security & Backend Remediation', () => {
  it('1. Excludes platform SUPER_ADMIN from automatic tenant payroll maker/reviewer roles and RLS', () => {
    assert.equal(isPayrollMakerRole('SUPER_ADMIN'), false);
    assert.equal(isPayrollReviewerRole('SUPER_ADMIN'), false);
    assert.equal(canViewAllPayrollRole('SUPER_ADMIN'), false);

    assert.equal(isPayrollMakerRole('PAYROLL_ADMIN'), true);
    assert.equal(isPayrollReviewerRole('PAYROLL_REVIEWER'), true);
    assert.equal(isPayrollMakerRole('TENANT_OWNER'), true);
    assert.equal(isPayrollReviewerRole('TENANT_OWNER'), true);

    assert.equal(getRoleScreenSpec('SUPER_ADMIN')?.canPreparePayroll, false);
    assert.equal(getRoleScreenSpec('SUPER_ADMIN')?.canApprovePayroll, false);

    const remSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261215170000_task0753_payroll_remediation.sql'),
      'utf8'
    );
    const fnBlock = remSql.match(/create or replace function private\.is_payroll_or_owner[\s\S]*?\$\$;/i)?.[0] ?? '';
    assert.ok(fnBlock.length > 0, 'private.is_payroll_or_owner must be redefined in remediation migration');
    assert.doesNotMatch(fnBlock, /SUPER_ADMIN/);
  });

  it('2. Enforces tenant isolation and self-only released payslips across Edge Functions', () => {
    const listPayslipsSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/listPayslips/index.ts'),
      'utf8'
    );
    assert.match(listPayslipsSrc, /\.eq\('tenant_id', caller\.tenantId\)/);
    assert.match(listPayslipsSrc, /\.eq\('employee_id', caller\.employeeId\)/);
    assert.match(listPayslipsSrc, /\.in\('stage', \['LOCKED', 'EXPORTED'\]\)/);

    for (const fn of [
      'upsertSalaryStructure',
      'preparePayrollRun',
      'calculatePayrollRun',
      'submitPayrollForReview',
      'reviewPayrollRun',
      'lockPayrollRun',
      'exportPayrollRun',
    ]) {
      const src = fs.readFileSync(
        path.resolve(process.cwd(), `supabase/functions/${fn}/index.ts`),
        'utf8'
      );
      assert.match(src, /caller\.tenantId/, `${fn} must enforce caller.tenantId`);
    }
  });

  it('3. Rejects expired and future-dated salary structures and detects overlapping/ambiguous assignments', () => {
    const expired = [{ effective_from: '2025-01-01', effective_to: '2025-12-31', version: 1 }];
    assert.deepEqual(selectSalaryStructureForPeriod(expired, '2026-01-01', '2026-01-31'), {
      status: 'MISSING',
    });

    const future = [{ effective_from: '2026-06-01', effective_to: null, version: 2 }];
    assert.deepEqual(selectSalaryStructureForPeriod(future, '2026-05-01', '2026-05-31'), {
      status: 'MISSING',
    });

    const overlapping = [
      { effective_from: '2026-01-01', effective_to: '2026-06-30', version: 1 },
      { effective_from: '2026-04-01', effective_to: null, version: 2 },
    ];
    assert.deepEqual(selectSalaryStructureForPeriod(overlapping, '2026-05-01', '2026-05-31'), {
      status: 'AMBIGUOUS',
      count: 2,
    });

    const exact = [
      { effective_from: '2025-01-01', effective_to: '2025-12-31', version: 1 },
      { effective_from: '2026-01-01', effective_to: null, version: 2 },
    ];
    const selected = selectSalaryStructureForPeriod(exact, '2026-05-01', '2026-05-31');
    assert.equal(selected.status, 'FOUND');
    if (selected.status === 'FOUND') {
      assert.equal(selected.structure.version, 2);
    }

    assert.equal(dateRangesOverlap('2026-01-01', '2026-03-31', '2026-04-01', '2026-06-30'), false);
    assert.equal(dateRangesOverlap('2026-01-01', null, '2026-04-01', '2026-06-30'), true);
  });

  it('4. Uses atomic row-locked PostgreSQL RPCs for calculation, submit, review, lock, and export', () => {
    const calcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/calculatePayrollRun/index.ts'),
      'utf8'
    );
    assert.doesNotMatch(calcSrc, /\.from\('payslips'\)\.delete\(\)/, 'Must not pre-delete payslips outside transaction');
    assert.match(calcSrc, /rpc\('rpc_calculate_payroll_run'/);

    const remSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261215170000_task0753_payroll_remediation.sql'),
      'utf8'
    );
    assert.match(remSql, /for update;/i);
    assert.match(remSql, /MAKER_CHECKER_VIOLATION/);
    assert.match(remSql, /revoke all on function public\.rpc_review_payroll_run.*from public, anon, authenticated/i);
    assert.match(remSql, /grant execute on function public\.rpc_review_payroll_run.*to service_role/i);
  });

  it('5. Escapes all dynamic HTML values in printable payslip output to prevent XSS', () => {
    const xssPayload = '<script>alert("xss")</script><img src=x onerror=alert(1)>';
    assert.equal(escapeHtml(xssPayload).includes('<script>'), false);
    assert.equal(escapeHtml(xssPayload).includes('<img'), false);

    const html = buildPrintablePayslipHtml(
      {
        payslipId: 'ps_<script>',
        runId: 'run_1',
        tenantId: 't1',
        employeeId: 'EMP"<1>',
        periodCode: '2026-05',
        periodStart: '2026-05-01',
        periodEnd: '2026-05-31',
        stage: 'LOCKED',
        currency: 'INR',
        salaryStructureId: 'sal_1',
        salaryStructureVersion: 1,
        basicMonthly: 50000,
        allowancesMonthly: 10000,
        otherEarningsMonthly: 0,
        grossMonthly: 60000,
        fixedDeductionsMonthly: 2000,
        netPay: 58000,
        createdAt: '2026-05-31T00:00:00Z',
        updatedAt: '2026-05-31T00:00:00Z',
      },
      'Acme <script>alert(1)</script>',
      'Alice <img src=x onerror=alert(1)>'
    );

    assert.doesNotMatch(html, /<script>alert/);
    assert.doesNotMatch(html, /<img src=x/);
    assert.match(html, /&lt;script&gt;/);
  });

  it('6. Surfaces audit log write failures instead of swallowing errors', () => {
    const authSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/_shared/auth.ts'),
      'utf8'
    );
    assert.match(authSrc, /Audit log write failed:/);

    for (const fn of [
      'upsertSalaryStructure',
      'preparePayrollRun',
      'calculatePayrollRun',
      'submitPayrollForReview',
      'reviewPayrollRun',
      'lockPayrollRun',
      'exportPayrollRun',
    ]) {
      const src = fs.readFileSync(
        path.resolve(process.cwd(), `supabase/functions/${fn}/index.ts`),
        'utf8'
      );
      assert.match(src, /required audit logging failed|auditFailureResponse/i, `${fn} must surface audit logging failures`);
    }
  });
});
