import { assertEquals } from 'jsr:@std/assert@1';
import {
  auditFailureResponse,
  canCallerAssignRole,
  handleCorsAndMethod,
  isHrOrAdmin,
  isPlatformSuperAdmin,
  isTenantOwnerOrAdmin,
  sanitizeDbError,
} from '../../supabase/functions/_shared/auth.ts';

Deno.test('handleCorsAndMethod accepts OPTIONS with CORS headers', async () => {
  const res = handleCorsAndMethod(new Request('https://example.com/fn', { method: 'OPTIONS' }));
  assertEquals(res instanceof Response, true);
  assertEquals(res?.status, 200);
  assertEquals(await res?.text(), 'ok');
  assertEquals(res?.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');
});

Deno.test('handleCorsAndMethod allows POST to proceed to auth', () => {
  const res = handleCorsAndMethod(new Request('https://example.com/fn', { method: 'POST' }));
  assertEquals(res, null);
});

for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
  Deno.test(`handleCorsAndMethod rejects ${method} with 405 before DB access`, async () => {
    const res = handleCorsAndMethod(new Request('https://example.com/fn', { method }));
    assertEquals(res instanceof Response, true);
    assertEquals(res?.status, 405);
    const json = await res?.json();
    assertEquals(json.error, 'Method not allowed. Use POST.');
  });
}

Deno.test('sanitizeDbError maps domain error tokens without leaking raw SQL internals', () => {
  const mc = sanitizeDbError({ message: 'MAKER_CHECKER_VIOLATION: uid abc' }, 'fallback', 500);
  assertEquals(mc.status, 403);
  assertEquals(mc.message.includes('uid abc'), false);

  const selfApp = sanitizeDbError({ message: 'SELF_APPROVAL_PROHIBITED' }, 'fallback', 500);
  assertEquals(selfApp.status, 403);

  const mgrScope = sanitizeDbError({ message: 'MANAGER_SCOPE_VIOLATION' }, 'fallback', 500);
  assertEquals(mgrScope.status, 403);

  const already = sanitizeDbError({ message: 'CORRECTION_ALREADY_DECIDED' }, 'fallback', 500);
  assertEquals(already.status, 409);

  const plat = sanitizeDbError({ message: 'PLATFORM_ROLE_PROHIBITED' }, 'fallback', 400);
  assertEquals(plat.status, 403);

  const rawPg = sanitizeDbError(
    { message: 'violates foreign key constraint "fk_secret_internal" on relation "users"' },
    'Safe generic failure.',
    500
  );
  assertEquals(rawPg.status, 500);
  assertEquals(rawPg.message, 'Safe generic failure.');
});

Deno.test('auditFailureResponse communicates committed state and recovery path', async () => {
  const res = auditFailureResponse('Leave cancellation', 'leave_requests', 'lv_123');
  assertEquals(res.status, 500);
  const body = await res.json();
  assertEquals(body.committed, true);
  assertEquals(body.auditRecorded, false);
  assertEquals(body.targetResourceType, 'leave_requests');
  assertEquals(body.targetResourceId, 'lv_123');
  assertEquals(typeof body.recoveryAction, 'string');
});

Deno.test('platform SUPER_ADMIN separation and role assignment hierarchy', () => {
  assertEquals(isPlatformSuperAdmin('SUPER_ADMIN'), true);
  assertEquals(isHrOrAdmin('SUPER_ADMIN'), false);
  assertEquals(isTenantOwnerOrAdmin('SUPER_ADMIN'), false);
  assertEquals(canCallerAssignRole('TENANT_OWNER', 'SUPER_ADMIN'), false);
  assertEquals(canCallerAssignRole('SUPER_ADMIN', 'TENANT_OWNER'), false);
  assertEquals(canCallerAssignRole('HR_ADMIN', 'TENANT_ADMIN'), false);
  assertEquals(canCallerAssignRole('HR_ADMIN', 'EMPLOYEE'), true);
});

import { mapAttendanceRow, mapCorrectionRow } from '../../supabase/functions/_shared/ist.ts';
import {
  encodeKeysetCursor,
  paginateKeysetRows,
  parseKeysetCursor,
  quotePostgrestValue,
} from '../../supabase/functions/_shared/keysetCursor.ts';
import { mapLeaveRequestRow, mapOnLeaveTodaySummary } from '../../supabase/functions/_shared/leaveMappers.ts';

Deno.test('keysetCursor encodes, validates, and paginates without using look-ahead record', () => {
  const rows = [
    { id: '00000000-0000-0000-0000-000000000001', display_name: 'Asha Rao' },
    { id: '00000000-0000-0000-0000-000000000002', display_name: 'Asha Rao' },
    { id: '00000000-0000-0000-0000-000000000003', display_name: 'Vikram Sen' },
  ];
  const page1 = paginateKeysetRows(rows, 2, (r) => r.display_name);
  assertEquals(page1.hasMore, true);
  assertEquals(page1.items.length, 2);
  assertEquals(typeof page1.nextCursor, 'string');

  const parsed = parseKeysetCursor(page1.nextCursor, 'text');
  assertEquals(parsed.ok, true);
  if (parsed.ok) {
    assertEquals(parsed.cursor.sortValue, 'Asha Rao');
    assertEquals(parsed.cursor.id, '00000000-0000-0000-0000-000000000002');
  }

  const empty = paginateKeysetRows([], 10, () => '');
  assertEquals(empty, { items: [], nextCursor: null, hasMore: false });

  const single = paginateKeysetRows(rows.slice(0, 2), 2, (r) => r.display_name);
  assertEquals(single.hasMore, false);
  assertEquals(single.nextCursor, null);
});

Deno.test('keysetCursor rejects malformed, invalid-UUID, and wrong-type cursors', () => {
  assertEquals(parseKeysetCursor(null, 'text').ok, false);
  assertEquals(parseKeysetCursor('not-base64-json', 'timestamp').ok, false);
  assertEquals(parseKeysetCursor(encodeKeysetCursor('2026-12-31', 'bad-uuid'), 'iso_date').ok, false);
  assertEquals(
    parseKeysetCursor(encodeKeysetCursor('not-a-date', '00000000-0000-0000-0000-000000000001'), 'iso_date').ok,
    false
  );
  assertEquals(
    parseKeysetCursor(encodeKeysetCursor('bad-ts', '00000000-0000-0000-0000-000000000001'), 'timestamp').ok,
    false
  );
  assertEquals(quotePostgrestValue('Doe, "Jane"'), '"Doe, \\"Jane\\""');
});

Deno.test('data-minimization mappers strip internal UIDs, idempotency keys, and summary reasons', () => {
  const attDto = mapAttendanceRow({
    attendance_id: 'att_1',
    tenant_id: 't1',
    employee_id: 'E1',
    user_uid: 'secret-uid',
    created_by_uid: 'secret-uid',
    updated_by_uid: 'secret-uid',
    check_in_idempotency_key: 'idem-1',
    check_out_idempotency_key: 'idem-2',
    work_date: '2026-12-17',
    worked_minutes: 480,
    attendance_status: 'PRESENT',
    check_in_state: 'CHECKED_OUT',
  }) as Record<string, unknown>;
  assertEquals('userUid' in attDto, false);
  assertEquals('createdByUid' in attDto, false);
  assertEquals('updatedByUid' in attDto, false);
  assertEquals('checkInIdempotencyKey' in attDto, false);
  assertEquals('checkOutIdempotencyKey' in attDto, false);

  const payrollAttDto = mapAttendanceRow(
    {
      attendance_id: 'att_1',
      tenant_id: 't1',
      employee_id: 'E1',
      work_date: '2026-12-17',
      worked_minutes: 480,
      attendance_status: 'PRESENT',
      check_in_state: 'CHECKED_OUT',
      source: 'WEB_SELF_SERVICE',
    },
    { minimalPayroll: true }
  ) as Record<string, unknown>;
  assertEquals('source' in payrollAttDto, false);

  const corrDto = mapCorrectionRow({
    correction_id: 'c1',
    attendance_id: 'att_1',
    tenant_id: 't1',
    employee_id: 'E1',
    requester_uid: 'secret-uid',
    reviewed_by_uid: 'secret-mgr-uid',
    work_date: '2026-12-17',
    original_snapshot: {},
    requested_check_in_at: '2026-12-17T04:00:00Z',
    requested_check_out_at: '2026-12-17T12:00:00Z',
    requested_status: 'PRESENT',
    reason: 'Forgot',
    status: 'PENDING',
  }) as Record<string, unknown>;
  assertEquals('requesterUid' in corrDto, false);
  assertEquals('reviewedByUid' in corrDto, false);

  const leaveMgrDto = mapLeaveRequestRow(
    {
      leave_id: 'l1',
      tenant_id: 't1',
      employee_id: 'E1',
      requester_uid: 'secret-uid',
      reviewed_by_uid: 'secret-mgr',
      cancelled_by_uid: 'secret-uid',
      idempotency_key: 'idem-leave',
      leave_type: 'PL',
      from_date: '2026-12-20',
      to_date: '2026-12-20',
      day_unit: 'FULL_DAY',
      days: 1,
      leave_year: 2026,
      reason: 'Family event',
      cancellation_reason: 'Private medical',
      status: 'CANCELLED',
    },
    { includeCancellationReason: false }
  );
  assertEquals('requesterUid' in leaveMgrDto, false);
  assertEquals('idempotencyKey' in leaveMgrDto, false);
  assertEquals('cancellationReason' in leaveMgrDto, false);

  const onLeave = mapOnLeaveTodaySummary({
    leave_id: 'l1',
    tenant_id: 't1',
    employee_id: 'E1',
    leave_type: 'PL',
    from_date: '2026-12-20',
    to_date: '2026-12-20',
    day_unit: 'FULL_DAY',
    days: 1,
    reason: 'Private medical detail',
    review_comment: 'Private HR note',
    status: 'APPROVED',
  }) as Record<string, unknown>;
  assertEquals('reason' in onLeave, false);
  assertEquals('reviewComment' in onLeave, false);
});
