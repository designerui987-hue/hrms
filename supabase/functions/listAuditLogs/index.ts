import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  isTenantOwnerOrAdmin,
  jsonResponse,
  verifyCaller,
} from '../_shared/auth.ts';
import { paginateAuditRows, parseAuditCursor } from '../_shared/auditCursor.ts';

function toDto(row: Record<string, unknown>) {
  return {
    eventId: row.event_id,
    eventType: row.event_type,
    outcome: row.outcome,
    occurredAtIso: row.occurred_at,
    actorUid: row.actor_uid,
    actorRole: row.actor_role,
    actorEmployeeId: row.actor_employee_id ?? null,
    targetResourceType: row.target_resource_type,
    targetResourceId: row.target_resource_id,
    targetEmployeeId: row.target_employee_id ?? null,
    metadata: (row.metadata as Record<string, unknown>) ?? {},
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  if (!isTenantOwnerOrAdmin(caller.role)) {
    return errorResponse('Only Tenant Owner or Tenant Admin can view audit logs.', 403);
  }

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const pageSize = Math.min(Math.max(Number(body.pageSize ?? 25), 1), 100);
  let query = adminClient
    .from('audit_logs')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('occurred_at', { ascending: false })
    .order('event_id', { ascending: false })
    .limit(pageSize + 1);

  if (body.cursor !== undefined && body.cursor !== null && String(body.cursor).trim() !== '') {
    const parsed = parseAuditCursor(body.cursor);
    if (!parsed.ok) {
      return errorResponse(parsed.error, 400);
    }
    const { occurredAt, eventId } = parsed.cursor;
    query = query.or(
      `occurred_at.lt.${occurredAt},and(occurred_at.eq.${occurredAt},event_id.lt.${eventId})`
    );
  }

  if (typeof body.eventType === 'string' && body.eventType.trim()) {
    query = query.eq('event_type', body.eventType.trim());
  }
  if (typeof body.outcome === 'string' && body.outcome !== 'ALL') {
    query = query.eq('outcome', body.outcome);
  }
  if (typeof body.fromIso === 'string' && body.fromIso.trim()) {
    query = query.gte('occurred_at', body.fromIso.trim());
  }
  if (typeof body.toIso === 'string' && body.toIso.trim()) {
    query = query.lte('occurred_at', body.toIso.trim());
  }

  const { data, error } = await query;
  if (error) return errorResponse(error.message || 'Unable to load audit logs.', 400);

  const rows = (data ?? []) as Array<Record<string, unknown> & { occurred_at: string; event_id: string }>;
  const { items, nextCursor, hasMore } = paginateAuditRows(rows, pageSize);

  return jsonResponse({
    events: items.map(toDto),
    nextCursor,
    hasMore,
  });
});
