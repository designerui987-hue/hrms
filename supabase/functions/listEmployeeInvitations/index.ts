import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  jsonResponse,
  verifyCaller,
} from '../_shared/auth.ts';
import { paginateKeysetRows, parseKeysetCursor } from '../_shared/keysetCursor.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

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
  const pageSize = Math.min(Math.max(Math.trunc(Number(body.pageSize ?? 25)) || 25, 1), 100);

  let query = adminClient
    .from('invitations')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (status) query = query.eq('status', status);
  if (employeeId) query = query.eq('employee_id', employeeId);

  if (body.cursor !== undefined && body.cursor !== null && String(body.cursor).trim() !== '') {
    const parsed = parseKeysetCursor(body.cursor, 'timestamp');
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const { sortValue, id } = parsed.cursor;
    query = query.or(`created_at.lt.${sortValue},and(created_at.eq.${sortValue},id.lt.${id})`);
  }

  const { data, error } = await query;
  if (error) return errorResponse('Unable to list invitations.', 400);

  const rows = (data ?? []) as Array<Record<string, unknown> & { id: string }>;
  const { items, nextCursor, hasMore } = paginateKeysetRows(rows, pageSize, (r) => String(r.created_at ?? ''));

  return jsonResponse({
    invitations: items.map((row) => ({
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
    nextCursor,
    hasMore,
  });
});
