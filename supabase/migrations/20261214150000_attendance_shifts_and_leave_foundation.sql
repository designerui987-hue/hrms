-- ============================================================================
-- VetanOS Phase 2B — Migration 4: Attendance, Shifts & Leave Foundation
-- Recovers: shifts, employee_shift_assignments, attendance_records,
-- attendance_corrections, attendance_approval_history, leave_types,
-- leave_policies, tenant_holidays, leave_balances, leave_requests,
-- leave_balance_ledger, leave_approval_history, and atomic Leave RPCs.
-- ============================================================================

-- 1. Shifts & Shift Assignments
create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  code text not null,
  name text not null,
  start_time_ist text not null default '09:30' check (start_time_ist ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  end_time_ist text not null default '18:30' check (end_time_ist ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  grace_minutes integer not null default 15 check (grace_minutes >= 0 and grace_minutes <= 180),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create table if not exists public.employee_shift_assignments (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  shift_id uuid not null references public.shifts(id) on delete restrict,
  effective_from date not null,
  effective_to date null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, employee_id) references public.employees(tenant_id, employee_id) on delete cascade
);

create index if not exists idx_emp_shift_tenant_emp on public.employee_shift_assignments (tenant_id, employee_id, effective_from desc);

-- 2. Attendance Records, Corrections & Approval History
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  attendance_id text not null unique,
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  user_uid uuid not null references public.users(uid),
  shift_id uuid null references public.shifts(id) on delete set null,
  work_date date not null,
  check_in_at timestamptz null,
  check_out_at timestamptz null,
  worked_minutes integer not null default 0 check (worked_minutes >= 0),
  attendance_status text not null check (attendance_status in ('PRESENT', 'LATE', 'HALF_DAY', 'ABSENT', 'ON_LEAVE', 'HOLIDAY')),
  check_in_state text not null default 'NOT_CHECKED_IN'
    check (check_in_state in ('NOT_CHECKED_IN', 'CHECKED_IN', 'CHECKED_OUT')),
  is_late boolean not null default false,
  is_early_departure boolean not null default false,
  source text not null default 'WEB_SELF_SERVICE',
  latest_correction_id text null,
  latest_correction_status text null,
  check_in_idempotency_key text null,
  check_out_idempotency_key text null,
  created_by_uid uuid not null references public.users(uid),
  updated_by_uid uuid not null references public.users(uid),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id, work_date)
);

create index if not exists idx_attendance_tenant_date on public.attendance_records (tenant_id, work_date desc, employee_id);

create table if not exists public.attendance_corrections (
  id uuid primary key default gen_random_uuid(),
  correction_id text not null unique,
  attendance_id text not null,
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  requester_uid uuid not null references public.users(uid),
  work_date date not null,
  original_snapshot jsonb not null,
  requested_check_in_at timestamptz not null,
  requested_check_out_at timestamptz not null,
  requested_status text not null check (requested_status in ('PRESENT', 'LATE', 'HALF_DAY')),
  reason text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED')),
  reviewed_by_uid uuid null references public.users(uid),
  reviewed_by_role text null,
  reviewed_at timestamptz null,
  review_reason text null,
  applied_snapshot jsonb null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_att_corr_tenant_status on public.attendance_corrections (tenant_id, status, work_date desc);

create table if not exists public.attendance_approval_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  correction_id text not null references public.attendance_corrections(correction_id) on delete cascade,
  actor_uid uuid not null references public.users(uid),
  actor_role text not null,
  action text not null check (action in ('SUBMITTED', 'APPROVED', 'REJECTED')),
  comment text null,
  created_at timestamptz not null default now()
);

create index if not exists idx_att_hist_corr on public.attendance_approval_history (tenant_id, correction_id, created_at desc);

-- 3. Leave Types, Policies, Holidays, Balances, Requests, Ledger & Approval History
create table if not exists public.leave_types (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  code text not null check (code ~ '^[A-Z0-9_]{2,16}$'),
  name text not null,
  allow_half_day boolean not null default true,
  allow_negative_balance boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create table if not exists public.leave_policies (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  leave_type_code text not null,
  effective_from date not null,
  effective_to date null,
  annual_entitlement numeric(6,2) not null default 0 check (annual_entitlement >= 0),
  carry_forward_max numeric(6,2) not null default 0 check (carry_forward_max >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (tenant_id, leave_type_code) references public.leave_types(tenant_id, code) on delete cascade
);

create table if not exists public.tenant_holidays (
  id uuid primary key default gen_random_uuid(),
  holiday_id text not null unique,
  tenant_id text not null references public.tenants(id),
  date date not null,
  name text not null,
  state text not null default 'ALL',
  optional boolean not null default false,
  created_by_uid uuid not null references public.users(uid),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, date)
);

create table if not exists public.leave_balances (
  id uuid primary key default gen_random_uuid(),
  balance_id text not null unique,
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  leave_year integer not null check (leave_year >= 2020 and leave_year <= 2100),
  entitlements jsonb not null default '{}'::jsonb,
  updated_by_uid uuid not null references public.users(uid),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id, leave_year)
);

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  leave_id text not null unique,
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  requester_uid uuid not null references public.users(uid),
  leave_type text not null,
  from_date date not null,
  to_date date not null,
  day_unit text not null default 'FULL_DAY' check (day_unit in ('FULL_DAY', 'HALF_DAY')),
  half_day_session text null check (half_day_session is null or half_day_session in ('FIRST_HALF', 'SECOND_HALF')),
  days numeric(5,2) not null check (days > 0),
  leave_year integer not null,
  reason text not null,
  status text not null default 'PENDING' check (status in ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  reviewed_by_uid uuid null references public.users(uid),
  reviewed_by_role text null,
  reviewed_at timestamptz null,
  review_comment text null,
  cancelled_by_uid uuid null references public.users(uid),
  cancelled_at timestamptz null,
  cancellation_reason text null,
  idempotency_key text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (to_date >= from_date),
  unique (tenant_id, idempotency_key)
);

create index if not exists idx_leave_req_tenant_emp on public.leave_requests (tenant_id, employee_id, from_date desc);
create index if not exists idx_leave_req_tenant_status on public.leave_requests (tenant_id, status, from_date desc);

create table if not exists public.leave_balance_ledger (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  employee_id text not null,
  leave_year integer not null,
  leave_type text not null,
  leave_id text null references public.leave_requests(leave_id) on delete set null,
  delta_days numeric(6,2) not null,
  action text not null check (action in ('ENTITLEMENT_SET', 'APPLIED_HOLD', 'APPROVED_DEDUCT', 'REJECTED_RELEASE', 'CANCELLED_RESTORE')),
  actor_uid uuid not null references public.users(uid),
  created_at timestamptz not null default now()
);

create index if not exists idx_leave_ledger_emp on public.leave_balance_ledger (tenant_id, employee_id, leave_year, created_at desc);

create table if not exists public.leave_approval_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  leave_id text not null references public.leave_requests(leave_id) on delete cascade,
  actor_uid uuid not null references public.users(uid),
  actor_role text not null,
  action text not null check (action in ('APPLIED', 'APPROVED', 'REJECTED', 'CANCELLED')),
  comment text null,
  created_at timestamptz not null default now()
);

-- 4. Updated_at Triggers
drop trigger if exists trg_shifts_updated_at on public.shifts;
create trigger trg_shifts_updated_at before update on public.shifts for each row execute function private.set_updated_at();
drop trigger if exists trg_emp_shift_updated_at on public.employee_shift_assignments;
create trigger trg_emp_shift_updated_at before update on public.employee_shift_assignments for each row execute function private.set_updated_at();
drop trigger if exists trg_attendance_records_updated_at on public.attendance_records;
create trigger trg_attendance_records_updated_at before update on public.attendance_records for each row execute function private.set_updated_at();
drop trigger if exists trg_attendance_corrections_updated_at on public.attendance_corrections;
create trigger trg_attendance_corrections_updated_at before update on public.attendance_corrections for each row execute function private.set_updated_at();
drop trigger if exists trg_leave_types_updated_at on public.leave_types;
create trigger trg_leave_types_updated_at before update on public.leave_types for each row execute function private.set_updated_at();
drop trigger if exists trg_leave_policies_updated_at on public.leave_policies;
create trigger trg_leave_policies_updated_at before update on public.leave_policies for each row execute function private.set_updated_at();
drop trigger if exists trg_tenant_holidays_updated_at on public.tenant_holidays;
create trigger trg_tenant_holidays_updated_at before update on public.tenant_holidays for each row execute function private.set_updated_at();
drop trigger if exists trg_leave_balances_updated_at on public.leave_balances;
create trigger trg_leave_balances_updated_at before update on public.leave_balances for each row execute function private.set_updated_at();
drop trigger if exists trg_leave_requests_updated_at on public.leave_requests;
create trigger trg_leave_requests_updated_at before update on public.leave_requests for each row execute function private.set_updated_at();

-- 5. Atomic Leave RPCs (service_role only)
create or replace function public.rpc_apply_leave_atomic(
  p_tenant_id text,
  p_employee_id text,
  p_requester_uid uuid,
  p_leave_type text,
  p_from_date date,
  p_to_date date,
  p_day_unit text,
  p_half_day_session text,
  p_days numeric,
  p_leave_year integer,
  p_reason text,
  p_idempotency_key text default null,
  p_allow_negative boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.leave_requests;
  v_bal public.leave_balances;
  v_entry jsonb;
  v_allocated numeric;
  v_used numeric;
  v_pending numeric;
  v_available numeric;
  v_leave_id text;
  v_inserted public.leave_requests;
  v_updated_bal public.leave_balances;
begin
  if not exists (
    select 1 from public.users u
    where u.uid = p_requester_uid
      and u.tenant_id = p_tenant_id
      and u.employee_id = p_employee_id
      and u.status = 'ACTIVE'
  ) then
    raise exception 'UNAUTHORIZED_ACTOR: Requester is not an active member of tenant %', p_tenant_id;
  end if;

  if p_idempotency_key is not null then
    select * into v_existing
    from public.leave_requests
    where tenant_id = p_tenant_id and idempotency_key = p_idempotency_key;
    if found then
      select * into v_bal
      from public.leave_balances
      where tenant_id = p_tenant_id and employee_id = p_employee_id and leave_year = p_leave_year;
      return jsonb_build_object('request', to_jsonb(v_existing), 'balance', to_jsonb(v_bal), 'idempotentReplay', true);
    end if;
  end if;

  select * into v_bal
  from public.leave_balances
  where tenant_id = p_tenant_id and employee_id = p_employee_id and leave_year = p_leave_year
  for update;

  if not found or not (v_bal.entitlements ? p_leave_type) then
    raise exception 'LEAVE_BALANCE_NOT_CONFIGURED: Leave entitlement not configured for % in %', p_leave_type, p_leave_year;
  end if;

  if exists (
    select 1 from public.leave_requests lr
    where lr.tenant_id = p_tenant_id
      and lr.employee_id = p_employee_id
      and lr.status in ('PENDING', 'APPROVED')
      and daterange(lr.from_date, lr.to_date, '[]') && daterange(p_from_date, p_to_date, '[]')
  ) then
    raise exception 'OVERLAPPING_LEAVE_REQUEST: Overlapping leave request exists';
  end if;

  v_entry := v_bal.entitlements -> p_leave_type;
  v_allocated := coalesce((v_entry ->> 'allocated')::numeric, 0);
  v_used := coalesce((v_entry ->> 'used')::numeric, 0);
  v_pending := coalesce((v_entry ->> 'pending')::numeric, 0);
  v_available := v_allocated - v_used - v_pending;

  if not p_allow_negative and v_available < p_days then
    raise exception 'INSUFFICIENT_LEAVE_BALANCE: Available % < requested %', v_available, p_days;
  end if;

  v_pending := v_pending + p_days;
  v_available := v_allocated - v_used - v_pending;

  update public.leave_balances
  set entitlements = jsonb_set(
        entitlements,
        array[p_leave_type],
        jsonb_build_object('allocated', v_allocated, 'used', v_used, 'pending', v_pending, 'available', v_available)
      ),
      updated_by_uid = p_requester_uid
  where id = v_bal.id
  returning * into v_updated_bal;

  v_leave_id := 'lv_' || replace(gen_random_uuid()::text, '-', '');
  insert into public.leave_requests (
    leave_id, tenant_id, employee_id, requester_uid, leave_type,
    from_date, to_date, day_unit, half_day_session, days, leave_year,
    reason, status, idempotency_key
  )
  values (
    v_leave_id, p_tenant_id, p_employee_id, p_requester_uid, p_leave_type,
    p_from_date, p_to_date, p_day_unit, p_half_day_session, p_days, p_leave_year,
    p_reason, 'PENDING', p_idempotency_key
  )
  returning * into v_inserted;

  insert into public.leave_balance_ledger (tenant_id, employee_id, leave_year, leave_type, leave_id, delta_days, action, actor_uid)
  values (p_tenant_id, p_employee_id, p_leave_year, p_leave_type, v_leave_id, -p_days, 'APPLIED_HOLD', p_requester_uid);

  insert into public.leave_approval_history (tenant_id, leave_id, actor_uid, actor_role, action, comment)
  values (p_tenant_id, v_leave_id, p_requester_uid, 'EMPLOYEE', 'APPLIED', p_reason);

  return jsonb_build_object('request', to_jsonb(v_inserted), 'balance', to_jsonb(v_updated_bal), 'idempotentReplay', false);
end;
$$;

create or replace function public.rpc_review_leave_atomic(
  p_tenant_id text,
  p_leave_id text,
  p_reviewer_uid uuid,
  p_reviewer_role text,
  p_decision text,
  p_comment text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.leave_requests;
  v_bal public.leave_balances;
  v_entry jsonb;
  v_allocated numeric;
  v_used numeric;
  v_pending numeric;
  v_available numeric;
  v_updated_req public.leave_requests;
  v_updated_bal public.leave_balances;
begin
  if p_decision not in ('APPROVED', 'REJECTED') then
    raise exception 'INVALID_LEAVE_STATE_TRANSITION: Invalid decision %', p_decision;
  end if;

  select * into v_req
  from public.leave_requests
  where tenant_id = p_tenant_id and leave_id = p_leave_id
  for update;

  if not found or v_req.status <> 'PENDING' then
    raise exception 'INVALID_LEAVE_STATE_TRANSITION: Leave request is not PENDING';
  end if;

  if p_reviewer_uid = v_req.requester_uid then
    raise exception 'SELF_APPROVAL_PROHIBITED: Reviewer cannot approve or reject own leave request';
  end if;

  select * into v_bal
  from public.leave_balances
  where tenant_id = p_tenant_id and employee_id = v_req.employee_id and leave_year = v_req.leave_year
  for update;

  if found and (v_bal.entitlements ? v_req.leave_type) then
    v_entry := v_bal.entitlements -> v_req.leave_type;
    v_allocated := coalesce((v_entry ->> 'allocated')::numeric, 0);
    v_used := coalesce((v_entry ->> 'used')::numeric, 0);
    v_pending := greatest(0, coalesce((v_entry ->> 'pending')::numeric, 0) - v_req.days);
    if p_decision = 'APPROVED' then
      v_used := v_used + v_req.days;
    end if;
    v_available := v_allocated - v_used - v_pending;

    update public.leave_balances
    set entitlements = jsonb_set(
          entitlements,
          array[v_req.leave_type],
          jsonb_build_object('allocated', v_allocated, 'used', v_used, 'pending', v_pending, 'available', v_available)
        ),
        updated_by_uid = p_reviewer_uid
    where id = v_bal.id
    returning * into v_updated_bal;
  end if;

  update public.leave_requests
  set status = p_decision,
      reviewed_by_uid = p_reviewer_uid,
      reviewed_by_role = p_reviewer_role,
      reviewed_at = now(),
      review_comment = p_comment
  where id = v_req.id
  returning * into v_updated_req;

  insert into public.leave_balance_ledger (tenant_id, employee_id, leave_year, leave_type, leave_id, delta_days, action, actor_uid)
  values (
    p_tenant_id, v_req.employee_id, v_req.leave_year, v_req.leave_type, p_leave_id,
    case when p_decision = 'APPROVED' then 0 else v_req.days end,
    case when p_decision = 'APPROVED' then 'APPROVED_DEDUCT' else 'REJECTED_RELEASE' end,
    p_reviewer_uid
  );

  insert into public.leave_approval_history (tenant_id, leave_id, actor_uid, actor_role, action, comment)
  values (p_tenant_id, p_leave_id, p_reviewer_uid, p_reviewer_role, p_decision, p_comment);

  return jsonb_build_object('request', to_jsonb(v_updated_req), 'balance', to_jsonb(v_updated_bal));
end;
$$;

create or replace function public.rpc_cancel_leave_atomic(
  p_tenant_id text,
  p_leave_id text,
  p_actor_uid uuid,
  p_actor_role text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.leave_requests;
  v_bal public.leave_balances;
  v_entry jsonb;
  v_allocated numeric;
  v_used numeric;
  v_pending numeric;
  v_available numeric;
  v_updated_req public.leave_requests;
  v_updated_bal public.leave_balances;
begin
  select * into v_req
  from public.leave_requests
  where tenant_id = p_tenant_id and leave_id = p_leave_id
  for update;

  if not found or v_req.status not in ('PENDING', 'APPROVED') then
    raise exception 'INVALID_LEAVE_STATE_TRANSITION: Only PENDING or APPROVED leave can be cancelled';
  end if;

  select * into v_bal
  from public.leave_balances
  where tenant_id = p_tenant_id and employee_id = v_req.employee_id and leave_year = v_req.leave_year
  for update;

  if found and (v_bal.entitlements ? v_req.leave_type) then
    v_entry := v_bal.entitlements -> v_req.leave_type;
    v_allocated := coalesce((v_entry ->> 'allocated')::numeric, 0);
    v_used := coalesce((v_entry ->> 'used')::numeric, 0);
    v_pending := coalesce((v_entry ->> 'pending')::numeric, 0);
    if v_req.status = 'PENDING' then
      v_pending := greatest(0, v_pending - v_req.days);
    else
      v_used := greatest(0, v_used - v_req.days);
    end if;
    v_available := v_allocated - v_used - v_pending;

    update public.leave_balances
    set entitlements = jsonb_set(
          entitlements,
          array[v_req.leave_type],
          jsonb_build_object('allocated', v_allocated, 'used', v_used, 'pending', v_pending, 'available', v_available)
        ),
        updated_by_uid = p_actor_uid
    where id = v_bal.id
    returning * into v_updated_bal;
  end if;

  update public.leave_requests
  set status = 'CANCELLED',
      cancelled_by_uid = p_actor_uid,
      cancelled_at = now(),
      cancellation_reason = p_reason
  where id = v_req.id
  returning * into v_updated_req;

  insert into public.leave_balance_ledger (tenant_id, employee_id, leave_year, leave_type, leave_id, delta_days, action, actor_uid)
  values (p_tenant_id, v_req.employee_id, v_req.leave_year, v_req.leave_type, p_leave_id, v_req.days, 'CANCELLED_RESTORE', p_actor_uid);

  insert into public.leave_approval_history (tenant_id, leave_id, actor_uid, actor_role, action, comment)
  values (p_tenant_id, p_leave_id, p_actor_uid, p_actor_role, 'CANCELLED', p_reason);

  return jsonb_build_object('request', to_jsonb(v_updated_req), 'balance', to_jsonb(v_updated_bal));
end;
$$;

revoke all on function public.rpc_apply_leave_atomic(text, text, uuid, text, date, date, text, text, numeric, integer, text, text, boolean) from public, anon, authenticated;
grant execute on function public.rpc_apply_leave_atomic(text, text, uuid, text, date, date, text, text, numeric, integer, text, text, boolean) to service_role;

revoke all on function public.rpc_review_leave_atomic(text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_review_leave_atomic(text, text, uuid, text, text, text) to service_role;

revoke all on function public.rpc_cancel_leave_atomic(text, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.rpc_cancel_leave_atomic(text, text, uuid, text, text) to service_role;

-- 6. RLS & Least-Privilege Grants
alter table public.shifts enable row level security;
alter table public.employee_shift_assignments enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_corrections enable row level security;
alter table public.attendance_approval_history enable row level security;
alter table public.leave_types enable row level security;
alter table public.leave_policies enable row level security;
alter table public.tenant_holidays enable row level security;
alter table public.leave_balances enable row level security;
alter table public.leave_requests enable row level security;
alter table public.leave_balance_ledger enable row level security;
alter table public.leave_approval_history enable row level security;

revoke all on table
  public.shifts, public.employee_shift_assignments, public.attendance_records,
  public.attendance_corrections, public.attendance_approval_history,
  public.leave_types, public.leave_policies, public.tenant_holidays,
  public.leave_balances, public.leave_requests, public.leave_balance_ledger,
  public.leave_approval_history
from anon, public;

grant select on table
  public.shifts, public.employee_shift_assignments, public.attendance_records,
  public.attendance_corrections, public.attendance_approval_history,
  public.leave_types, public.leave_policies, public.tenant_holidays,
  public.leave_balances, public.leave_requests, public.leave_balance_ledger,
  public.leave_approval_history
to authenticated;

-- Tenant-wide read policies for config tables
drop policy if exists "shifts_select_tenant" on public.shifts;
create policy "shifts_select_tenant" on public.shifts for select to authenticated
  using (exists (
    select 1 from public.users u join public.tenants t on t.id = u.tenant_id
    where u.uid = (select auth.uid()) and u.status = 'ACTIVE' and t.status = 'ACTIVE'
      and u.tenant_id = public.shifts.tenant_id and u.role <> 'SUPER_ADMIN'
  ));

drop policy if exists "leave_types_select_tenant" on public.leave_types;
create policy "leave_types_select_tenant" on public.leave_types for select to authenticated
  using (exists (
    select 1 from public.users u join public.tenants t on t.id = u.tenant_id
    where u.uid = (select auth.uid()) and u.status = 'ACTIVE' and t.status = 'ACTIVE'
      and u.tenant_id = public.leave_types.tenant_id and u.role <> 'SUPER_ADMIN'
  ));

drop policy if exists "leave_policies_select_tenant" on public.leave_policies;
create policy "leave_policies_select_tenant" on public.leave_policies for select to authenticated
  using (exists (
    select 1 from public.users u join public.tenants t on t.id = u.tenant_id
    where u.uid = (select auth.uid()) and u.status = 'ACTIVE' and t.status = 'ACTIVE'
      and u.tenant_id = public.leave_policies.tenant_id and u.role <> 'SUPER_ADMIN'
  ));

drop policy if exists "tenant_holidays_select_tenant" on public.tenant_holidays;
create policy "tenant_holidays_select_tenant" on public.tenant_holidays for select to authenticated
  using (exists (
    select 1 from public.users u join public.tenants t on t.id = u.tenant_id
    where u.uid = (select auth.uid()) and u.status = 'ACTIVE' and t.status = 'ACTIVE'
      and u.tenant_id = public.tenant_holidays.tenant_id and u.role <> 'SUPER_ADMIN'
  ));

-- Employee-scoped + Manager + HR/Payroll policies
drop policy if exists "emp_shift_select_scoped" on public.employee_shift_assignments;
create policy "emp_shift_select_scoped" on public.employee_shift_assignments for select to authenticated
  using (
    private.owns_employee_record(public.employee_shift_assignments.tenant_id, public.employee_shift_assignments.employee_id)
    or private.current_user_tenant_admin(public.employee_shift_assignments.tenant_id)
  );

drop policy if exists "attendance_select_scoped" on public.attendance_records;
create policy "attendance_select_scoped" on public.attendance_records for select to authenticated
  using (
    private.owns_employee_record(public.attendance_records.tenant_id, public.attendance_records.employee_id)
    or private.current_user_tenant_admin(public.attendance_records.tenant_id)
    or exists (
      select 1 from public.users u join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid()) and u.status = 'ACTIVE' and t.status = 'ACTIVE'
        and u.tenant_id = public.attendance_records.tenant_id
        and (
          u.role in ('HR_EXECUTIVE', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER')
          or (u.role = 'MANAGER' and exists (
            select 1 from public.employees e
            where e.tenant_id = public.attendance_records.tenant_id
              and e.employee_id = public.attendance_records.employee_id
              and e.manager_id = u.employee_id
          ))
        )
    )
  );

drop policy if exists "att_corr_select_scoped" on public.attendance_corrections;
create policy "att_corr_select_scoped" on public.attendance_corrections for select to authenticated
  using (
    private.owns_employee_record(public.attendance_corrections.tenant_id, public.attendance_corrections.employee_id)
    or private.current_user_tenant_admin(public.attendance_corrections.tenant_id)
    or exists (
      select 1 from public.users u join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid()) and u.status = 'ACTIVE' and t.status = 'ACTIVE'
        and u.tenant_id = public.attendance_corrections.tenant_id
        and (
          u.role = 'HR_EXECUTIVE'
          or (u.role = 'MANAGER' and exists (
            select 1 from public.employees e
            where e.tenant_id = public.attendance_corrections.tenant_id
              and e.employee_id = public.attendance_corrections.employee_id
              and e.manager_id = u.employee_id
          ))
        )
    )
  );

drop policy if exists "att_hist_select_scoped" on public.attendance_approval_history;
create policy "att_hist_select_scoped" on public.attendance_approval_history for select to authenticated
  using (private.current_user_tenant_admin(public.attendance_approval_history.tenant_id));

drop policy if exists "leave_bal_select_scoped" on public.leave_balances;
create policy "leave_bal_select_scoped" on public.leave_balances for select to authenticated
  using (
    private.owns_employee_record(public.leave_balances.tenant_id, public.leave_balances.employee_id)
    or private.current_user_tenant_admin(public.leave_balances.tenant_id)
    or exists (
      select 1 from public.users u join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid()) and u.status = 'ACTIVE' and t.status = 'ACTIVE'
        and u.tenant_id = public.leave_balances.tenant_id
        and (
          u.role = 'HR_EXECUTIVE'
          or (u.role = 'MANAGER' and exists (
            select 1 from public.employees e
            where e.tenant_id = public.leave_balances.tenant_id
              and e.employee_id = public.leave_balances.employee_id
              and e.manager_id = u.employee_id
          ))
        )
    )
  );

drop policy if exists "leave_req_select_scoped" on public.leave_requests;
create policy "leave_req_select_scoped" on public.leave_requests for select to authenticated
  using (
    private.owns_employee_record(public.leave_requests.tenant_id, public.leave_requests.employee_id)
    or private.current_user_tenant_admin(public.leave_requests.tenant_id)
    or exists (
      select 1 from public.users u join public.tenants t on t.id = u.tenant_id
      where u.uid = (select auth.uid()) and u.status = 'ACTIVE' and t.status = 'ACTIVE'
        and u.tenant_id = public.leave_requests.tenant_id
        and (
          u.role = 'HR_EXECUTIVE'
          or (u.role = 'MANAGER' and exists (
            select 1 from public.employees e
            where e.tenant_id = public.leave_requests.tenant_id
              and e.employee_id = public.leave_requests.employee_id
              and e.manager_id = u.employee_id
          ))
        )
    )
  );

drop policy if exists "leave_ledger_select_scoped" on public.leave_balance_ledger;
create policy "leave_ledger_select_scoped" on public.leave_balance_ledger for select to authenticated
  using (
    private.owns_employee_record(public.leave_balance_ledger.tenant_id, public.leave_balance_ledger.employee_id)
    or private.current_user_tenant_admin(public.leave_balance_ledger.tenant_id)
  );

drop policy if exists "leave_hist_select_scoped" on public.leave_approval_history;
create policy "leave_hist_select_scoped" on public.leave_approval_history for select to authenticated
  using (private.current_user_tenant_admin(public.leave_approval_history.tenant_id));
