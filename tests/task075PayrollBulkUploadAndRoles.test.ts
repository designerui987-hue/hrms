import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import * as XLSX from 'xlsx';
import { roleHasPermission } from '../functions/src/rbac';
import { ROLE_SCREEN_MATRIX, getRoleScreenSpec } from '../src/rbac/roleScreenMatrix';
import {
  BULK_IMPORT_HEADERS,
  SYNTHETIC_EMPLOYEE_IMPORT_ROWS,
  buildBulkImportTemplateWorkbook,
  computeSimpleChecksum,
  parseEmployeeExcelBuffer,
  validateMappedEmployeeRows,
} from '../src/services/employeeBulkImportService';

function workbookToArrayBuffer(wb: XLSX.WorkBook): ArrayBuffer {
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return out;
}

describe('TASK 07.5: Payroll Edge Functions, Excel Bulk Upload & 8-Role Screen Matrix', () => {
  it('1. Migration defines payroll & bulk import tables with strict RLS and unique period constraint', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261215120000_payroll_and_bulk_import_schema_rls.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.salary_structures/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.payroll_runs/i);
    assert.match(sql, /UNIQUE\s*\(tenant_id,\s*period_code\)/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.payslips/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.payroll_approval_history/i);
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.employee_import_batches/i);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
    assert.match(sql, /private\.is_payroll_or_owner/i);
  });

  it('2. All 10 Payroll Edge Functions + bulkImportEmployees exist and enforce verifyCaller + tenant isolation', () => {
    const expectedFns = [
      'upsertSalaryStructure',
      'listSalaryStructures',
      'preparePayrollRun',
      'calculatePayrollRun',
      'submitPayrollForReview',
      'reviewPayrollRun',
      'lockPayrollRun',
      'exportPayrollRun',
      'listPayrollRuns',
      'listPayslips',
      'bulkImportEmployees',
    ];

    for (const fn of expectedFns) {
      const fnPath = path.resolve(process.cwd(), `supabase/functions/${fn}/index.ts`);
      assert.ok(fs.existsSync(fnPath), `Missing Edge Function ${fn}`);
      const src = fs.readFileSync(fnPath, 'utf8');
      assert.match(src, /verifyCaller\(req\)/, `${fn} must call verifyCaller`);
      assert.match(src, /caller\.tenantId/, `${fn} must enforce caller.tenantId`);
    }
  });

  it('3. Payroll functions enforce Maker/Checker separation and do not invent statutory PF/ESIC/PT/TDS', () => {
    const reviewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/reviewPayrollRun/index.ts'),
      'utf8'
    );
    assert.match(reviewSrc, /prepared_by_uid === caller\.uid/, 'Maker/Checker check missing');
    assert.match(reviewSrc, /modifiedBy\.includes\(caller\.uid\)/, 'Modifier check missing');

    const calcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/calculatePayrollRun/index.ts'),
      'utf8'
    );
    // Must not hardcode statutory rates like 0.12 (PF) or 0.0075 (ESIC)
    assert.doesNotMatch(calcSrc, /0\.12|0\.0075|0\.0325/);

    const viewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/live/LivePayrollView.tsx'),
      'utf8'
    );
    assert.match(viewSrc, /Statutory Configuration Pending/);
  });

  it('4. Excel template includes Employee_Import, Field_Guide, Role_Screen_Test_Matrix and 10 synthetic rows', () => {
    const wb = buildBulkImportTemplateWorkbook(true);
    assert.deepEqual(wb.SheetNames, ['Employee_Import', 'Field_Guide', 'Role_Screen_Test_Matrix']);
    assert.equal(SYNTHETIC_EMPLOYEE_IMPORT_ROWS.length, 10);

    const parsed = parseEmployeeExcelBuffer(workbookToArrayBuffer(wb));
    assert.equal(parsed.rawRows.length, 10);
    assert.deepEqual(parsed.rawHeaders, [...BULK_IMPORT_HEADERS]);
    const validated = validateMappedEmployeeRows(parsed.rawRows, parsed.suggestedMapping, []);
    assert.equal(validated.filter((r) => r.isValid).length, 10);
  });

  it('5. Bulk upload rejects disallowed sensitive columns (passwords, PAN, Aadhaar, bank)', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet([
      {
        employeeCode: 'EMP-900',
        firstName: 'Test',
        lastName: 'User',
        workEmail: 'test@company.com',
        department: 'Eng',
        designation: 'Dev',
        joiningDate: '2026-01-01',
        workLocation: 'Pune',
        panNumber: 'ABCDE1234F',
      },
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Employee_Import');
    assert.throws(
      () => parseEmployeeExcelBuffer(workbookToArrayBuffer(wb)),
      /Disallowed sensitive column/i
    );
  });

  it('6. Bulk upload validates mandatory fields, duplicates (in-file & tenant), invalid email/date, and manager references', () => {
    const rows = [
      {
        employeeCode: 'EMP-201',
        firstName: 'Alice',
        lastName: 'One',
        workEmail: 'alice@test.com',
        department: 'Engineering',
        designation: 'Engineer',
        managerEmployeeCode: 'EMP-EXISTING',
        joiningDate: '2026-01-10',
        employmentType: 'FULL_TIME',
        employmentStatus: 'ACTIVE',
        workLocation: 'Bengaluru',
      },
      {
        // Duplicate code & invalid email & bad manager
        employeeCode: 'EMP-201',
        firstName: 'Bob',
        lastName: '',
        workEmail: 'not-an-email',
        department: 'Engineering',
        designation: 'Engineer',
        managerEmployeeCode: 'UNKNOWN-MGR',
        joiningDate: '10-01-2026',
        employmentType: 'FULL_TIME',
        employmentStatus: 'ACTIVE',
        workLocation: 'Bengaluru',
      },
      {
        // Duplicate against existing tenant employee email
        employeeCode: 'EMP-203',
        firstName: 'Charlie',
        lastName: 'Three',
        workEmail: 'existing@test.com',
        department: 'HR',
        designation: 'Exec',
        managerEmployeeCode: '',
        joiningDate: '2026-02-01',
        employmentType: 'FULL_TIME',
        employmentStatus: 'ACTIVE',
        workLocation: 'Pune',
      },
    ];
    const mapping = Object.fromEntries(BULK_IMPORT_HEADERS.map((h) => [h, h]));
    const validated = validateMappedEmployeeRows(rows, mapping, [
      { employeeId: 'EMP-EXISTING', workEmail: 'existing@test.com' },
    ]);

    assert.equal(validated[0].isValid, true);
    assert.equal(validated[1].isValid, false);
    assert.ok(validated[1].errors.some((e) => /Duplicate employeeCode/i.test(e)));
    assert.ok(validated[1].errors.some((e) => /Invalid or missing workEmail/i.test(e)));
    assert.ok(validated[1].errors.some((e) => /Manager "UNKNOWN-MGR" not found/i.test(e)));
    assert.equal(validated[2].isValid, false);
    assert.ok(validated[2].errors.some((e) => /already exists in tenant/i.test(e)));
  });

  it('7. File checksum is deterministic for duplicate batch upload prevention', () => {
    const wb = buildBulkImportTemplateWorkbook(true);
    const buf = workbookToArrayBuffer(wb);
    const sum1 = computeSimpleChecksum(buf);
    const sum2 = computeSimpleChecksum(buf);
    assert.equal(sum1, sum2);
    assert.match(sum1, /^fnv-[0-9a-f]{8}-[0-9a-f]{8}-\d+$/);
  });

  it('8. All 8 required roles are defined in ROLE_SCREEN_MATRIX with matching backend RBAC permissions', () => {
    assert.equal(ROLE_SCREEN_MATRIX.length, 8);
    for (const spec of ROLE_SCREEN_MATRIX) {
      for (const perm of spec.requiredPermissions) {
        assert.equal(
          roleHasPermission(spec.role, perm),
          true,
          `Role ${spec.role} expected permission ${perm}`
        );
      }
    }

    // Verify separation of duties: HR_ADMIN cannot prepare/approve payroll; PAYROLL_ADMIN cannot approve; EMPLOYEE only views own payslips
    assert.equal(getRoleScreenSpec('HR_ADMIN')?.canPreparePayroll, false);
    assert.equal(getRoleScreenSpec('HR_ADMIN')?.canApprovePayroll, false);
    assert.equal(getRoleScreenSpec('PAYROLL_ADMIN')?.canApprovePayroll, false);
    assert.equal(getRoleScreenSpec('PAYROLL_REVIEWER')?.canPreparePayroll, false);
    assert.equal(getRoleScreenSpec('EMPLOYEE')?.canViewOwnPayslipsOnly, true);
    assert.equal(getRoleScreenSpec('EMPLOYEE')?.canBulkImportEmployees, false);
  });
});
