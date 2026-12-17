-- ============================================================================
-- Phase 2F.5.5: Add missing is_paid column to public.leave_types
-- Justified default: true (standard leave types PL/CL/SL/CO are paid;
-- unpaid leave / LOP explicitly sets is_paid = false).
-- Forward-only, idempotent migration; does not alter historical migrations.
-- ============================================================================

alter table public.leave_types
  add column if not exists is_paid boolean not null default true;

comment on column public.leave_types.is_paid is
  'Indicates whether the leave type is paid (true) or unpaid/LOP (false).';
