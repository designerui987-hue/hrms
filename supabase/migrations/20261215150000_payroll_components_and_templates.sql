-- ============================================================================
-- TASK 07.5.2: Payroll Components, Salary Structure Templates & Assignments
-- Statutory rules (PF/ESIC/PT/TDS) remain intentionally disabled pending spec.
-- ============================================================================

-- 1. Configurable Salary Components (Earnings & Deductions)
create table if not exists public.salary_components (
  id uuid primary key default gen_random_uuid(),
  component_id text not null unique,
  tenant_id text not null references public.tenants(id),
  code text not null check (code ~ '^[A-Z0-9_]{2,32}$'),
  name text not null,
  category text not null check (category in ('EARNING', 'DEDUCTION')),
  calculation_type text not null check (calculation_type in ('FIXED', 'PERCENTAGE')),
  default_value numeric(12,2) not null default 0 check (default_value >= 0),
  calculation_basis text null,
  description text null,
  is_active boolean not null default true,
  effective_from date not null,
  effective_to date null,
  updated_by_uid uuid not null references public.users(uid),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code),
  check (effective_to is null or effective_to >= effective_from)
);

create index if not exists idx_salary_components_tenant_active
  on public.salary_components (tenant_id, is_active, category);

-- 2. Reusable Salary Structure Templates
create table if not exists public.salary_structure_templates (
  id uuid primary key default gen_random_uuid(),
  template_id text not null unique,
  tenant_id text not null references public.tenants(id),
  code text not null check (code ~ '^[A-Z0-9_-]{2,40}$'),
  name text not null,
  description text null,
  components jsonb not null default '[]'::jsonb,
  total_earnings numeric(12,2) not null default 0 check (total_earnings >= 0),
  total_deductions numeric(12,2) not null default 0 check (total_deductions >= 0),
  estimated_gross numeric(12,2) not null default 0 check (estimated_gross >= 0),
  estimated_net numeric(12,2) not null default 0 check (estimated_net >= 0),
  effective_from date not null,
  is_active boolean not null default true,
  updated_by_uid uuid not null references public.users(uid),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, code)
);

create index if not exists idx_salary_templates_tenant_active
  on public.salary_structure_templates (tenant_id, is_active, effective_from desc);

-- 3. Link employee salary_structures assignments to optional template + breakdown
alter table public.salary_structures
  add column if not exists template_id text null,
  add column if not exists template_name text null,
  add column if not exists component_breakdown jsonb not null default '[]'::jsonb;

-- 4. Triggers for updated_at
drop trigger if exists trg_salary_components_updated_at on public.salary_components;
create trigger trg_salary_components_updated_at
  before update on public.salary_components
  for each row execute function private.set_updated_at();

drop trigger if exists trg_salary_templates_updated_at on public.salary_structure_templates;
create trigger trg_salary_templates_updated_at
  before update on public.salary_structure_templates
  for each row execute function private.set_updated_at();

-- 5. Enable strict tenant-isolated RLS
alter table public.salary_components enable row level security;
alter table public.salary_structure_templates enable row level security;

drop policy if exists salary_components_payroll_read on public.salary_components;
create policy salary_components_payroll_read
  on public.salary_components for select to authenticated
  using (private.is_payroll_or_owner(tenant_id));

drop policy if exists salary_components_payroll_write on public.salary_components;
create policy salary_components_payroll_write
  on public.salary_components for all to authenticated
  using (private.is_payroll_or_owner(tenant_id))
  with check (private.is_payroll_or_owner(tenant_id));

drop policy if exists salary_templates_payroll_read on public.salary_structure_templates;
create policy salary_templates_payroll_read
  on public.salary_structure_templates for select to authenticated
  using (private.is_payroll_or_owner(tenant_id));

drop policy if exists salary_templates_payroll_write on public.salary_structure_templates;
create policy salary_templates_payroll_write
  on public.salary_structure_templates for all to authenticated
  using (private.is_payroll_or_owner(tenant_id))
  with check (private.is_payroll_or_owner(tenant_id));
