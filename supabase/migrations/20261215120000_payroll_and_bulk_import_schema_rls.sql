-- ============================================================================
-- TASK 07.5: Payroll Management & Employee Bulk Import Schema + RLS
-- Note: Statutory calculations (PF/ESIC/PT/TDS) are intentionally NOT fabricated.
-- ============================================================================

create or replace function private.is_payroll_or_owner(target_tenant text)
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
      and u.role in ('TENANT_OWNER', 'SUPER_ADMIN', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER')
  );
$$;

revoke all on function private.is_payroll_or_owner(text) from public;
grant execute on function private.is_payroll_or_owner(text) to authenticated;

-- 1. Salary Structures (effective-dated, versioned per employee)
create table if not exists public.salary_structures (
  id uuid primary key default gen_random_uuid(),
  structure_id text not null unique,
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  version integer not null check (version >= 1),
  effective_from date not null,
  effective_to date null,
  is_active boolean not null default true,
  currency text not null default 'INR' check (currency = 'INR'),
  basic_monthly numeric(12,2) not null check (basic_monthly >= 0),
  allowances_monthly numeric(12,2) not null default 0 check (allowances_monthly >= 0),
  other_earnings_monthly numeric(12,2) not null default 0 check (other_earnings_monthly >= 0),
  fixed_deductions_monthly numeric(12,2) not null default 0 check (fixed_deductions_monthly >= 0),
  gross_monthly numeric(12,2) not null check (gross_monthly >= 0),
  net_base_monthly numeric(12,2) not null check (net_base_monthly >= 0),
  notes text null,
  updated_by_uid uuid not null references public.users(uid),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, employee_id, version)
);

create index if not exists idx_salary_struct_tenant_emp on public.salary_structures (tenant_id, employee_id, effective_from desc);

-- 2. Payroll Runs (one run per tenant + period_code)
create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  run_id text not null unique,
  tenant_id text not null references public.tenants(id),
  period_code text not null check (period_code ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  period_start date not null,
  period_end date not null,
  stage text not null check (stage in ('DRAFT', 'CALCULATED', 'REVIEWED', 'LOCKED', 'EXPORTED')),
  currency text not null default 'INR' check (currency = 'INR'),
  employee_count integer not null default 0,
  ineligible_count integer not null default 0,
  total_gross numeric(14,2) not null default 0,
  total_deductions numeric(14,2) not null default 0,
  total_net numeric(14,2) not null default 0,
  prepared_by_uid uuid not null references public.users(uid),
  modified_by_uids jsonb not null default '[]'::jsonb,
  calculation_count integer not null default 0,
  last_calculated_at timestamptz null,
  last_calculated_by_uid uuid null references public.users(uid),
  submitted_for_review_at timestamptz null,
  submitted_for_review_by_uid uuid null references public.users(uid),
  approved_by_uid uuid null references public.users(uid),
  approved_at timestamptz null,
  rejected_by_uid uuid null references public.users(uid),
  rejected_at timestamptz null,
  review_comment text null,
  locked_by_uid uuid null references public.users(uid),
  locked_at timestamptz null,
  exported_by_uid uuid null references public.users(uid),
  exported_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, period_code),
  check (period_end >= period_start)
);

create index if not exists idx_payroll_runs_tenant_stage on public.payroll_runs (tenant_id, stage, period_code desc);

-- 3. Payslips (employee-wise breakdown per run)
create table if not exists public.payslips (
  id uuid primary key default gen_random_uuid(),
  payslip_id text not null unique,
  run_id text not null references public.payroll_runs(run_id) on delete cascade,
  tenant_id text not null references public.tenants(id),
  employee_id text not null check (employee_id ~ '^[a-zA-Z0-9_-]{1,64}$'),
  period_code text not null,
  period_start date not null,
  period_end date not null,
  stage text not null check (stage in ('DRAFT', 'CALCULATED', 'REVIEWED', 'LOCKED', 'EXPORTED')),
  currency text not null default 'INR' check (currency = 'INR'),
  salary_structure_id text not null,
  salary_structure_version integer not null,
  basic_monthly numeric(12,2) not null,
  allowances_monthly numeric(12,2) not null,
  other_earnings_monthly numeric(12,2) not null,
  gross_monthly numeric(12,2) not null,
  fixed_deductions_monthly numeric(12,2) not null,
  net_pay numeric(12,2) not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, employee_id)
);

create index if not exists idx_payslips_tenant_emp on public.payslips (tenant_id, employee_id, period_code desc);

-- 4. Payroll Approval History
create table if not exists public.payroll_approval_history (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  run_id text not null references public.payroll_runs(run_id) on delete cascade,
  actor_uid uuid not null references public.users(uid),
  actor_role text not null,
  action text not null check (action in ('PREPARED', 'CALCULATED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'LOCKED', 'EXPORTED')),
  comment text null,
  created_at timestamptz not null default now()
);

create index if not exists idx_payroll_hist_run on public.payroll_approval_history (tenant_id, run_id, created_at desc);

-- 5. Employee Bulk Import Batches
create table if not exists public.employee_import_batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id text not null references public.tenants(id),
  actor_uid uuid not null references public.users(uid),
  file_name text not null,
  total_rows integer not null check (total_rows >= 0),
  success_count integer not null check (success_count >= 0),
  failed_count integer not null check (failed_count >= 0),
  idempotency_key text null,
  created_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key)
);

-- Triggers
drop trigger if exists trg_salary_structures_updated_at on public.salary_structures;
create trigger trg_salary_structures_updated_at before update on public.salary_structures for each row execute function private.set_updated_at();

drop trigger if exists trg_payroll_runs_updated_at on public.payroll_runs;
create trigger trg_payroll_runs_updated_at before update on public.payroll_runs for each row execute function private.set_updated_at();

drop trigger if exists trg_payslips_updated_at on public.payslips;
create trigger trg_payslips_updated_at before update on public.payslips for each row execute function private.set_updated_at();

-- RLS
alter table public.salary_structures enable row level security;
alter table public.payroll_runs enable row level security;
alter table public.payslips enable row level security;
alter table public.payroll_approval_history enable row level security;
alter table public.employee_import_batches enable row level security;

revoke all on table public.salary_structures, public.payroll_runs, public.payslips, public.payroll_approval_history, public.employee_import_batches from anon, public;
grant select on table public.salary_structures, public.payroll_runs, public.payslips, public.payroll_approval_history, public.employee_import_batches to authenticated;

drop policy if exists "salary_structures_select_scoped" on public.salary_structures;
create policy "salary_structures_select_scoped" on public.salary_structures for select to authenticated
using (
  private.owns_employee_record(tenant_id, employee_id)
  or private.is_payroll_or_owner(tenant_id)
);

drop policy if exists "payroll_runs_select_scoped" on public.payroll_runs;
create policy "payroll_runs_select_scoped" on public.payroll_runs for select to authenticated
using (private.is_payroll_or_owner(tenant_id));

drop policy if exists "payslips_select_scoped" on public.payslips;
create policy "payslips_select_scoped" on public.payslips for select to authenticated
using (
  private.is_payroll_or_owner(tenant_id)
  or (
    private.owns_employee_record(tenant_id, employee_id)
    and stage in ('LOCKED', 'EXPORTED')
  )
);

drop policy if exists "payroll_history_select_scoped" on public.payroll_approval_history;
create policy "payroll_history_select_scoped" on public.payroll_approval_history for select to authenticated
using (private.is_payroll_or_owner(tenant_id));

drop policy if exists "import_batches_select_hr" on public.employee_import_batches;
create policy "import_batches_select_hr" on public.employee_import_batches for select to authenticated
using (private.current_user_tenant_admin(tenant_id));
