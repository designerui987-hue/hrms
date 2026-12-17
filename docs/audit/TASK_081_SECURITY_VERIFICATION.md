# TASK 08.1 — Security Verification

**Assessment date:** 15 December 2026  
**Evidence sources:** local repository at `d0984b20c8f52e004540932f2e5a73e524d9f289`, tracked SQL, Git history, test/workflow source.  
**Live database verification:** **BLOCKED**; no Supabase project was identified or authorized for connection.

## Status summary

| Boundary | Status | Source finding | Live database finding |
|---|---|---|---|
| Tenant identity derivation | **PARTIALLY VERIFIED** | `verifyCaller` verifies Auth user, profile UID/email/status and active tenant, then returns profile-derived tenant/role/employee ID. | **NOT VERIFIED** — `users` schema and RLS not inspected. |
| Cross-tenant table isolation | **NOT VERIFIED** | Many Edge functions use `caller.tenantId`; service-role code bypasses RLS. | **NOT VERIFIED** — core policies missing in source; no live checks. |
| Manager scope | **NOT VERIFIED** | Some list/review Edge functions query manager relationships. | **NOT VERIFIED** — employee/manager constraints and policies unknown. |
| Platform vs tenant Super Admin | **FAILED in source model** | `SUPER_ADMIN` is in tenant `RoleCode`; `isHrOrAdmin` and `isTenantOwnerOrAdmin` grant it tenant admin status. Payroll-only helper excludes it. | **NOT VERIFIED** — no platform table/policy catalog. |
| Employee identity | **NOT VERIFIED** | Auth UID maps to `users.uid`; employee string IDs link by code queries. | **NOT VERIFIED** — FKs/uniques and tenant constraints not in tracked migrations. |
| Payroll | **PARTIALLY VERIFIED** | Maker-checker checks, service-only RPC grants, stage policies and salary overlap logic exist in source. | **NOT VERIFIED** — actual ACL, functions, RLS and concurrency not tested. |
| Bulk import | **FAILED / PARTIALLY VERIFIED** | Server profile tenant and HR gate exist; checksum is client FNV, not SHA-256; audit is post-commit. | **NOT VERIFIED** — actual RPC, grants, uniqueness and concurrency unknown. |
| Storage | **NOT VERIFIED** | Client uploads to `profile-photos`, calls `getPublicUrl`; no policy/bucket DDL. | **NOT VERIFIED** — bucket visibility and object policies not inspected. |
| Audit integrity | **NOT VERIFIED** | Shared helper writes audit rows; payroll has approval history. | **NOT VERIFIED** — audit DDL, append-only guarantees and RLS unknown. |

## Tenant and Edge Function boundary

**Verified source:** `supabase/functions/_shared/auth.ts::verifyCaller` uses the caller Bearer token with Supabase Auth `getUser()`, requires confirmed email, reads `public.users` by Auth UID, checks active account/email match, and confirms an active tenant. It constructs a caller object using the profile's `tenant_id`, `role` and `employee_id`. Bulk import rejects a mismatching supplied tenant and uses `caller.tenantId` for database queries/RPC.

**Limits:** Most Edge functions use a service-role client, which bypasses RLS. Per-function predicates/authorization must therefore be correct. Core policies for `users`, `tenants`, `employees`, attendance, leave and audit tables are not tracked; deployed policies could not be inspected. Manager hierarchy changes, cross-tenant table queries, default grants, and direct browser access remain unverified. No live attack test or database test was performed.

## Role separation

Current Supabase profile roles are `TENANT_OWNER`, `SUPER_ADMIN`, `TENANT_ADMIN`, `HR_ADMIN`, `HR_EXECUTIVE`, `MANAGER`, `PAYROLL_ADMIN`, `PAYROLL_REVIEWER`, and `EMPLOYEE` in `_shared/auth.ts`. `SUPER_ADMIN` is therefore currently represented as a tenant profile role. `isHrOrAdmin` and `isTenantOwnerOrAdmin` include it; broad employee, invitation, attendance/leave and administrative workflows consume these helpers. Migration `20261215170000_task0753_payroll_remediation.sql` specifically removes `SUPER_ADMIN` from the payroll helper, and payroll mapper comments/checks exclude it from payroll maker/reviewer roles.

**Defect:** The platform Super Admin boundary requested by the blueprint is not established globally. A payroll-specific exclusion does not neutralize broader tenant helper privileges. The live role table and any separate platform identity mechanism remain unknown.

**Target recommendation (not implemented):** keep a platform identity/permission boundary separate from tenant membership; tenant role assignments never imply platform privileges; platform operations use distinct authorization checks and audited explicit capabilities. Define the five blueprint role groups and map existing granular roles only after checking actual assignments and backward compatibility. Do not rename roles or change policies in this task.

## Employee identity and lifecycle

- Auth identity: Supabase Auth UID. Application profile: `public.users.uid` (code equality check).
- Apparent HR master: `public.employees`, keyed in application queries by `(tenant_id, employee_id)`; activation writes `employees.user_uid`.
- Invitation path: activation selects an invitation by verified email/status and then inserts profile, links employee, accepts invitation and writes audit in separate database requests.
- Provisioning creates Auth user then profile; on profile insert failure, it attempts to delete Auth user. No DDL in tracked migrations proves a unique `users.uid`, `employees` composite key, Auth FK, profile-to-employee FK, invitation uniqueness or manager self-FK.
- Employee inactive/exit status and Auth profile status are separate. Code retains employee records in status transitions, but exit/access revocation atomicity and historical access policies are not verified.

**Conclusion:** Employee identity integrity cannot be verified without catalog constraints and row-free aggregate checks for duplicates/orphans. Do not query employee rows for this purpose unless separately authorized and privacy reviewed; use schema constraints and non-identifying aggregate counts only.

## Payroll security

**Repository evidence:**

- `payrollMappers.ts` distinguishes maker and reviewer roles and excludes `SUPER_ADMIN`; `reviewPayrollRun` records maker-checker denials.
- Migration 17 defines row-locked security-definer RPCs for calculate, submit, review, lock and export, revokes public/anon/authenticated execution and grants execution to `service_role`.
- Payroll RLS policies scope by tenant helper; payslip policy restricts self-service to LOCKED/EXPORTED and matching employee, using `private.owns_employee_record`.
- Salary structures have effective-date overlap prevention and version uniqueness; statutory PF/ESIC/PT/TDS formulas remain disabled.
- Run period is unique by tenant and `period_code`; arbitrary date-range exclusion is not declared.

**Unverified:** actual function owner/search path/ACL and deployed body; live grants and RLS; concurrency and rollback; employee relationship helper; export data format; payment register/reconciliation; audit consistency between `payroll_approval_history` and `audit_logs`.

## Bulk-import security

- `verifyCaller` and `isHrOrAdmin` provide Auth/profile and role checks. The helper includes tenant-profile `SUPER_ADMIN`.
- Server uses profile-derived tenant; body tenant mismatch is denied. Rows are validated and limited to 500; duplicate checks occur before writes.
- SQL RPC atomically inserts employee rows and import batch. Unique `(tenant_id,idempotency_key)` is a database backstop; concurrent losing-call response handling is not tested.
- `computeSimpleChecksum` uses custom FNV-like accumulators and length; endpoint accepts client-provided `fileChecksum` without recomputing it. Required remediation: Web Crypto SHA-256 (`crypto.subtle.digest`) over the actual bytes or a canonical payload, with server-side binding/validation. Not implemented.
- RPC and audit are separate transactions. An audit failure can return HTTP 500 after committed import; retry returns existing-batch path before repairing the success audit.
- Live RPC grants, constraint behavior, concurrent imports and audit table are unknown.

## Storage, audit and deployment

- **Storage:** `profilePhotoService.ts` uses `profile-photos` and `getPublicUrl()`. This does not by itself prove the bucket is public, but source has no tracked bucket configuration or Storage object policy. Private employee document storage is not represented. Live bucket and policy state is unknown.
- **Audit:** `writeAuditLog` inserts into `audit_logs`; payroll RPCs separately write approval history. No tracked audit table/RLS/append-only/retention definition exists. Failed writes are caught differently by endpoints; some denied events are best-effort.
- **Service role:** Source loads `SUPABASE_SERVICE_ROLE_KEY` from Deno runtime and creates admin clients in Edge Functions. No secret value was read. Service-role configuration and access restrictions are not verifiable from source alone.
- **Deployment drift:** `.github/workflows/deploy-staging.yml` is a manual Firebase staging deploy workflow despite the current Supabase application. It includes Firebase project references/config preconditions. It was not run; no staging or production access occurred.
- **Credential:** prior GitHub PAT exposure is not confirmed revoked. Current local Git URL is credential-free. No credentials were used for this audit.

## High-priority risks and required evidence

1. **P0 — GitHub credential exposure:** revoke/rotate through GitHub; this was not attempted automatically. Evidence: TASK 08 source-control audit; `.git/config` was the affected location.
2. **P0 — Missing verifiable core RLS and platform boundary:** obtain authorized non-production catalog and role configuration, then review all policies/grants and separate platform identity from tenant role checks. Evidence: `_shared/auth.ts::RoleCode`, `isHrOrAdmin`, `isTenantOwnerOrAdmin`; migration 17 is payroll-only.
3. **P1 — Migration history incomplete and leave RPCs absent from tracked SQL:** compare live catalog and migration ledger before any proposed recovery. Evidence: four files in `supabase/migrations`; `applyLeave`, `cancelLeave`, `reviewLeaveRequest` RPC calls.
4. **P1 — Bulk idempotency/audit integrity:** SHA-256 and client/server binding required; audit must be durable with committed import; concurrency needs database tests. Evidence: `computeSimpleChecksum`, `bulkImportEmployees`, `rpc_commit_employee_bulk_import`.
5. **P1 — Employee/Auth identity constraints and Storage security unknown:** catalog-only verification required; do not retrieve personal rows. Evidence: `completeEmployeeActivation`, `provisionEmployeeAccount`, `profilePhotoService`.
