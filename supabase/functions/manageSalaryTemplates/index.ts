import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { auditFailureResponse, errorResponse, handleCorsAndMethod, jsonResponse, sanitizeDbError, verifyCaller, writeAuditLog } from '../_shared/auth.ts';
import { isValidIsoDate } from '../_shared/ist.ts';
import { canViewAllPayrollRole, isPayrollMakerRole, roundCurrency } from '../_shared/payrollMappers.ts';

interface TemplateComponentLine {
  code: string;
  name: string;
  category: 'EARNING' | 'DEDUCTION';
  calculationType: 'FIXED' | 'PERCENTAGE';
  value: number;
  computedAmount: number;
}

function computeTemplateBreakdown(rawLines: unknown[]): {
  lines: TemplateComponentLine[];
  totalEarnings: number;
  totalDeductions: number;
  estimatedGross: number;
  estimatedNet: number;
} {
  const sanitized = rawLines
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      code: String(item.code ?? '').trim().toUpperCase(),
      name: String(item.name ?? '').trim(),
      category: (String(item.category ?? 'EARNING').toUpperCase() === 'DEDUCTION'
        ? 'DEDUCTION'
        : 'EARNING') as 'EARNING' | 'DEDUCTION',
      calculationType: (String(item.calculationType ?? 'FIXED').toUpperCase() === 'PERCENTAGE'
        ? 'PERCENTAGE'
        : 'FIXED') as 'FIXED' | 'PERCENTAGE',
      value: roundCurrency(Math.max(0, Number(item.value ?? 0))),
    }))
    .filter((l) => l.code && l.name);

  // Use Basic component (code BASIC) as percentage basis if present, otherwise 0
  const basicLine = sanitized.find((l) => l.code === 'BASIC' && l.calculationType === 'FIXED');
  const basicAmount = basicLine ? basicLine.value : 0;

  let totalEarnings = 0;
  let totalDeductions = 0;

  const lines: TemplateComponentLine[] = sanitized.map((l) => {
    const computedAmount =
      l.calculationType === 'PERCENTAGE'
        ? roundCurrency((basicAmount * l.value) / 100)
        : roundCurrency(l.value);

    if (l.category === 'EARNING') totalEarnings = roundCurrency(totalEarnings + computedAmount);
    else totalDeductions = roundCurrency(totalDeductions + computedAmount);

    return { ...l, computedAmount };
  });

  const estimatedGross = roundCurrency(totalEarnings);
  const estimatedNet = roundCurrency(Math.max(0, estimatedGross - totalDeductions));

  return { lines, totalEarnings, totalDeductions, estimatedGross, estimatedNet };
}

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;
  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!canViewAllPayrollRole(caller.role)) {
    return errorResponse('Insufficient permissions to access salary structure templates.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  if (body.tenantId && String(body.tenantId).trim() !== caller.tenantId) {
    return errorResponse('Cross-tenant salary structure access is prohibited.', 403);
  }

  const action = String(body.action ?? 'LIST').toUpperCase();

  if (action === 'LIST') {
    const { data, error } = await adminClient
      .from('salary_structure_templates')
      .select('*')
      .eq('tenant_id', caller.tenantId)
      .order('effective_from', { ascending: false });

    if (error) return errorResponse('Failed to load salary structure templates.', 500);
    return jsonResponse({ templates: data ?? [] });
  }

  if (!isPayrollMakerRole(caller.role)) {
    return errorResponse('Only Payroll Admin or Tenant Owner can manage salary structures.', 403);
  }

  if (action === 'TOGGLE_STATUS') {
    const templateId = String(body.templateId ?? '').trim();
    const isActive = Boolean(body.isActive);
    if (!templateId) return errorResponse('templateId is required.', 400);

    const { data: updated, error } = await adminClient
      .from('salary_structure_templates')
      .update({ is_active: isActive, updated_by_uid: caller.uid })
      .eq('tenant_id', caller.tenantId)
      .eq('template_id', templateId)
      .select('*')
      .maybeSingle();

    if (error || !updated) return errorResponse('Salary structure template not found.', 404);

    try {
      await writeAuditLog(adminClient, {
        tenantId: caller.tenantId,
        eventType: 'SALARY_TEMPLATE_STATUS_UPDATED',
        outcome: 'SUCCESS',
        actorUid: caller.uid,
        actorRole: caller.role,
        actorEmployeeId: caller.employeeId,
        targetResourceType: 'salary_structure_templates',
        targetResourceId: updated.template_id,
        metadata: { code: updated.code, isActive },
      });
    } catch (auditErr) {
      console.error('[manageSalaryTemplates] audit write failed:', auditErr);
      return auditFailureResponse('Template status update', 'salary_structure_templates', String(updated.template_id));
    }

    return jsonResponse({ template: updated });
  }

  if (action === 'UPSERT') {
    const code = String(body.code ?? '').trim().toUpperCase();
    const name = String(body.name ?? '').trim();
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 250) : null;
    const effectiveFrom = String(body.effectiveFrom ?? '').trim();
    const rawComponents = Array.isArray(body.components) ? body.components : [];
    const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

    if (!/^[A-Z0-9_-]{2,40}$/.test(code)) {
      return errorResponse('Structure code must be 2-40 uppercase letters, digits, underscores, or hyphens.', 400);
    }
    if (!name || name.length > 80) {
      return errorResponse('Valid structure name is required.', 400);
    }
    if (!isValidIsoDate(effectiveFrom)) {
      return errorResponse('Valid effectiveFrom (YYYY-MM-DD) is required.', 400);
    }

    const { lines, totalEarnings, totalDeductions, estimatedGross, estimatedNet } =
      computeTemplateBreakdown(rawComponents);

    if (lines.length === 0) {
      return errorResponse('At least one valid salary component is required.', 400);
    }

    const templateId =
      typeof body.templateId === 'string' && body.templateId.trim()
        ? body.templateId.trim()
        : `${caller.tenantId}__${code}`;

    const { data: saved, error } = await adminClient
      .from('salary_structure_templates')
      .upsert(
        {
          template_id: templateId,
          tenant_id: caller.tenantId,
          code,
          name,
          description,
          components: lines,
          total_earnings: totalEarnings,
          total_deductions: totalDeductions,
          estimated_gross: estimatedGross,
          estimated_net: estimatedNet,
          effective_from: effectiveFrom,
          is_active: isActive,
          updated_by_uid: caller.uid,
        },
        { onConflict: 'tenant_id,code' }
      )
      .select('*')
      .single();

    if (error || !saved) {
      const safe = sanitizeDbError(error, 'Failed to save salary structure template.');
      return errorResponse(safe.message, safe.status);
    }

    try {
      await writeAuditLog(adminClient, {
        tenantId: caller.tenantId,
        eventType: 'SALARY_TEMPLATE_UPSERTED',
        outcome: 'SUCCESS',
        actorUid: caller.uid,
        actorRole: caller.role,
        actorEmployeeId: caller.employeeId,
        targetResourceType: 'salary_structure_templates',
        targetResourceId: saved.template_id,
        metadata: { code, totalEarnings, totalDeductions, estimatedNet },
      });
    } catch (auditErr) {
      console.error('[manageSalaryTemplates] audit write failed:', auditErr);
      return auditFailureResponse('Salary template save', 'salary_structure_templates', String(saved.template_id));
    }

    return jsonResponse({ template: saved });
  }

  return errorResponse(`Unsupported action "${action}".`, 400);
});
