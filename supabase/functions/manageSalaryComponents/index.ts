import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { auditFailureResponse, errorResponse, handleCorsAndMethod, jsonResponse, sanitizeDbError, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { isValidIsoDate } from '../_shared/ist.ts';
import { canViewAllPayrollRole, isPayrollMakerRole, roundCurrency } from '../_shared/payrollMappers.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!canViewAllPayrollRole(caller.role)) {
    return errorResponse('Insufficient permissions to access salary components.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    return errorResponse('Cross-tenant salary component access is prohibited.', 403);
  }

  const action = String(body.action ?? 'LIST').toUpperCase();

  if (action === 'LIST') {
    const { data, error } = await adminClient
      .from('salary_components')
      .select('*')
      .eq('tenant_id', caller.tenantId)
      .order('category', { ascending: true })
      .order('code', { ascending: true });

    if (error) return errorResponse('Failed to load salary components.', 500);
    return jsonResponse({ components: data ?? [] });
  }

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Only Payroll Admin or Tenant Owner can modify salary components.', 403);
  }

  if (action === 'TOGGLE_STATUS') {
    const componentId = String(body.componentId ?? '').trim();
    const isActive = Boolean(body.isActive);
    if (!componentId) return errorResponse('componentId is required.', 400);

    const { data: updated, error } = await adminClient
      .from('salary_components')
      .update({ is_active: isActive, updated_by_uid: caller.uid })
      .eq('tenant_id', caller.tenantId)
      .eq('component_id', componentId)
      .select('*')
      .maybeSingle();

    if (error || !updated) return errorResponse('Salary component not found.', 404);

    try {
      await writeAuditLog(adminClient, {
        tenantId: caller.tenantId,
        eventType: 'SALARY_COMPONENT_STATUS_UPDATED',
        outcome: 'SUCCESS',
        actorUid: caller.uid,
        actorRole: caller.role,
        actorEmployeeId: caller.employeeId,
        targetResourceType: 'salary_components',
        targetResourceId: updated.component_id,
        metadata: { code: updated.code, isActive },
      });
    } catch (auditErr) {
      console.error('[manageSalaryComponents] audit write failed:', auditErr);
      return auditFailureResponse('Component status update', 'salary_components', String(updated.component_id));
    }

    return jsonResponse({ component: updated });
  }

  if (action === 'UPSERT') {
    const code = String(body.code ?? '').trim().toUpperCase();
    const name = String(body.name ?? '').trim();
    const category = String(body.category ?? '').trim().toUpperCase();
    const calculationType = String(body.calculationType ?? 'FIXED').trim().toUpperCase();
    const defaultValue = roundCurrency(Number(body.defaultValue ?? 0));
    const calculationBasis = typeof body.calculationBasis === 'string' ? body.calculationBasis.trim().slice(0, 100) : null;
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 250) : null;
    const effectiveFrom = String(body.effectiveFrom ?? '').trim();
    const effectiveTo = typeof body.effectiveTo === 'string' && body.effectiveTo.trim() ? body.effectiveTo.trim() : null;
    const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

    if (!/^[A-Z0-9_]{2,32}$/.test(code)) {
      return errorResponse('Component code must be 2-32 uppercase letters, digits, or underscores.', 400);
    }
    if (!name || name.length > 80) {
      return errorResponse('Valid component name is required.', 400);
    }
    if (category !== 'EARNING' && category !== 'DEDUCTION') {
      return errorResponse('Category must be EARNING or DEDUCTION.', 400);
    }
    if (calculationType !== 'FIXED' && calculationType !== 'PERCENTAGE') {
      return errorResponse('calculationType must be FIXED or PERCENTAGE.', 400);
    }
    if (!Number.isFinite(defaultValue) || defaultValue < 0) {
      return errorResponse('defaultValue must be non-negative.', 400);
    }
    if (!isValidIsoDate(effectiveFrom)) {
      return errorResponse('Valid effectiveFrom (YYYY-MM-DD) is required.', 400);
    }
    if (effectiveTo && (!isValidIsoDate(effectiveTo) || effectiveTo < effectiveFrom)) {
      return errorResponse('effectiveTo must be on or after effectiveFrom.', 400);
    }

    const componentId =
      typeof body.componentId === 'string' && body.componentId.trim()
        ? body.componentId.trim()
        : `${caller.tenantId}__${code}`;

    const { data: saved, error } = await adminClient
      .from('salary_components')
      .upsert(
        {
          component_id: componentId,
          tenant_id: caller.tenantId,
          code,
          name,
          category,
          calculation_type: calculationType,
          default_value: defaultValue,
          calculation_basis: calculationBasis,
          description,
          is_active: isActive,
          effective_from: effectiveFrom,
          effective_to: effectiveTo,
          updated_by_uid: caller.uid,
        },
        { onConflict: 'tenant_id,code' }
      )
      .select('*')
      .single();

    if (error || !saved) {
      const safe = sanitizeDbError(error, 'Failed to save salary component.');
      return errorResponse(safe.message, safe.status);
    }

    try {
      await writeAuditLog(adminClient, {
        tenantId: caller.tenantId,
        eventType: 'SALARY_COMPONENT_UPSERTED',
        outcome: 'SUCCESS',
        actorUid: caller.uid,
        actorRole: caller.role,
        actorEmployeeId: caller.employeeId,
        targetResourceType: 'salary_components',
        targetResourceId: saved.component_id,
        metadata: { code, category, calculationType, defaultValue },
      });
    } catch (auditErr) {
      console.error('[manageSalaryComponents] audit write failed:', auditErr);
      return auditFailureResponse('Salary component save', 'salary_components', String(saved.component_id));
    }

    return jsonResponse({ component: saved });
  }

  return errorResponse(`Unsupported action "${action}".`, 400);
});
