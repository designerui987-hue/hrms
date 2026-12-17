# VetanOS Phase 2F — Edge Function Security Audit & Staging Deployment Manifest

- **Branch:** `security/phase-2f-edge-function-readiness`
- **Target Staging Project:** `tqphoygneegkuvrruxxf` (`VetanOS HRMS Staging`)
- **Off-Limits Project:** `umbvibudlumrbhpewgcd` (Production — untouched)
- **Deployment Boundary:** Audit, fixes, config, and manifest prepared only. No functions deployed, no secrets set, no hosted resources modified.

---

## 1. Shared Modules (`supabase/functions/_shared/`)

| Module | Purpose | Security Controls |
| :--- | :--- | :--- |
| `_shared/auth.ts` | Auth, RBAC, CORS/Method guard, DB error sanitization, Audit logging | `verifyCaller` validates Bearer JWT via `auth.getUser()`, requires `email_confirmed_at`, loads `public.users` (`status = ACTIVE`, email match) and `tenants` (`status = ACTIVE`). `canCallerAssignRole` blocks `SUPER_ADMIN` assignment. `isHrOrAdmin` and `isTenantOwnerOrAdmin` exclude `SUPER_ADMIN`. `handleCorsAndMethod` enforces `OPTIONS`/`POST`. `sanitizeDbError` maps domain tokens without leaking raw Postgres errors. `writeAuditLog` strips sensitive keys (`password\|token\|secret\|pan\|aadhaar\|bank`). |
| `_shared/auditCursor.ts` | Keyset cursor parsing & pagination | Validates base64url cursor `(occurredAt, eventId)` for `listAuditLogs`. |
| `_shared/ist.ts` | IST date/time & attendance mappers | Server-side IST work date and working-day calculation excluding weekends/holidays. |
| `_shared/leaveMappers.ts` | DTO mappers for leave rows | Maps `leave_balances`, `leave_requests`, `tenant_holidays`. |
| `_shared/payrollMappers.ts` | Payroll role helpers, currency rounding, DTOs | `isPayrollMakerRole` (`PAYROLL_ADMIN \| TENANT_OWNER`), `isPayrollReviewerRole` (`PAYROLL_REVIEWER \| TENANT_OWNER`), `canViewAllPayrollRole` — `SUPER_ADMIN` strictly excluded. `selectSalaryStructureForPeriod` rejects missing/ambiguous structures. |

---

## 2. Security Audit Findings & Remediations

| Severity | Function(s) | Finding | Remediation Applied |
| :--- | :--- | :--- | :--- |
| **HIGH** | `completeEmployeeActivation` | Did not verify `tenants.status === 'ACTIVE'` for `inv.tenant_id`, did not defense-in-depth reject `inv.role === 'SUPER_ADMIN'`, did not check env vars, ignored `employees`/`invitations` update errors, and leaked `userInsErr.message`. | Added env check, `SUPER_ADMIN` block, `tenants.status === 'ACTIVE'` check, update error checks, `handleCorsAndMethod`, and sanitized error response. |
| **MEDIUM** | `reviewAttendanceCorrection` | TOCTOU race: checked `corr.status === 'PENDING'`, mutated `attendance_records`, then updated `attendance_corrections` without `.eq('status', 'PENDING')`. | Atomically claims `PENDING` row with `.eq('status', 'PENDING').eq('tenant_id', caller.tenantId)` **before** mutating `attendance_records`. |
| **MEDIUM** | `updateOwnPersonalProfile` | `photoPath` checked `..` and prefix, but did not block `\`, `%`, or `\0`; empty payload sent empty `.update({})`. | Added `\`, `%`, `\0` rejection and `Object.keys(patch).length === 0` guard. |
| **MEDIUM** | 30+ Edge Functions | Raw Postgres/PostgREST/Auth `error.message` / `rpcErr.message` returned in `errorResponse(...)`. | Added `sanitizeDbError` in `_shared/auth.ts` and replaced raw `err.message` leaks across all functions. |
| **LOW** | `getAuditLogDetails`, `manageSalaryComponents`, `manageSalaryTemplates` | Stale `Super Admin` wording in 403 error messages even though `SUPER_ADMIN` is excluded. | Removed `Super Admin` from 403 strings. |
| **LOW** | All 43 functions | Handled `OPTIONS`, but did not reject non-`POST` methods with `405`. | Added `handleCorsAndMethod(req)` across all 43 functions. |
| **LOW** | Repository config | Missing `supabase/config.toml` declaring `verify_jwt = true`. | Added `supabase/config.toml` with `verify_jwt = true` for all 43 functions. |

---

## 3. Complete Edge Function Inventory & Staging Deployment Manifest (`tqphoygneegkuvrruxxf`)

All 43 functions require `verify_jwt = true` (default) and use runtime environment secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (automatically injected by Supabase Edge Runtime).

| # | Function Name | Entrypoint | `_shared` Dependencies | `verify_jwt` | Frontend Caller |
| :-: | :--- | :--- | :--- | :---: | :--- |
| 1 | `applyLeave` | `supabase/functions/applyLeave/index.ts` | `auth.ts`, `ist.ts`, `leaveMappers.ts` | `true` | `leaveService.ts` |
| 2 | `attendanceCheckIn` | `supabase/functions/attendanceCheckIn/index.ts` | `auth.ts`, `ist.ts` | `true` | `attendanceService.ts` |
| 3 | `attendanceCheckOut` | `supabase/functions/attendanceCheckOut/index.ts` | `auth.ts`, `ist.ts` | `true` | `attendanceService.ts` |
| 4 | `bulkImportEmployees` | `supabase/functions/bulkImportEmployees/index.ts` | `auth.ts`, `ist.ts` | `true` | `employeeBulkImportService.ts` |
| 5 | `calculatePayrollRun` | `supabase/functions/calculatePayrollRun/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 6 | `cancelLeave` | `supabase/functions/cancelLeave/index.ts` | `auth.ts`, `leaveMappers.ts` | `true` | `leaveService.ts` |
| 7 | `completeEmployeeActivation` | `supabase/functions/completeEmployeeActivation/index.ts` | `auth.ts` | `true` | `invitationService.ts` |
| 8 | `createEmployee` | `supabase/functions/createEmployee/index.ts` | `auth.ts` | `true` | `employeeMasterService.ts` |
| 9 | `deleteTenantHoliday` | `supabase/functions/deleteTenantHoliday/index.ts` | `auth.ts`, `ist.ts` | `true` | `leaveService.ts` |
| 10 | `exportPayrollRun` | `supabase/functions/exportPayrollRun/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 11 | `getAttendanceSummary` | `supabase/functions/getAttendanceSummary/index.ts` | `auth.ts`, `ist.ts` | `true` | `attendanceService.ts` (optional/reporting) |
| 12 | `getAuditLogDetails` | `supabase/functions/getAuditLogDetails/index.ts` | `auth.ts` | `true` | `auditLogService.ts` |
| 13 | `getLeaveDashboard` | `supabase/functions/getLeaveDashboard/index.ts` | `auth.ts`, `ist.ts`, `leaveMappers.ts` | `true` | `leaveService.ts` |
| 14 | `getPayrollDashboard` | `supabase/functions/getPayrollDashboard/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollCoreService.ts` |
| 15 | `inviteEmployee` | `supabase/functions/inviteEmployee/index.ts` | `auth.ts` | `true` | `invitationService.ts` |
| 16 | `listAttendanceCorrections` | `supabase/functions/listAttendanceCorrections/index.ts` | `auth.ts`, `ist.ts` | `true` | `attendanceService.ts` |
| 17 | `listAttendanceRecords` | `supabase/functions/listAttendanceRecords/index.ts` | `auth.ts`, `ist.ts` | `true` | `attendanceService.ts` |
| 18 | `listAuditLogs` | `supabase/functions/listAuditLogs/index.ts` | `auth.ts`, `auditCursor.ts` | `true` | `auditLogService.ts` |
| 19 | `listEmployeeInvitations` | `supabase/functions/listEmployeeInvitations/index.ts` | `auth.ts` | `true` | `invitationService.ts` |
| 20 | `listEmployees` | `supabase/functions/listEmployees/index.ts` | `auth.ts` | `true` | `employeeMasterService.ts` |
| 21 | `listLeaveRequests` | `supabase/functions/listLeaveRequests/index.ts` | `auth.ts`, `ist.ts`, `leaveMappers.ts` | `true` | `leaveService.ts` |
| 22 | `listLeaveTypes` | `supabase/functions/listLeaveTypes/index.ts` | `auth.ts` | `true` | `leaveService.ts` (optional/config) |
| 23 | `listPayrollRuns` | `supabase/functions/listPayrollRuns/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 24 | `listPayslips` | `supabase/functions/listPayslips/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 25 | `listSalaryStructures` | `supabase/functions/listSalaryStructures/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 26 | `lockPayrollRun` | `supabase/functions/lockPayrollRun/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 27 | `manageSalaryComponents` | `supabase/functions/manageSalaryComponents/index.ts` | `auth.ts`, `ist.ts`, `payrollMappers.ts` | `true` | `payrollCoreService.ts` |
| 28 | `manageSalaryTemplates` | `supabase/functions/manageSalaryTemplates/index.ts` | `auth.ts`, `ist.ts`, `payrollMappers.ts` | `true` | `payrollCoreService.ts` |
| 29 | `preparePayrollRun` | `supabase/functions/preparePayrollRun/index.ts` | `auth.ts`, `ist.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 30 | `provisionEmployeeAccount` | `supabase/functions/provisionEmployeeAccount/index.ts` | `auth.ts` | `true` | `accountProvisioningService.ts` |
| 31 | `requestAttendanceCorrection` | `supabase/functions/requestAttendanceCorrection/index.ts` | `auth.ts`, `ist.ts` | `true` | `attendanceService.ts` |
| 32 | `resendEmployeeInvitation` | `supabase/functions/resendEmployeeInvitation/index.ts` | `auth.ts` | `true` | `invitationService.ts` |
| 33 | `reviewAttendanceCorrection` | `supabase/functions/reviewAttendanceCorrection/index.ts` | `auth.ts`, `ist.ts` | `true` | `attendanceService.ts` |
| 34 | `reviewLeaveRequest` | `supabase/functions/reviewLeaveRequest/index.ts` | `auth.ts`, `leaveMappers.ts` | `true` | `leaveService.ts` |
| 35 | `reviewPayrollRun` | `supabase/functions/reviewPayrollRun/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 36 | `revokeEmployeeInvitation` | `supabase/functions/revokeEmployeeInvitation/index.ts` | `auth.ts` | `true` | `invitationService.ts` |
| 37 | `submitPayrollForReview` | `supabase/functions/submitPayrollForReview/index.ts` | `auth.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 38 | `updateEmployee` | `supabase/functions/updateEmployee/index.ts` | `auth.ts` | `true` | `employeeMasterService.ts` |
| 39 | `updateEmployeeAccountStatus` | `supabase/functions/updateEmployeeAccountStatus/index.ts` | `auth.ts` | `true` | `accountProvisioningService.ts` |
| 40 | `updateOwnPersonalProfile` | `supabase/functions/updateOwnPersonalProfile/index.ts` | `auth.ts` | `true` | `employeeMasterService.ts` |
| 41 | `upsertLeaveEntitlement` | `supabase/functions/upsertLeaveEntitlement/index.ts` | `auth.ts`, `leaveMappers.ts` | `true` | `leaveService.ts` |
| 42 | `upsertSalaryStructure` | `supabase/functions/upsertSalaryStructure/index.ts` | `auth.ts`, `ist.ts`, `payrollMappers.ts` | `true` | `payrollService.ts` |
| 43 | `upsertTenantHoliday` | `supabase/functions/upsertTenantHoliday/index.ts` | `auth.ts`, `ist.ts`, `leaveMappers.ts` | `true` | `leaveService.ts` |

## 4. Required Staging Secrets (Names Only)
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

*(Provided automatically by Supabase Edge Runtime for project `tqphoygneegkuvrruxxf`; no custom third-party Edge Function secrets are required.)*


---

## 5. Phase 2F.1 Remediation Addendum (`fix/phase-2f1-edge-function-atomicity`)

1. **Atomic Attendance Correction Review (`rpc_review_attendance_correction_atomic`):**
   - Replaced multi-step status claim, `attendance_records` mutation, and `attendance_approval_history` write in `reviewAttendanceCorrection` with a single `SECURITY DEFINER` transaction-backed RPC (`20261217150000_phase_2f1_atomic_correction_and_activation_rpcs.sql`).
   - Enforces `FOR UPDATE` row locking, tenant scope, `SELF_APPROVAL_PROHIBITED`, `MANAGER_SCOPE_VIOLATION`, `CORRECTION_ALREADY_DECIDED`, and transactional `audit_logs` insertion.
2. **Atomic Employee Activation (`rpc_complete_employee_activation_atomic`):**
   - Replaced separate `users`, `employees`, `invitations`, and `audit_logs` mutations in `completeEmployeeActivation` with a single transaction-backed RPC.
   - Enforces `PLATFORM_ROLE_PROHIBITED` (`SUPER_ADMIN` blocked), `TENANT_INACTIVE`, `INVITATION_EMAIL_MISMATCH`, `EMPLOYEE_ALREADY_LINKED`, expiry handling, and transactional `audit_logs` insertion.
3. **HTTP Method Enforcement & Audit Consistency:**
   - Removed all duplicate legacy `if (req.method === 'OPTIONS')` branches across all 43 Edge Functions; every function invokes `handleCorsAndMethod(req)` as its first operation (`OPTIONS` -> `200`, `POST` -> auth, `GET/PUT/PATCH/DELETE` -> `405`).
   - Standardized all 27 non-RPC-audit write handlers to return `auditFailureResponse(...)` (HTTP `500` with `committed: true`, `auditRecorded: false`, `targetResourceType`, `targetResourceId`, and `recoveryAction`) if `writeAuditLog` fails after commit.
4. **Migration Reproducibility & Phase 2A Reconciliation:**
   - The Phase 2A report (`b2c0a0e`) accurately noted that 17 foundational tables, `private.*` helpers, leave RPCs, and Storage policies were missing from Git at that point in time (only 5 migrations were tracked).
   - Phase 2B (`f007309`) subsequently recovered all 4 foundational migrations (`20261214120000`–`20261214150000`), Phase 2D added the PostgreSQL 17 CI replay gate (`.github/workflows/postgres-migration-gate.yml`), and Phase 2F.1 adds the 10th migration (`20261217150000`). All 10 migrations are now tracked in `supabase/migrations/`.
5. **Deno Runtime Validation (`supabase/functions/deno.json`):**
   - Added `supabase/functions/deno.json` (`nodeModulesDir: "auto"`, `lib: ["deno.window"]`) and verified `deno check` (`48/48` files, `0` errors) and `deno test tests/deno/edgeFunctionBehavior.test.ts` (`9/9` passed).
