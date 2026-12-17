# VetanOS — Phase 2A: Supabase Database Foundation Recovery Report

**Audit Date:** 2026-12-17  
**Repository Baseline:** `main` @ `b2c0a0e` (`Merge pull request #2 from designerui987-hue/fix/remediation-phase-1`)  
**Mode:** Read-only source & metadata investigation (no migrations created or applied, no DB/Auth/Storage/Edge Function mutations, no production data accessed)

---

## 1. Executive Summary & Live Inspection Blocker

### Live Supabase Inspection Status: **BLOCKED (Safety Stop Applied)**
- Per Phase 2A rules (*"If the Supabase project cannot be positively identified as non-production and authorized, STOP live inspection and report the blocker"*):
  - `get_project` on `umbvibudlumrbhpewgcd` returned `name: "VetanOS HRMS"`, `region: "ap-south-1"`, `status: "ACTIVE_HEALTHY"`, `postgres_engine: "17"`, with **no** `-staging` / `-dev` / `-nonprod` environment designation and **no** explicit project reference or non-production authorization in the Phase 2A request.
  - Therefore, **live PostgreSQL catalog queries (`information_schema`, `pg_policies`, `pg_proc`), Storage policy queries, and backup/PITR checks were NOT executed** in this Phase 2A pass.
  - Consequently, whether `20261217133000_fix_payroll_rls_policies.sql` is currently applied in the live project is **NOT VERIFIED** (requires authorized live `list_migrations` / `pg_policies` check).

### Critical Source-Level Finding: **Incomplete Tracked Migration History**
- Tracked `supabase/migrations/` contains only **5** payroll/bulk-import/remediation files (`20261215120000` through `20261217133000`).
- **17 foundational tables**, **3 leave RPCs**, **3 `private.*` helper/trigger functions**, and **Storage bucket/policies** referenced by Edge Functions and `src/` are **absent from tracked Git migrations**.
- A clean `supabase db reset` or fresh staging environment bootstrap from Git alone would **FAIL** due to these missing foundational DDL definitions.

---

## 2. Complete Source Inventory (Tables, RPCs, Helpers, Storage)

### 2.1 Tables Referenced in Source (`24` total; `7` tracked in Git, `17` missing from Git)

| Schema / Table | Tracked in `supabase/migrations/`? | Referenced By |
|---|---|---|
| `public.tenants` | **MISSING** | `_shared/auth.ts`, `salary_structures` FK, `payroll_runs` FK, etc. |
| `public.users` | **MISSING** | `userProfileService.ts`, `_shared/auth.ts`, `private.is_payroll_or_owner` |
| `public.employees` | **MISSING** | `createEmployee`, `updateEmployee`, `listEmployees`, `updateOwnPersonalProfile`, `bulkImportEmployees`, `calculatePayrollRun`, `getPayrollDashboard` |
| `public.invitations` | **MISSING** | `inviteEmployee`, `resendEmployeeInvitation`, `revokeEmployeeInvitation`, `listEmployeeInvitations`, `completeEmployeeActivation` |
| `public.audit_logs` | **MISSING** | `_shared/auth.ts` (`writeAuditLog`), `listAuditLogs`, `getAuditLogDetails` |
| `public.shifts` | **MISSING** | `attendanceCheckIn` |
| `public.employee_shift_assignments` | **MISSING** | Foundational attendance/shift model (no direct Edge Function `.from()` call) |
| `public.attendance_records` | **MISSING** | `attendanceCheckIn`, `attendanceCheckOut`, `listAttendanceRecords`, `getAttendanceSummary` |
| `public.attendance_corrections` | **MISSING** | `requestAttendanceCorrection`, `reviewAttendanceCorrection`, `listAttendanceCorrections` |
| `public.attendance_approval_history` | **MISSING** | `reviewAttendanceCorrection` |
| `public.leave_types` | **MISSING** | `listLeaveTypes`, `getLeaveDashboard` |
| `public.leave_policies` | **MISSING** | Foundational leave policy model |
| `public.tenant_holidays` | **MISSING** | `upsertTenantHoliday`, `deleteTenantHoliday`, `getLeaveDashboard` |
| `public.leave_balances` | **MISSING** | `upsertLeaveEntitlement`, `getLeaveDashboard` |
| `public.leave_requests` | **MISSING** | `listLeaveRequests`, `getLeaveDashboard` |
| `public.leave_balance_ledger` | **MISSING** | `getLeaveDashboard` |
| `public.leave_approval_history` | **MISSING** | Leave approval trail |
| `public.salary_structures` | **TRACKED** (`20261215120000`, `20261215150000`, `20261215170000`) | `upsertSalaryStructure`, `listSalaryStructures`, `calculatePayrollRun`, `getPayrollDashboard` |
| `public.payroll_runs` | **TRACKED** (`20261215120000`) | `preparePayrollRun`, `calculatePayrollRun`, `listPayrollRuns`, `getPayrollDashboard`, payroll RPCs |
| `public.payslips` | **TRACKED** (`20261215120000`) | `listPayslips`, `rpc_calculate_payroll_run`, `rpc_review_payroll_run`, `rpc_lock_payroll_run`, `rpc_export_payroll_run` |
| `public.payroll_approval_history` | **TRACKED** (`20261215120000`) | `preparePayrollRun`, `getPayrollDashboard`, payroll RPCs |
| `public.employee_import_batches` | **TRACKED** (`20261215120000`, `20261215180000`) | `bulkImportEmployees`, `rpc_commit_employee_bulk_import` |
| `public.salary_components` | **TRACKED** (`20261215150000`, `20261217133000`) | `manageSalaryComponents` |
| `public.salary_structure_templates` | **TRACKED** (`20261215150000`, `20261217133000`) | `manageSalaryTemplates` |

### 2.2 PostgreSQL Functions, RPCs & Triggers

| Object | Tracked in Git? | Grants / Security |
|---|---|---|
| `private.set_updated_at()` | **MISSING** | Referenced by triggers in `20261215120000` & `20261215150000` |
| `private.owns_employee_record(text, text)` | **MISSING** | Referenced by RLS in `20261215120000` |
| `private.current_user_tenant_admin(text)` | **MISSING** | Referenced by RLS in `20261215120000` |
| `private.is_payroll_or_owner(text)` | **TRACKED** (`20261215120000`, fixed in `20261215170000`) | `SECURITY DEFINER`, `authenticated` (excludes `SUPER_ADMIN`) |
| `private.prevent_overlapping_salary_structures()` | **TRACKED** (`20261215170000`) | Trigger on `public.salary_structures` |
| `public.rpc_apply_leave_atomic` | **MISSING** | Called by `applyLeave/index.ts` |
| `public.rpc_review_leave_atomic` | **MISSING** | Called by `reviewLeaveRequest/index.ts` |
| `public.rpc_cancel_leave_atomic` | **MISSING** | Called by `cancelLeave/index.ts` |
| `public.rpc_calculate_payroll_run` | **TRACKED** (`20261215170000`) | `service_role` only (`FOR UPDATE` row lock) |
| `public.rpc_submit_payroll_for_review` | **TRACKED** (`20261215170000`) | `service_role` only |
| `public.rpc_review_payroll_run` | **TRACKED** (`20261215170000`) | `service_role` only (Maker/Checker enforced) |
| `public.rpc_lock_payroll_run` | **TRACKED** (`20261215170000`) | `service_role` only |
| `public.rpc_export_payroll_run` | **TRACKED** (`20261215170000`) | `service_role` only |
| `public.rpc_commit_employee_bulk_import` | **TRACKED** (`20261215180000`) | `service_role` only |

### 2.3 Storage (`profile-photos`)
- `src/services/profilePhotoService.ts` uploads/deletes/reads from bucket `profile-photos` at path `tenants/{tenantId}/employees/{employeeId}/profile/...` using `getPublicUrl`.
- Bucket creation DDL and `storage.objects` RLS policies are **MISSING** from tracked Git migrations.

---

## 3. Tracked Migration History

1. `20261215120000_payroll_and_bulk_import_schema_rls.sql` — `salary_structures`, `payroll_runs`, `payslips`, `payroll_approval_history`, `employee_import_batches`, `private.is_payroll_or_owner` (initial version had `SUPER_ADMIN`).
2. `20261215150000_payroll_components_and_templates.sql` — `salary_components`, `salary_structure_templates`, alters `salary_structures`.
3. `20261215170000_task0753_payroll_remediation.sql` — Removes `SUPER_ADMIN` from `private.is_payroll_or_owner`, adds overlap trigger, adds 5 atomic payroll RPCs.
4. `20261215180000_task07531_bulk_import_atomic.sql` — Adds `status` & `error_summary` to `employee_import_batches`, adds `rpc_commit_employee_bulk_import`.
5. `20261217133000_fix_payroll_rls_policies.sql` — Splits `FOR ALL` policies on `salary_components` & `salary_structure_templates` into `INSERT`, `UPDATE`, `DELETE`. (**Live status: NOT VERIFIED due to live-inspection stop rule**).

---

## 4. Dependency Graph

```text
Supabase Auth (auth.users.id)
  └─> public.users (uid = auth.uid(), tenant_id -> public.tenants.id, role, status)
        ├─> private.set_updated_at() [MISSING IN GIT]
        ├─> private.owns_employee_record() [MISSING IN GIT]
        ├─> private.current_user_tenant_admin() [MISSING IN GIT]
        └─> private.is_payroll_or_owner() [TRACKED]
              ├─> public.employees (tenant_id, employee_id) [MISSING IN GIT]
              │     ├─> Attendance & Shift tables + Leave tables/RPCs [MISSING IN GIT]
              │     └─> Payroll tables/RPCs + Bulk Import [TRACKED]
              └─> storage.buckets ('profile-photos') [MISSING IN GIT]
```

---

## 5. Auth, Role Separation & Audit Integrity Findings

- **Auth UID ↔ `public.users` ↔ `employees`:** `_shared/auth.ts` (`verifyCaller`) validates Supabase JWT (`getUser()`), checks `email_confirmed_at`, loads `public.users` by `uid`, verifies `status === 'ACTIVE'`, matches normalized email, and verifies `public.tenants.status === 'ACTIVE'`.
- **5 Tenant Roles & Platform `SUPER_ADMIN` Separation:** Phase 1 (`b2c0a0e`) removed `SUPER_ADMIN` from `isHrOrAdmin`, `isTenantOwnerOrAdmin`, `canCallerAssignRole`, `isPayrollMakerRole`, `isPayrollReviewerRole`, and `private.is_payroll_or_owner`.
- **Audit-Log Integrity:** `writeAuditLog` in `_shared/auth.ts` redacts keys matching `/password|token|secret|pan|aadhaar|bank/i` and throws on insert error.
- **Storage & Backups:** `profile-photos` bucket policies, PITR/backup retention, and `20261217133000` live status are **NOT VERIFIED** without authorized non-production live catalog access.

---

## 6. Migration-by-Migration Recovery Plan (For Phase 2B Approval)

1. **Step 1 — Authorized Non-Production Catalog Export (Read-Only):**
   - Designate or provision a confirmed non-production Supabase project/branch and authorize `pg_dump --schema-only` / catalog inspection (`public`, `private`, `storage` policies, `supabase_migrations.schema_migrations`).
2. **Step 2 — Backfill Foundational Migrations into `supabase/migrations/` (Timestamped Before `20261215120000`):**
   - `20261214122152_create_users_table_and_rls.sql` (`tenants`, `users`, `private.set_updated_at()`, core auth/tenant helpers)
   - `20261215052204_core_hrms_schema_and_storage_rls.sql` (`employees`, `invitations`, `audit_logs`, `private.owns_employee_record`, `private.current_user_tenant_admin`, `profile-photos` Storage bucket & policies)
   - `20261215053014_align_invitations_status_and_metadata.sql`
   - `20261215053938_attendance_and_leave_schema_rls.sql` (attendance/shift/leave tables, `rpc_apply_leave_atomic`, `rpc_review_leave_atomic`, `rpc_cancel_leave_atomic`)
3. **Step 3 — Fresh-DB Replay & Rollback Verification:**
   - Test full replay (`supabase db reset`) on an isolated local/ephemeral Postgres 17 instance to prove zero missing dependencies.
   - Maintain idempotent `DROP ... IF EXISTS` / `CREATE OR REPLACE` rollback scripts for each recovery migration.
4. **Step 4 — Verify & Apply `20261217133000_fix_payroll_rls_policies.sql` + Covering FK Indexes:**
   - Confirm `20261217133000` status on target environment and add covering FK indexes in a subsequent migration.

---

## 7. Source-Level Check Results (Executed on `main` @ `b2c0a0e`)

| Check | Outcome | Observed Output |
|---|---|---|
| `npm.cmd run lint` | **PASSED** (`0`) | `tsc --noEmit` — 0 errors |
| `npm.cmd test` | **PASSED** (`0`) | `148/148` tests passing across `20` suites (`3188.99ms`) |
| Live DB Catalog / Storage / Backup Inspection | **NOT VERIFIED (BLOCKED)** | Stopped per non-production & authorization rule (`umbvibudlumrbhpewgcd` lacks non-production designation & explicit authorization in Phase 2A) |
