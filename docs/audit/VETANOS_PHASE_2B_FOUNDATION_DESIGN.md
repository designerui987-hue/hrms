# VetanOS — Phase 2B: Foundational Database Design

**Date:** 2026-12-17  
**Branch:** `feat/phase-2b-foundation-migrations` (from `main` @ `b2c0a0e`)  
**Target Staging Project:** `tqphoygneegkuvrruxxf` (`VetanOS HRMS Staging`, `ap-south-1`, PostgreSQL `17.12.0.009`)  
**Production Project (`umbvibudlumrbhpewgcd`):** Strictly untouched.

---

## 1. Recovery Source & Methodology

Every table, column, constraint, index, trigger, helper function, Storage bucket/policy, and atomic PostgreSQL RPC was recovered directly from:
- Existing Supabase Edge Functions in `supabase/functions/*` and `_shared/*`
- Existing frontend services (`src/services/userProfileService.ts`, `profilePhotoService.ts`, `employeeMasterService.ts`, `attendanceService.ts`, `leaveService.ts`, `invitationService.ts`, `auditLogService.ts`)
- Existing tracked payroll/bulk-import migrations (`20261215120000` through `20261217133000`)

---

## 2. Ordered Migration Sequence (9 Total Migrations)

1. `20261214120000_tenant_identity_and_rbac_foundation.sql`
   - `pgcrypto` extension, `private` schema, `private.set_updated_at()`
   - `public.tenants`, `public.users` (1:1 `auth.users(id)` FK, unique `(tenant_id, employee_id)`)
   - `private.is_platform_super_admin()`, `private.current_user_tenant_admin(text)` (excludes `SUPER_ADMIN`)
2. `20261214130000_employee_master_invitations_and_storage.sql`
   - `public.employees` (unique `(tenant_id, employee_id)`, unique `(tenant_id, work_email)`, self-manager check)
   - `public.invitations`, `private.owns_employee_record(text, text)`
   - `storage.buckets` (`profile-photos`, `public = false`, `2 MiB`, JPEG/PNG/WebP) + `storage.objects` tenant/employee-scoped RLS policies
3. `20261214140000_audit_logs_append_only.sql`
   - `public.audit_logs`, keyset pagination index `(tenant_id, occurred_at desc, event_id desc)`
   - `private.prevent_audit_log_mutation()` trigger (`BEFORE UPDATE OR DELETE`) enforcing append-only immutability
4. `20261214150000_attendance_shifts_and_leave_foundation.sql`
   - `public.shifts`, `public.employee_shift_assignments`, `public.attendance_records`, `public.attendance_corrections`, `public.attendance_approval_history`
   - `public.leave_types`, `public.leave_policies`, `public.tenant_holidays`, `public.leave_balances`, `public.leave_requests`, `public.leave_balance_ledger`, `public.leave_approval_history`
   - Atomic `service_role`-only Leave RPCs: `rpc_apply_leave_atomic`, `rpc_review_leave_atomic`, `rpc_cancel_leave_atomic`
5. `20261215120000_payroll_and_bulk_import_schema_rls.sql` (existing)
6. `20261215150000_payroll_components_and_templates.sql` (existing)
7. `20261215170000_task0753_payroll_remediation.sql` (existing)
8. `20261215180000_task07531_bulk_import_atomic.sql` (existing)
9. `20261217133000_fix_payroll_rls_policies.sql` (existing)

---

## 3. Schema Dependency Diagram

```text
auth.users(id)
  └─> public.users(uid) ──> public.tenants(id)
        ├─> private.set_updated_at()
        ├─> private.is_platform_super_admin()
        ├─> private.current_user_tenant_admin(tenant_id)
        ├─> private.owns_employee_record(tenant_id, employee_id)
        ├─> public.employees(tenant_id, employee_id)
        │     ├─> public.invitations
        │     ├─> storage.objects (bucket: 'profile-photos')
        │     ├─> public.shifts -> public.employee_shift_assignments
        │     ├─> public.attendance_records / attendance_corrections / attendance_approval_history
        │     ├─> public.leave_types -> leave_policies / tenant_holidays / leave_balances / leave_requests / leave_balance_ledger / leave_approval_history
        │     └─> public.salary_structures -> payroll_runs -> payslips / payroll_approval_history
        └─> public.audit_logs (append-only)
```

---

## 4. Security Architecture

- **No JWT-metadata authorization:** All RLS policies and helpers derive `tenant_id`, `employee_id`, `role`, and `status` from `public.users` + `public.tenants` joined to `(select auth.uid())`.
- **Platform vs. Tenant Separation:** `SUPER_ADMIN` is excluded from `private.current_user_tenant_admin`, `private.is_payroll_or_owner`, and tenant config/data policies.
- **Least-Privilege Grants:** `REVOKE ALL ON TABLE ... FROM anon, public; GRANT SELECT ... TO authenticated;` across every foundational table; all mutations go through Edge Functions (`service_role`) or `service_role`-only atomic RPCs (`set search_path = ''`).
