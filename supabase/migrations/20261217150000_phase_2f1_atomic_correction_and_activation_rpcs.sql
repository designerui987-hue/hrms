-- ============================================================================
-- Phase 2F.1: Atomic Transaction-Backed RPCs for Attendance Correction Review
-- and Employee Invitation Activation
-- ============================================================================

create or replace function public.rpc_review_attendance_correction_atomic(
  p_tenant_id text,
  p_correction_id text,
  p_reviewer_uid uuid,
  p_reviewer_employee_id text,
  p_reviewer_role text,
  p_decision text,
  p_review_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_corr public.attendance_corrections;
  v_updated public.attendance_corrections;
  v_emp_manager_id text;
  v_worked_minutes integer := 0;
  v_applied_snapshot jsonb := null;
  v_existing_att_id uuid;
begin
  if p_decision not in ('APPROVED', 'REJECTED') then
    raise exception 'INVALID_DECISION';
  end if;

  -- Strict tenant-role authorization (SUPER_ADMIN excluded)
  if p_reviewer_role not in ('TENANT_OWNER', 'TENANT_ADMIN', 'HR_ADMIN', 'MANAGER') then
    raise exception 'UNAUTHORIZED_ROLE';
  end if;

  select * into v_corr
  from public.attendance_corrections
  where tenant_id = p_tenant_id
    and correction_id = p_correction_id
  for update;

  if not found then
    raise exception 'NOT_FOUND';
  end if;

  if v_corr.requester_uid = p_reviewer_uid or v_corr.employee_id = p_reviewer_employee_id then
    raise exception 'SELF_APPROVAL_PROHIBITED';
  end if;

  if v_corr.status <> 'PENDING' then
    raise exception 'CORRECTION_ALREADY_DECIDED';
  end if;

  if p_reviewer_role = 'MANAGER' then
    select manager_id into v_emp_manager_id
    from public.employees
    where tenant_id = p_tenant_id
      and employee_id = v_corr.employee_id;

    if v_emp_manager_id is distinct from p_reviewer_employee_id then
      raise exception 'MANAGER_SCOPE_VIOLATION';
    end if;
  end if;

  if p_decision = 'APPROVED' then
    v_worked_minutes := greatest(
      0,
      round(extract(epoch from (v_corr.requested_check_out_at - v_corr.requested_check_in_at)) / 60.0)::integer
    );
    v_applied_snapshot := jsonb_build_object(
      'checkInAt', v_corr.requested_check_in_at,
      'checkOutAt', v_corr.requested_check_out_at,
      'workedMinutes', v_worked_minutes,
      'attendanceStatus', v_corr.requested_status,
      'checkInState', 'CHECKED_OUT'
    );
  end if;

  update public.attendance_corrections
  set
    status = p_decision,
    reviewed_by_uid = p_reviewer_uid,
    reviewed_by_role = p_reviewer_role,
    reviewed_at = now(),
    review_reason = p_review_reason,
    applied_snapshot = v_applied_snapshot
  where id = v_corr.id
    and tenant_id = p_tenant_id
    and status = 'PENDING'
  returning * into v_updated;

  if not found then
    raise exception 'CORRECTION_ALREADY_DECIDED';
  end if;

  if p_decision = 'APPROVED' then
    select id into v_existing_att_id
    from public.attendance_records
    where tenant_id = p_tenant_id
      and (attendance_id = v_corr.attendance_id or (employee_id = v_corr.employee_id and work_date = v_corr.work_date))
    for update;

    if found then
      update public.attendance_records
      set
        check_in_at = v_corr.requested_check_in_at,
        check_out_at = v_corr.requested_check_out_at,
        worked_minutes = v_worked_minutes,
        attendance_status = v_corr.requested_status,
        check_in_state = 'CHECKED_OUT',
        source = 'CORRECTION_APPROVED',
        latest_correction_id = p_correction_id,
        latest_correction_status = 'APPROVED',
        updated_by_uid = p_reviewer_uid
      where id = v_existing_att_id
        and tenant_id = p_tenant_id;
    else
      insert into public.attendance_records (
        attendance_id, tenant_id, employee_id, user_uid, work_date,
        check_in_at, check_out_at, worked_minutes, attendance_status,
        check_in_state, source, latest_correction_id, latest_correction_status,
        created_by_uid, updated_by_uid
      ) values (
        v_corr.attendance_id, p_tenant_id, v_corr.employee_id, v_corr.requester_uid, v_corr.work_date,
        v_corr.requested_check_in_at, v_corr.requested_check_out_at, v_worked_minutes, v_corr.requested_status,
        'CHECKED_OUT', 'CORRECTION_APPROVED', p_correction_id, 'APPROVED',
        p_reviewer_uid, p_reviewer_uid
      );
    end if;
  else
    update public.attendance_records
    set
      latest_correction_id = p_correction_id,
      latest_correction_status = 'REJECTED',
      updated_by_uid = p_reviewer_uid
    where tenant_id = p_tenant_id
      and (attendance_id = v_corr.attendance_id or (employee_id = v_corr.employee_id and work_date = v_corr.work_date));
  end if;

  insert into public.attendance_approval_history (
    tenant_id, correction_id, actor_uid, actor_role, action, comment
  ) values (
    p_tenant_id, p_correction_id, p_reviewer_uid, p_reviewer_role, p_decision, p_review_reason
  );

  insert into public.audit_logs (
    tenant_id, event_type, outcome, actor_uid, actor_role, actor_employee_id,
    target_resource_type, target_resource_id, target_employee_id, metadata
  ) values (
    p_tenant_id,
    'ATTENDANCE_CORRECTION_' || p_decision,
    'SUCCESS',
    p_reviewer_uid,
    p_reviewer_role,
    p_reviewer_employee_id,
    'attendance_corrections',
    p_correction_id,
    v_corr.employee_id,
    jsonb_build_object('workDate', v_corr.work_date, 'decision', p_decision)
  );

  return to_jsonb(v_updated);
end;
$$;

revoke all on function public.rpc_review_attendance_correction_atomic(text, text, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_review_attendance_correction_atomic(text, text, uuid, text, text, text, text) to service_role;

-- ----------------------------------------------------------------------------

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
    jsonb_build_object('assignedRole', v_inv.role)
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
