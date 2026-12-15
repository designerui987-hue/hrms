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
  normalizeExcelDateToIso,
  normalizeHeaderKey,
  parseEmployeeExcelBuffer,
  validateMappedEmployeeRows,
} from '../src/services/employeeBulkImportService';
import { computeStructureBreakdown } from '../src/services/payrollCoreService';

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

  it('9. TASK 07.5.1: Automatically maps date_of_joining, joining_date, joiningDate, and variants without duplicate mapping', () => {
    assert.equal(normalizeHeaderKey('  Date Of Joining  '), 'date_of_joining');
    assert.equal(normalizeHeaderKey('dateOfJoining'), 'date_of_joining');
    assert.equal(normalizeHeaderKey('joiningDate'), 'joining_date');

    for (const colName of [
      'joining_date',
      'joiningDate',
      'joining date',
      'date_of_joining',
      'dateOfJoining',
      'date of joining',
    ]) {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet([
        {
          employee_code: 'VET-1001',
          first_name: 'Aarav',
          last_name: 'Sharma',
          work_email: 'aarav.sharma@example.com',
          department: 'Engineering',
          designation: 'Manager',
          [colName]: '2024-04-08',
          work_location: 'Hyderabad',
        },
      ]);
      XLSX.utils.book_append_sheet(wb, ws, 'Employee_Import');
      const parsed = parseEmployeeExcelBuffer(workbookToArrayBuffer(wb));
      assert.equal(parsed.suggestedMapping.joiningDate, colName, `Expected auto-map for "${colName}"`);

      // Ensure no source column is mapped to two different canonical fields
      const mappedSources = Object.values(parsed.suggestedMapping).filter(Boolean);
      assert.equal(new Set(mappedSources).size, mappedSources.length);
    }
  });

  it('10. TASK 07.5.1: Validates all 10 sample employees with date_of_joining headers (and attached workbook if present)', () => {
    const sampleRows = SYNTHETIC_EMPLOYEE_IMPORT_ROWS.map((r, idx) => ({
      employee_code: `VET-${1001 + idx}`,
      first_name: r.firstName,
      last_name: r.lastName,
      work_email: `vet${1001 + idx}@example.com`,
      department: r.department,
      designation: r.designation,
      employment_type: r.employmentType,
      date_of_joining: r.joiningDate,
      manager_employee_code: idx === 0 ? '' : 'VET-1001',
      work_location: r.workLocation,
      employment_status: r.employmentStatus,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sampleRows), 'Employee_Import');
    const parsed = parseEmployeeExcelBuffer(workbookToArrayBuffer(wb));
    assert.equal(parsed.suggestedMapping.joiningDate, 'date_of_joining');
    const validated = validateMappedEmployeeRows(parsed.rawRows, parsed.suggestedMapping, []);
    assert.equal(validated.length, 10);
    assert.equal(validated.filter((r) => r.isValid).length, 10);

    // Also verify the actual attached workbook if available on the local machine
    const localSamplePath = 'C:/Users/TT-USER/Downloads/VetanOS_TASK_07_5_Employee_Bulk_Upload_Sample.xlsx';
    if (fs.existsSync(localSamplePath)) {
      const fileBuf = fs.readFileSync(localSamplePath);
      const ab = fileBuf.buffer.slice(fileBuf.byteOffset, fileBuf.byteOffset + fileBuf.byteLength);
      const diskParsed = parseEmployeeExcelBuffer(ab);
      assert.equal(diskParsed.suggestedMapping.joiningDate, 'date_of_joining');
      const diskValidated = validateMappedEmployeeRows(diskParsed.rawRows, diskParsed.suggestedMapping, []);
      assert.equal(diskValidated.length, 10);
      assert.equal(diskValidated.filter((r) => r.isValid).length, 10);
    }
  });

  it('11. TASK 07.5.1: Parses Excel serial dates, JS Date objects, ISO, unambiguous DD-MM-YYYY/DD/MM/YYYY, and leap years', () => {
    // Excel serial 45672 in 1900 date system === 2025-01-15
    assert.deepEqual(normalizeExcelDateToIso(45672), { ok: true, isoDate: '2025-01-15' });
    // Excel serial string
    assert.deepEqual(normalizeExcelDateToIso('45672'), { ok: true, isoDate: '2025-01-15' });
    // JS Date UTC midnight (must not shift calendar day in IST/other timezones)
    assert.deepEqual(normalizeExcelDateToIso(new Date(Date.UTC(2024, 3, 8))), {
      ok: true,
      isoDate: '2024-04-08',
    });
    // Valid ISO
    assert.deepEqual(normalizeExcelDateToIso('2024-04-08'), { ok: true, isoDate: '2024-04-08' });
    // Unambiguous DD-MM-YYYY and DD/MM/YYYY (day > 12)
    assert.deepEqual(normalizeExcelDateToIso('15-01-2025'), { ok: true, isoDate: '2025-01-15' });
    assert.deepEqual(normalizeExcelDateToIso('25/12/2024'), { ok: true, isoDate: '2024-12-25' });
    // Unambiguous MM/DD/YYYY (second part > 12)
    assert.deepEqual(normalizeExcelDateToIso('04/25/2024'), { ok: true, isoDate: '2024-04-25' });
    // Valid leap year
    assert.deepEqual(normalizeExcelDateToIso('2024-02-29'), { ok: true, isoDate: '2024-02-29' });
  });

  it('12. TASK 07.5.1: Rejects invalid dates, non-leap Feb 29, empty dates, and ambiguous dates unless explicitly configured', () => {
    assert.equal(normalizeExcelDateToIso('').ok, false);
    assert.equal(normalizeExcelDateToIso(null).ok, false);
    assert.equal(normalizeExcelDateToIso('2025-02-29').ok, false);
    assert.equal(normalizeExcelDateToIso('2025-13-01').ok, false);
    assert.equal(normalizeExcelDateToIso('not-a-date').ok, false);
    // Excel 1900 fake leap day serial 60 -> 1900-02-29 (invalid calendar date)
    assert.equal(normalizeExcelDateToIso(60).ok, false);

    // Ambiguous 05/06/2025 rejected in AUTO mode
    const ambig = normalizeExcelDateToIso('05/06/2025', { dateFormatHint: 'AUTO' });
    assert.equal(ambig.ok, false);
    if (!ambig.ok) {
      assert.match(ambig.error, /Ambiguous/i);
    }

    // Explicitly configured format resolves ambiguous dates deterministically
    assert.deepEqual(normalizeExcelDateToIso('05/06/2025', { dateFormatHint: 'DD/MM/YYYY' }), {
      ok: true,
      isoDate: '2025-06-05',
    });
    assert.deepEqual(normalizeExcelDateToIso('05/06/2025', { dateFormatHint: 'MM/DD/YYYY' }), {
      ok: true,
      isoDate: '2025-05-06',
    });
  });

  it('13. TASK 07.5.1: Manual column remapping immediately revalidates rows', () => {
    const rawRows = [
      {
        employee_code: 'VET-2001',
        first_name: 'Neha',
        last_name: 'Kapoor',
        work_email: 'neha.kapoor@example.com',
        department: 'HR',
        designation: 'HRBP',
        custom_start_col: '2025-03-03',
        work_location: 'Pune',
      },
    ];
    const initialMapping = {
      employeeCode: 'employee_code',
      firstName: 'first_name',
      lastName: 'last_name',
      workEmail: 'work_email',
      department: 'department',
      designation: 'designation',
      workLocation: 'work_location',
      joiningDate: undefined,
    };
    const before = validateMappedEmployeeRows(rawRows, initialMapping, []);
    assert.equal(before[0].isValid, false);
    assert.ok(before[0].errors.some((e) => /Missing joiningDate/i.test(e)));

    const after = validateMappedEmployeeRows(
      rawRows,
      { ...initialMapping, joiningDate: 'custom_start_col' },
      []
    );
    assert.equal(after[0].isValid, true);
    assert.equal(after[0].joiningDate, '2025-03-03');
  });

  it('14. TASK 07.5.2: Migration defines salary_components and salary_structure_templates with strict RLS', () => {
    const sqlPath = path.resolve(
      process.cwd(),
      'supabase/migrations/20261215150000_payroll_components_and_templates.sql'
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');
    assert.match(sql, /create table if not exists public\.salary_components/i);
    assert.match(sql, /create table if not exists public\.salary_structure_templates/i);
    assert.match(sql, /enable row level security/i);
    assert.match(sql, /private\.is_payroll_or_owner/i);
  });

  it('15. TASK 07.5.2: Core payroll Edge Functions enforce verifyCaller, tenantId, and audit logging without statutory fabrication', () => {
    for (const fn of ['manageSalaryComponents', 'manageSalaryTemplates', 'getPayrollDashboard']) {
      const fnPath = path.resolve(process.cwd(), `supabase/functions/${fn}/index.ts`);
      assert.ok(fs.existsSync(fnPath), `Missing Edge Function ${fn}`);
      const src = fs.readFileSync(fnPath, 'utf8');
      assert.match(src, /verifyCaller\(req\)/);
      assert.match(src, /caller\.tenantId/);
      assert.doesNotMatch(src, /0\.12|0\.0075|0\.0325/);
    }
  });

  it('16. TASK 07.5.2: computeStructureBreakdown calculates configured earnings, deductions, percentage of Basic, and INR net pay', () => {
    const result = computeStructureBreakdown([
      { code: 'BASIC', name: 'Basic Salary', category: 'EARNING', calculationType: 'FIXED', value: 40000 },
      { code: 'HRA', name: 'House Rent Allowance', category: 'EARNING', calculationType: 'PERCENTAGE', value: 40 },
      { code: 'CONV', name: 'Conveyance Allowance', category: 'EARNING', calculationType: 'FIXED', value: 3000 },
      { code: 'ADV_REC', name: 'Salary Advance Recovery', category: 'DEDUCTION', calculationType: 'FIXED', value: 2500 },
    ]);

    assert.equal(result.totalEarnings, 59000);
    assert.equal(result.estimatedGross, 59000);
    assert.equal(result.totalDeductions, 2500);
    assert.equal(result.estimatedNet, 56500);
    assert.equal(result.lines[1].computedAmount, 16000);
  });
});
