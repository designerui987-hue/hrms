# Phase 2F.6 — Edge Function Deployment Readiness Matrix (41 Undeployed Functions)

- **Baseline Commit (`main`):** `09f28d1cb541d602c537098c2312db552d9d2ce8`
- **Target Staging Project:** `tqphoygneegkuvrruxxf` (all 11 migrations applied)
- **Already Deployed & Live-Verified (2):** `getAttendanceSummary`, `listLeaveTypes`
- **Remaining Undeployed (41):** Listed below. All 41 have `verify_jwt = true` in `supabase/config.toml` (zero exceptions), `handleCorsAndMethod(req)` first (`405` on non-POST), and `verifyCaller(req)` (except `completeEmployeeActivation`, which verifies confirmed Auth JWT via `auth.getUser()` and calls `rpc_complete_employee_activation_atomic`).
- **Off-Limits Production Project:** `umbvibudlumrbhpewgcd` (untouched)

---

## 1. Classification Legend
- **Read-only:** Queries tenant-scoped data with role/scope filtering; no state mutation.
- **Data mutation:** Standard employee/HR/attendance/leave state write with audit logging.
- **Sensitive operation:** Modifies access control, audit visibility, invitations, or manager-approved state.
- **High-risk financial or employee operation:** Account provisioning/activation, bulk import, or payroll calculation/approval/locking/export/compensation.

---

## 2. Complete 41-Function Readiness Matrix

| # | Function | Classification | Allowed Roles (`SUPER_ADMIN` excluded) | `_shared` Deps | Tables / RPCs | Audit | `verify_jwt` | Staging Seed Needed? | Readiness / Notes |
| :-: | :--- | :--- | :--- | :--- | :--- | :---: | :---: | :---: | :--- |
| 1 | `listEmployees` | Read-only | All tenant roles (`org`/`team`/`self`) | `auth.ts` | `employees` | N/A | `true` | Empty-safe (seeded `employees` tests `team`/`org`) | Ready |
| 2 | `listAttendanceRecords` | Read-only | All tenant roles (`org`/`team`/`self`) | `auth.ts`, `ist.ts` | `employees`, `attendance_records` | N/A | `true` | Empty-safe | Ready |
| 3 | `listAttendanceCorrections` | Read-only | All tenant roles (`org`/`team`/`self`) | `auth.ts`, `ist.ts` | `employees`, `attendance_corrections` | N/A | `true` | Empty-safe | Ready |
| 4 | `getLeaveDashboard` | Read-only | All tenant roles (`org`/`team`/`self`) | `auth.ts`, `ist.ts`, `leaveMappers.ts` | `employees`, `leave_balances`, `tenant_holidays`, `leave_requests` | N/A | `true` | Empty-safe (`balanceConfigured=false`) | Ready |
| 5 | `listLeaveRequests` | Read-only | All tenant roles (`org`/`team`/`self`) | `auth.ts`, `ist.ts`, `leaveMappers.ts` | `employees`, `leave_requests` | N/A | `true` | Empty-safe | Ready |
| 6 | `listEmployeeInvitations` | Read-only | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts` | `invitations` | N/A | `true` | Empty-safe | Ready |
| 7 | `listAuditLogs` | Read-only | `TENANT_OWNER`, `TENANT_ADMIN` | `auth.ts`, `auditCursor.ts` | `audit_logs` | N/A | `true` | Empty-safe | Ready |
| 8 | `getAuditLogDetails` | Sensitive operation | `TENANT_OWNER`, `TENANT_ADMIN` | `auth.ts` | `audit_logs` | N/A | `true` | Needs seeded `audit_logs` row | Ready |
| 9 | `listSalaryStructures` | Sensitive operation | `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `TENANT_OWNER`, `EMPLOYEE` (`self`) | `auth.ts`, `payrollMappers.ts` | `salary_structures` | N/A | `true` | Empty-safe | Ready |
| 10 | `getPayrollDashboard` | Sensitive operation | `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `TENANT_OWNER` | `auth.ts`, `payrollMappers.ts` | `employees`, `salary_structures`, `payroll_runs`, `payroll_approval_history` | N/A | `true` | Empty-safe | Ready |
| 11 | `listPayrollRuns` | Sensitive operation | `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `TENANT_OWNER` | `auth.ts`, `payrollMappers.ts` | `payroll_runs` | N/A | `true` | Empty-safe | Ready |
| 12 | `listPayslips` | Sensitive operation | `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `TENANT_OWNER`, others (`self` `LOCKED/EXPORTED` only) | `auth.ts`, `payrollMappers.ts` | `payslips` | N/A | `true` | Empty-safe | Ready |
| 13 | `createEmployee` | High-risk employee op | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts` | `employees` | `writeAuditLog` + `auditFailureResponse` | `true` | Synthetic test payload (clean up after) | Ready |
| 14 | `updateEmployee` | Data mutation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts` | `employees` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs target `employees` row | Ready |
| 15 | `updateOwnPersonalProfile` | Data mutation | Any active authenticated employee (`self`) | `auth.ts` | `employees` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs caller `employees` row | Ready (path traversal hardened) |
| 16 | `bulkImportEmployees` | High-risk employee op | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts`, `ist.ts` | `employee_import_batches`, `employees`, `rpc_commit_employee_bulk_import` | `writeAuditLog` + `auditFailureResponse` | `true` | Synthetic import batch (clean up after) | Ready |
| 17 | `inviteEmployee` | Sensitive operation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` (role-hierarchy gated) | `auth.ts` | `employees`, `invitations` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs unlinked `employees` row | Ready |
| 18 | `resendEmployeeInvitation` | Sensitive operation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts` | `invitations` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `INVITED` row | Ready |
| 19 | `revokeEmployeeInvitation` | Sensitive operation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts` | `invitations` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `INVITED` row | Ready |
| 20 | `completeEmployeeActivation` | High-risk employee op | Confirmed Auth user matching `INVITED` email (no `public.users` row yet) | `auth.ts` | `rpc_complete_employee_activation_atomic` | Transactional inside RPC | `true` | Needs synthetic Auth user + `INVITED` row | Ready (atomic RPC) |
| 21 | `provisionEmployeeAccount` | High-risk employee op | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` (role-hierarchy gated) | `auth.ts` | `users`, Auth Admin API | `writeAuditLog` + `auditFailureResponse` | `true` | Synthetic test user (clean up Auth + `users`) | Ready |
| 22 | `updateEmployeeAccountStatus` | High-risk employee op | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` (role-hierarchy gated, no self-edit) | `auth.ts` | `users`, Auth Admin API | `writeAuditLog` + `auditFailureResponse` | `true` | Needs target `users` row | Ready |
| 23 | `attendanceCheckIn` | Data mutation | Any active authenticated employee (`self`) | `auth.ts`, `ist.ts` | `attendance_records`, `shifts` | `writeAuditLog` + `auditFailureResponse` | `true` | Empty-safe (creates today's IST row) | Ready |
| 24 | `attendanceCheckOut` | Data mutation | Any active authenticated employee (`self`) | `auth.ts`, `ist.ts` | `attendance_records` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs open `CHECKED_IN` row | Ready |
| 25 | `requestAttendanceCorrection` | Data mutation | Any active authenticated employee (`self`) | `auth.ts`, `ist.ts` | `attendance_records`, `attendance_corrections`, `attendance_approval_history` | `writeAuditLog` + `auditFailureResponse` | `true` | Empty-safe (creates `PENDING` correction) | Ready |
| 26 | `reviewAttendanceCorrection` | Sensitive operation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER` (direct reports only, no self-review) | `auth.ts`, `ist.ts` | `rpc_review_attendance_correction_atomic` | Transactional inside RPC | `true` | Needs `PENDING` correction | Ready (atomic RPC) |
| 27 | `upsertTenantHoliday` | Data mutation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts`, `ist.ts`, `leaveMappers.ts` | `tenant_holidays` | `writeAuditLog` + `auditFailureResponse` | `true` | Empty-safe (synthetic date, clean up via #28) | Ready |
| 28 | `deleteTenantHoliday` | Data mutation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts`, `ist.ts` | `tenant_holidays` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs holiday date from #27 | Ready |
| 29 | `upsertLeaveEntitlement` | Sensitive operation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN` | `auth.ts`, `leaveMappers.ts` | `leave_balances`, `leave_balance_ledger` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `employees` row | Ready |
| 30 | `applyLeave` | Data mutation | Any active authenticated employee (`self`) | `auth.ts`, `ist.ts`, `leaveMappers.ts` | `leave_types`, `tenant_holidays`, `rpc_apply_leave_atomic` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `leave_balances` row | Ready |
| 31 | `reviewLeaveRequest` | Sensitive operation | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER` (direct reports only, no self-review) | `auth.ts`, `leaveMappers.ts` | `leave_requests`, `employees`, `rpc_review_leave_atomic` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `PENDING` leave request | Ready |
| 32 | `cancelLeave` | Data mutation | Request owner (`self`) or `TENANT_OWNER`/`TENANT_ADMIN`/`HR_ADMIN` | `auth.ts`, `leaveMappers.ts` | `leave_requests`, `rpc_cancel_leave_atomic` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `PENDING`/`APPROVED` request | Ready |
| 33 | `manageSalaryComponents` | High-risk financial op | View: Payroll Maker/Reviewer/Owner; Modify: `PAYROLL_ADMIN`, `TENANT_OWNER` | `auth.ts`, `ist.ts`, `payrollMappers.ts` | `salary_components` | `writeAuditLog` + `auditFailureResponse` | `true` | `LIST` is empty-safe; `UPSERT` needs cleanup | Ready (no statutory fabrication) |
| 34 | `manageSalaryTemplates` | High-risk financial op | View: Payroll Maker/Reviewer/Owner; Modify: `PAYROLL_ADMIN`, `TENANT_OWNER` | `auth.ts`, `ist.ts`, `payrollMappers.ts` | `salary_structure_templates` | `writeAuditLog` + `auditFailureResponse` | `true` | `LIST` is empty-safe; `UPSERT` needs cleanup | Ready (no statutory fabrication) |
| 35 | `upsertSalaryStructure` | High-risk financial op | `PAYROLL_ADMIN`, `TENANT_OWNER` | `auth.ts`, `ist.ts`, `payrollMappers.ts` | `employees`, `salary_structures` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `employees` row | Ready |
| 36 | `preparePayrollRun` | High-risk financial op | `PAYROLL_ADMIN`, `TENANT_OWNER` | `auth.ts`, `ist.ts`, `payrollMappers.ts` | `payroll_runs`, `payroll_approval_history` | `writeAuditLog` + `auditFailureResponse` | `true` | Empty-safe (creates `DRAFT` run) | Ready |
| 37 | `calculatePayrollRun` | High-risk financial op | `PAYROLL_ADMIN`, `TENANT_OWNER` | `auth.ts`, `payrollMappers.ts` | `payroll_runs`, `employees`, `salary_structures`, `rpc_calculate_payroll_run` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `DRAFT` run + `salary_structures` | Ready (no statutory fabrication) |
| 38 | `submitPayrollForReview` | High-risk financial op | `PAYROLL_ADMIN`, `TENANT_OWNER` | `auth.ts`, `payrollMappers.ts` | `rpc_submit_payroll_for_review` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `CALCULATED` run | Ready |
| 39 | `reviewPayrollRun` | High-risk financial op | `PAYROLL_REVIEWER`, `TENANT_OWNER` (Maker-Checker enforced) | `auth.ts`, `payrollMappers.ts` | `rpc_review_payroll_run` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `PENDING_REVIEW` run (different reviewer UID) | Ready |
| 40 | `lockPayrollRun` | High-risk financial op | `PAYROLL_REVIEWER`, `TENANT_OWNER` | `auth.ts`, `payrollMappers.ts` | `rpc_lock_payroll_run` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `REVIEWED` run | Ready |
| 41 | `exportPayrollRun` | High-risk financial op | `PAYROLL_ADMIN`, `TENANT_OWNER` | `auth.ts`, `payrollMappers.ts` | `rpc_export_payroll_run` | `writeAuditLog` + `auditFailureResponse` | `true` | Needs `LOCKED` run | Ready |

---

## 3. Summary of Findings & Blockers
- **Schema / Migration Blockers:** **None.** All 11 migrations are applied on staging `tqphoygneegkuvrruxxf`.
- **JWT / Auth Blockers:** **None.** All 41 functions enforce `verify_jwt = true` and `handleCorsAndMethod(req)`.
- **Data Fixture Blockers for Full Write Smoke Testing:** Empty-safe read functions (`10` of `12` read functions) can be smoke-tested immediately after deployment with zero new staging records. Write, invitation/activation, and payroll-lifecycle functions require synthetic test fixtures (or cleanup after test execution) and separate reviewer/preparer UIDs for Maker-Checker verification (`PAYROLL_ADMIN` vs `PAYROLL_REVIEWER`, `EMPLOYEE` vs `MANAGER`).


---

## 4. Phase 2F.6.1 Validation & Data-Sensitivity Reassessment

### 4.1 Inventory Verification
- Total Edge Functions in `supabase/functions/`: **43** (`2` deployed & live-verified: `getAttendanceSummary`, `listLeaveTypes`; **41** undeployed).
- All **41** undeployed functions have `verify_jwt = true` in `supabase/config.toml`, `handleCorsAndMethod(req)` first (`405` on non-POST), and server-side caller verification (`verifyCaller(req)` on 40; `auth.getUser()` + `email_confirmed_at` + `rpc_complete_employee_activation_atomic` on `completeEmployeeActivation`).

### 4.2 Per-Function Role Matrix (Explicit Allow / Deny)

| Function Group | `TENANT_OWNER` | `TENANT_ADMIN` | `HR_ADMIN` | `PAYROLL_ADMIN` | `PAYROLL_REVIEWER` | `MANAGER` | `EMPLOYEE` | `SUPER_ADMIN` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `listEmployees`, `listAttendanceRecords`, `listAttendanceCorrections` | `org` | `org` | `org` | `org` (emp/att) / `self` (corr) | `org` (emp/att) / `self` (corr) | `team` | `self` | `self` (no tenant org) |
| `getLeaveDashboard`, `listLeaveRequests` | `org` | `org` | `org` | `self` | `self` | `team` | `self` | `self` |
| `listEmployeeInvitations` | `200` | `200` | `200` | `403` | `403` | `403` | `403` | `403` |
| `listAuditLogs`, `getAuditLogDetails` | `200` | `200` | `403` | `403` | `403` | `403` | `403` | `403` |
| `listSalaryStructures` | `org` | `403` | `403` | `org` | `org` | `403` | `self` | `403` |
| `getPayrollDashboard`, `listPayrollRuns` | `200` | `403` | `403` | `200` | `200` | `403` | `403` | `403` |
| `listPayslips` | `tenant` | `self` | `self` | `tenant` | `tenant` | `self` | `self` | `self` |
| Employee Master (`createEmployee`, `updateEmployee`, `bulkImportEmployees`) | `200` | `200` | `200` | `403` | `403` | `403` | `403` | `403` |
| Invitations & Provisioning (`invite*`, `resend*`, `revoke*`, `provision*`, `updateEmployeeAccountStatus`) | `200` | `200` | `200` (role-capped) | `403` | `403` | `403` | `403` | `403` |
| Attendance/Leave Review (`reviewAttendanceCorrection`, `reviewLeaveRequest`) | `200` | `200` | `200` | `403` | `403` | `team` (direct reports) | `403` | `403` |
| Payroll Maker (`manageSalary*`, `upsertSalaryStructure`, `prepare*`, `calculate*`, `submit*`, `export*`) | `200` | `403` | `403` | `200` | `403` | `403` | `403` | `403` |
| Payroll Checker (`reviewPayrollRun`, `lockPayrollRun`) | `200` (if not maker) | `403` | `403` | `403` | `200` (if not maker) | `403` | `403` | `403` |

### 4.3 Unverified Cross-Tenant & Negative Fixtures (Outstanding Blockers)
1. **Second-Tenant Isolation (`STAGING_CROSS_TENANT_*`):** Unverified in live staging because a second active synthetic tenant, user, and marker fixtures are not configured in `.env.staging.test`.
2. **Inactive User / Inactive Tenant (`STAGING_INACTIVE_USER_*`, `STAGING_INACTIVE_TENANT_*`):** Unverified in live staging.
3. **Expired JWT (`STAGING_EXPIRED_JWT`):** Skipped in live staging until an expired token fixture is provided.
4. **Separate `PAYROLL_REVIEWER` Account:** Required before Batch 5 Maker-Checker live verification (`PAYROLL_ADMIN` prepares/submits; `PAYROLL_REVIEWER` approves/locks).


---

## 5. Phase 2F.6.2 — Batch 1A Data-Minimization & Field-Level Audit

### 5.1 Reclassification by Actual Payload Sensitivity
| Function | Previous Label | Reclassified Sensitivity (Current Code) | Confirmed Source Findings |
| :--- | :--- | :--- | :--- |
| `listEmployees` | Read-only | **Sensitive (Employee PII)** | `toDto` returns `personalEmail`, `phone`, `address`, `emergencyContact`, `photoPath`, `userUid` to `MANAGER` (`team`), `PAYROLL_ADMIN`, and `PAYROLL_REVIEWER` (`organization`). Hardcodes `nextCursor: null` despite `.limit(pageSize + 1)`. |
| `listAttendanceRecords` | Read-only | **Sensitive (Internal IDs / Idempotency Keys)** | `mapAttendanceRow` exposes `userUid`, `createdByUid`, `updatedByUid`, `checkInIdempotencyKey`, `checkOutIdempotencyKey`. Hardcodes `nextCursor: null` and omits `hasMore`. |
| `listAttendanceCorrections` | Read-only | **Sensitive (Reasons & Snapshots)** | `mapCorrectionRow` exposes `originalSnapshot`, `appliedSnapshot`, `reason`, `reviewReason`, `requesterUid`, `reviewedByUid`. Hardcodes `nextCursor: null` and omits `hasMore`. |
| `listLeaveRequests` | Read-only | **Sensitive (Leave Reasons & Comments)** | `mapLeaveRequestRow` exposes `reason`, `reviewComment`, `cancellationReason`, `requesterUid`, `reviewedByUid`, `cancelledByUid`, `idempotencyKey`. Hardcodes `nextCursor: null` and omits `hasMore`. |
| `getLeaveDashboard` | Read-only | **Sensitive (`onLeaveToday` Reasons)** | `onLeaveToday` uses `mapLeaveRequestRow`, exposing `reason`, `reviewComment`, `cancellationReason`, `idempotencyKey` in `organization` (HR) and `team` (Manager) scopes. |
| `listEmployeeInvitations` | Read-only | **Sensitive (HR/Admin Invite PII)** | Correctly gated to `isHrOrAdmin` (`403` for `HR_EXECUTIVE`, `MANAGER`, `EMPLOYEE`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `SUPER_ADMIN`). Hardcodes `nextCursor: null` despite `.limit(pageSize + 1)`. |

### 5.2 Field-Level Allow / Deny Matrix (Recommended Target Contract)

| Field Group | `TENANT_ADMIN` / `HR_ADMIN` | `HR_EXECUTIVE` | `MANAGER` | `EMPLOYEE` (`self`) | `PAYROLL_ADMIN` / `PAYROLL_REVIEWER` |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Work identity (`employeeId`, `displayName`, `department`, `designation`, `workLocation`, `employmentStatus`) | Allow (`org`) | Allow (`org`) | Allow (`team`) | Allow (`self`) | Allow (`org` — minimum needed for payroll) |
| Personal PII (`personalEmail`, `phone`, `address`, `emergencyContact`, `photoPath`) | Allow (`org`) | Allow (`org`) | **Deny** (`self` only) | Allow (`self`) | **Deny** |
| Internal Auth UUIDs (`userUid`, `requesterUid`, `createdByUid`, `updatedByUid`, `reviewedByUid`, `cancelledByUid`) | **Deny** (or admin-audit only) | **Deny** | **Deny** | **Deny** | **Deny** |
| Idempotency keys (`checkInIdempotencyKey`, `checkOutIdempotencyKey`, `idempotencyKey`) | **Deny** (server-internal) | **Deny** | **Deny** | **Deny** | **Deny** |
| Leave `reason` & `reviewComment` (`listLeaveRequests`) | Allow (`org`) | Allow (`org`) | Allow (`team` direct reports) | Allow (`self`) | **Deny** (`self` only) |
| Leave `onLeaveToday` (`getLeaveDashboard`) | Summary only (omit `reason`/`comments`) | Summary only | Summary only | `self` only | `self` only |
| Attendance correction `reason`, `originalSnapshot`, `appliedSnapshot` | Allow (`org`) | Allow (`org`) | Allow (`team` direct reports) | Allow (`self`) | **Deny** (`self` only) |
| Invitations (`listEmployeeInvitations`) | Allow (`org`) | **403** | **403** | **403** | **403** |


---

## 6. Phase 2F.6.3 Remediation Complete (`fix/phase-2f63-batch1a-minimization-pagination`)
- **DTO Minimization Implemented:**
  - `listEmployees`: Removed `userUid` and `photoPath` from all DTOs; gated `preferredName`, `personalEmail`, `phone`, `address`, `emergencyContact` strictly to `HR` (`TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN`, `HR_EXECUTIVE`) or `self`; stripped `managerId` for non-self `PAYROLL_ADMIN`/`PAYROLL_REVIEWER`.
  - `listAttendanceRecords`: Removed `userUid`, `createdByUid`, `updatedByUid`, `checkInIdempotencyKey`, `checkOutIdempotencyKey`; `PAYROLL_ADMIN`/`PAYROLL_REVIEWER` receive minimal `workedMinutes`/`attendanceStatus`/`checkInState`/`isLate`/`isEarlyDeparture` summary for non-self rows.
  - `listAttendanceCorrections`: Removed `requesterUid`, `reviewedByUid`.
  - `listLeaveRequests` & `getLeaveDashboard`: Removed `requesterUid`, `reviewedByUid`, `cancelledByUid`, `idempotencyKey`; restricted `cancellationReason` to HR/self; `getLeaveDashboard.onLeaveToday` returns minimal `mapOnLeaveTodaySummary` (no `reason`, `reviewComment`, `cancellationReason`).
  - `listEmployeeInvitations`: Preserved `isHrOrAdmin`-only gate (`SUPER_ADMIN` excluded).
- **Keyset Cursor Contract (`_shared/keysetCursor.ts`):**
  - Base64url JSON `{ v: 1, s: sortValue, i: uuid }`, validated strictly (`400` on malformed/invalid cursors), generated from `items[items.length - 1]`, returning `{ ..., nextCursor, hasMore }`.
  - Unique `id` tie-breakers added: `(display_name ASC, id ASC)` for `listEmployees`, `(work_date DESC, id DESC)` for `listAttendanceRecords`, `(created_at DESC, id DESC)` for `listAttendanceCorrections`, `listLeaveRequests`, `listEmployeeInvitations`.


---

## 7. Phase 2F.6.4 Final DTO Security Hardening (`fix/phase-2f64-final-batch1a-dto`)
- **`mapLeaveRequestRow` & `listLeaveRequests`:** Gated `reviewComment` alongside `cancellationReason` so `MANAGER` cannot read internal review comments or cancellation reasons on other employees' requests (preserved for HR and `self`).
- **`mapCorrectionRow` & `listAttendanceCorrections`:** Implemented role- and status-aware projections: HR and `self` receive `reviewReason`, `originalSnapshot`, and `appliedSnapshot`; `MANAGER` on non-self rows receives `originalSnapshot` only while `status === 'PENDING'` (for review) and never sees `reviewReason` or `appliedSnapshot`.
- **`mapLeaveBalanceRow` & `mapHolidayRow`:** Removed `updatedByUid` and `createdByUid` internal Auth UIDs from client-facing DTOs.
- **`EmployeeDirectoryDto` (`src/services/employeeMasterService.ts`):** Removed obsolete `userUid` and `photoPath` fields and made `managerId?: string | null` optional.


---

## 8. Phase 2F.6.5 UI/Pagination Integration & Staging Preflight (`fix/phase-2f65-batch1a-ui-preflight`)
- **Account Link UI Semantics (`src/components/live/LiveEmployeeDirectoryPanel.tsx`):**
  - Added `getAccountLinkDisplay(accountLinked, uninvitedLabel)` so `accountLinked === true` renders `LINKED`, `accountLinked === false` renders `UNINVITED` / `NOT INVITED`, and `accountLinked === undefined` (omitted for `MANAGER` and payroll roles) renders a neutral `RESTRICTED` badge instead of `UNINVITED`.
  - Gated the invitation CTA strictly on `selected.accountLinked === false && canInvite && onNavigateToInvitations`.
- **Server-Side Search, Filtering & Multi-Sort Keyset Pagination (`listEmployees/index.ts`, `_shared/keysetCursor.ts`, `employeeMasterService.ts`, `LiveEmployeeDirectoryPanel.tsx`):**
  - `listEmployees` now accepts `search`, `department`, `employmentStatus`, and `sort` (`name_asc`, `name_desc`, `id_asc`, `joining_desc`), returning HTTP `400` on invalid `sort`, invalid/oversized `search` (`> 120` chars), or mismatched/malformed cursors.
  - Added `escapePostgrestIlikePattern` + `quotePostgrestValue` to neutralize `%`, `_`, `\`, `"`, `,`, and `()` in PostgREST `ilike` search filters.
  - Keyset cursors encode `{ v: 1, s, i, m: sort }` and enforce `(sortColumn, id)` tie-breaking in matching `ASC`/`DESC` direction so pagination cannot duplicate or skip rows.
  - `LiveEmployeeDirectoryPanel.tsx` resets `nextCursor`/`hasMore` and reloads page 1 from the server whenever `debouncedQuery`, `deptFilter`, `statusFilter`, or `sortBy` changes.
- **Read-Only Staging Preflight (`tqphoygneegkuvrruxxf` — `VetanOS HRMS Staging`, `ap-south-1`):**
  - Project status: `ACTIVE_HEALTHY` (PostgreSQL `17.12.0.009`); 11 migrations applied; all 24 `public` tables have `rls_enabled = true`.
  - `public.users` in `vetanos-staging-test`: 5 `ACTIVE` synthetic accounts (`EMPLOYEE`, `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `TENANT_ADMIN`).
  - Local `.env.staging.test`: present, gitignored, URL and tenant ID valid, all 6 required secrets `SET`, **but authenticated preflight is `BLOCKED`** because the 5 synthetic account passwords are not distinct (`distinctPasswords: false`) and do not meet minimum strength (`allStrongMin12: false`); no live sign-in was attempted.
  - Optional fixtures (`STAGING_CROSS_TENANT_*`, `STAGING_INACTIVE_EMAIL`, `STAGING_EXPIRED_JWT`, `STAGING_PAYROLL_REVIEWER_EMAIL`): not configured.

---

## 9. Phase 2F.6.5.1 — Complete Department Filter Options (`fix/phase-2f651-complete-department-options`)
- **Narrow Scope-Filtered Metadata Query (`listEmployees/index.ts`, `_shared/keysetCursor.ts`):**
  - `listEmployees` now executes a parallel `.select('department')` query scoped solely by `caller.tenantId` and `scope` (`organization` / `team` / `self`), independent of `search`, `department`, `employmentStatus`, `sort`, and `pageSize`.
  - `extractSortedDepartments` returns unique, trimmed, alphabetically sorted department names in `ListEmployeesResponse.departments` without exposing any employee PII or broadening role visibility.
- **UI Integration (`LiveEmployeeDirectoryPanel.tsx`, `employeeMasterService.ts`):**
  - Replaced page-derived `knownDepartments` with server-returned `res.departments` so departments beyond page 1 and outside active search/status filters remain available in the dropdown.
