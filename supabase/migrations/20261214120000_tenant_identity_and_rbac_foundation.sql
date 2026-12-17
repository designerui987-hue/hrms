-- ============================================================================
-- VetanOS Phase 2B — Migration 1: Tenant & Identity Foundation
-- Recovers: extensions, private schema, private.set_updated_at(),
-- public.tenants, public.users, and tenant/platform helper functions.
-- ============================================================================

create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

-- Shared updated_at trigger function
create or replace function private.set_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

revoke all on function private.set_updated_at() from public;
grant execute on function private.set_updated_at() to authenticated, service_role;

-- 1. Tenants
create table if not exists public.tenants (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$'),
  name text not null,
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_tenants_updated_at on public.tenants;
create trigger trg_tenants_updated_at
  before update on public.tenants
  for each row execute function private.set_updated_at();

-- 2. Users (1:1 with Supabase Auth uid; authoritative server-side role & tenant_id)
create table if not exists public.users (
  uid uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text not null,
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  role text not null check (role in (
    'SUPER_ADMIN',
    'TENANT_OWNER',
    'TENANT_ADMIN',
    'HR_ADMIN',
    'HR_EXECUTIVE',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE'
  )),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id)
);

create index if not exists idx_users_tenant_role_status
  on public.users (tenant_id, role, status);

drop trigger if exists trg_users_updated_at on public.users;
create trigger trg_users_updated_at
  before update on public.users
  for each row execute function private.set_updated_at();

-- 3. Security Helper Functions (never use user-editable JWT metadata; exclude SUPER_ADMIN from tenant admin)
create or replace function private.is_platform_super_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users u
    where u.uid = (select auth.uid())
      and u.status = 'ACTIVE'
      and u.role = 'SUPER_ADMIN'
  );
$$;

create or replace function private.current_user_tenant_admin(target_tenant text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.users u
    join public.tenants t on t.id = u.tenant_id
    where u.uid = (select auth.uid())
      and u.status = 'ACTIVE'
      and t.status = 'ACTIVE'
      and u.tenant_id = target_tenant
      and u.role in ('TENANT_OWNER', 'TENANT_ADMIN', 'HR_ADMIN')
  );
$$;

revoke all on function private.is_platform_super_admin() from public;
grant execute on function private.is_platform_super_admin() to authenticated;

revoke all on function private.current_user_tenant_admin(text) from public;
grant execute on function private.current_user_tenant_admin(text) to authenticated;

-- 4. RLS & Least-Privilege Grants
alter table public.tenants enable row level security;
alter table public.users enable row level security;

revoke all on table public.tenants, public.users from anon, public;
grant select on table public.tenants, public.users to authenticated;

drop policy if exists "tenants_select_scoped" on public.tenants;
create policy "tenants_select_scoped" on public.tenants
  for select to authenticated
  using (
    private.is_platform_super_admin()
    or exists (
      select 1 from public.users u
      where u.uid = (select auth.uid())
        and u.status = 'ACTIVE'
        and u.tenant_id = public.tenants.id
    )
  );

drop policy if exists "users_select_scoped" on public.users;
create policy "users_select_scoped" on public.users
  for select to authenticated
  using (
    public.users.uid = (select auth.uid())
    or private.current_user_tenant_admin(public.users.tenant_id)
  );
