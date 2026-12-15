-- ============================================================================
-- TASK 07.5.3.1: Atomic & Idempotent Employee Bulk Import RPC
-- Aligns employee_import_batches columns and wraps employee + batch inserts
-- in a single PostgreSQL transaction.
-- ============================================================================

alter table public.employee_import_batches
  add column if not exists status text not null default 'COMPLETED' check (status in ('COMPLETED', 'PARTIAL', 'FAILED')),
  add column if not exists error_summary jsonb not null default '[]'::jsonb;

create or replace function public.rpc_commit_employee_bulk_import(
  p_tenant_id text,
  p_actor_uid uuid,
  p_file_name text,
  p_idempotency_key text,
  p_total_rows integer,
  p_failed_count integer,
  p_row_errors jsonb,
  p_employees jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.employee_import_batches;
  v_inserted_count integer := 0;
  v_status text;
  v_batch_id uuid;
begin
  select * into v_existing
  from public.employee_import_batches
  where tenant_id = p_tenant_id
    and idempotency_key = p_idempotency_key;

  if found then
    return jsonb_build_object(
      'batchId', v_existing.id,
      'duplicateBatch', true,
      'status', v_existing.status,
      'totalRows', v_existing.total_rows,
      'successCount', v_existing.success_count,
      'failedCount', v_existing.failed_count
    );
  end if;

  if jsonb_array_length(coalesce(p_employees, '[]'::jsonb)) > 0 then
    insert into public.employees (
      tenant_id, employee_id, first_name, last_name, display_name,
      work_email, department, designation, manager_id,
      joining_date, employment_type, employment_status, work_location
    )
    select
      p_tenant_id,
      x.employee_id,
      x.first_name,
      x.last_name,
      x.display_name,
      x.work_email,
      x.department,
      x.designation,
      x.manager_id,
      x.joining_date::date,
      x.employment_type,
      x.employment_status,
      x.work_location
    from jsonb_to_recordset(p_employees) as x(
      employee_id text,
      first_name text,
      last_name text,
      display_name text,
      work_email text,
      department text,
      designation text,
      manager_id text,
      joining_date text,
      employment_type text,
      employment_status text,
      work_location text
    );

    get diagnostics v_inserted_count = row_count;
  end if;

  v_status := case
    when p_failed_count = 0 then 'COMPLETED'
    when v_inserted_count > 0 then 'PARTIAL'
    else 'FAILED'
  end;

  insert into public.employee_import_batches (
    tenant_id, actor_uid, file_name, total_rows, success_count, failed_count,
    idempotency_key, status, error_summary
  )
  values (
    p_tenant_id, p_actor_uid, p_file_name, p_total_rows, v_inserted_count, p_failed_count,
    p_idempotency_key, v_status, coalesce(p_row_errors, '[]'::jsonb)
  )
  returning id into v_batch_id;

  return jsonb_build_object(
    'batchId', v_batch_id,
    'duplicateBatch', false,
    'status', v_status,
    'totalRows', p_total_rows,
    'successCount', v_inserted_count,
    'failedCount', p_failed_count
  );
end;
$$;

revoke all on function public.rpc_commit_employee_bulk_import(text, uuid, text, text, integer, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.rpc_commit_employee_bulk_import(text, uuid, text, text, integer, integer, jsonb, jsonb) to service_role;
