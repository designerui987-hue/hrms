# VetanOS HRMS — Complete Application Audit & End-to-End Testing Report

**Audit Date:** 2026-12-17  
**Repository:** `https://github.com/designerui987-hue/hrms` (`main` @ `d0984b2`)  
**Supabase Project:** `umbvibudlumrbhpewgcd`  
**Audit Mode:** Read-only inspection + automated test/build execution (no code modifications, no DB mutations, no deployments)

---

## 1. Executive Summary & Overall Application Health

VetanOS HRMS is a React 19 + TypeScript + Vite + Tailwind CSS v4 frontend backed by Supabase (Auth, PostgreSQL with Row-Level Security, Storage, and 43 Deno Edge Functions). Core HR, Attendance, Leave, Invitations, Payroll Core, and Excel Bulk Upload are implemented and wired end-to-end against Supabase, with **143/143** unit/integration tests passing, **0** TypeScript lint errors in the web app, and a clean production Vite build.

However, several **HIGH** and **MEDIUM** security, pagination, residual-Firebase, and database hygiene gaps prevent declaring the platform fully production-ready until remediated:

| Area | Status | Key Evidence |
|---|---|---|
| **Web App Build & TypeScript (`npm.cmd run lint`, `build`)** | **PASSED** | `tsc --noEmit`: 0 errors; `vite build`: succeeded in `1.58s` |
| **Automated Test Suite (`npm.cmd test`)** | **PASSED** | `143/143` tests passing across `19` suites (`0` failed, `0` skipped) |
| **Legacy `functions/` Lint (`npm.cmd run lint:functions`)** | **FAIL** | `tsconfig.json(5,25): error TS5108: Option 'moduleResolution=node10' has been removed.` (exit `1`) |
| **Supabase RLS Coverage** | **PASSED** | All `24` `public.*` tables have `rls_enabled: true` |
| **Supabase Security Advisors** | **HIGH / WARN** | `auth_leaked_password_protection` disabled; `SUPER_ADMIN` still permitted in `_shared/auth.ts` (`isHrOrAdmin`, `isTenantOwnerOrAdmin`) and `ASSIGNABLE_ROLES_BY_CALLER` |
| **Browser E2E / Visual QA (`http://localhost:3000`)** | **NOT TESTED** | Blocked: Chrome remote debugging `DevToolsActivePort` not active (`ENOENT`) |

---

## 2. Module-Wise Completion Status

| Module | Verdict | Backend / DB Backing | Key Gaps / Notes |
|---|---|---|---|
| **Authentication & RBAC** | **PARTIAL** | Supabase Auth + `public.users` + `_shared/auth.ts` | `PASSED` for email/password & active-status gate; `HIGH` finding: `SUPER_ADMIN` remains in `isHrOrAdmin` / `isTenantOwnerOrAdmin` in `_shared/auth.ts`; Leaked Password Protection disabled in Auth. |
| **Dashboard (`LiveDashboardView`)** | **PARTIAL** | `peopleDashboardService.ts` + `public.users` | Stale `"Firestore"` error copy in `LiveDashboardView.tsx` & `peopleDashboardService.ts`; `LiveDashboardView` loads user-account summary only (no live Attendance/Leave/Payroll KPI aggregation). |
| **Employee Management & Bulk Upload** | **PASS** | `createEmployee`, `updateEmployee`, `listEmployees`, `updateOwnPersonalProfile`, `bulkImportEmployees` + `rpc_commit_employee_bulk_import` | End-to-end wired, atomic bulk import RPC deployed, Excel date/mapping fixed (`TASK 07.5.1` + `07.5.3.1`). |
| **Attendance** | **PASS** | `attendanceCheckIn`, `attendanceCheckOut`, `listAttendanceRecords`, `requestAttendanceCorrection`, `reviewAttendanceCorrection`, `listAttendanceCorrections`, `getAttendanceSummary` | Server IST timestamps, idempotency keys, self-approval blocked, manager scope enforced. |
| **Leave Management** | **PASS** | `applyLeave`, `reviewLeaveRequest`, `cancelLeave`, `listLeaveRequests`, `listLeaveTypes`, `getLeaveDashboard`, `upsertLeaveEntitlement`, `upsertTenantHoliday`, `deleteTenantHoliday` | Working-day & holiday calculation, balance ledger, self-approval blocked. |
| **Payroll Management** | **PARTIAL** | 13 Edge Functions + 5 atomic PostgreSQL RPCs (`rpc_calculate_payroll_run`, `rpc_submit_payroll_for_review`, `rpc_review_payroll_run`, `rpc_lock_payroll_run`, `rpc_export_payroll_run`) | Core workflow, Maker/Checker, components, templates, PDF payslip XSS escaping all implemented; statutory PF/ESIC/PT/TDS intentionally disabled (`pending approved spec`). Multiple permissive RLS policies (`WARN`) on `salary_components` & `salary_structure_templates`. |
| **Employee Invitations & Onboarding** | **PASS** | `inviteEmployee`, `resendEmployeeInvitation`, `revokeEmployeeInvitation`, `listEmployeeInvitations`, `provisionEmployeeAccount`, `completeEmployeeActivation`, `updateEmployeeAccountStatus` | Complete lifecycle with role-hierarchy checks. |
| **Audit Logs** | **PARTIAL** | `listAuditLogs`, `getAuditLogDetails`, `public.audit_logs` | `listAuditLogs/index.ts` returns `nextCursor: null` even when `hasMore: true`, breaking pagination beyond page 1. |

---

## 3. Screen-by-Screen & Function-by-Function Test Results

### 3.1 Auth & Workspace Shell (`LoginView.tsx`, `WorkspaceShell.tsx`, `App.tsx`)
- **Login & Session Gate (`AuthContext.tsx`, `App.tsx`):** **PASSED** (verified by `tests/authFoundation.test.ts` and `tests/userProfileAndErrorSanitization.test.ts`). Blocks unverified emails, `INACTIVE`/`SUSPENDED` accounts, and UID/email mismatches.
- **Module Authorization (`WorkspaceShell.tsx`, `moduleAccess.ts`):** **PASSED** (verified by `tests/rbacNavigationVisibility.test.ts`). `EMPLOYEE` sees self-service labels (`My Home`, `My Attendance`, `My Leave & Holidays`, `My Profile`, `My Payslips`).
- **Command Palette (`WorkspaceShell.tsx:515-575`):** **PASSED** (code inspection: keyboard `ArrowDown`/`ArrowUp`/`Enter`, escape/close button wired).
- **Browser Visual & Interactive Check (`http://localhost:3000`):** **NOT TESTED** — Chrome `DevToolsActivePort` unavailable.

### 3.2 Dashboard (`LiveDashboardView.tsx`)
- **Permission Visibility & Tenant Isolation:** **PASSED** (`tests/dashboardPeopleFoundation.test.ts`).
- **Stale Error Copy (`LiveDashboardView.tsx:83`, `peopleDashboardService.ts:447`):** **LOW** — References `"Firestore"` / `"Confirm Firestore rules are published."` despite Supabase backend.

### 3.3 People & Excel Bulk Upload (`LivePeopleView.tsx`, `LiveEmployeeDirectoryPanel.tsx`, `EmployeeBulkImportPanel.tsx`)
- **Employee CRUD & Directory:** **PASSED** (`tests/employeeMasterFoundation.test.ts`, `tests/liveEmployeeIntegration.test.ts`).
- **Excel Bulk Upload (`employeeBulkImportService.ts`, `bulkImportEmployees`):** **PASSED** (`tests/task075PayrollBulkUploadAndRoles.test.ts`, `tests/task07531BulkImportRequest.test.ts`). Auto-maps `date_of_joining`, `joining_date`, `joiningDate`, rejects sensitive columns (PAN/Aadhaar/bank/password), enforces atomic `rpc_commit_employee_bulk_import` with `idempotency_key`. Live endpoint verified `OPTIONS 200` and unauthenticated `POST 401`.

### 3.4 Attendance & Leave (`LiveAttendanceView.tsx`, `LiveLeaveView.tsx`)
- **Check-In / Check-Out / Corrections / Leave Apply-Review-Cancel:** **PASSED** (`tests/attendanceFoundation.test.ts`, `tests/liveAttendanceIntegration.test.ts`, `tests/leaveFoundation.test.ts`, `tests/task074AttendanceLeaveSecurity.test.ts`).

### 3.5 Payroll (`LivePayrollView.tsx`, `PayrollComponentsPanel.tsx`, `PayrollTemplatesPanel.tsx`)
- **Components, Templates, Assignments, Runs, Maker/Checker Review, PDF Payslips, Reports:** **PASSED** in unit/integration tests (`tests/payrollIntegration.test.ts`, `tests/payrollE2EValidation.test.ts`, `tests/task075PayrollBulkUploadAndRoles.test.ts`, `tests/task0753PayrollRemediationSecurity.test.ts`).
- **Live E2E with Authenticated Test Accounts:** **NOT TESTED** in browser (no live test-user credentials executed in this read-only audit).

### 3.6 Audit Logs (`LiveAuditLogsView.tsx`, `listAuditLogs/index.ts`)
- **Access Control & Redaction:** **PASSED** (`tests/auditLogViewer.test.ts`).
- **Cursor Pagination (`listAuditLogs/index.ts:71-75`):** **FAIL (MEDIUM)** — Returns `nextCursor: null` unconditionally even when `rows.length > pageSize` (`hasMore: true`).

---

## 4. Workflow Test Results (Execution Order)

1. **Unauthenticated Request → Edge Function:** Verified live against `bulkImportEmployees` (`POST` without JWT -> HTTP `401`). **PASSED**.
2. **CORS Preflight (`OPTIONS`):** Verified live against `bulkImportEmployees` (`OPTIONS` -> HTTP `200`, `Access-Control-Allow-Origin: *`). **PASSED**.
3. **Excel Bulk Upload (Parse → Map → Validate → Atomic RPC Commit):** Verified via unit/integration tests (`10/10` synthetic rows + `VetanOS_TASK_07_5_Employee_Bulk_Upload_Sample.xlsx` + `rpc_commit_employee_bulk_import`). **PASSED** (unit/static); **NOT TESTED** (live browser session).
4. **Payroll Lifecycle (Prepare → Calculate → Submit → Review → Lock → Export → Payslip):** Verified via unit/integration tests + SQL RPC inspection (`FOR UPDATE`, `MAKER_CHECKER_VIOLATION`, `escapeHtml`). **PASSED** (unit/static); **NOT TESTED** (live browser session).
5. **Audit Log Pagination (`listAuditLogs`):** **FAIL** beyond page 1 (`nextCursor` always `null`).

---

## 5. UI/UX Findings

| Severity | Component / File | Finding | Recommended Fix |
|---|---|---|---|
| **LOW** | `LiveDashboardView.tsx:83`, `peopleDashboardService.ts:447` | Error messages reference `"Firestore"` instead of Supabase. | Replace `"Firestore"` wording with `"Supabase"` / `"directory service"`. |
| **LOW** | `LoginView.tsx`, `AuthContext.tsx`, `userProfileService.ts` | Internal/UI copy and variable names (`firebaseUser`, `FirestoreTimestampLike`) still use Firebase terminology. | Rename internal types/copy to Supabase equivalents in a cleanup task. |
| **LOW** | `vite build` output | Main bundle `dist/assets/index-*.js` is `692.14 kB` (`>500 kB` chunk warning), plus `xlsx-*.js` (`416.27 kB`). | Code-split heavy admin/payroll/Excel dependencies with dynamic `import()`. |
| **NOT TESTED** | `http://localhost:3000` (Desktop & Mobile) | Live DOM rendering, contrast, keyboard tab order, and `375px` mobile layout could not be inspected without Chrome remote debugging. | Enable `chrome://inspect/#remote-debugging` and run the browser QA pass. |

---

## 6. Frontend, Backend & Database Findings

1. **HIGH — Legacy Firebase `functions/` Directory Fails TypeScript Lint:**
   - `npm.cmd run lint:functions` exits `1`: `tsconfig.json(5,25): error TS5108: Option 'moduleResolution=node10' has been removed.`
   - `functions/package.json` still depends on `firebase-admin` (`^13.5.0`) and `firebase-functions` (`^7.4.0`), even though Supabase Edge Functions (`supabase/functions/`) are the active backend.
2. **MEDIUM — `listAuditLogs` Pagination Broken (`supabase/functions/listAuditLogs/index.ts:71-75`):**
   - Queries `limit(pageSize + 1)` and computes `hasMore: rows.length > pageSize`, but hardcodes `nextCursor: null` and never accepts `cursor` in the query.
3. **MEDIUM — Multiple Permissive RLS Policies (`supabase` Performance Advisor):**
   - `public.salary_components` and `public.salary_structure_templates` each have both `*_payroll_read` (`FOR SELECT`) and `*_payroll_write` (`FOR ALL`, which includes `SELECT`), causing Postgres to evaluate two permissive `SELECT` policies on every read. Fix: change `*_payroll_write` to `FOR INSERT, UPDATE, DELETE` (or separate policies).
4. **INFO — 35 Unindexed Foreign Keys (`supabase` Performance Advisor):**
   - Tables including `attendance_records`, `attendance_corrections`, `attendance_approval_history`, `employee_import_batches`, `employee_shift_assignments`, `payroll_runs`, `payslips`, `leave_requests` have foreign-key columns without covering indexes.

---

## 7. Security & Tenant-Isolation Findings

1. **HIGH — `SUPER_ADMIN` Still Permitted in `_shared/auth.ts` Tenant Helpers (`supabase/functions/_shared/auth.ts:58-64`):**
   - While TASK 07.5.3 removed `SUPER_ADMIN` from payroll (`payrollMappers.ts` and `private.is_payroll_or_owner`), `isHrOrAdmin(role)` and `isTenantOwnerOrAdmin(role)` in `_shared/auth.ts` still return `true` for `SUPER_ADMIN`. Platform `SUPER_ADMIN` should not implicitly receive tenant HR/admin/audit permissions unless explicitly scoped.
2. **MEDIUM — Leaked Password Protection Disabled (`supabase` Security Advisor):**
   - `auth_leaked_password_protection` (`WARN`): HaveIBeenPwned compromised-password checking is disabled in Supabase Auth settings.
3. **PASSED — RLS Enabled on All 24 Tables:**
   - Verified via `list_tables`: every `public.*` table has `rls_enabled: true`.
4. **PASSED — JWT Verification & Atomic Payroll/Import RPCs:**
   - All newly deployed Edge Functions (`bulkImportEmployees` + 13 Payroll functions) have `verify_jwt: true`, and all 6 atomic PostgreSQL RPCs are restricted to `service_role` only.
5. **PASSED — Printable Payslip XSS Escaping:**
   - `buildPrintablePayslipHtml` escapes all dynamic values via `escapeHtml`.

---

## 8. Bugs Register

| ID | Severity | Affected File(s) | Reproduction / Evidence |
|---|---|---|---|
| **BUG-01** | **HIGH** | `functions/tsconfig.json`, `functions/package.json` | Run `npm.cmd run lint:functions` → fails with `TS5108: Option 'moduleResolution=node10' has been removed`. Legacy Firebase package remains in repo. |
| **BUG-02** | **HIGH** | `supabase/functions/_shared/auth.ts:58-64` | `isHrOrAdmin('SUPER_ADMIN')` and `isTenantOwnerOrAdmin('SUPER_ADMIN')` return `true`, allowing platform `SUPER_ADMIN` into tenant HR/audit endpoints. |
| **BUG-03** | **MEDIUM** | `supabase/functions/listAuditLogs/index.ts:46-75` | Requesting page 2 of audit logs fails because `nextCursor` is hardcoded to `null` and cursor filtering is not implemented. |
| **BUG-04** | **MEDIUM** | `supabase/migrations/20261215150000_payroll_components_and_templates.sql:76-96` | `*_payroll_write` (`FOR ALL`) overlaps `*_payroll_read` (`FOR SELECT`) on `salary_components` and `salary_structure_templates`. |
| **BUG-05** | **LOW** | `src/components/live/LiveDashboardView.tsx:83`, `src/services/peopleDashboardService.ts:447` | Error messages display `"Firestore"` to users despite Supabase backend. |

---

## 9. Missing, Incomplete & Demo-Only Functionality

1. **Statutory Payroll Rules (PF, ESIC, PT, TDS):** Intentionally disabled pending approved financial/legal specifications (documented in UI banner and backend).
2. **Legacy `src/data/vetanosSeed.ts` & `functions/`:** Seed/asset definitions (`HALDEN_ASSETS`, `RoleCode` re-exports) and legacy Firebase `functions/` directory still exist in the repo.
3. **Browser E2E Test Suite:** No Playwright/Cypress browser E2E suite exists in `package.json`; live browser QA was blocked by missing Chrome remote debugging.

---

## 10. Test Commands, Actual Outputs & Environment Limitations

| Command / Check | Outcome | Exact Observed Output |
|---|---|---|
| `npm.cmd run lint` | **PASSED** (`0`) | `tsc --noEmit` — 0 errors |
| `npm.cmd test` | **PASSED** (`0`) | `tests 143`, `suites 19`, `pass 143`, `fail 0`, `skipped 0` (`3702.19ms`) |
| `npm.cmd run build` | **PASSED** (`0`) | `vite build` — `✓ built in 1.58s` (chunk warning: `index-*.js` `692.14 kB`) |
| `npm.cmd run lint:functions` | **FAIL** (`1`) | `tsconfig.json(5,25): error TS5108: Option 'moduleResolution=node10' has been removed.` |
| Supabase `list_tables` (`public`) | **PASSED** | `24` tables, all `rls_enabled: true` |
| Supabase `get_advisors` (`security`) | **WARN** | `1` finding: `auth_leaked_password_protection` |
| Supabase `get_advisors` (`performance`) | **WARN/INFO** | `2` `multiple_permissive_policies` (`WARN`), `35` `unindexed_foreign_keys` (`INFO`) |
| Browser UI/UX (`http://localhost:3000`) | **NOT TESTED** | Blocked: `DevToolsActivePort` not found (`ENOENT`) — Chrome remote debugging not enabled |

---

## 11. Prioritized Remediation Plan (Awaiting Your Approval)

1. **P0 / HIGH — Strict Platform vs. Tenant Boundary in `_shared/auth.ts`:**
   - Remove `SUPER_ADMIN` from `isHrOrAdmin` and `isTenantOwnerOrAdmin` in `supabase/functions/_shared/auth.ts` (and redeploy affected Edge Functions), keeping platform operations strictly separate from tenant HR/audit operations.
2. **P0 / HIGH — Retire or Fix Legacy `functions/` Package:**
   - Either remove the legacy Firebase `functions/` directory (moving shared RBAC types used by `src/` and `tests/` into `src/rbac/`) or update `functions/tsconfig.json` if `functions/` is intentionally retained for reference tests.
3. **P1 / MEDIUM — Fix `listAuditLogs` Cursor Pagination:**
   - Implement keyset cursor pagination (`occurred_at < cursor`) in `supabase/functions/listAuditLogs/index.ts` and return the last item's `occurred_at` as `nextCursor` when `hasMore` is true.
4. **P1 / MEDIUM — Fix Multiple Permissive RLS Policies & Enable Leaked Password Protection:**
   - Add a migration splitting `salary_components_payroll_write` and `salary_templates_payroll_write` into `INSERT`, `UPDATE`, `DELETE` policies (excluding `SELECT`).
   - Enable **Leaked Password Protection** in Supabase Auth dashboard settings.
5. **P2 / LOW — Database Foreign Key Indexes, Stale Copy Cleanup & Bundle Splitting:**
   - Add covering indexes for frequently queried foreign keys (`attendance_records`, `leave_requests`, `payroll_runs`, `payslips`).
   - Replace stale `"Firestore"`/`firebaseUser` references in UI error strings and split `xlsx` / route chunks in Vite.
6. **P2 / QA — Live Browser E2E Pass:**
   - Enable Chrome remote debugging (`chrome://inspect/#remote-debugging`) and run a full multi-role browser E2E pass on `http://localhost:3000`.
