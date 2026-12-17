# Phase 2F.6.1 — Revised Staging Deployment Batch Plan (`tqphoygneegkuvrruxxf`)

- **Baseline:** `main` @ `09f28d1cb541d602c537098c2312db552d9d2ce8` (11/11 migrations applied on `tqphoygneegkuvrruxxf`; `getAttendanceSummary` and `listLeaveTypes` live-verified)
- **Off-Limits:** `umbvibudlumrbhpewgcd` (Production)
- **JWT Policy:** Every function deploys with `verify_jwt = true` per `supabase/config.toml` (zero exceptions).

---

## Recommendation: Split Original Batch 1 by Data Sensitivity
Original Batch 1 mixed low-sensitivity directory/attendance/leave reads with compliance audit logs (`listAuditLogs`, `getAuditLogDetails`) and compensation/payroll reads (`listSalaryStructures`, `listPayrollRuns`). Splitting into **1A / 1B / 1C** isolates sensitive compliance and compensation endpoints into dedicated verification gates.

---

## Batch 1A — Recommended First Deployment: Low-Sensitivity Operational Reads (6 Functions)
- **Functions:** `listEmployees`, `listAttendanceRecords`, `listAttendanceCorrections`, `getLeaveDashboard`, `listLeaveRequests`, `listEmployeeInvitations`
- **Why First:** Zero compensation, payslip, or audit-log exposure; all 6 are empty-state safe and read-only.
- **Pass/Fail Gate:**
  - Missing/malformed JWT -> `401`; `GET` -> `405` on all 6.
  - `TENANT_ADMIN` & `HR_ADMIN`: `200` (`scope=organization` on first 5, `200` on `listEmployeeInvitations`).
  - `MANAGER`: `200` (`scope=team`) on first 5; `403` on `listEmployeeInvitations`.
  - `EMPLOYEE`: `200` (`scope=self`) on first 5; `403` on `listEmployeeInvitations`.
  - `PAYROLL_ADMIN`: `200` (`scope=organization`) on `listEmployees` & `listAttendanceRecords`; `200` (`scope=self`) on `listAttendanceCorrections`, `getLeaveDashboard`, `listLeaveRequests`; `403` on `listEmployeeInvitations`.
  - **0** HTTP 5xx or raw DB error strings.

## Batch 1B — Compliance & Audit Trail Reads (2 Functions)
- **Functions:** `listAuditLogs`, `getAuditLogDetails`
- **Pass/Fail Gate:**
  - `TENANT_ADMIN`: `200` on `listAuditLogs` (paginated, redacted metadata); `getAuditLogDetails` `200` for tenant event or `404` for unknown event ID.
  - `HR_ADMIN`, `MANAGER`, `EMPLOYEE`, `PAYROLL_ADMIN`, `SUPER_ADMIN`: strictly `403`.
  - Invalid cursor on `listAuditLogs`: `400`.

## Batch 1C — Compensation & Payroll Reads (4 Functions)
- **Functions:** `listSalaryStructures`, `getPayrollDashboard`, `listPayrollRuns`, `listPayslips`
- **Pass/Fail Gate:**
  - `PAYROLL_ADMIN`: `200` (`scope=organization`/`tenant`) on all 4.
  - `TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`: strictly `403` on `listSalaryStructures`, `getPayrollDashboard`, `listPayrollRuns`; `200` (`scope=self`, `LOCKED/EXPORTED` only) on `listPayslips`.
  - `EMPLOYEE`: `200` (`scope=self`) on `listSalaryStructures` & `listPayslips`; `403` on `getPayrollDashboard` & `listPayrollRuns`.

## Batch 2 — Employee Master & Self-Service Writes (3 Functions)
- **Functions:** `createEmployee`, `updateEmployee`, `updateOwnPersonalProfile`
- **Fixtures Needed:** Synthetic test employee payload (cleaned up after); caller `employees` row for `updateOwnPersonalProfile`.
- **Pass/Fail Gate:**
  - Negative authz: `EMPLOYEE`, `MANAGER`, `PAYROLL_ADMIN` get `403` on `createEmployee` / `updateEmployee`.
  - Path traversal (`..`, `\`, `%`, cross-employee `photoPath`) and empty patch on `updateOwnPersonalProfile` rejected (`403`/`400`).
  - Audit log rows created for all mutations.

## Batch 3 — Attendance & Leave Workflows + Atomic RPCs (10 Functions)
- **Functions:** `attendanceCheckIn`, `attendanceCheckOut`, `requestAttendanceCorrection`, `reviewAttendanceCorrection`, `upsertTenantHoliday`, `deleteTenantHoliday`, `upsertLeaveEntitlement`, `applyLeave`, `reviewLeaveRequest`, `cancelLeave`
- **Fixtures Needed:** Shift/employee rows; synthetic holiday/entitlement/request/correction fixtures with cleanup.
- **Pass/Fail Gate:**
  - Self-approval on `reviewAttendanceCorrection` & `reviewLeaveRequest` -> `403`.
  - Out-of-scope manager review -> `403`.
  - Duplicate check-in without idempotency key -> `409`; concurrent/duplicate correction review -> `409`.
  - Cancelled approved leave restores `leave_balances`.

## Batch 4 — Invitations, Provisioning & Bulk Import (7 Functions)
- **Functions:** `inviteEmployee`, `resendEmployeeInvitation`, `revokeEmployeeInvitation`, `completeEmployeeActivation`, `provisionEmployeeAccount`, `updateEmployeeAccountStatus`, `bulkImportEmployees`
- **Fixtures Needed:** Dedicated synthetic unlinked `employees` row + synthetic Auth user for activation; clean up test rows/Auth users afterward.
- **Pass/Fail Gate:**
  - `HR_ADMIN` cannot invite/provision `TENANT_ADMIN` or `SUPER_ADMIN` (`403`).
  - `completeEmployeeActivation` succeeds once (`200`) and rejects reuse (`409`/`404`).
  - `bulkImportEmployees` rejects `EMPLOYEE`/`MANAGER`/`PAYROLL_ADMIN` (`403`) and prevents duplicate batch commit via checksum idempotency.

## Batch 5 — Payroll Configuration, Processing & Maker-Checker (9 Functions)
- **Functions:** `manageSalaryComponents`, `manageSalaryTemplates`, `upsertSalaryStructure`, `preparePayrollRun`, `calculatePayrollRun`, `submitPayrollForReview`, `reviewPayrollRun`, `lockPayrollRun`, `exportPayrollRun`
- **Fixtures Needed:** Separate `PAYROLL_REVIEWER` synthetic staging account (distinct UID from `PAYROLL_ADMIN`), synthetic salary structure, and synthetic payroll run period.
- **Pass/Fail Gate:**
  - `PAYROLL_ADMIN` self-review on `reviewPayrollRun` -> `403` (`MAKER_CHECKER_VIOLATION`).
  - `PAYROLL_REVIEWER` approves (`200`) and locks (`200`); `HR_ADMIN`, `TENANT_ADMIN`, `MANAGER`, `EMPLOYEE`, `SUPER_ADMIN` -> `403`.

---

## Synthetic Fixture & Cross-Tenant Requirements
1. **Separate `PAYROLL_REVIEWER` Account:** Required for Batch 5 Maker-Checker testing.
2. **Cross-Tenant Fixtures (`STAGING_CROSS_TENANT_*` + markers):** Required to move cross-tenant live smoke checks from `SKIPPED` to `PASS`.
3. **Inactive User & Inactive Tenant Fixtures:** Required to move negative `403` lifecycle checks from `SKIPPED` to `PASS`.

## Deployment & Rollback Checklist (Per Approved Batch)
1. Confirm `supabase link --project-ref tqphoygneegkuvrruxxf` (never `umbvibudlumrbhpewgcd`).
2. Deploy only the approved batch functions (`supabase functions deploy <fn> --project-ref tqphoygneegkuvrruxxf`); verify `verify_jwt = true` in `supabase/config.toml` and dashboard.
3. Run the batch smoke suite immediately; verify `0` 5xx errors and expected `200`/`401`/`403`/`405` codes.
4. **Rollback:** If any function fails smoke checks, immediately halt subsequent batches, inspect Edge Function logs, and either redeploy the prior known-good commit or disable/delete the newly deployed staging function (`supabase functions delete <fn> --project-ref tqphoygneegkuvrruxxf`) before retrying.


---

## Phase 2F.6.2 Addendum — Batch 1A Hold & Remediation Backlog

### Revised Batch 1A Recommendation
**Hold Batch 1A staging deployment** until the data-minimization and keyset-pagination defects below are resolved. Do not mark Batch 1A production-ready based solely on HTTP `200` empty-state responses.

### 1. Security & Data-Minimization Backlog (Before Batch 1A Deploy)
- **`listEmployees`:** Strip `personalEmail`, `phone`, `address`, `emergencyContact`, `photoPath` for `MANAGER` (`team`), `PAYROLL_ADMIN`, and `PAYROLL_REVIEWER` (`organization`); restrict `userUid` to `TENANT_OWNER`/`TENANT_ADMIN`/`HR_ADMIN` (or omit from directory DTOs).
- **`listAttendanceRecords` (`_shared/ist.ts` `mapAttendanceRow`):** Remove `userUid`, `createdByUid`, `updatedByUid`, `checkInIdempotencyKey`, and `checkOutIdempotencyKey` from client-facing responses (and restrict `PAYROLL_ADMIN`/`PAYROLL_REVIEWER` to attendance summary/worked-minutes fields).
- **`listAttendanceCorrections` (`_shared/ist.ts` `mapCorrectionRow`):** Remove internal `requesterUid` and `reviewedByUid` UUIDs from non-admin responses.
- **`listLeaveRequests` & `getLeaveDashboard` (`_shared/leaveMappers.ts`):** Strip `idempotencyKey` and internal UIDs (`requesterUid`, `reviewedByUid`, `cancelledByUid`); in `getLeaveDashboard.onLeaveToday`, return calendar summary fields only (omit `reason`, `reviewComment`, `cancellationReason`).

### 2. API Correctness Backlog (Keyset Pagination)
- Replace `nextCursor: null` in `listEmployees`, `listAttendanceRecords`, `listAttendanceCorrections`, `listLeaveRequests`, and `listEmployeeInvitations` with validated base64url keyset cursors (matching `listAuditLogs` / `_shared/auditCursor.ts`) and consistent `{ items, nextCursor, hasMore }` responses.

### 3. Additional Live Staging Fixtures & Negative Tests Required
- Verify `403` on `listEmployeeInvitations` for `MANAGER`, `EMPLOYEE`, and `PAYROLL_ADMIN` (and `HR_EXECUTIVE` when seeded).
- Verify cross-tenant isolation (`STAGING_CROSS_TENANT_*`), cross-employee parameter tampering (`employeeId` of another user -> `403`), and pagination across `> pageSize` synthetic records.


---

## Phase 2F.6.3 Status — Batch 1A Ready for Staging Review
All Batch 1A security/data-minimization and keyset-pagination backlog items are now implemented and verified in `fix/phase-2f63-batch1a-minimization-pagination` (PR pending review; not yet deployed to staging `tqphoygneegkuvrruxxf`). Remaining staging verification blockers after Batch 1A deployment: `STAGING_CROSS_TENANT_*` fixtures, `STAGING_INACTIVE_USER_*` / `STAGING_INACTIVE_TENANT_*`, `STAGING_EXPIRED_JWT`, and a separate `PAYROLL_REVIEWER` account for Batch 5.


---

## Phase 2F.6.4 Status — Final Batch 1A DTO Hardening Complete
All post-merge DTO findings (`reviewComment` gating, role-aware `mapCorrectionRow` snapshots/reviewReason, removal of `updatedByUid`/`createdByUid` from leave balance/holiday DTOs, and `EmployeeDirectoryDto` alignment) are implemented and verified in `fix/phase-2f64-final-batch1a-dto`. Ready for PR review and approved Batch 1A staging deployment (`tqphoygneegkuvrruxxf`).


---

## Phase 2F.6.5 Status — UI/Pagination Integration & Read-Only Staging Preflight (`fix/phase-2f65-batch1a-ui-preflight`)
- **UI & API Integration Complete:** `LiveEmployeeDirectoryPanel.tsx` renders `RESTRICTED` when `accountLinked` is omitted (`undefined`) and delegates `search`, `department`, `employmentStatus`, and `sort` (`name_asc`, `name_desc`, `id_asc`, `joining_desc`) to `listEmployees` with server-side keyset cursor reset on filter/sort changes.
- **Read-Only Staging Infrastructure Preflight (`tqphoygneegkuvrruxxf`):** `ACTIVE_HEALTHY`, 11/11 migrations applied, 24/24 `public` tables with RLS enabled, 5 `ACTIVE` synthetic accounts (`EMPLOYEE`, `HR_ADMIN`, `MANAGER`, `PAYROLL_ADMIN`, `TENANT_ADMIN`).
- **Authenticated Staging Preflight Gate (`BLOCKED`):** `.env.staging.test` has all 6 required keys `SET`, but the 5 synthetic passwords are shared/weak (`distinctPasswords: false`, `allStrongMin12: false`), so authenticated smoke execution is blocked until unique strong passwords are rotated in staging Auth and `.env.staging.test`. Optional fixtures (`STAGING_CROSS_TENANT_*`, `STAGING_INACTIVE_EMAIL`, `STAGING_EXPIRED_JWT`, `STAGING_PAYROLL_REVIEWER_EMAIL`) remain unconfigured.

---

## Phase 2F.6.5.1 Status — Complete Department Filter Options (`fix/phase-2f651-complete-department-options`)
- `listEmployees` now returns `departments: string[]` from a narrow `.select('department')` query scoped by `caller.tenantId` and caller `scope` (`organization`/`team`/`self`), independent of `search`, `department`, `employmentStatus`, `sort`, and `pageSize`.
- `LiveEmployeeDirectoryPanel.tsx` consumes `res.departments` directly so department filter options remain complete across all pages and active filters without exposing PII or broadening access.
