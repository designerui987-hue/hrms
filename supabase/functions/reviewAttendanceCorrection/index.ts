import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  sanitizeDbError,
  verifyCaller,
} from '../_shared/auth.ts';
import { mapCorrectionRow } from '../_shared/ist.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role) && caller.role !== 'MANAGER') {
    return errorResponse('Only Managers or HR/Tenant Administrators can review attendance corrections.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const correctionId = String(body.correctionId ?? '').trim();
  const decision = String(body.decision ?? '').trim();
  const reviewReason =
    typeof body.reviewReason === 'string' && body.reviewReason.trim() ? body.reviewReason.trim() : null;

  if (!correctionId) return errorResponse('correctionId is required.', 400);
  if (decision !== 'APPROVED' && decision !== 'REJECTED') {
    return errorResponse('decision must be APPROVED or REJECTED.', 400);
  }

  const { data: updated, error: rpcErr } = await adminClient.rpc('rpc_review_attendance_correction_atomic', {
    p_tenant_id: caller.tenantId,
    p_correction_id: correctionId,
    p_reviewer_uid: caller.uid,
    p_reviewer_employee_id: caller.employeeId,
    p_reviewer_role: caller.role,
    p_decision: decision,
    p_review_reason: reviewReason,
  });

  if (rpcErr || !updated) {
    const safe = sanitizeDbError(rpcErr, 'Unable to review attendance correction.', 500);
    return errorResponse(safe.message, safe.status);
  }

  return jsonResponse(mapCorrectionRow(updated as Record<string, unknown>));
});
