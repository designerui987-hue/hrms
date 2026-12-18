-- ============================================================================
-- VetanOS Phase 2G.1 — Single-Company Installation, Bootstrap & Auth Lifecycle
-- ============================================================================

-- 1. Extend public.tenants with single-company installation metadata
alter table public.tenants
  add column if not exists official_email text,
  add column if not exists contact_phone text,
  add column if not exists address text,
  add column if not exists timezone text not null default 'Asia/Kolkata',
  add column if not exists workweek text not null default 'MON_FRI',
  add column if not exists fiscal_year_start_month integer not null default 4;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'tenants_fiscal_year_start_month_check'
      and conrelid = 'public.tenants'::regclass
  ) then
    alter table public.tenants
      add constraint tenants_fiscal_year_start_month_check
      check (fiscal_year_start_month between 1 and 12);
  end if;
end $$;

-- 2. Singleton installation_state table (server-only access via service_role/RPC)
create table if not exists public.installation_state (
  singleton_id boolean primary key default true check (singleton_id = true),
  status text not null default 'NOT_CONFIGURED'
    check (status in ('NOT_CONFIGURED', 'BOOTSTRAP_PENDING', 'CONFIGURED', 'RECOVERY_REQUIRED')),
  tenant_id text null references public.tenants(id),
  company_name text null,
  initial_admin_employee_id text null,
  initial_admin_email text null,
  initial_admin_uid uuid null references auth.users(id),
  bootstrap_token_hash text null,
  bootstrap_consumed_at timestamptz null,
  configured_at timestamptz null,
  last_error text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_installation_state_updated_at on public.installation_state;
create trigger trg_installation_state_updated_at
  before update on public.installation_state
  for each row execute function private.set_updated_at();

alter table public.installation_state enable row level security;
revoke all on table public.installation_state from public, anon, authenticated;
grant select, insert, update on table public.installation_state to service_role;

insert into public.installation_state (singleton_id, status)
values (true, 'NOT_CONFIGURED')
on conflict (singleton_id) do nothing;

-- Preserve pre-existing configured tenants (e.g., staging/CI) as CONFIGURED
do $$
declare
  v_existing_admin record;
begin
  select u.tenant_id, t.name, u.employee_id, u.email, u.uid
  into v_existing_admin
  from public.users u
  join public.tenants t on t.id = u.tenant_id
  where u.role in ('TENANT_ADMIN', 'TENANT_OWNER')
    and u.status = 'ACTIVE'
    and t.status = 'ACTIVE'
  order by u.created_at asc
  limit 1;

  if found then
    update public.installation_state
    set status = 'CONFIGURED',
        tenant_id = v_existing_admin.tenant_id,
        company_name = v_existing_admin.name,
        initial_admin_employee_id = v_existing_admin.employee_id,
        initial_admin_email = v_existing_admin.email,
        initial_admin_uid = v_existing_admin.uid,
        configured_at = coalesce(configured_at, now())
    where singleton_id = true
      and status = 'NOT_CONFIGURED';
  end if;
end $$;

-- 3. Pre-user append-only installation audit log (records bootstrap attempts without secrets)
create table if not exists public.installation_audit_logs (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  outcome text not null check (outcome in ('SUCCESS', 'DENIED', 'FAILED')),
  occurred_at timestamptz not null default now(),
  tenant_id text null,
  actor_email text null,
  reason_code text null,
  metadata jsonb not null default '{}'::jsonb
);

drop trigger if exists trg_installation_audit_logs_immutable on public.installation_audit_logs;
create trigger trg_installation_audit_logs_immutable
  before update or delete on public.installation_audit_logs
  for each row execute function private.prevent_audit_log_mutation();

alter table public.installation_audit_logs enable row level security;
revoke all on table public.installation_audit_logs from public, anon, authenticated;
grant select, insert on table public.installation_audit_logs to service_role;

-- 4. Atomic first-company bootstrap RPC (locked singleton transition)
create or replace function public.rpc_begin_company_bootstrap(
  p_tenant_id text,
  p_company_name text,
  p_official_email text,
  p_contact_phone text,
  p_address text,
  p_timezone text,
  p_workweek text,
  p_fiscal_year_start_month integer,
  p_admin_full_name text,
  p_admin_email text,
  p_admin_employee_id text,
  p_bootstrap_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.installation_state;
  v_clean_tenant_id text := lower(trim(coalesce(p_tenant_id, '')));
  v_clean_company_name text := trim(coalesce(p_company_name, ''));
  v_clean_official_email text := lower(trim(coalesce(p_official_email, '')));
  v_clean_admin_email text := lower(trim(coalesce(p_admin_email, '')));
  v_clean_admin_name text := trim(coalesce(p_admin_full_name, ''));
  v_clean_emp_id text := trim(coalesce(p_admin_employee_id, ''));
  v_first_name text;
  v_last_name text;
  v_name_parts text[];
  v_inv_id uuid;
begin
  if v_clean_tenant_id !~ '^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$' then
    raise exception 'INVALID_TENANT_ID';
  end if;
  if v_clean_company_name = '' or v_clean_admin_name = '' or v_clean_admin_email = '' then
    raise exception 'INVALID_BOOTSTRAP_PAYLOAD';
  end if;
  if v_clean_emp_id !~ '^[a-zA-Z0-9_-]{1,64}$' then
    raise exception 'INVALID_EMPLOYEE_ID';
  end if;
  if coalesce(trim(p_bootstrap_token_hash), '') = '' then
    raise exception 'INVALID_BOOTSTRAP_TOKEN';
  end if;

  select * into v_state
  from public.installation_state
  where singleton_id = true
  for update;

  if not found then
    insert into public.installation_state (singleton_id, status)
    values (true, 'NOT_CONFIGURED')
    returning * into v_state;
  end if;

  if v_state.status = 'CONFIGURED' then
    raise exception 'BOOTSTRAP_ALREADY_CONFIGURED';
  end if;

  -- Prevent replay of an already-consumed bootstrap token for a different tenant/admin
  if v_state.bootstrap_token_hash is not null
     and v_state.bootstrap_token_hash = p_bootstrap_token_hash
     and v_state.status = 'BOOTSTRAP_PENDING'
     and (v_state.tenant_id is distinct from v_clean_tenant_id or v_state.initial_admin_email is distinct from v_clean_admin_email) then
    raise exception 'BOOTSTRAP_TOKEN_REPLAYED';
  end if;

  -- Enforce single-company invariant
  if exists (select 1 from public.tenants where id <> v_clean_tenant_id) then
    raise exception 'SINGLE_COMPANY_CONSTRAINT';
  end if;

  insert into public.tenants (
    id, name, status, official_email, contact_phone, address, timezone, workweek, fiscal_year_start_month
  ) values (
    v_clean_tenant_id,
    v_clean_company_name,
    'ACTIVE',
    nullif(v_clean_official_email, ''),
    nullif(trim(coalesce(p_contact_phone, '')), ''),
    nullif(trim(coalesce(p_address, '')), ''),
    coalesce(nullif(trim(coalesce(p_timezone, '')), ''), 'Asia/Kolkata'),
    coalesce(nullif(trim(coalesce(p_workweek, '')), ''), 'MON_FRI'),
    coalesce(p_fiscal_year_start_month, 4)
  )
  on conflict (id) do update
    set name = excluded.name,
        official_email = excluded.official_email,
        contact_phone = excluded.contact_phone,
        address = excluded.address,
        timezone = excluded.timezone,
        workweek = excluded.workweek,
        fiscal_year_start_month = excluded.fiscal_year_start_month,
        status = 'ACTIVE';

  v_name_parts := regexp_split_to_array(v_clean_admin_name, '\s+');
  v_first_name := v_name_parts[1];
  if array_length(v_name_parts, 1) > 1 then
    v_last_name := array_to_string(v_name_parts[2:array_length(v_name_parts, 1)], ' ');
  else
    v_last_name := 'Admin';
  end if;

  insert into public.employees (
    tenant_id, employee_id, first_name, last_name, display_name, work_email,
    department, designation, joining_date, employment_type, employment_status, work_location
  ) values (
    v_clean_tenant_id,
    v_clean_emp_id,
    v_first_name,
    v_last_name,
    v_clean_admin_name,
    v_clean_admin_email,
    'Executive',
    'Tenant Administrator',
    current_date,
    'FULL_TIME',
    'ACTIVE',
    coalesce(nullif(trim(coalesce(p_address, '')), ''), 'Headquarters')
  )
  on conflict (tenant_id, employee_id) do update
    set first_name = excluded.first_name,
        last_name = excluded.last_name,
        display_name = excluded.display_name,
        work_email = excluded.work_email;

  -- Revoke any stale INVITED rows for other emails during recovery, then upsert current invitation
  update public.invitations
  set status = 'REVOKED',
      revoked_at = now()
  where tenant_id = v_clean_tenant_id
    and employee_id = v_clean_emp_id
    and status = 'INVITED'
    and lower(email) <> v_clean_admin_email;

  select id into v_inv_id
  from public.invitations
  where tenant_id = v_clean_tenant_id
    and employee_id = v_clean_emp_id
    and lower(email) = v_clean_admin_email
    and status = 'INVITED'
  limit 1;

  if v_inv_id is null then
    insert into public.invitations (
      tenant_id, employee_id, email, role, status, expires_at, sent_at, attempt_count
    ) values (
      v_clean_tenant_id,
      v_clean_emp_id,
      v_clean_admin_email,
      'TENANT_ADMIN',
      'INVITED',
      now() + interval '24 hours',
      now(),
      1
    )
    returning id into v_inv_id;
  else
    update public.invitations
    set expires_at = now() + interval '24 hours',
        sent_at = now(),
        attempt_count = attempt_count + 1,
        last_error_code = null
    where id = v_inv_id;
  end if;

  update public.installation_state
  set status = 'BOOTSTRAP_PENDING',
      tenant_id = v_clean_tenant_id,
      company_name = v_clean_company_name,
      initial_admin_employee_id = v_clean_emp_id,
      initial_admin_email = v_clean_admin_email,
      bootstrap_token_hash = p_bootstrap_token_hash,
      bootstrap_consumed_at = coalesce(bootstrap_consumed_at, now()),
      last_error = null
  where singleton_id = true;

  insert into public.installation_audit_logs (
    event_type, outcome, tenant_id, actor_email, metadata
  ) values (
    'COMPANY_BOOTSTRAP_STARTED',
    'SUCCESS',
    v_clean_tenant_id,
    v_clean_admin_email,
    jsonb_build_object('employeeId', v_clean_emp_id, 'invitationId', v_inv_id)
  );

  return jsonb_build_object(
    'status', 'BOOTSTRAP_PENDING',
    'tenantId', v_clean_tenant_id,
    'companyName', v_clean_company_name,
    'employeeId', v_clean_emp_id,
    'adminEmail', v_clean_admin_email,
    'invitationId', v_inv_id
  );
end;
$$;

revoke all on function public.rpc_begin_company_bootstrap(
  text, text, text, text, text, text, text, integer, text, text, text, text
) from public, anon, authenticated;
grant execute on function public.rpc_begin_company_bootstrap(
  text, text, text, text, text, text, text, integer, text, text, text, text
) to service_role;

-- 5. Bootstrap recovery marker RPC
create or replace function public.rpc_mark_bootstrap_recovery(
  p_error_code text,
  p_actor_email text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_state public.installation_state;
begin
  select * into v_state
  from public.installation_state
  where singleton_id = true
  for update;

  if not found or v_state.status = 'CONFIGURED' then
    return;
  end if;

  update public.installation_state
  set status = 'RECOVERY_REQUIRED',
      last_error = left(coalesce(nullif(trim(p_error_code), ''), 'BOOTSTRAP_FAILED'), 160)
  where singleton_id = true;

  insert into public.installation_audit_logs (
    event_type, outcome, tenant_id, actor_email, reason_code
  ) values (
    'COMPANY_BOOTSTRAP_RECOVERY_REQUIRED',
    'FAILED',
    v_state.tenant_id,
    nullif(lower(trim(coalesce(p_actor_email, ''))), ''),
    left(coalesce(nullif(trim(p_error_code), ''), 'BOOTSTRAP_FAILED'), 160)
  );
end;
$$;

revoke all on function public.rpc_mark_bootstrap_recovery(text, text) from public, anon, authenticated;
grant execute on function public.rpc_mark_bootstrap_recovery(text, text) to service_role;

-- 6. Extend atomic activation RPC to finalize BOOTSTRAP_PENDING -> CONFIGURED
create or replace function public.rpc_complete_employee_activation_atomic(
  p_auth_uid uuid,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clean_email text := lower(trim(coalesce(p_email, '')));
  v_existing_user public.users;
  v_inv public.invitations;
  v_tenant_status text;
  v_emp public.employees;
  v_display_name text;
  v_state public.installation_state;
begin
  if p_auth_uid is null or v_clean_email = '' then
    raise exception 'INVALID_ACTIVATION_IDENTITY';
  end if;

  select * into v_existing_user
  from public.users
  where uid = p_auth_uid;

  if found then
    return jsonb_build_object(
      'activated', false,
      'tenantId', v_existing_user.tenant_id,
      'employeeId', v_existing_user.employee_id,
      'role', v_existing_user.role
    );
  end if;

  if exists (select 1 from public.users where lower(email) = v_clean_email) then
    raise exception 'USER_EMAIL_ALREADY_ACTIVE';
  end if;

  select * into v_inv
  from public.invitations
  where lower(email) = v_clean_email
    and status = 'INVITED'
  order by created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'INVITATION_NOT_FOUND';
  end if;

  if v_inv.expires_at < now() then
    update public.invitations
    set status = 'EXPIRED'
    where id = v_inv.id;

    return jsonb_build_object(
      'activated', false,
      'expired', true,
      'invitationId', v_inv.id
    );
  end if;

  if v_inv.role = 'SUPER_ADMIN' then
    raise exception 'PLATFORM_ROLE_PROHIBITED';
  end if;

  select status into v_tenant_status
  from public.tenants
  where id = v_inv.tenant_id
  for share;

  if not found or v_tenant_status <> 'ACTIVE' then
    raise exception 'TENANT_INACTIVE';
  end if;

  select * into v_emp
  from public.employees
  where tenant_id = v_inv.tenant_id
    and employee_id = v_inv.employee_id
  for update;

  if not found then
    raise exception 'EMPLOYEE_NOT_FOUND';
  end if;

  if lower(trim(v_emp.work_email)) <> v_clean_email then
    raise exception 'INVITATION_EMAIL_MISMATCH';
  end if;

  if v_emp.user_uid is not null then
    raise exception 'EMPLOYEE_ALREADY_LINKED';
  end if;

  v_display_name := coalesce(nullif(trim(v_emp.display_name), ''), v_clean_email);

  insert into public.users (
    uid, email, display_name, tenant_id, employee_id, role, status
  ) values (
    p_auth_uid, v_clean_email, v_display_name, v_inv.tenant_id, v_inv.employee_id, v_inv.role, 'ACTIVE'
  );

  update public.employees
  set user_uid = p_auth_uid
  where id = v_emp.id
    and tenant_id = v_inv.tenant_id;

  update public.invitations
  set status = 'ACCEPTED',
      accepted_at = now()
  where id = v_inv.id;

  -- Finalize single-company bootstrap when the initial TENANT_ADMIN activates
  select * into v_state
  from public.installation_state
  where singleton_id = true
  for update;

  if found
     and v_state.status in ('BOOTSTRAP_PENDING', 'RECOVERY_REQUIRED')
     and v_state.tenant_id = v_inv.tenant_id
     and v_inv.role = 'TENANT_ADMIN'
     and lower(coalesce(v_state.initial_admin_email, '')) = v_clean_email then
    update public.installation_state
    set status = 'CONFIGURED',
        initial_admin_uid = p_auth_uid,
        configured_at = now(),
        last_error = null
    where singleton_id = true;

    insert into public.audit_logs (
      tenant_id, event_type, outcome, actor_uid, actor_role, actor_employee_id,
      target_resource_type, target_resource_id, target_employee_id, metadata
    ) values (
      v_inv.tenant_id,
      'COMPANY_INSTALLATION_CONFIGURED',
      'SUCCESS',
      p_auth_uid,
      v_inv.role,
      v_inv.employee_id,
      'installation_state',
      v_inv.tenant_id,
      v_inv.employee_id,
      jsonb_build_object('invitationId', v_inv.id)
    );
  end if;

  insert into public.audit_logs (
    tenant_id, event_type, outcome, actor_uid, actor_role, actor_employee_id,
    target_resource_type, target_resource_id, target_employee_id, metadata
  ) values (
    v_inv.tenant_id,
    'EMPLOYEE_INVITATION_ACCEPTED',
    'SUCCESS',
    p_auth_uid,
    v_inv.role,
    v_inv.employee_id,
    'invitations',
    v_inv.id::text,
    v_inv.employee_id,
    jsonb_build_object('role', v_inv.role)
  );

  return jsonb_build_object(
    'activated', true,
    'tenantId', v_inv.tenant_id,
    'employeeId', v_inv.employee_id,
    'role', v_inv.role
  );
end;
$$;

revoke all on function public.rpc_complete_employee_activation_atomic(uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_complete_employee_activation_atomic(uuid, text) to service_role;

-- 7. Last active TENANT_ADMIN protection guard
create or replace function public.rpc_guard_account_status_change(
  p_tenant_id text,
  p_target_uid uuid,
  p_next_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target public.users;
  v_remaining_admins integer;
begin
  select * into v_target
  from public.users
  where uid = p_target_uid
    and tenant_id = p_tenant_id
  for update;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if p_next_status <> 'ACTIVE'
     and v_target.role in ('TENANT_ADMIN', 'TENANT_OWNER')
     and v_target.status = 'ACTIVE' then
    perform 1
    from public.users
    where tenant_id = p_tenant_id
      and role in ('TENANT_ADMIN', 'TENANT_OWNER')
      and status = 'ACTIVE'
    for update;

    select count(*)::int into v_remaining_admins
    from public.users
    where tenant_id = p_tenant_id
      and role in ('TENANT_ADMIN', 'TENANT_OWNER')
      and status = 'ACTIVE'
      and uid <> p_target_uid;

    if v_remaining_admins < 1 then
      raise exception 'LAST_TENANT_ADMIN_PROTECTED';
    end if;
  end if;

  update public.users
  set status = p_next_status
  where uid = p_target_uid
    and tenant_id = p_tenant_id;

  return jsonb_build_object(
    'uid', v_target.uid,
    'previousStatus', v_target.status,
    'status', p_next_status,
    'role', v_target.role,
    'employeeId', v_target.employee_id,
    'email', v_target.email,
    'displayName', v_target.display_name
  );
end;
$$;

revoke all on function public.rpc_guard_account_status_change(text, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_guard_account_status_change(text, uuid, text) to service_role;
