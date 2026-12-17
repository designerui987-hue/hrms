import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  SYNTHETIC_EMPLOYEE_IMPORT_ROWS,
  buildBulkImportTemplateWorkbook,
  parseEmployeeExcelBuffer,
  validateMappedEmployeeRows,
} from '../src/services/employeeBulkImportService';
import * as XLSX from 'xlsx';

describe('TASK 07.5.3.1: Employee Bulk Import Request, Atomicity & Security', () => {
  it('1. Parses and validates all 10 synthetic employees cleanly without client-supplied tenantId', () => {
    const wb = buildBulkImportTemplateWorkbook(true);
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsed = parseEmployeeExcelBuffer(buf);
    const validated = validateMappedEmployeeRows(parsed.rawRows, parsed.suggestedMapping, []);
    assert.equal(validated.length, SYNTHETIC_EMPLOYEE_IMPORT_ROWS.length);
    assert.equal(validated.filter((r) => r.isValid).length, 10);

    const svcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/employeeBulkImportService.ts'),
      'utf8'
    );
    assert.match(svcSrc, /invokeSupabaseFunction<Record<string, unknown>, BulkImportResponse>\('bulkImportEmployees'/);
    assert.doesNotMatch(svcSrc, /tenantId:/);
  });

  it('2. Frontend invokeSupabaseFunction refreshes/checks session and classifies Edge Function unavailable errors', () => {
    const supaSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/lib/supabase.ts'), 'utf8');
    assert.match(supaSrc, /supabase\.auth\.getSession\(\)/);
    assert.match(supaSrc, /supabase\.auth\.refreshSession\(\)/);
    assert.match(supaSrc, /functions\/unauthenticated/);
    assert.match(supaSrc, /Failed to send a request to the Edge Function\|FunctionsFetchError/);
    assert.match(supaSrc, /Unable to reach the '\$\{functionName\}' Edge Function/);
    assert.match(supaSrc, /functions\/unavailable/);
  });

  it('3. bulkImportEmployees enforces verifyCaller, CORS OPTIONS, isHrOrAdmin, and cross-tenant block', () => {
    const fnSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/bulkImportEmployees/index.ts'),
      'utf8'
    );
    assert.match(fnSrc, /handleCorsAndMethod\(req\)/);
    assert.match(fnSrc, /verifyCaller\(req\)/);
    assert.match(fnSrc, /isHrOrAdmin\(caller\.role\)/);
    assert.match(fnSrc, /EMPLOYEE_BULK_IMPORT_DENIED/);
    assert.match(fnSrc, /EMPLOYEE_BULK_IMPORT_CROSS_TENANT_BLOCKED/);
    assert.match(fnSrc, /Cross-tenant employee bulk import is prohibited/);
    assert.match(fnSrc, /caller\.tenantId/);
  });

  it('4. Uses atomic rpc_commit_employee_bulk_import with idempotency_key and aligned batch columns', () => {
    const fnSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/bulkImportEmployees/index.ts'),
      'utf8'
    );
    assert.match(fnSrc, /\.eq\('idempotency_key', fileChecksum\)/);
    assert.match(fnSrc, /rpc\('rpc_commit_employee_bulk_import'/);
    assert.doesNotMatch(fnSrc, /file_checksum/);
    assert.doesNotMatch(fnSrc, /uploaded_by_uid/);

    const migSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261215180000_task07531_bulk_import_atomic.sql'),
      'utf8'
    );
    assert.match(migSrc, /create or replace function public\.rpc_commit_employee_bulk_import/i);
    assert.match(migSrc, /idempotency_key = p_idempotency_key/i);
    assert.match(migSrc, /insert into public\.employees/i);
    assert.match(migSrc, /insert into public\.employee_import_batches/i);
    assert.match(migSrc, /revoke all on function public\.rpc_commit_employee_bulk_import.*from public, anon, authenticated/i);
    assert.match(migSrc, /grant execute on function public\.rpc_commit_employee_bulk_import.*to service_role/i);
  });

  it('5. Enforces duplicate employee code/email checks and surfaces audit log failures', () => {
    const fnSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/bulkImportEmployees/index.ts'),
      'utf8'
    );
    assert.match(fnSrc, /existingCodes\.has\(employeeCode\)/);
    assert.match(fnSrc, /existingEmails\.has\(workEmail\)/);
    assert.match(fnSrc, /EMPLOYEE_BULK_IMPORTED/);
    assert.match(fnSrc, /required audit logging failed|auditFailureResponse/i);
  });
});
