-- ============================================================================
-- TASK 07.5.3: Security & Backend Remediation Migration
-- 1. Remove SUPER_ADMIN from automatic tenant payroll RLS (platform/tenant boundary).
-- 2. Enforce non-overlapping effective-dated salary structures per employee.
-- 3. Atomic, concurrency-safe RPCs for Calculate, Submit, Review, Lock, Export.
-- ============================================================================

-- 1. Strict tenant-only payroll authorization helper (excludes platform SUPER_ADMIN)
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
      and u.role in ('TENANT_OWNER', 'PAYROLL_ADMIN', 'PAYROLL_REVIEWER')
  );
$$;

revoke all on function private.is_payroll_or_owner(text) from public;
grant execute on function private.is_payroll_or_owner(text) to authenticated;

-- 2. Prevent overlapping effective-dated salary_structures per (tenant_id, employee_id)
create or replace function private.prevent_overlapping_salary_structures()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.effective_to is not null and new.effective_to < new.effective_from then
    raise exception 'effective_to (%) cannot be earlier than effective_from (%)', new.effective_to, new.effective_from;
  end if;

  if exists (
    select 1
    from public.salary_structures s
    where s.tenant_id = new.tenant_id
      and s.employee_id = new.employee_id
      and s.id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)
      and daterange(s.effective_from, coalesce(s.effective_to, '9999-12-31'::date), '[]')
          && daterange(new.effective_from, coalesce(new.effective_to, '9999-12-31'::date), '[]')
  ) then
    raise exception 'Overlapping salary structure date range for employee % in tenant %', new.employee_id, new.tenant_id;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_prevent_overlapping_salary_structures on public.salary_structures;
create trigger trg_prevent_overlapping_salary_structures
  before insert or update on public.salary_structures
  for each row execute function private.prevent_overlapping_salary_structures();

-- 3. Atomic RPC: Calculate Payroll Run (single transaction, row-locked)
create or replace function public.rpc_calculate_payroll_run(
  p_tenant_id text,
  p_run_id text,
  p_actor_uid uuid,
  p_actor_role text,
  p_ineligible_count integer,
  p_total_gross numeric,
  p_total_deductions numeric,
  p_total_net numeric,
  p_payslips jsonb
)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
  v_updated public.payroll_runs;
  v_mod jsonb;
  v_count integer;
begin
  select * into v_run
  from public.payroll_runs
  where tenant_id = p_tenant_id and run_id = p_run_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Payroll run not found';
  end if;

  if v_run.stage not in ('DRAFT', 'CALCULATED') then
    raise exception 'INVALID_STAGE: Cannot calculate payroll run in stage %', v_run.stage;
  end if;

  delete from public.payslips
  where tenant_id = p_tenant_id and run_id = p_run_id;

  insert into public.payslips (
    payslip_id, run_id, tenant_id, employee_id, period_code, period_start, period_end,
    stage, currency, salary_structure_id, salary_structure_version,
    basic_monthly, allowances_monthly, other_earnings_monthly,
    gross_monthly, fixed_deductions_monthly, net_pay
  )
  select
    x.payslip_id, p_run_id, p_tenant_id, x.employee_id, v_run.period_code, v_run.period_start, v_run.period_end,
    'CALCULATED', 'INR', x.salary_structure_id, x.salary_structure_version,
    x.basic_monthly, x.allowances_monthly, x.other_earnings_monthly,
    x.gross_monthly, x.fixed_deductions_monthly, x.net_pay
  from jsonb_to_recordset(coalesce(p_payslips, '[]'::jsonb)) as x(
    payslip_id text,
    employee_id text,
    salary_structure_id text,
    salary_structure_version integer,
    basic_monthly numeric,
    allowances_monthly numeric,
    other_earnings_monthly numeric,
    gross_monthly numeric,
    fixed_deductions_monthly numeric,
    net_pay numeric
  );

  get diagnostics v_count = row_count;

  v_mod := coalesce(v_run.modified_by_uids, '[]'::jsonb);
  if not (v_mod @> to_jsonb(p_actor_uid::text)) then
    v_mod := v_mod || to_jsonb(p_actor_uid::text);
  end if;

  update public.payroll_runs
  set stage = 'CALCULATED',
      employee_count = v_count,
      ineligible_count = p_ineligible_count,
      total_gross = p_total_gross,
      total_deductions = p_total_deductions,
      total_net = p_total_net,
      modified_by_uids = v_mod,
      calculation_count = coalesce(v_run.calculation_count, 0) + 1,
      last_calculated_at = now(),
      last_calculated_by_uid = p_actor_uid
  where id = v_run.id
  returning * into v_updated;

  insert into public.payroll_approval_history (tenant_id, run_id, actor_uid, actor_role, action)
  values (p_tenant_id, p_run_id, p_actor_uid, p_actor_role, 'CALCULATED');

  return v_updated;
end;
$$;

-- 4. Atomic RPC: Submit Payroll Run for Review
create or replace function public.rpc_submit_payroll_for_review(
  p_tenant_id text,
  p_run_id text,
  p_actor_uid uuid,
  p_actor_role text
)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
  v_updated public.payroll_runs;
  v_mod jsonb;
begin
  select * into v_run
  from public.payroll_runs
  where tenant_id = p_tenant_id and run_id = p_run_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Payroll run not found';
  end if;

  if v_run.stage <> 'CALCULATED' then
    raise exception 'INVALID_STAGE: Payroll run must be CALCULATED to submit (current: %)', v_run.stage;
  end if;

  if coalesce(v_run.employee_count, 0) <= 0 then
    raise exception 'INVALID_STAGE: Cannot submit a payroll run with zero calculated employees';
  end if;

  v_mod := coalesce(v_run.modified_by_uids, '[]'::jsonb);
  if not (v_mod @> to_jsonb(p_actor_uid::text)) then
    v_mod := v_mod || to_jsonb(p_actor_uid::text);
  end if;

  update public.payroll_runs
  set submitted_for_review_at = now(),
      submitted_for_review_by_uid = p_actor_uid,
      modified_by_uids = v_mod
  where id = v_run.id
  returning * into v_updated;

  insert into public.payroll_approval_history (tenant_id, run_id, actor_uid, actor_role, action, comment)
  values (p_tenant_id, p_run_id, p_actor_uid, p_actor_role, 'SUBMITTED', 'Submitted for independent Checker review');

  return v_updated;
end;
$$;

-- 5. Atomic RPC: Review Payroll Run (enforces stage + Maker/Checker inside transaction)
create or replace function public.rpc_review_payroll_run(
  p_tenant_id text,
  p_run_id text,
  p_actor_uid uuid,
  p_actor_role text,
  p_decision text,
  p_comment text default null
)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
  v_updated public.payroll_runs;
  v_next_stage text;
begin
  if p_decision not in ('APPROVED', 'REJECTED') then
    raise exception 'INVALID_DECISION: Decision must be APPROVED or REJECTED';
  end if;

  select * into v_run
  from public.payroll_runs
  where tenant_id = p_tenant_id and run_id = p_run_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Payroll run not found';
  end if;

  if v_run.stage <> 'CALCULATED' then
    raise exception 'INVALID_STAGE: Only CALCULATED payroll runs can be reviewed (current: %)', v_run.stage;
  end if;

  if v_run.prepared_by_uid = p_actor_uid or coalesce(v_run.modified_by_uids, '[]'::jsonb) @> to_jsonb(p_actor_uid::text) then
    raise exception 'MAKER_CHECKER_VIOLATION: Preparer or modifier cannot review or approve this payroll run';
  end if;

  v_next_stage := case when p_decision = 'APPROVED' then 'REVIEWED' else 'DRAFT' end;

  update public.payroll_runs
  set stage = v_next_stage,
      review_comment = p_comment,
      approved_by_uid = case when p_decision = 'APPROVED' then p_actor_uid else null end,
      approved_at = case when p_decision = 'APPROVED' then now() else null end,
      rejected_by_uid = case when p_decision = 'REJECTED' then p_actor_uid else null end,
      rejected_at = case when p_decision = 'REJECTED' then now() else null end,
      submitted_for_review_at = case when p_decision = 'REJECTED' then null else submitted_for_review_at end
  where id = v_run.id
  returning * into v_updated;

  update public.payslips
  set stage = v_next_stage
  where tenant_id = p_tenant_id and run_id = p_run_id;

  insert into public.payroll_approval_history (tenant_id, run_id, actor_uid, actor_role, action, comment)
  values (p_tenant_id, p_run_id, p_actor_uid, p_actor_role, p_decision, p_comment);

  return v_updated;
end;
$$;

-- 6. Atomic RPC: Lock Payroll Run
create or replace function public.rpc_lock_payroll_run(
  p_tenant_id text,
  p_run_id text,
  p_actor_uid uuid,
  p_actor_role text
)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
  v_updated public.payroll_runs;
begin
  select * into v_run
  from public.payroll_runs
  where tenant_id = p_tenant_id and run_id = p_run_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Payroll run not found';
  end if;

  if v_run.stage <> 'REVIEWED' then
    raise exception 'INVALID_STAGE: Payroll run must be REVIEWED before locking (current: %)', v_run.stage;
  end if;

  update public.payroll_runs
  set stage = 'LOCKED',
      locked_by_uid = p_actor_uid,
      locked_at = now()
  where id = v_run.id
  returning * into v_updated;

  update public.payslips
  set stage = 'LOCKED'
  where tenant_id = p_tenant_id and run_id = p_run_id;

  insert into public.payroll_approval_history (tenant_id, run_id, actor_uid, actor_role, action, comment)
  values (p_tenant_id, p_run_id, p_actor_uid, p_actor_role, 'LOCKED', 'Payroll run locked and payslips released');

  return v_updated;
end;
$$;

-- 7. Atomic RPC: Export Payroll Run
create or replace function public.rpc_export_payroll_run(
  p_tenant_id text,
  p_run_id text,
  p_actor_uid uuid,
  p_actor_role text
)
returns public.payroll_runs
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.payroll_runs;
  v_updated public.payroll_runs;
begin
  select * into v_run
  from public.payroll_runs
  where tenant_id = p_tenant_id and run_id = p_run_id
  for update;

  if not found then
    raise exception 'NOT_FOUND: Payroll run not found';
  end if;

  if v_run.stage <> 'LOCKED' then
    raise exception 'INVALID_STAGE: Payroll run must be LOCKED before exporting (current: %)', v_run.stage;
  end if;

  update public.payroll_runs
  set stage = 'EXPORTED',
      exported_by_uid = p_actor_uid,
      exported_at = now()
  where id = v_run.id
  returning * into v_updated;

  update public.payslips
  set stage = 'EXPORTED'
  where tenant_id = p_tenant_id and run_id = p_run_id;

  insert into public.payroll_approval_history (tenant_id, run_id, actor_uid, actor_role, action, comment)
  values (p_tenant_id, p_run_id, p_actor_uid, p_actor_role, 'EXPORTED', 'Payroll run exported');

  return v_updated;
end;
$$;

-- Restrict all atomic RPCs strictly to service_role (Edge Functions only)
revoke all on function public.rpc_calculate_payroll_run(text, text, uuid, text, integer, numeric, numeric, numeric, jsonb) from public, anon, authenticated;
grant execute on function public.rpc_calculate_payroll_run(text, text, uuid, text, integer, numeric, numeric, numeric, jsonb) to service_role;

revoke all on function public.rpc_submit_payroll_for_review(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_submit_payroll_for_review(text, text, uuid, text) to service_role;

revoke all on function public.rpc_review_payroll_run(text, text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_review_payroll_run(text, text, uuid, text, text, text) to service_role;

revoke all on function public.rpc_lock_payroll_run(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_lock_payroll_run(text, text, uuid, text) to service_role;

revoke all on function public.rpc_export_payroll_run(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.rpc_export_payroll_run(text, text, uuid, text) to service_role;
