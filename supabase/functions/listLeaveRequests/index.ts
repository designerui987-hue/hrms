import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { errorResponse, handleCorsAndMethod, isHrOrAdmin, jsonResponse, verifyCaller } from '../_shared/auth.ts';
import { getServerIstDate, isValidIsoDate } from '../_shared/ist.ts';
import { paginateKeysetRows, parseKeysetCursor } from '../_shared/keysetCursor.ts';
import { mapLeaveRequestRow } from '../_shared/leaveMappers.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }

  const pageSize = Math.min(Math.max(Math.trunc(Number(body.pageSize ?? 50)) || 50, 1), 100);
  const status = typeof body.status === 'string' && body.status !== 'ALL' ? body.status : null;
  const fromDate = isValidIsoDate(body.fromDate) ? body.fromDate : null;
  const toDate = isValidIsoDate(body.toDate) ? body.toDate : null;

  const isHr = isHrOrAdmin(caller.role) || caller.role === 'HR_EXECUTIVE';
  let scope: 'organization' | 'team' | 'self' = 'self';
  if (isHr) {
    scope = 'organization';
  } else if (caller.role === 'MANAGER') {
    scope = 'team';
  }

  let teamIds: string[] = [caller.employeeId];
  let teamHierarchyUnavailable = false;
  if (scope === 'team') {
    const { data: reports } = await adminClient
      .from('employees')
      .select('employee_id')
      .eq('tenant_id', caller.tenantId)
      .eq('manager_id', caller.employeeId);
    const reportIds = (reports ?? []).map((r) => String(r.employee_id));
    teamIds = Array.from(new Set([caller.employeeId, ...reportIds]));
    teamHierarchyUnavailable = reportIds.length === 0;
  }

  let query = adminClient
    .from('leave_requests')
    .select('*')
    .eq('tenant_id', caller.tenantId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(pageSize + 1);

  if (scope === 'self') query = query.eq('employee_id', caller.employeeId);
  else if (scope === 'team') query = query.in('employee_id', teamIds);

  if (status) query = query.eq('status', status);
  if (fromDate) query = query.gte('from_date', fromDate);
  if (toDate) query = query.lte('to_date', toDate);

  if (body.cursor !== undefined && body.cursor !== null && String(body.cursor).trim() !== '') {
    const parsed = parseKeysetCursor(body.cursor, 'timestamp');
    if (!parsed.ok) return errorResponse(parsed.error, 400);
    const { sortValue, id } = parsed.cursor;
    query = query.or(`created_at.lt.${sortValue},and(created_at.eq.${sortValue},id.lt.${id})`);
  }

  const { data, error } = await query;
  if (error) return errorResponse('Unable to list leave requests.', 400);

  const rows = (data ?? []) as Array<Record<string, unknown> & { id: string }>;
  const { items, nextCursor, hasMore } = paginateKeysetRows(rows, pageSize, (r) => String(r.created_at ?? ''));

  return jsonResponse({
    requests: items.map((row) => {
      const canSeePrivateReview = isHr || String(row.employee_id) === caller.employeeId;
      return mapLeaveRequestRow(row, {
        includeCancellationReason: canSeePrivateReview,
        includeReviewComment: canSeePrivateReview,
      });
    }),
    nextCursor,
    hasMore,
    scope,
    serverDate: getServerIstDate(),
    teamHierarchyUnavailable,
  });
});
