import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  sanitizeDbError,
  verifyCaller,
  writeAuditLog,
} from '../_shared/auth.ts';
import { isValidIsoDate } from '../_shared/ist.ts';

interface BulkEmployeeInputRow {
  rowNumber: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  designation: string;
  managerEmployeeCode?: string | null;
  joiningDate: string;
  employmentType?: string;
  employmentStatus?: string;
  workLocation: string;
  [extraKey: string]: unknown;
}

const DISALLOWED_SENSITIVE_FIELDS = /password|passcode|pan|aadhaar|aadhar|bank|ifsc|accountnumber|ssn|secret/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_REGEX = /^[a-zA-Z0-9_-]{2,40}$/;
const VALID_EMP_TYPES = new Set(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN']);
const VALID_EMP_STATUSES = new Set(['ACTIVE', 'ON_LEAVE', 'INACTIVE', 'EXITED']);

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { caller, adminClient } = verified;

  if (!isHrOrAdmin(caller.role)) {
    try {
      await writeAuditLog(adminClient, {
        tenantId: caller.tenantId,
        eventType: 'EMPLOYEE_BULK_IMPORT_DENIED',
        outcome: 'DENIED',
        actorUid: caller.uid,
        actorRole: caller.role,
        actorEmployeeId: caller.employeeId,
        targetResourceType: 'employee_import_batches',
        targetResourceId: 'unauthorized',
        metadata: { reason: 'Insufficient role for bulk import' },
      });
    } catch (auditErr) {
      console.error('[bulkImportEmployees] denied audit write failed:', auditErr);
    }
    return errorResponse('Only HR Admins or Tenant Owners/Admins can bulk import employees.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  // Never trust client-supplied tenantId
  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    try {
      await writeAuditLog(adminClient, {
        tenantId: caller.tenantId,
        eventType: 'EMPLOYEE_BULK_IMPORT_CROSS_TENANT_BLOCKED',
        outcome: 'DENIED',
        actorUid: caller.uid,
        actorRole: caller.role,
        actorEmployeeId: caller.employeeId,
        targetResourceType: 'employee_import_batches',
        targetResourceId: 'cross_tenant_attempt',
        metadata: { attemptedTenant: String(body.tenantId).slice(0, 64) },
      });
    } catch (auditErr) {
      console.error('[bulkImportEmployees] cross-tenant audit write failed:', auditErr);
    }
    return errorResponse('Cross-tenant employee bulk import is prohibited.', 403);
  }

  const fileName = typeof body.fileName === 'string' && body.fileName.trim()
    ? body.fileName.trim().slice(0, 120)
    : 'employee_import.xlsx';
  const fileChecksum = typeof body.fileChecksum === 'string' ? body.fileChecksum.trim().slice(0, 128) : '';
  const rawRows = Array.isArray(body.rows) ? (body.rows as BulkEmployeeInputRow[]) : [];

  if (!fileChecksum || rawRows.length === 0) {
    return errorResponse('fileChecksum and at least one employee row are required.', 400);
  }
  if (rawRows.length > 500) {
    return errorResponse('Maximum 500 employee rows per bulk import batch.', 400);
  }

  // Idempotency check: prevent duplicate batch commit for the same file checksum
  const { data: existingBatch, error: batchCheckErr } = await adminClient
    .from('employee_import_batches')
    .select('id, status, success_count, failed_count, total_rows')
    .eq('tenant_id', caller.tenantId)
    .eq('idempotency_key', fileChecksum)
    .maybeSingle();

  if (batchCheckErr) {
    return errorResponse('Failed to verify import batch idempotency.', 500);
  }

  if (existingBatch) {
    return jsonResponse({
      batchId: existingBatch.id,
      duplicateBatch: true,
      status: existingBatch.status ?? 'COMPLETED',
      totalRows: existingBatch.total_rows,
      successCount: existingBatch.success_count,
      failedCount: existingBatch.failed_count,
      rowErrors: [],
      message: 'This file checksum was already imported for your tenant. Duplicate batch prevented.',
    });
  }

  // Load existing employees in this tenant for duplicate & manager checks
  const { data: existingEmployees, error: empLoadErr } = await adminClient
    .from('employees')
    .select('employee_id, work_email')
    .eq('tenant_id', caller.tenantId);

  if (empLoadErr) {
    return errorResponse('Failed to inspect existing tenant employees.', 500);
  }

  const existingCodes = new Set<string>(
    (existingEmployees ?? []).map((e) => String(e.employee_id).trim().toUpperCase())
  );
  const existingEmails = new Set<string>(
    (existingEmployees ?? []).map((e) => String(e.work_email).trim().toLowerCase())
  );

  const batchCodes = new Set<string>(
    rawRows
      .map((r) => String(r.employeeCode ?? '').trim().toUpperCase())
      .filter((c) => CODE_REGEX.test(c))
  );

  const seenBatchCodes = new Set<string>();
  const seenBatchEmails = new Set<string>();
  const validInserts: Array<Record<string, unknown>> = [];
  const rowErrors: Array<{ rowNumber: number; employeeCode: string; workEmail: string; error: string }> = [];

  for (const row of rawRows) {
    const rowNumber = Number(row.rowNumber ?? 0);
    const forbiddenKey = Object.keys(row).find((k) => DISALLOWED_SENSITIVE_FIELDS.test(k));
    if (forbiddenKey) {
      rowErrors.push({
        rowNumber,
        employeeCode: String(row.employeeCode ?? ''),
        workEmail: String(row.workEmail ?? ''),
        error: `Disallowed sensitive column "${forbiddenKey}" cannot be bulk imported.`,
      });
      continue;
    }

    const employeeCode = String(row.employeeCode ?? '').trim().toUpperCase();
    const firstName = String(row.firstName ?? '').trim();
    const lastName = String(row.lastName ?? '').trim();
    const workEmail = String(row.workEmail ?? '').trim().toLowerCase();
    const department = String(row.department ?? '').trim();
    const designation = String(row.designation ?? '').trim();
    const managerCode =
      typeof row.managerEmployeeCode === 'string' && row.managerEmployeeCode.trim()
        ? row.managerEmployeeCode.trim().toUpperCase()
        : null;
    const joiningDate = String(row.joiningDate ?? '').trim();
    const employmentType = String(row.employmentType ?? 'FULL_TIME').trim().toUpperCase();
    const employmentStatus = String(row.employmentStatus ?? 'ACTIVE').trim().toUpperCase();
    const workLocation = String(row.workLocation ?? '').trim();

    if (!employeeCode || !CODE_REGEX.test(employeeCode)) {
      rowErrors.push({ rowNumber, employeeCode, workEmail, error: 'Invalid or missing employeeCode.' });
      continue;
    }
    if (!firstName || !lastName || !department || !designation || !workLocation) {
      rowErrors.push({
        rowNumber,
        employeeCode,
        workEmail,
        error: 'Missing mandatory fields (firstName, lastName, department, designation, workLocation).',
      });
      continue;
    }
    if (!workEmail || !EMAIL_REGEX.test(workEmail)) {
      rowErrors.push({ rowNumber, employeeCode, workEmail, error: 'Invalid workEmail format.' });
      continue;
    }
    if (!isValidIsoDate(joiningDate)) {
      rowErrors.push({ rowNumber, employeeCode, workEmail, error: 'Invalid joiningDate (expected YYYY-MM-DD).' });
      continue;
    }
    if (!VALID_EMP_TYPES.has(employmentType)) {
      rowErrors.push({ rowNumber, employeeCode, workEmail, error: `Unsupported employmentType "${employmentType}".` });
      continue;
    }
    if (!VALID_EMP_STATUSES.has(employmentStatus)) {
      rowErrors.push({ rowNumber, employeeCode, workEmail, error: `Unsupported employmentStatus "${employmentStatus}".` });
      continue;
    }
    if (existingCodes.has(employeeCode) || seenBatchCodes.has(employeeCode)) {
      rowErrors.push({ rowNumber, employeeCode, workEmail, error: `Duplicate employeeCode "${employeeCode}".` });
      continue;
    }
    if (existingEmails.has(workEmail) || seenBatchEmails.has(workEmail)) {
      rowErrors.push({ rowNumber, employeeCode, workEmail, error: `Duplicate workEmail "${workEmail}".` });
      continue;
    }
    if (managerCode) {
      if (managerCode === employeeCode) {
        rowErrors.push({ rowNumber, employeeCode, workEmail, error: 'Employee cannot report to themselves.' });
        continue;
      }
      if (!existingCodes.has(managerCode) && !batchCodes.has(managerCode)) {
        rowErrors.push({
          rowNumber,
          employeeCode,
          workEmail,
          error: `Manager "${managerCode}" does not exist in tenant or batch.`,
        });
        continue;
      }
    }

    seenBatchCodes.add(employeeCode);
    seenBatchEmails.add(workEmail);
    validInserts.push({
      employee_id: employeeCode,
      first_name: firstName.slice(0, 80),
      last_name: lastName.slice(0, 80),
      display_name: `${firstName} ${lastName}`.trim().slice(0, 160),
      work_email: workEmail,
      department: department.slice(0, 80),
      designation: designation.slice(0, 80),
      manager_id: managerCode,
      joining_date: joiningDate,
      employment_type: employmentType,
      employment_status: employmentStatus,
      work_location: workLocation.slice(0, 100),
    });
  }

  const { data: rpcResult, error: rpcErr } = await adminClient.rpc('rpc_commit_employee_bulk_import', {
    p_tenant_id: caller.tenantId,
    p_actor_uid: caller.uid,
    p_file_name: fileName,
    p_idempotency_key: fileChecksum,
    p_total_rows: rawRows.length,
    p_failed_count: rowErrors.length,
    p_row_errors: rowErrors.slice(0, 100),
    p_employees: validInserts,
  });

  if (rpcErr || !rpcResult) {
    const safe = sanitizeDbError(rpcErr, 'Atomic bulk import transaction failed.', 409);
    return errorResponse(safe.message, safe.status);
  }

  const resultObj = rpcResult as Record<string, unknown>;
  const successCount = Number(resultObj.successCount ?? 0);
  const status = String(resultObj.status ?? 'COMPLETED');

  try {
    await writeAuditLog(adminClient, {
      tenantId: caller.tenantId,
      eventType: 'EMPLOYEE_BULK_IMPORTED',
      outcome: successCount > 0 ? 'SUCCESS' : 'FAILED',
      actorUid: caller.uid,
      actorRole: caller.role,
      actorEmployeeId: caller.employeeId,
      targetResourceType: 'employee_import_batches',
      targetResourceId: String(resultObj.batchId ?? 'batch'),
      metadata: {
        fileName,
        totalRows: rawRows.length,
        successCount,
        failedCount: rowErrors.length,
        status,
        duplicateBatch: Boolean(resultObj.duplicateBatch),
      },
    });
  } catch (auditErr) {
    console.error('[bulkImportEmployees] audit write failed:', auditErr);
    return errorResponse('Employee bulk import committed, but required audit logging failed.', 500);
  }

  return jsonResponse({
    batchId: resultObj.batchId ?? null,
    duplicateBatch: Boolean(resultObj.duplicateBatch),
    status,
    totalRows: rawRows.length,
    successCount,
    failedCount: rowErrors.length,
    rowErrors,
    message: resultObj.duplicateBatch
      ? 'This file checksum was already imported for your tenant. Duplicate batch prevented.'
      : undefined,
  });
});
