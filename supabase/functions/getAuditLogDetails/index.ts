import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  corsHeaders,
  errorResponse,
  isTenantOwnerOrAdmin,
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

  if (!isTenantOwnerOrAdmin(caller.role)) {
    return errorResponse('Only Tenant Owner, Super Admin, or Tenant Admin can view audit log details.', 403);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return errorResponse('Invalid JSON request body.', 400);
  }

  const eventId = String(body.eventId ?? '').trim();
  if (!eventId) return errorResponse('eventId is required.', 400);

  const { data: row, error } = await adminClient
    .from('audit_logs')
    .select('*')
    .eq('event_id', eventId)
    .eq('tenant_id', caller.tenantId)
    .maybeSingle();

  if (error || !row) return errorResponse('Audit log entry not found.', 404);

  return jsonResponse({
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
    metadata: row.metadata ?? {},
  });
});
