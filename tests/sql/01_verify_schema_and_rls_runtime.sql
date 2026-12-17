-- ============================================================================
-- VetanOS Phase 2D — Executable PostgreSQL 17 Schema, RLS & RPC Runtime Tests
-- Runs inside a transaction and rolls back cleanly after asserting:
--   1. All 24 public tables exist with RLS enabled.
--   2. Cross-tenant isolation (tenant-a vs tenant-b vs inactive tenant-off).
--   3. All 5 tenant roles (TENANT_OWNER, HR_ADMIN, MANAGER, PAYROLL_ADMIN,
--      PAYROLL_REVIEWER, EMPLOYEE) + platform SUPER_ADMIN separation.
--   4. Storage profile-photos private bucket & path isolation (including '_' wildcard safety).
--   5. Audit log append-only immutability.
--   6. Leave RPC atomicity, self-approval block, forged actor block, idempotency,
--      approval deduction, and cancellation restoration.
--   7. Payroll RPC Maker/Checker enforcement and concurrency/stage transitions.
-- ============================================================================

begin;

-- 1. Verify all 24 expected tables exist and have RLS enabled
do $$
declare
  v_missing text[];
  v_no_rls text[];
  v_expected text[] := array[
    'tenants', 'users', 'employees', 'invitations', 'audit_logs',
    'shifts', 'employee_shift_assignments', 'attendance_records',
    'attendance_corrections', 'attendance_approval_history',
    'leave_types', 'leave_policies', 'tenant_holidays', 'leave_balances',
    'leave_requests', 'leave_balance_ledger', 'leave_approval_history',
    'salary_structures', 'payroll_runs', 'payslips',
    'payroll_approval_history', 'employee_import_batches',
    'salary_components', 'salary_structure_templates'
  ];
begin
  select array_agg(t) into v_missing
  from unnest(v_expected) t
  where not exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = t
  );
  if v_missing is not null then
    raise exception 'MISSING_TABLES: %', v_missing;
  end if;

  select array_agg(c.relname) into v_no_rls
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname = any(v_expected)
    and not c.relrowsecurity;
  if v_no_rls is not null then
    raise exception 'RLS_DISABLED_ON: %', v_no_rls;
  end if;
end $$;

-- 2. Verify private profile-photos bucket configuration
do $$
declare
  v_public boolean;
begin
  select public into v_public from storage.buckets where id = 'profile-photos';
  if not found then
    raise exception 'MISSING_BUCKET: profile-photos';
  end if;
  if v_public is distinct from false then
    raise exception 'BUCKET_NOT_PRIVATE: profile-photos.public must be false';
  end if;
end $$;

-- 3. Seed synthetic multi-tenant test fixtures
do $$
declare
  u_super uuid := '00000000-0000-0000-0000-000000000001';
  u_owner_a uuid := '00000000-0000-0000-0000-000000000010';
  u_hr_a uuid := '00000000-0000-0000-0000-000000000011';
  u_mgr_a uuid := '00000000-0000-0000-0000-000000000012';
  u_emp_a1 uuid := '00000000-0000-0000-0000-000000000013';
  u_emp_a2 uuid := '00000000-0000-0000-0000-000000000014';
  u_pay_admin_a uuid := '00000000-0000-0000-0000-000000000015';
  u_pay_rev_a uuid := '00000000-0000-0000-0000-000000000016';
  u_emp_b1 uuid := '00000000-0000-0000-0000-000000000021';
  u_emp_off uuid := '00000000-0000-0000-0000-000000000031';
  v_cnt integer;
  v_res jsonb;
  v_leave_id text;
  v_run public.payroll_runs;
  v_err text;
begin
  insert into public.tenants (id, name, status) values
    ('tenant-a', 'Tenant Alpha', 'ACTIVE'),
    ('tenant-b', 'Tenant Beta', 'ACTIVE'),
    ('tenant-off', 'Suspended Tenant', 'SUSPENDED');

  insert into auth.users (id, email) values
    (u_super, 'super@platform.test'),
    (u_owner_a, 'owner@tenanta.test'),
    (u_hr_a, 'hr@tenanta.test'),
    (u_mgr_a, 'mgr@tenanta.test'),
    (u_emp_a1, 'emp1@tenanta.test'),
    (u_emp_a2, 'emp2@tenanta.test'),
    (u_pay_admin_a, 'payadmin@tenanta.test'),
    (u_pay_rev_a, 'payrev@tenanta.test'),
    (u_emp_b1, 'emp1@tenantb.test'),
    (u_emp_off, 'emp1@tenantoff.test');

  insert into public.users (uid, email, display_name, tenant_id, employee_id, role, status) values
    (u_super, 'super@platform.test', 'Platform Super', 'tenant-a', 'PLAT-1', 'SUPER_ADMIN', 'ACTIVE'),
    (u_owner_a, 'owner@tenanta.test', 'Owner A', 'tenant-a', 'EMP-OWN', 'TENANT_OWNER', 'ACTIVE'),
    (u_hr_a, 'hr@tenanta.test', 'HR A', 'tenant-a', 'EMP-HR', 'HR_ADMIN', 'ACTIVE'),
    (u_mgr_a, 'mgr@tenanta.test', 'Manager A', 'tenant-a', 'EMP-MGR', 'MANAGER', 'ACTIVE'),
    (u_emp_a1, 'emp1@tenanta.test', 'Emp A1', 'tenant-a', 'EMP_1', 'EMPLOYEE', 'ACTIVE'),
    (u_emp_a2, 'emp2@tenanta.test', 'Emp A2', 'tenant-a', 'EMPX1', 'EMPLOYEE', 'ACTIVE'),
    (u_pay_admin_a, 'payadmin@tenanta.test', 'Pay Admin A', 'tenant-a', 'EMP-PA', 'PAYROLL_ADMIN', 'ACTIVE'),
    (u_pay_rev_a, 'payrev@tenanta.test', 'Pay Rev A', 'tenant-a', 'EMP-PR', 'PAYROLL_REVIEWER', 'ACTIVE'),
    (u_emp_b1, 'emp1@tenantb.test', 'Emp B1', 'tenant-b', 'EMP-B1', 'EMPLOYEE', 'ACTIVE'),
    (u_emp_off, 'emp1@tenantoff.test', 'Emp Off', 'tenant-off', 'EMP-OFF', 'EMPLOYEE', 'ACTIVE');

  insert into public.employees (tenant_id, employee_id, user_uid, first_name, last_name, display_name, work_email, department, designation, manager_id, joining_date, work_location) values
    ('tenant-a', 'EMP-MGR', u_mgr_a, 'Manager', 'A', 'Manager A', 'mgr@tenanta.test', 'Eng', 'EM', null, '2025-01-01', 'BLR'),
    ('tenant-a', 'EMP_1', u_emp_a1, 'Emp', 'A1', 'Emp A1', 'emp1@tenanta.test', 'Eng', 'SWE', 'EMP-MGR', '2025-01-15', 'BLR'),
    ('tenant-a', 'EMPX1', u_emp_a2, 'Emp', 'A2', 'Emp A2', 'emp2@tenanta.test', 'Eng', 'SWE', null, '2025-01-15', 'BLR'),
    ('tenant-b', 'EMP-B1', u_emp_b1, 'Emp', 'B1', 'Emp B1', 'emp1@tenantb.test', 'Sales', 'AE', null, '2025-01-15', 'MUM'),
    ('tenant-off', 'EMP-OFF', u_emp_off, 'Emp', 'Off', 'Emp Off', 'emp1@tenantoff.test', 'Ops', 'Spec', null, '2025-01-15', 'DEL');

  insert into public.shifts (tenant_id, code, name, is_default) values
    ('tenant-a', 'GEN', 'General Shift', true),
    ('tenant-b', 'GEN', 'General Shift B', true);

  insert into public.attendance_records (attendance_id, tenant_id, employee_id, user_uid, work_date, attendance_status, check_in_state, created_by_uid, updated_by_uid) values
    ('att_a1', 'tenant-a', 'EMP_1', u_emp_a1, '2026-12-01', 'PRESENT', 'CHECKED_OUT', u_emp_a1, u_emp_a1),
    ('att_a2', 'tenant-a', 'EMPX1', u_emp_a2, '2026-12-01', 'PRESENT', 'CHECKED_OUT', u_emp_a2, u_emp_a2),
    ('att_b1', 'tenant-b', 'EMP-B1', u_emp_b1, '2026-12-01', 'PRESENT', 'CHECKED_OUT', u_emp_b1, u_emp_b1);

  insert into public.audit_logs (tenant_id, event_type, outcome, actor_uid, actor_role, target_resource_type, target_resource_id) values
    ('tenant-a', 'TEST_EVT_A', 'SUCCESS', u_owner_a, 'TENANT_OWNER', 'tenants', 'tenant-a'),
    ('tenant-b', 'TEST_EVT_B', 'SUCCESS', u_emp_b1, 'EMPLOYEE', 'tenants', 'tenant-b');

  insert into public.leave_balances (balance_id, tenant_id, employee_id, leave_year, entitlements, updated_by_uid) values
    ('bal_a1_2026', 'tenant-a', 'EMP_1', 2026, '{"PL":{"allocated":12,"used":0,"pending":0,"available":12}}'::jsonb, u_hr_a);

  -- 4. Test RLS under authenticated role for each persona
  -- 4a. EMPLOYEE (tenant-a EMP_1): sees only self in employees & attendance, 0 in tenant-b, 0 audit_logs
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_emp_a1::text, true);
  select count(*) into v_cnt from public.employees;
  if v_cnt <> 1 then raise exception 'RLS_FAIL: EMP_1 expected 1 employee, got %', v_cnt; end if;
  select count(*) into v_cnt from public.attendance_records;
  if v_cnt <> 1 then raise exception 'RLS_FAIL: EMP_1 expected 1 attendance, got %', v_cnt; end if;
  select count(*) into v_cnt from public.audit_logs;
  if v_cnt <> 0 then raise exception 'RLS_FAIL: EMP_1 expected 0 audit_logs, got %', v_cnt; end if;
  select count(*) into v_cnt from public.shifts where tenant_id = 'tenant-b';
  if v_cnt <> 0 then raise exception 'RLS_FAIL: EMP_1 leaked tenant-b shifts: %', v_cnt; end if;

  -- Storage wildcard & path isolation test: EMP_1 can write own path, CANNOT write EMPX1 path
  insert into storage.objects (bucket_id, name, owner) values ('profile-photos', 'tenants/tenant-a/employees/EMP_1/profile/a.jpg', u_emp_a1);
  begin
    insert into storage.objects (bucket_id, name, owner) values ('profile-photos', 'tenants/tenant-a/employees/EMPX1/profile/a.jpg', u_emp_a1);
    raise exception 'STORAGE_RLS_FAIL: EMP_1 was able to insert into EMPX1 path';
  exception when insufficient_privilege then null;
  end;
  reset role;

  -- 4b. MANAGER (tenant-a EMP-MGR): sees self + direct report EMP_1 (2 rows), NOT EMPX1 or tenant-b
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_mgr_a::text, true);
  select count(*) into v_cnt from public.employees;
  if v_cnt <> 2 then raise exception 'RLS_FAIL: MANAGER expected 2 employees, got %', v_cnt; end if;
  select count(*) into v_cnt from public.attendance_records;
  if v_cnt <> 1 then raise exception 'RLS_FAIL: MANAGER expected 1 direct-report attendance, got %', v_cnt; end if;
  reset role;

  -- 4c. HR_ADMIN (tenant-a): sees all 3 tenant-a employees, 0 tenant-b, 0 audit_logs
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_hr_a::text, true);
  select count(*) into v_cnt from public.employees;
  if v_cnt <> 3 then raise exception 'RLS_FAIL: HR_ADMIN expected 3 tenant-a employees, got %', v_cnt; end if;
  select count(*) into v_cnt from public.audit_logs;
  if v_cnt <> 0 then raise exception 'RLS_FAIL: HR_ADMIN expected 0 audit_logs, got %', v_cnt; end if;
  reset role;

  -- 4d. TENANT_OWNER (tenant-a): sees only tenant-a audit_logs (1 row, not tenant-b)
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_owner_a::text, true);
  select count(*) into v_cnt from public.audit_logs;
  if v_cnt <> 1 then raise exception 'RLS_FAIL: TENANT_OWNER expected 1 audit_log, got %', v_cnt; end if;
  reset role;

  -- 4e. Platform SUPER_ADMIN: sees all 3 tenants, but 0 tenant employees, 0 attendance, 0 audit_logs, 0 shifts
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_super::text, true);
  select count(*) into v_cnt from public.tenants;
  if v_cnt <> 3 then raise exception 'RLS_FAIL: SUPER_ADMIN expected 3 tenants, got %', v_cnt; end if;
  select count(*) into v_cnt from public.employees;
  if v_cnt <> 0 then raise exception 'RLS_FAIL: SUPER_ADMIN leaked % employees', v_cnt; end if;
  select count(*) into v_cnt from public.attendance_records;
  if v_cnt <> 0 then raise exception 'RLS_FAIL: SUPER_ADMIN leaked % attendance_records', v_cnt; end if;
  select count(*) into v_cnt from public.audit_logs;
  if v_cnt <> 0 then raise exception 'RLS_FAIL: SUPER_ADMIN leaked % audit_logs', v_cnt; end if;
  select count(*) into v_cnt from public.shifts;
  if v_cnt <> 0 then raise exception 'RLS_FAIL: SUPER_ADMIN leaked % shifts', v_cnt; end if;
  reset role;

  -- 4f. Inactive tenant user sees 0 rows
  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_emp_off::text, true);
  select count(*) into v_cnt from public.employees;
  if v_cnt <> 0 then raise exception 'RLS_FAIL: Suspended tenant user leaked % employees', v_cnt; end if;
  reset role;

  -- 5. Audit log immutability
  begin
    update public.audit_logs set outcome = 'FAILED' where tenant_id = 'tenant-a';
    raise exception 'AUDIT_IMMUTABILITY_FAIL: UPDATE succeeded';
  exception when others then
    if sqlerrm not like '%IMMUTABLE_AUDIT_LOG%' then raise; end if;
  end;

  -- 6. Leave RPC atomicity, forged actor, idempotency, self-approval block, approval & cancellation
  begin
    perform public.rpc_apply_leave_atomic('tenant-b', 'EMP_1', u_emp_a1, 'PL', '2026-12-21', '2026-12-21', 'FULL_DAY', null, 1, 2026, 'Cross-tenant attempt', null, false);
    raise exception 'LEAVE_RPC_FAIL: Forged tenant succeeded';
  exception when others then
    if sqlerrm not like '%UNAUTHORIZED_ACTOR%' then raise; end if;
  end;

  v_res := public.rpc_apply_leave_atomic('tenant-a', 'EMP_1', u_emp_a1, 'PL', '2026-12-21', '2026-12-21', 'FULL_DAY', null, 1, 2026, 'Annual break', 'idem-lv-1', false);
  v_leave_id := v_res -> 'request' ->> 'leave_id';
  if (v_res -> 'balance' -> 'entitlements' -> 'PL' ->> 'available')::numeric <> 11 then
    raise exception 'LEAVE_RPC_FAIL: Expected available=11 after apply';
  end if;

  -- Idempotent replay returns same leave_id without double hold
  v_res := public.rpc_apply_leave_atomic('tenant-a', 'EMP_1', u_emp_a1, 'PL', '2026-12-21', '2026-12-21', 'FULL_DAY', null, 1, 2026, 'Annual break', 'idem-lv-1', false);
  if (v_res ->> 'idempotentReplay')::boolean is distinct from true then
    raise exception 'LEAVE_RPC_FAIL: Idempotent replay flag false';
  end if;

  -- Self-approval blocked inside RPC
  begin
    perform public.rpc_review_leave_atomic('tenant-a', v_leave_id, u_emp_a1, 'EMPLOYEE', 'APPROVED', 'Self');
    raise exception 'LEAVE_RPC_FAIL: Self-approval succeeded';
  exception when others then
    if sqlerrm not like '%SELF_APPROVAL_PROHIBITED%' then raise; end if;
  end;

  -- Manager approves, then employee cancels and balance restores to 12
  v_res := public.rpc_review_leave_atomic('tenant-a', v_leave_id, u_mgr_a, 'MANAGER', 'APPROVED', 'Enjoy');
  if (v_res -> 'balance' -> 'entitlements' -> 'PL' ->> 'used')::numeric <> 1 then
    raise exception 'LEAVE_RPC_FAIL: Expected used=1 after approval';
  end if;

  v_res := public.rpc_cancel_leave_atomic('tenant-a', v_leave_id, u_emp_a1, 'EMPLOYEE', 'Plans changed');
  if (v_res -> 'balance' -> 'entitlements' -> 'PL' ->> 'available')::numeric <> 12 then
    raise exception 'LEAVE_RPC_FAIL: Expected available=12 after cancellation';
  end if;

  -- 7. Payroll RPC Maker/Checker test
  insert into public.salary_structures (structure_id, tenant_id, employee_id, version, effective_from, basic_monthly, gross_monthly, net_base_monthly, updated_by_uid)
  values ('sal_a1_v1', 'tenant-a', 'EMP_1', 1, '2026-01-01', 50000, 50000, 50000, u_pay_admin_a);

  insert into public.payroll_runs (run_id, tenant_id, period_code, period_start, period_end, stage, prepared_by_uid, modified_by_uids)
  values ('run_a_2026_12', 'tenant-a', '2026-12', '2026-12-01', '2026-12-31', 'DRAFT', u_pay_admin_a, jsonb_build_array(u_pay_admin_a::text));

  v_run := public.rpc_calculate_payroll_run('tenant-a', 'run_a_2026_12', u_pay_admin_a, 'PAYROLL_ADMIN', 0, 50000, 0, 50000,
    '[{"payslip_id":"ps_1","employee_id":"EMP_1","salary_structure_id":"sal_a1_v1","salary_structure_version":1,"basic_monthly":50000,"allowances_monthly":0,"other_earnings_monthly":0,"gross_monthly":50000,"fixed_deductions_monthly":0,"net_pay":50000}]'::jsonb
  );
  if v_run.stage <> 'CALCULATED' then raise exception 'PAYROLL_RPC_FAIL: Expected CALCULATED'; end if;

  begin
    perform public.rpc_review_payroll_run('tenant-a', 'run_a_2026_12', u_pay_admin_a, 'PAYROLL_ADMIN', 'APPROVED', 'Self');
    raise exception 'PAYROLL_RPC_FAIL: Maker/Checker violated';
  exception when others then
    if sqlerrm not like '%MAKER_CHECKER_VIOLATION%' then raise; end if;
  end;

  v_run := public.rpc_review_payroll_run('tenant-a', 'run_a_2026_12', u_pay_rev_a, 'PAYROLL_REVIEWER', 'APPROVED', 'Verified');
  if v_run.stage <> 'REVIEWED' then raise exception 'PAYROLL_RPC_FAIL: Expected REVIEWED'; end if;

  -- 8. Phase 2F.1 Atomic Attendance Correction Review RPC tests
  insert into public.attendance_corrections (
    correction_id, attendance_id, tenant_id, employee_id, requester_uid, work_date,
    original_snapshot, requested_check_in_at, requested_check_out_at, requested_status, reason, status
  ) values (
    'corr_a1_1', 'tenant-a__EMP_1__2026-12-10', 'tenant-a', 'EMP_1', u_emp_a1, '2026-12-10',
    '{}'::jsonb, '2026-12-10T04:00:00Z'::timestamptz, '2026-12-10T12:30:00Z'::timestamptz, 'PRESENT', 'Forgot punch', 'PENDING'
  );

  -- Self-approval must fail
  begin
    perform public.rpc_review_attendance_correction_atomic('tenant-a', 'corr_a1_1', u_emp_a1, 'EMP_1', 'HR_ADMIN', 'APPROVED', 'Self');
    raise exception 'ATT_CORR_RPC_FAIL: Self-approval succeeded';
  exception when others then
    if sqlerrm not like '%SELF_APPROVAL_PROHIBITED%' then raise; end if;
  end;

  -- Non-direct-report manager (EMPX1) must fail
  begin
    perform public.rpc_review_attendance_correction_atomic('tenant-a', 'corr_a1_1', u_emp_a2, 'EMPX1', 'MANAGER', 'APPROVED', 'Out of scope');
    raise exception 'ATT_CORR_RPC_FAIL: Manager out-of-scope succeeded';
  exception when others then
    if sqlerrm not like '%MANAGER_SCOPE_VIOLATION%' then raise; end if;
  end;

  -- Cross-tenant manager (EMP-B1 from tenant-b) must fail
  begin
    perform public.rpc_review_attendance_correction_atomic('tenant-b', 'corr_a1_1', u_emp_b1, 'EMP-B1', 'MANAGER', 'APPROVED', 'Cross-tenant');
    raise exception 'ATT_CORR_RPC_FAIL: Cross-tenant review succeeded';
  exception when others then
    if sqlerrm not like '%NOT_FOUND%' then raise; end if;
  end;

  -- Direct manager (EMP-MGR) approves atomically (updates correction, attendance_records, history, audit_logs)
  v_res := public.rpc_review_attendance_correction_atomic('tenant-a', 'corr_a1_1', u_mgr_a, 'EMP-MGR', 'MANAGER', 'APPROVED', 'Approved');
  if v_res ->> 'status' <> 'APPROVED' then raise exception 'ATT_CORR_RPC_FAIL: Expected APPROVED'; end if;

  -- Verify attendance_records, attendance_approval_history, and audit_logs were all updated atomically
  select count(*) into v_cnt from public.attendance_records where tenant_id = 'tenant-a' and employee_id = 'EMP_1' and work_date = '2026-12-10' and latest_correction_status = 'APPROVED';
  if v_cnt <> 1 then raise exception 'ATT_CORR_RPC_FAIL: Expected attendance_records updated'; end if;
  select count(*) into v_cnt from public.attendance_approval_history where tenant_id = 'tenant-a' and correction_id = 'corr_a1_1' and action = 'APPROVED';
  if v_cnt <> 1 then raise exception 'ATT_CORR_RPC_FAIL: Expected attendance_approval_history row'; end if;
  select count(*) into v_cnt from public.audit_logs where tenant_id = 'tenant-a' and target_resource_id = 'corr_a1_1' and event_type = 'ATTENDANCE_CORRECTION_APPROVED';
  if v_cnt <> 1 then raise exception 'ATT_CORR_RPC_FAIL: Expected audit_logs row'; end if;

  -- Duplicate / simultaneous review must fail with CORRECTION_ALREADY_DECIDED
  begin
    perform public.rpc_review_attendance_correction_atomic('tenant-a', 'corr_a1_1', u_hr_a, 'EMP-HR', 'HR_ADMIN', 'REJECTED', 'Race');
    raise exception 'ATT_CORR_RPC_FAIL: Duplicate review succeeded';
  exception when others then
    if sqlerrm not like '%CORRECTION_ALREADY_DECIDED%' then raise; end if;
  end;

  -- Rollback test: if audit_logs insert fails, correction status and attendance_records must roll back
  insert into public.attendance_corrections (
    correction_id, attendance_id, tenant_id, employee_id, requester_uid, work_date,
    original_snapshot, requested_check_in_at, requested_check_out_at, requested_status, reason, status
  ) values (
    'corr_a1_rb', 'tenant-a__EMP_1__2026-12-11', 'tenant-a', 'EMP_1', u_emp_a1, '2026-12-11',
    '{}'::jsonb, '2026-12-11T04:00:00Z'::timestamptz, '2026-12-11T12:30:00Z'::timestamptz, 'PRESENT', 'Rollback test', 'PENDING'
  );

  execute $trig$
    create or replace function pg_temp.fail_audit_once() returns trigger language plpgsql as $fn$
    begin
      if new.target_resource_id = 'corr_a1_rb' then
        raise exception 'SIMULATED_AUDIT_FAILURE';
      end if;
      return new;
    end $fn$;
  $trig$;
  execute 'create trigger trg_fail_audit_rb before insert on public.audit_logs for each row execute function pg_temp.fail_audit_once()';

  begin
    perform public.rpc_review_attendance_correction_atomic('tenant-a', 'corr_a1_rb', u_mgr_a, 'EMP-MGR', 'MANAGER', 'APPROVED', 'Should rollback');
    raise exception 'ATT_CORR_RPC_FAIL: Expected SIMULATED_AUDIT_FAILURE';
  exception when others then
    if sqlerrm not like '%SIMULATED_AUDIT_FAILURE%' then raise; end if;
  end;

  execute 'drop trigger trg_fail_audit_rb on public.audit_logs';

  -- Confirm correction is still PENDING and no attendance_records row was created for 2026-12-11
  select count(*) into v_cnt from public.attendance_corrections where correction_id = 'corr_a1_rb' and status = 'PENDING';
  if v_cnt <> 1 then raise exception 'ATT_CORR_RPC_FAIL: Correction status did not roll back to PENDING'; end if;
  select count(*) into v_cnt from public.attendance_records where tenant_id = 'tenant-a' and employee_id = 'EMP_1' and work_date = '2026-12-11';
  if v_cnt <> 0 then raise exception 'ATT_CORR_RPC_FAIL: Attendance record was not rolled back'; end if;

  -- 9. Phase 2F.1 Atomic Employee Activation RPC tests
  insert into public.employees (tenant_id, employee_id, first_name, last_name, display_name, work_email, department, designation, joining_date, employment_type, employment_status, work_location)
  values ('tenant-a', 'EMP_INV_1', 'Inv', 'User', 'Inv User', 'inv1@tenant-a.test', 'Eng', 'Dev', '2026-01-01', 'FULL_TIME', 'ACTIVE', 'Bengaluru');

  insert into public.invitations (tenant_id, employee_id, email, role, status, expires_at)
  values ('tenant-a', 'EMP_INV_1', 'inv1@tenant-a.test', 'EMPLOYEE', 'INVITED', now() + interval '3 days');

  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000099', 'inv1@tenant-a.test');

  v_res := public.rpc_complete_employee_activation_atomic('00000000-0000-0000-0000-000000000099', 'inv1@tenant-a.test');
  if (v_res ->> 'activated')::boolean <> true then raise exception 'ACTIVATE_RPC_FAIL: Expected activated=true'; end if;

  -- Re-invoking with a different UID for the same email must fail (invitation already ACCEPTED)
  begin
    perform public.rpc_complete_employee_activation_atomic('00000000-0000-0000-0000-000000000098', 'inv1@tenant-a.test');
    raise exception 'ACTIVATE_RPC_FAIL: Invitation reuse succeeded';
  exception when others then
    if sqlerrm not like '%USER_EMAIL_ALREADY_ACTIVE%' and sqlerrm not like '%INVITATION_NOT_FOUND%' then raise; end if;
  end;
  -- 10. Phase 2F.5.5 leave_types.is_paid schema & RLS isolation verification
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'leave_types'
      and column_name = 'is_paid'
      and data_type = 'boolean'
      and is_nullable = 'NO'
  ) then
    raise exception 'SCHEMA_FAIL: public.leave_types.is_paid (boolean NOT NULL) missing';
  end if;

  insert into public.leave_types (tenant_id, code, name, is_paid, allow_half_day, allow_negative_balance, is_active) values
    ('tenant-a', 'PL', 'Privilege Leave', true, true, false, true),
    ('tenant-b', 'LOP', 'Loss of Pay', false, true, true, true);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub', u_emp_a1::text, true);
  select count(*) into v_cnt from public.leave_types;
  if v_cnt <> 1 then raise exception 'RLS_FAIL: EMP_1 expected 1 leave_type, got %', v_cnt; end if;

  perform set_config('request.jwt.claim.sub', u_super::text, true);
  select count(*) into v_cnt from public.leave_types;
  if v_cnt <> 0 then raise exception 'RLS_FAIL: SUPER_ADMIN expected 0 leave_types, got %', v_cnt; end if;
  reset role;
end $$;

rollback;
