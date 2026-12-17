-- ============================================================================
-- VetanOS Phase 2B — Migration 3: Append-Only Audit Foundation
-- Recovers: public.audit_logs, keyset pagination index, and immutability guards.
-- ============================================================================

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique default ('evt_' || replace(gen_random_uuid()::text, '-', '')),
  tenant_id text not null references public.tenants(id),
  event_type text not null,
  outcome text not null check (outcome in ('SUCCESS', 'DENIED', 'FAILED')),
  occurred_at timestamptz not null default now(),
  actor_uid uuid not null references public.users(uid),
  actor_role text not null,
  actor_employee_id text null,
  target_resource_type text not null,
  target_resource_id text not null,
  target_employee_id text null,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists idx_audit_logs_tenant_keyset
  on public.audit_logs (tenant_id, occurred_at desc, event_id desc);
create index if not exists idx_audit_logs_tenant_event_type
  on public.audit_logs (tenant_id, event_type, occurred_at desc);

-- Enforce strict append-only immutability (no UPDATE or DELETE allowed)
create or replace function private.prevent_audit_log_mutation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  raise exception 'IMMUTABLE_AUDIT_LOG: audit_logs is append-only and cannot be updated or deleted';
end;
$$;

drop trigger if exists trg_audit_logs_immutable on public.audit_logs;
create trigger trg_audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function private.prevent_audit_log_mutation();

alter table public.audit_logs enable row level security;

revoke all on table public.audit_logs from anon, public;
grant select on table public.audit_logs to authenticated;

drop policy if exists "audit_logs_select_tenant_admin" on public.audit_logs;
create policy "audit_logs_select_tenant_admin" on public.audit_logs
  for select to authenticated
  using (
    exists (
      select 1
      from public.users u
      join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid())
        and u.status = 'ACTIVE'
        and t.status = 'ACTIVE'
        and u.tenant_id = public.audit_logs.tenant_id
        and u.role in ('TENANT_OWNER', 'TENANT_ADMIN')
    )
  );
