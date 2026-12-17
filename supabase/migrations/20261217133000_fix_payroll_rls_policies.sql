-- ============================================================================
-- VetanOS Remediation Phase 1: Fix Overlapping Payroll RLS Policies
-- Replaces FOR ALL policies (which overlapped FOR SELECT policies) with
-- explicit FOR INSERT, FOR UPDATE, and FOR DELETE policies.
-- ============================================================================

-- 1. public.salary_components
drop policy if exists salary_components_payroll_write on public.salary_components;

drop policy if exists salary_components_payroll_insert on public.salary_components;
create policy salary_components_payroll_insert
  on public.salary_components for insert to authenticated
  with check (private.is_payroll_or_owner(tenant_id));

drop policy if exists salary_components_payroll_update on public.salary_components;
create policy salary_components_payroll_update
  on public.salary_components for update to authenticated
  using (private.is_payroll_or_owner(tenant_id))
  with check (private.is_payroll_or_owner(tenant_id));

drop policy if exists salary_components_payroll_delete on public.salary_components;
create policy salary_components_payroll_delete
  on public.salary_components for delete to authenticated
  using (private.is_payroll_or_owner(tenant_id));

-- 2. public.salary_structure_templates
drop policy if exists salary_templates_payroll_write on public.salary_structure_templates;

drop policy if exists salary_templates_payroll_insert on public.salary_structure_templates;
create policy salary_templates_payroll_insert
  on public.salary_structure_templates for insert to authenticated
  with check (private.is_payroll_or_owner(tenant_id));

drop policy if exists salary_templates_payroll_update on public.salary_structure_templates;
create policy salary_templates_payroll_update
  on public.salary_structure_templates for update to authenticated
  using (private.is_payroll_or_owner(tenant_id))
  with check (private.is_payroll_or_owner(tenant_id));

drop policy if exists salary_templates_payroll_delete on public.salary_structure_templates;
create policy salary_templates_payroll_delete
  on public.salary_structure_templates for delete to authenticated
  using (private.is_payroll_or_owner(tenant_id));
