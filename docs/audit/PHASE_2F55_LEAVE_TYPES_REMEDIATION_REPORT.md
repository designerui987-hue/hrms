# Phase 2F.5.5 — Leave Types Schema & Edge Function Contract Remediation Report

- **Branch:** `fix/phase-2f55-leave-types-is-paid` (from `main` @ `8acc52147ab2d7a69a43fb5e43a898ee562dc08a`)
- **Target Staging Project (for future approved deployment):** `tqphoygneegkuvrruxxf`
- **Off-Limits Production Project:** `umbvibudlumrbhpewgcd` (untouched)

---

## 1. Root Cause
- `supabase/migrations/20261214150000_attendance_shifts_and_leave_foundation.sql` created `public.leave_types` with columns `(id, tenant_id, code, name, allow_half_day, allow_negative_balance, is_active, created_at, updated_at)` — omitting `is_paid`.
- `supabase/functions/listLeaveTypes/index.ts` projected `code, name, is_paid, allow_half_day, allow_negative_balance, is_active`.
- Because `is_paid` did not exist on staging `public.leave_types`, `listLeaveTypes` returned HTTP `400` (`Unable to load leave types.`) for all five authenticated identities during Phase 2F.5.4 live smoke testing.

---

## 2. Chosen Schema & API Contract
- **Decision:** Keep `is_paid` in `listLeaveTypes` and add `is_paid boolean not null default true` via a new forward-only, idempotent migration ([20261217170000_add_leave_types_is_paid.sql](../../supabase/migrations/20261217170000_add_leave_types_is_paid.sql)).
- **Domain Justification:** VetanOS Leave Management (TASK 07.4) explicitly requires supporting both paid leave types (`PL`, `CL`, `SL`, `CO`) and unpaid leave (`LWP`/`LOP`) for future approved payroll LOP integration. Default `true` with `NOT NULL` ensures no `NULL` ambiguity while preserving backward compatibility.
- **Historical Migrations Preserved:** `20261214150000_attendance_shifts_and_leave_foundation.sql` was not modified.

---

## 3. Security, Grants & RLS Review
- `public.leave_types` already has `ENABLE ROW LEVEL SECURITY`, `GRANT SELECT ON public.leave_types TO authenticated`, `leave_types_select_tenant` (tenant-scoped, `SUPER_ADMIN` excluded), and `leave_types_admin_all` (tenant HR/Admin only).
- Adding `is_paid boolean not null default true` inherits existing table-level RLS and grants without introducing permissive policies or weakening tenant isolation.
- `listLeaveTypes` continues to enforce `handleCorsAndMethod(req)` (`405` on non-POST), `verifyCaller(req)` (`401`/`403`), and `.eq('tenant_id', caller.tenantId).eq('is_active', true)`.

---

## 4. Next Approved Deployment Step
When approved for staging (`tqphoygneegkuvrruxxf`), apply `20261217170000_add_leave_types_is_paid.sql` and re-run `npm.cmd run test:staging-jwt`.
