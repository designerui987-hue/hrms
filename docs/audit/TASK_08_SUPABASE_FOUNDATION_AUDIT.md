# TASK 08 — Supabase Foundation and Security Audit

**Repository baseline:** `main` at `d0984b20c8f52e004540932f2e5a73e524d9f289`  
**Audit date:** 15 December 2026  
**Method:** Read-only source, SQL, Git-history, and workflow inspection. No Supabase project was queried; no migration, SQL, Edge Function, Storage setting, or secret was changed.

## Executive finding

The checked-in migration chain is incomplete. It contains four payroll/import migrations, but none of the Git history defines the foundational `tenants`, `users`, `employees`, `invitations`, attendance, leave, or `audit_logs` schema. The included payroll migrations depend on base tables and helper functions not created in this chain. Leave Edge Functions additionally call three atomic leave RPCs for which no SQL definition exists in the tracked source or its history search. Those objects could have been created manually or exist in a remote project, but that cannot be asserted without a read-only inspection of the actual Supabase catalog. Do not base further schema development on assumptions about those live objects.

The server auth helper verifies the Supabase user, active `public.users` profile and active tenant, then derives `tenantId`, role, and employee ID from that profile. This is a useful server-side boundary. However, no complete foundational RLS migration is available to verify direct database access or manager/team scope. Also, the Supabase role union treats `SUPER_ADMIN` as a tenant profile role and shared Edge Function helpers grant it tenant-admin behavior for multiple domains. Only the payroll-specific helper was tightened to exclude `SUPER_ADMIN`. Global platform Super Admin separation is therefore **not verified and has a concrete source-level inconsistency**.

## Migration and schema inventory

### Tracked migrations

| Migration | Verified definitions in this file | Important dependencies |
|---|---|---|
| `supabase/migrations/20261215120000_payroll_and_bulk_import_schema_rls.sql` | Tables `salary_structures`, `payroll_runs`, `payslips`, `payroll_approval_history`, `employee_import_batches`; helper `private.is_payroll_or_owner(text)`; updated-at triggers; RLS and scoped select policies; indexes and grants | `public.tenants`, `public.users`, `private.set_updated_at()`, `private.owns_employee_record(text,text)`, `private.current_user_tenant_admin(text)`, `private` schema, UUID generation support |
| `supabase/migrations/20261215150000_payroll_components_and_templates.sql` | Tables `salary_components`, `salary_structure_templates`; adds `template_id`, `template_name`, `component_breakdown` to `salary_structures`; 2 indexes, 2 updated-at triggers, 4 policies | Existing `salary_structures`, `public.tenants`, `public.users`, `private.set_updated_at()`, `private.is_payroll_or_owner(text)` |
| `supabase/migrations/20261215170000_task0753_payroll_remediation.sql` | Replaces payroll authorization helper; overlap trigger/function; 5 security-definer payroll RPCs and service-role grants | All payroll tables above; `public.users`, `public.tenants`; service-role caller validation in Edge Functions |
| `supabase/migrations/20261215180000_task07531_bulk_import_atomic.sql` | Adds `status` and `error_summary` to import batches; security-definer `rpc_commit_employee_bulk_import(...)`; execute granted only to `service_role` | `employee_import_batches`, `employees`, `public.tenants`; service-role caller validation in `bulkImportEmployees` |

Git history search found no earlier or deleted foundational migration file. Commit `a24df49` mentions “Supabase core schema/RLS” in its subject but changes no SQL/schema file. Commit `bedd3d3` performs the Firebase-to-Supabase code migration but does not add a foundational SQL migration. This is evidence about repository history only; the actual remote database catalog remains **unverified**.

### Tables and columns actually declared

The following is the full table inventory declared by the four tracked migrations. It is not a complete inventory of the live database.

| Table | Columns declared in migrations | Primary/foreign/unique/check constraints and indexes |
|---|---|---|
| `salary_structures` | `id`, `structure_id`, `tenant_id`, `employee_id`, `version`, `effective_from`, `effective_to`, `is_active`, `currency`, `basic_monthly`, `allowances_monthly`, `other_earnings_monthly`, `fixed_deductions_monthly`, `gross_monthly`, `net_base_monthly`, `notes`, `updated_by_uid`, `created_at`, `updated_at`; later `template_id`, `template_name`, `component_breakdown` | PK `id`; unique `structure_id`; unique `(tenant_id, employee_id, version)`; FK `tenant_id → tenants(id)`, `updated_by_uid → users(uid)`; checks employee-code format, `version >= 1`, INR currency, nonnegative amounts; index `idx_salary_struct_tenant_emp(tenant_id, employee_id, effective_from DESC)`; trigger checks effective-date overlap. No FK from `employee_id` to `employees` is defined here. |
| `payroll_runs` | `id`, `run_id`, `tenant_id`, `period_code`, `period_start`, `period_end`, `stage`, `currency`, `employee_count`, `ineligible_count`, `total_gross`, `total_deductions`, `total_net`, `prepared_by_uid`, `modified_by_uids`, `calculation_count`, `last_calculated_at`, `last_calculated_by_uid`, `submitted_for_review_at`, `submitted_for_review_by_uid`, `approved_by_uid`, `approved_at`, `rejected_by_uid`, `rejected_at`, `review_comment`, `locked_by_uid`, `locked_at`, `exported_by_uid`, `exported_at`, `created_at`, `updated_at` | PK `id`; unique `run_id`; unique `(tenant_id, period_code)`; FK tenant and all actor UID columns to `tenants(id)`/`users(uid)`; stage/period/currency checks; check `period_end >= period_start`; index `idx_payroll_runs_tenant_stage(tenant_id, stage, period_code DESC)`. |
| `payslips` | `id`, `payslip_id`, `run_id`, `tenant_id`, `employee_id`, `period_code`, `period_start`, `period_end`, `stage`, `currency`, `salary_structure_id`, `salary_structure_version`, `basic_monthly`, `allowances_monthly`, `other_earnings_monthly`, `gross_monthly`, `fixed_deductions_monthly`, `net_pay`, `created_at`, `updated_at` | PK `id`; unique `payslip_id`; unique `(run_id, employee_id)`; FK `run_id → payroll_runs(run_id)` with cascade and `tenant_id → tenants(id)`; stage/period/currency checks; index `idx_payslips_tenant_emp(tenant_id, employee_id, period_code DESC)`. No employee FK is declared here. |
| `payroll_approval_history` | `id`, `tenant_id`, `run_id`, `actor_uid`, `actor_role`, `action`, `comment`, `created_at` | PK `id`; FK tenant, run, actor to tenant/run/user; action check; index `idx_payroll_hist_run(tenant_id, run_id, created_at DESC)`. |
| `employee_import_batches` | `id`, `tenant_id`, `actor_uid`, `file_name`, `total_rows`, `success_count`, `failed_count`, `idempotency_key`, `created_at`; migration 18 adds `status`, `error_summary` | PK `id`; FK tenant and actor; nonnegative count checks; unique `(tenant_id, idempotency_key)`; status check `COMPLETED/PARTIAL/FAILED`. Nullable `idempotency_key` allows multiple nulls under ordinary PostgreSQL unique semantics. |
| `salary_components` | `id`, `component_id`, `tenant_id`, `code`, `name`, `category`, `calculation_type`, `default_value`, `calculation_basis`, `description`, `is_active`, `effective_from`, `effective_to`, `updated_by_uid`, `created_at`, `updated_at` | PK `id`; unique `component_id`; unique `(tenant_id, code)`; FK tenant and updater; code/category/type/value/effective-range checks; index `idx_salary_components_tenant_active(tenant_id, is_active, category)`. |
| `salary_structure_templates` | `id`, `template_id`, `tenant_id`, `code`, `name`, `description`, `components`, `total_earnings`, `total_deductions`, `estimated_gross`, `estimated_net`, `effective_from`, `is_active`, `updated_by_uid`, `created_at`, `updated_at` | PK `id`; unique `template_id`; unique `(tenant_id, code)`; FK tenant and updater; code/nonnegative checks; index `idx_salary_templates_tenant_active(tenant_id, is_active, effective_from DESC)`. |

No PostgreSQL enum type is declared in these migrations; constrained status/category/action values are text. No database type-generation file, seed SQL, or `supabase/config.toml` is present in the tracked tree. No tracked SQL declares `companies`, `branches`, `departments`, `employees`, `users`, `tenants`, `invitations`, `attendance_records`, `attendance_corrections`, `leave_requests`, `leave_balances`, `leave_balance_ledger`, `audit_logs`, or `shifts`, although Edge Functions reference these relations.

### Functions, RPCs, triggers, policies and grants declared

- Functions: `private.is_payroll_or_owner(text)` (defined in migration 12, then replaced in 17); `private.prevent_overlapping_salary_structures()`; `public.rpc_calculate_payroll_run(...)`; `public.rpc_submit_payroll_for_review(...)`; `public.rpc_review_payroll_run(...)`; `public.rpc_lock_payroll_run(...)`; `public.rpc_export_payroll_run(...)`; `public.rpc_commit_employee_bulk_import(...)`.
- External helper dependencies without definitions in the migration chain: `private.set_updated_at()`, `private.owns_employee_record(text,text)`, `private.current_user_tenant_admin(text)`. Schemas/extension setup are also absent.
- Leave RPC calls without tracked SQL definitions: `rpc_apply_leave_atomic`, `rpc_cancel_leave_atomic`, `rpc_review_leave_atomic`. They are called from `applyLeave`, `cancelLeave`, and `reviewLeaveRequest`. Their deployed existence and permissions are unknown.
- Triggers: `trg_salary_structures_updated_at`, `trg_payroll_runs_updated_at`, `trg_payslips_updated_at`, `trg_salary_components_updated_at`, `trg_salary_templates_updated_at`, and `trg_prevent_overlapping_salary_structures`. Updated-at triggers depend on the missing `private.set_updated_at()`.
- Policies (9): `salary_structures_select_scoped`, `payroll_runs_select_scoped`, `payslips_select_scoped`, `payroll_history_select_scoped`, `import_batches_select_hr`, `salary_components_payroll_read`, `salary_components_payroll_write`, `salary_templates_payroll_read`, `salary_templates_payroll_write`.
- Five core payroll/import tables have RLS enabled; direct anonymous/public grants are revoked and authenticated receives select grants, with policy scope. Salary components/templates also enable RLS and define read/write policies, but explicit table grants are not in these migrations. No migration policies exist for core users, employees, tenant, attendance, leave, invitations, audit or Storage objects.
- Payroll and import RPC execute grants are revoked from public/anon/authenticated and granted to `service_role`. `private.is_payroll_or_owner` is executable by `authenticated`. `private.prevent_overlapping_salary_structures()` has no explicit execute grant shown; it is invoked as a trigger.

## Database dependency map

```text
public.tenants ─┬─ salary/payroll/import tables (FK tenant_id)
                ├─ users ─ actor/updater references and auth helper lookup
                └─ Edge Function verified profile scope

public.users ── public.employees (logical relationship via tenant_id + employee_id;
                 no FK definition found)
       │         public.invitations (logical relationship inferred from activation code;
       └─ auth.users (users.uid is used as Auth UID; no tracked FK to auth.users)

private.set_updated_at() ── five updated-at triggers (definition missing)
private.owns_employee_record() ── salary/payslip self-service RLS (definition missing)
private.current_user_tenant_admin() ── import-batch RLS (definition missing)
private.is_payroll_or_owner() ── salary/payroll policies (defined in payroll migrations)

rpc_apply_leave_atomic / rpc_cancel_leave_atomic / rpc_review_leave_atomic
                 └─ called by Edge Functions; definitions and grants missing from repo

employees, audit_logs, invitations, attendance_*, leave_*, shifts, tenant_holidays
                 └─ used by Edge Functions; foundational definitions/RLS are absent
```

The diagram distinguishes code-level references from database constraints. In particular, `users.employee_id`, `employees.employee_id`, invitation employee IDs, manager IDs and salary/payslip employee IDs are associated by application queries, but no tracked FK/unique constraints establish those links. Whether equivalent constraints exist in an uninspected Supabase database is **unverified**.

## Edge Function inventory

Forty-four endpoint directories are tracked under `supabase/functions` (43 deployed endpoint folders plus `_shared`):

`applyLeave`, `attendanceCheckIn`, `attendanceCheckOut`, `bulkImportEmployees`, `calculatePayrollRun`, `cancelLeave`, `completeEmployeeActivation`, `createEmployee`, `deleteTenantHoliday`, `exportPayrollRun`, `getAttendanceSummary`, `getAuditLogDetails`, `getLeaveDashboard`, `getPayrollDashboard`, `inviteEmployee`, `listAttendanceCorrections`, `listAttendanceRecords`, `listAuditLogs`, `listEmployeeInvitations`, `listEmployees`, `listLeaveRequests`, `listLeaveTypes`, `listPayrollRuns`, `listPayslips`, `listSalaryStructures`, `lockPayrollRun`, `manageSalaryComponents`, `manageSalaryTemplates`, `preparePayrollRun`, `provisionEmployeeAccount`, `requestAttendanceCorrection`, `resendEmployeeInvitation`, `reviewAttendanceCorrection`, `reviewLeaveRequest`, `reviewPayrollRun`, `revokeEmployeeInvitation`, `submitPayrollForReview`, `updateEmployee`, `updateEmployeeAccountStatus`, `updateOwnPersonalProfile`, `upsertLeaveEntitlement`, `upsertSalaryStructure`, `upsertTenantHoliday`.

`_shared/auth.ts::verifyCaller` checks a Bearer token via Supabase Auth `getUser()`, requires confirmed email, reads `public.users` by the verified Auth UID using a service-role client, requires active user/profile and matching email, and confirms active tenant. It returns profile-derived tenant, role and employee ID. Most endpoints call this helper; `completeEmployeeActivation` uses a separate Auth verification path and invitation lookup. These are source findings only; no runtime project configuration was inspected.

The service-role client is instantiated only in Deno Edge Function source (`SUPABASE_SERVICE_ROLE_KEY` from server environment); the web client uses publishable/anon configuration. No service-role credential value was read or printed. Because service role bypasses RLS, every Edge Function query/update must continue to apply the verified `caller.tenantId` and role/scope checks. The absent base migration prevents confirmation that direct browser table access is safe.

## Tenant isolation and role architecture

### Verified in source, not database

- `verifyCaller` derives tenant from `public.users.tenant_id` after checking the authenticated Supabase UID, active account, email match, and active tenant.
- Most writes use `caller.tenantId`; `bulkImportEmployees` explicitly rejects a mismatching client `tenantId` and uses the server profile tenant for query and RPC inputs.
- Manager-list/review functions perform server-side scope checks by consulting employee manager relationships. Their database relationship, RLS and completeness for all reporting changes cannot be proven without the missing schema and a database-backed test.
- No frontend file contains a service-role key reference as a credential value; the service-role name is read from Deno runtime environment in Edge Function code only.

### Not verified / source inconsistency

`supabase/functions/_shared/auth.ts` defines nine tenant profile roles: `TENANT_OWNER`, `SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`, `HR_EXECUTIVE`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, `EMPLOYEE`. The UI `ROLE_SCREEN_MATRIX` tests expect eight roles. The older `functions/src/rbac` shares a similar role set but is described as a Firebase Cloud Functions RBAC source, not a platform-role registry.

The requested platform Super Admin is not represented by a separate platform identity table/policy in any tracked Supabase migration. The Supabase `SUPER_ADMIN` is in the tenant `users.role` union. `isHrOrAdmin()` and `isTenantOwnerOrAdmin()` include it, affecting employee/invitation/attendance/leave/admin endpoints. Migration 17 removes `SUPER_ADMIN` from the payroll RLS helper, and `_shared/payrollMappers.ts` excludes it from payroll maker/reviewer checks, but this is domain-specific. A tenant profile assigned `SUPER_ADMIN` can still satisfy other broad tenant admin helper checks in source. This does not meet a verifiable global platform-vs-tenant boundary; do not mark it VERIFIED.

| Blueprint responsibility | Existing role mapping | Assessment |
|---|---|---|
| Super Admin (platform) | No distinct Supabase platform role table/model is defined; `SUPER_ADMIN` is a tenant profile role | **NOT VERIFIED**; role boundary conflicts with helper behavior |
| HR Admin | `TENANT_OWNER`, `TENANT_ADMIN`, `HR_ADMIN`; some endpoints also `HR_EXECUTIVE` | **PARTIALLY VERIFIED**; explicit endpoint role sets differ |
| Manager / Project Manager | `MANAGER` | **PARTIALLY VERIFIED**; team checks exist, full FK/scope and project role absent |
| Employee | `EMPLOYEE` | **PARTIALLY VERIFIED**; self-service source checks exist, DB identity/FK/RLS unknown |
| Finance / Payroll Admin | `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`; owner/admin roles in some payroll lists | **PARTIALLY VERIFIED**; payroll-specific checks and policies exist, full sensitive-data DB behavior untested |

## Payroll security review

- **Maker/checker:** Edge payroll reviewer uses `evaluatePayrollMakerChecker`/shared payroll mapping and writes denial/approval audit events. SQL `rpc_review_payroll_run` is transactional and run-locked. Source tests cover roles and remediation. No Postgres test executes the SQL or verifies roles in a deployed DB.
- **Authorization:** Payroll helpers/policies scope by tenant; migration 17 excludes tenant-profile `SUPER_ADMIN` from payroll RLS; service-role RPC execution is restricted to `service_role`. Edge functions validate profile, endpoint role and tenant before invoking RPCs.
- **Salary components and effective dates:** versioned structures, unique `(tenant_id, employee_id, version)`, date checks, and overlap trigger exist. Employee FK does not. Statutory PF/ESIC/PT/TDS calculations remain explicitly disabled in UI/code and are not introduced here.
- **Payroll periods:** one run per tenant-period code and a valid date range are constrained. The month format is checked. There is no general exclusion constraint for arbitrary overlapping date ranges; endpoint behavior limits period shape, but database-level overlap is not established for all possible rows.
- **Payslips:** scoped SELECT policy allows payroll/owner roles or the matching employee only for LOCKED/EXPORTED stages, dependent on missing `private.owns_employee_record`. Historical row reproducibility at runtime remains unverified.
- **Export:** `exportPayrollRun` uses authorization and atomic export RPC and logs an audit event in source. A payment status/register schema and bank-format reconciliation are not defined by these migrations.
- **Atomicity:** calculate/submit/review/lock/export use security-definer SQL RPCs and transaction/row-lock logic. No local PostgreSQL execution or concurrency test was run.
- **Audit:** `payroll_approval_history` mutations occur within payroll RPC flows. General `audit_logs` writes are separate Edge Function operations and the table definition/append-only constraints are missing.

## Employee bulk-import security review

- **Authentication / HR authorization:** `verifyCaller` and `isHrOrAdmin` gate the endpoint. `SUPER_ADMIN` is included in that broad helper, which is part of the role-boundary issue above.
- **Tenant:** query and RPC use `caller.tenantId`; a mismatching body tenant is rejected. Client tenant value is not used as the authoritative scope.
- **Validation / duplicates:** request size capped at 500 rows; field validation, duplicate employee code/email checks and cross-batch manager lookup are implemented in Edge Function source. Database uniqueness for employee code/email cannot be confirmed because the employee table migration is missing.
- **Atomicity:** `rpc_commit_employee_bulk_import` inserts employees and batch in one PostgreSQL function transaction. Unique `(tenant_id,idempotency_key)` prevents two successful commits for the same non-null key. Concurrent duplicate requests can race the precheck/RPC select; the unique constraint prevents double insert, but the losing call may return a conflict instead of the prior batch result. No database concurrency test was run.
- **Checksum:** `src/services/employeeBulkImportService.ts::computeSimpleChecksum` uses two 32-bit FNV-like accumulators and file length, producing `fnv-...`; it is not cryptographic SHA-256. `bulkImportEmployees` accepts and truncates client-supplied `fileChecksum` and does not recompute it. Required remediation (not implemented): compute SHA-256 with Web Crypto (`crypto.subtle.digest`) and bind idempotency to the actual uploaded bytes or canonical validated payload server-side; enforce digest format and define safe concurrent duplicate response behavior.
- **Audit/failure semantics:** successful bulk-import audit write is performed after the atomic RPC. If audit fails, the function returns 500 even though employees/batch have committed; retry then returns the existing-batch response before writing the missing success audit. Denial audit write errors are caught and the denial remains enforced, but the denial event may be absent. This is an audit/operational integrity gap.

## Employee identity and lifecycle

- Supabase Auth identity is `auth.users.id`; `public.users.uid` is queried by the same UID. This mapping is verified from Edge Function code (`verifyCaller`, activation, account provisioning), not from a tracked FK migration.
- `public.users` is the application profile used by `verifyCaller`; it holds tenant ID, employee ID, role and account status. The actual table DDL, unique key on UID/email, and constraints are absent from the tracked migration chain.
- `public.employees` is the apparent authoritative HR employee record used by create/list/update, attendance/leave scope and activation. It is addressed by `(tenant_id, employee_id)` in source; employee row also receives `user_uid` on activation. Its schema, unique constraints, `user_uid` FK, and manager self-FK are not present in migrations.
- `public.invitations` links email, tenant, employee ID and role in activation/provisioning source. No tracked DDL, uniqueness, expiration, accepted-user FK, or concurrency constraint is present.
- Provisioning creates an Auth user then inserts a profile; if profile insert fails it attempts to delete the Auth user. Activation inserts profile, links employee `user_uid`, updates invitation, and writes audit in separate requests rather than a single transaction. A partial failure can leave an incomplete lifecycle; database constraints and rollback behavior are unknown.
- Account deactivation operates on profile/Auth state. Employee employment status (`EXITED`) and auth account status are distinct fields; no tracked transaction ties exit status to access revocation. Employee history retention is intended by update/status patterns, but retention/deletion policy is not defined.
- Duplicate/orphan prevention is **NOT VERIFIED**: database FKs/unique constraints are absent. `createEmployee` generates an ID from row count if none supplied, which is not a concurrency-safe sequence; bulk import duplicate queries also rely on absent unique constraints for race safety.

## Storage and backup/recovery

- `profilePhotoService.ts` uploads to bucket name `profile-photos` and creates a `getPublicUrl()` URL. Bucket creation, public/private setting, object policies, allowed MIME/size enforcement at Storage, and path authorization are not represented in tracked Supabase migrations/config. Client checks are not a substitute for Storage policy enforcement.
- General employee document vault/upload/scanning is not implemented in the inspected Supabase code. No bucket policies for resumes, identity documents, or payslips were found.
- No Supabase backup/PITR schedule, object-storage backup, restore runbook, or restore-test record is present. Firebase staging docs cannot establish Supabase recovery controls.
- A live database or Storage audit would require authorized non-production access and must be a separate explicitly approved, read-only inspection. Nothing was deployed or modified in staging/production.

## Architecture and documentation drift

- `functions/package.json` still declares Firebase Admin/Cloud Functions, and `functions/src/rbac` documents Firebase as its backend. `src/rbac/index.ts` contains Firebase/Firestore comments while re-exporting that shared code.
- `.github/workflows/deploy-staging.yml` still describes and dispatches a Firebase deployment; it was inspected but not run. It references Firebase project config that was removed in the Firebase-to-Supabase commit. This is stale deployment configuration and must not be mistaken for a Supabase deployment path.
- `docs/TASK_03_FIREBASE_SETUP.md` and previous audit/runbook docs describe Firebase/Firestore. No current Supabase architecture guide explains migration ownership, Auth/profile trust, RLS, service-role boundary, Storage, backup, or restore.
- No Supabase config file, generated DB types, seed file, or migration validation command was found. `supabase/.temp/` is untracked and was left untouched.

## Security conclusions

| Question | Status | Evidence |
|---|---|---|
| Is tenant derived from a verified server-side profile in the shared Edge auth path? | **PARTIALLY VERIFIED** | `supabase/functions/_shared/auth.ts::verifyCaller`; runtime and table RLS unverified |
| Is direct browser access tenant-isolated across all core tables? | **NOT VERIFIED** | Core RLS migration missing |
| Are manager team scopes complete and integrity-constrained? | **NOT VERIFIED** | Edge checks exist, but employee/manager DDL and DB tests absent |
| Is platform Super Admin separate from tenant roles? | **FAILED (source-level boundary inconsistency)** | Tenant role union and broad helpers include `SUPER_ADMIN`; no separate platform model in Supabase migration chain |
| Are service-role credentials restricted to server code? | **PARTIALLY VERIFIED** | Source references runtime secret only in Edge Functions; secret configuration itself not inspected |
| Are payroll operations sufficiently authorized and atomic in source? | **PARTIALLY VERIFIED** | Role checks, scoped policies and service-role RPC grants; no database execution tests |
| Is bulk import SHA-256 protected and concurrency-safe? | **FAILED / PARTIALLY VERIFIED** | FNV checksum and client-supplied digest; unique DB key prevents double commit but concurrent response behavior is untested |
| Is employee identity integrity guaranteed by constraints? | **NOT VERIFIED** | Base DDL absent; application uses related string IDs without visible FKs |
