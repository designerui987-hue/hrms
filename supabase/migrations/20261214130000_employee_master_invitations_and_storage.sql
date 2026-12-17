-- ============================================================================
-- VetanOS Phase 2B — Migration 2: Employee Master, Invitations & Storage
-- Recovers: public.employees, public.invitations,
-- private.owns_employee_record(text, text), and profile-photos Storage RLS.
-- ============================================================================

-- 1. Employees Master Table
create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  user_uid uuid null references public.users(uid) on delete set null,
  first_name text not null,
  last_name text not null,
  display_name text not null,
  preferred_name text null,
  work_email text not null,
  personal_email text null,
  phone text null,
  address text null,
  emergency_contact text null,
  photo_path text null,
  department text not null,
  designation text not null,
  manager_id text null,
  joining_date date not null,
  employment_type text not null default 'FULL_TIME'
    check (employment_type in ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN')),
  employment_status text not null default 'ACTIVE'
    check (employment_status in ('ACTIVE', 'PROBATION', 'ON_NOTICE', 'ON_LEAVE', 'INACTIVE', 'EXITED')),
  work_location text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id),
  unique (tenant_id, work_email),
  check (manager_id is null or manager_id <> employee_id)
);

create index if not exists idx_employees_tenant_manager
  on public.employees (tenant_id, manager_id);
create index if not exists idx_employees_tenant_status_dept
  on public.employees (tenant_id, employment_status, department);
create index if not exists idx_employees_user_uid
  on public.employees (user_uid);

drop trigger if exists trg_employees_updated_at on public.employees;
create trigger trg_employees_updated_at
  before update on public.employees
  for each row execute function private.set_updated_at();

-- 2. Employee Invitations
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  email text not null,
  role text not null check (role in (
    'TENANT_OWNER',
    'TENANT_ADMIN',
    'HR_ADMIN',
    'HR_EXECUTIVE',
    'MANAGER',
    'PAYROLL_ADMIN',
    'PAYROLL_REVIEWER',
    'EMPLOYEE'
  )),
  status text not null default 'INVITED'
    check (status in ('INVITED', 'ACCEPTED', 'REVOKED', 'EXPIRED', 'FAILED')),
  expires_at timestamptz not null,
  sent_at timestamptz null,
  attempt_count integer not null default 1 check (attempt_count >= 1),
  accepted_at timestamptz null,
  revoked_at timestamptz null,
  last_error_code text null,
  invited_by_uid uuid null references public.users(uid) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_invitations_tenant_status
  on public.invitations (tenant_id, status, created_at desc);
create index if not exists idx_invitations_email_status
  on public.invitations (email, status);

drop trigger if exists trg_invitations_updated_at on public.invitations;
create trigger trg_invitations_updated_at
  before update on public.invitations
  for each row execute function private.set_updated_at();

-- 3. Employee Ownership Helper
create or replace function private.owns_employee_record(target_tenant text, target_employee_id text)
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
      and u.employee_id = target_employee_id
  );
$$;

revoke all on function private.owns_employee_record(text, text) from public;
grant execute on function private.owns_employee_record(text, text) to authenticated;

-- 4. RLS & Least-Privilege Grants
alter table public.employees enable row level security;
alter table public.invitations enable row level security;

revoke all on table public.employees, public.invitations from anon, public;
grant select on table public.employees, public.invitations to authenticated;

drop policy if exists "employees_select_scoped" on public.employees;
create policy "employees_select_scoped" on public.employees
  for select to authenticated
  using (
    private.owns_employee_record(public.employees.tenant_id, public.employees.employee_id)
    or private.current_user_tenant_admin(public.employees.tenant_id)
    or exists (
      select 1
      from public.users u
      join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid())
        and u.status = 'ACTIVE'
        and t.status = 'ACTIVE'
        and u.tenant_id = public.employees.tenant_id
        and (
          u.role in ('HR_EXECUTIVE', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER')
          or (u.role = 'MANAGER' and public.employees.manager_id = u.employee_id)
        )
    )
  );

drop policy if exists "invitations_select_hr" on public.invitations;
create policy "invitations_select_hr" on public.invitations
  for select to authenticated
  using (private.current_user_tenant_admin(tenant_id));

-- 5. Storage Bucket & Tenant/Employee-Scoped Object Policies (profile-photos)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-photos',
  'profile-photos',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do nothing;

drop policy if exists "profile_photos_select_scoped" on storage.objects;
create policy "profile_photos_select_scoped" on storage.objects
  for select to authenticated
  using (
    storage.objects.bucket_id = 'profile-photos'
    and split_part(storage.objects.name, '/', 1) = 'tenants'
    and split_part(storage.objects.name, '/', 3) = 'employees'
    and split_part(storage.objects.name, '/', 5) = 'profile'
    and exists (
      select 1
      from public.users u
      join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid())
        and u.status = 'ACTIVE'
        and t.status = 'ACTIVE'
        and u.role <> 'SUPER_ADMIN'
        and split_part(storage.objects.name, '/', 2) = u.tenant_id
    )
  );

drop policy if exists "profile_photos_insert_own" on storage.objects;
create policy "profile_photos_insert_own" on storage.objects
  for insert to authenticated
  with check (
    storage.objects.bucket_id = 'profile-photos'
    and split_part(storage.objects.name, '/', 1) = 'tenants'
    and split_part(storage.objects.name, '/', 3) = 'employees'
    and split_part(storage.objects.name, '/', 5) = 'profile'
    and exists (
      select 1
      from public.users u
      join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid())
        and u.status = 'ACTIVE'
        and t.status = 'ACTIVE'
        and u.role <> 'SUPER_ADMIN'
        and split_part(storage.objects.name, '/', 2) = u.tenant_id
        and split_part(storage.objects.name, '/', 4) = u.employee_id
    )
  );

drop policy if exists "profile_photos_update_own" on storage.objects;
create policy "profile_photos_update_own" on storage.objects
  for update to authenticated
  using (
    storage.objects.bucket_id = 'profile-photos'
    and split_part(storage.objects.name, '/', 1) = 'tenants'
    and split_part(storage.objects.name, '/', 3) = 'employees'
    and split_part(storage.objects.name, '/', 5) = 'profile'
    and exists (
      select 1
      from public.users u
      join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid())
        and u.status = 'ACTIVE'
        and t.status = 'ACTIVE'
        and u.role <> 'SUPER_ADMIN'
        and split_part(storage.objects.name, '/', 2) = u.tenant_id
        and split_part(storage.objects.name, '/', 4) = u.employee_id
    )
  )
  with check (
    storage.objects.bucket_id = 'profile-photos'
    and split_part(storage.objects.name, '/', 1) = 'tenants'
    and split_part(storage.objects.name, '/', 3) = 'employees'
    and split_part(storage.objects.name, '/', 5) = 'profile'
    and exists (
      select 1
      from public.users u
      join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid())
        and u.status = 'ACTIVE'
        and t.status = 'ACTIVE'
        and u.role <> 'SUPER_ADMIN'
        and split_part(storage.objects.name, '/', 2) = u.tenant_id
        and split_part(storage.objects.name, '/', 4) = u.employee_id
    )
  );

drop policy if exists "profile_photos_delete_own" on storage.objects;
create policy "profile_photos_delete_own" on storage.objects
  for delete to authenticated
  using (
    storage.objects.bucket_id = 'profile-photos'
    and split_part(storage.objects.name, '/', 1) = 'tenants'
    and split_part(storage.objects.name, '/', 3) = 'employees'
    and split_part(storage.objects.name, '/', 5) = 'profile'
    and exists (
      select 1
      from public.users u
      join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid())
        and u.status = 'ACTIVE'
        and t.status = 'ACTIVE'
        and u.role <> 'SUPER_ADMIN'
        and split_part(storage.objects.name, '/', 2) = u.tenant_id
        and split_part(storage.objects.name, '/', 4) = u.employee_id
    )
  );
