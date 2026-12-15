import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  isHrOrAdmin,
  jsonResponse,
  verifyCaller,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isHrOrAdmin(caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can list invitations.', 403);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const status = typeof body.status === 'string' && body.status !== 'ALL' ? body.status : null;
  const employeeId = typeof body.employeeId === 'string' && body.employeeId.trim() ? body.employeeId.trim() : null;
  const pageSize = Math.min(Math.max(Number(body.pageSize ?? 25), 1), 100);

  let query = adminClient
    .from('invitations')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('created_at', { ascending: false })
    .limit(pageSize + 1);

  if (status) query = query.eq('status', status);
  if (employeeId) query = query.eq('employee_id', employeeId);

  const { data, error } = await query;
  if (error) return errorResponse(error.message || 'Unable to list invitations.', 400);

  const rows = (data ?? []) as Record<string, unknown>[];
  const hasMore = rows.length > pageSize;
  const sliced = rows.slice(0, pageSize);

  return jsonResponse({
    invitations: sliced.map((row) => ({
      invitationId: row.id,
      tenantId: row.tenant_id,
      employeeId: row.employee_id,
      workEmail: row.email,
      role: row.role,
      status: row.status,
      expiresAt: row.expires_at,
      sentAt: row.sent_at ?? null,
      attemptCount: row.attempt_count ?? 1,
      acceptedAt: row.accepted_at ?? null,
      revokedAt: row.revoked_at ?? null,
      lastErrorCode: row.last_error_code ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    nextCursor: null,
    hasMore,
  });
});
