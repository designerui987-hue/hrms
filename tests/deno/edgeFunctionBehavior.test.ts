import { assertEquals } from 'jsr:@std/assert@1';
import {
  auditFailureResponse,
  buildOriginScopedCorsHeaders,
  canCallerAssignRole,
  deliverAuthInvitationOrRecovery,
  handleCorsAndMethod,
  isHrOrAdmin,
  isPlatformSuperAdmin,
  isTenantOwnerOrAdmin,
  parseAllowedAppOrigins,
  resolveAllowListedRedirectUrl,
  sanitizeDbError,
  sha256Hex,
  timingSafeEqualHex,
  writeAuditLog,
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
  escapePostgrestIlikePattern,
  extractSortedDepartments,
  paginateKeysetRows,
  parseKeysetCursor,
  quotePostgrestValue,
} from '../../supabase/functions/_shared/keysetCursor.ts';
import {
  mapHolidayRow,
  mapLeaveBalanceRow,
  mapLeaveRequestRow,
  mapOnLeaveTodaySummary,
} from '../../supabase/functions/_shared/leaveMappers.ts';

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
      review_comment: 'Internal HR review note',
      cancellation_reason: 'Private medical',
      status: 'CANCELLED',
    },
    { includeCancellationReason: false, includeReviewComment: false }
  );
  assertEquals('requesterUid' in leaveMgrDto, false);
  assertEquals('idempotencyKey' in leaveMgrDto, false);
  assertEquals('cancellationReason' in leaveMgrDto, false);
  assertEquals('reviewComment' in leaveMgrDto, false);

  const leaveSelfDto = mapLeaveRequestRow(
    {
      leave_id: 'l1',
      tenant_id: 't1',
      employee_id: 'E1',
      leave_type: 'PL',
      from_date: '2026-12-20',
      to_date: '2026-12-20',
      day_unit: 'FULL_DAY',
      days: 1,
      leave_year: 2026,
      reason: 'Family event',
      review_comment: 'Approved by HR',
      cancellation_reason: 'Plans changed',
      status: 'CANCELLED',
    },
    { includeCancellationReason: true, includeReviewComment: true }
  );
  assertEquals(leaveSelfDto.reviewComment, 'Approved by HR');
  assertEquals(leaveSelfDto.cancellationReason, 'Plans changed');

  const balDto = mapLeaveBalanceRow({
    balance_id: 'b1',
    tenant_id: 't1',
    employee_id: 'E1',
    leave_year: 2026,
    entitlements: {},
    updated_at: '2026-12-17T00:00:00Z',
    updated_by_uid: 'secret-hr-uid',
  }) as Record<string, unknown>;
  assertEquals('updatedByUid' in balDto, false);

  const holDto = mapHolidayRow({
    holiday_id: 'h1',
    tenant_id: 't1',
    date: '2026-01-26',
    name: 'Republic Day',
    state: 'ALL',
    optional: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    created_by_uid: 'secret-hr-uid',
  }) as Record<string, unknown>;
  assertEquals('createdByUid' in holDto, false);

  const corrMgrPendingDto = mapCorrectionRow(
    {
      correction_id: 'c2',
      attendance_id: 'att_2',
      tenant_id: 't1',
      employee_id: 'E1',
      work_date: '2026-12-17',
      original_snapshot: { attendanceStatus: 'ABSENT' },
      requested_check_in_at: '2026-12-17T04:00:00Z',
      requested_check_out_at: '2026-12-17T12:00:00Z',
      requested_status: 'PRESENT',
      reason: 'Forgot',
      review_reason: 'Private HR note',
      applied_snapshot: { attendanceStatus: 'PRESENT' },
      status: 'PENDING',
    },
    { includeReviewReason: false, includeAppliedSnapshot: false, includeOriginalSnapshot: true }
  );
  assertEquals('reviewReason' in corrMgrPendingDto, false);
  assertEquals('appliedSnapshot' in corrMgrPendingDto, false);
  assertEquals('originalSnapshot' in corrMgrPendingDto, true);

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

Deno.test('keysetCursor traverses multi-page duplicate sort values with zero duplicates or skips', () => {
  const dataset = [
    { id: '00000000-0000-0000-0000-000000000001', display_name: 'Asha Rao' },
    { id: '00000000-0000-0000-0000-000000000002', display_name: 'Asha Rao' },
    { id: '00000000-0000-0000-0000-000000000003', display_name: 'Asha Rao' },
    { id: '00000000-0000-0000-0000-000000000004', display_name: 'Vikram Sen' },
    { id: '00000000-0000-0000-0000-000000000005', display_name: 'Vikram Sen' },
  ];

  const collectedIds: string[] = [];
  let cursor: string | null = null;
  let guard = 0;

  while (guard < 10) {
    const parsed = cursor ? parseKeysetCursor(cursor, 'text') : null;
    const filtered: typeof dataset = parsed && parsed.ok
      ? dataset.filter(
          (r) =>
            r.display_name > parsed.cursor.sortValue ||
            (r.display_name === parsed.cursor.sortValue && r.id > parsed.cursor.id)
        )
      : dataset;
    const page = paginateKeysetRows(filtered.slice(0, 3), 2, (r) => r.display_name);
    for (const item of page.items) collectedIds.push(item.id);
    cursor = page.nextCursor;
    guard += 1;
    if (!cursor) break;
  }

  assertEquals(guard, 3);
  assertEquals(collectedIds, dataset.map((d) => d.id));
});

Deno.test('escapePostgrestIlikePattern and quotePostgrestValue neutralize PostgREST and LIKE metacharacters', () => {
  const malicious = '100%_test\\a,b(c)"d';
  const escaped = escapePostgrestIlikePattern(malicious);
  assertEquals(escaped, '100\\%\\_test\\\\a,b(c)"d');
  const quoted = quotePostgrestValue(`%${escaped}%`);
  assertEquals(quoted, '"%100\\\\%\\\\_test\\\\\\\\a,b(c)\\"d%"');
});

Deno.test('keysetCursor rejects mismatched sort modes and traverses descending duplicate joining_date tie-breakers', () => {
  const ascCursor = encodeKeysetCursor('Asha Rao', '00000000-0000-0000-0000-000000000001', 'name_asc');
  const mismatch = parseKeysetCursor(ascCursor, 'text', 'name_desc');
  assertEquals(mismatch.ok, false);

  const joiningDataset = [
    { id: '00000000-0000-0000-0000-000000000005', joining_date: '2026-12-10' },
    { id: '00000000-0000-0000-0000-000000000004', joining_date: '2026-12-10' },
    { id: '00000000-0000-0000-0000-000000000003', joining_date: '2026-11-01' },
    { id: '00000000-0000-0000-0000-000000000002', joining_date: '2026-11-01' },
    { id: '00000000-0000-0000-0000-000000000001', joining_date: '2026-10-15' },
  ];

  const collectedIds: string[] = [];
  let cursor: string | null = null;
  let guard = 0;

  while (guard < 10) {
    const parsed = cursor ? parseKeysetCursor(cursor, 'iso_date', 'joining_desc') : null;
    if (parsed && !parsed.ok) {
      throw new Error(parsed.error);
    }
    const filtered: typeof joiningDataset = parsed && parsed.ok
      ? joiningDataset.filter(
          (r) =>
            r.joining_date < parsed.cursor.sortValue ||
            (r.joining_date === parsed.cursor.sortValue && r.id < parsed.cursor.id)
        )
      : joiningDataset;
    const page = paginateKeysetRows(filtered.slice(0, 3), 2, (r) => r.joining_date, 'joining_desc');
    for (const item of page.items) collectedIds.push(item.id);
    cursor = page.nextCursor;
    guard += 1;
    if (!cursor) break;
  }

  assertEquals(guard, 3);
  assertEquals(collectedIds, joiningDataset.map((d) => d.id));
});

Deno.test('extractSortedDepartments returns complete sorted departments independent of page/search/status', () => {
  const allScopedRows = [
    { id: '00000000-0000-0000-0000-000000000001', department: 'Engineering', status: 'ACTIVE' },
    { id: '00000000-0000-0000-0000-000000000002', department: 'Engineering', status: 'ACTIVE' },
    { id: '00000000-0000-0000-0000-000000000003', department: '  Security ', status: 'ON_NOTICE' },
    { id: '00000000-0000-0000-0000-000000000004', department: 'Finance', status: 'INACTIVE' },
    { id: '00000000-0000-0000-0000-000000000005', department: '', status: 'ACTIVE' },
    { id: '00000000-0000-0000-0000-000000000006', department: null, status: 'ACTIVE' },
  ];

  // Even when pageSize=2 only returns Engineering on page 1 or status=ACTIVE excludes Finance/Security,
  // extractSortedDepartments over the scope-filtered metadata returns all non-empty departments.
  const page1 = paginateKeysetRows(allScopedRows.slice(0, 3), 2, (r) => r.department ?? '');
  assertEquals(page1.items.length, 2);
  assertEquals(extractSortedDepartments(allScopedRows), ['Engineering', 'Finance', 'Security']);
});

Deno.test('Phase 2G.1 bootstrap hash comparison, redirect allow-list, and DB error mapping', async () => {
  const h1 = await sha256Hex('secret-bootstrap-code-123');
  const h2 = await sha256Hex('secret-bootstrap-code-123');
  const h3 = await sha256Hex('wrong-bootstrap-code-456');
  assertEquals(timingSafeEqualHex(h1, h2), true);
  assertEquals(timingSafeEqualHex(h1, h3), false);
  assertEquals(timingSafeEqualHex('', ''), false);

  const allowList = 'https://hrms.example.com,http://localhost:3000';
  const allowedReq = new Request('https://fn.local/invite', {
    headers: { origin: 'https://hrms.example.com' },
  });
  assertEquals(
    resolveAllowListedRedirectUrl(allowedReq, '/?mode=activate', allowList),
    'https://hrms.example.com/?mode=activate'
  );

  const evilReq = new Request('https://fn.local/invite', {
    headers: { origin: 'https://evil.attacker.test' },
  });
  assertEquals(
    resolveAllowListedRedirectUrl(evilReq, '/?mode=activate', allowList),
    'https://hrms.example.com/?mode=activate'
  );

  assertEquals(sanitizeDbError({ message: 'BOOTSTRAP_ALREADY_CONFIGURED' }, 'fallback').status, 409);
  assertEquals(sanitizeDbError({ message: 'BOOTSTRAP_TOKEN_REPLAYED' }, 'fallback').status, 403);
  assertEquals(sanitizeDbError({ message: 'SINGLE_COMPANY_CONSTRAINT' }, 'fallback').status, 409);
  assertEquals(sanitizeDbError({ message: 'LAST_TENANT_ADMIN_PROTECTED' }, 'fallback').status, 409);
});

Deno.test('Phase 2G.1.1 origin-scoped CORS rejects missing/unapproved Origin and allows approved Origin without wildcard', () => {
  const allowed = parseAllowedAppOrigins('https://hrms.company.com, http://localhost:3000/');
  assertEquals(allowed, ['https://hrms.company.com', 'http://localhost:3000']);
  assertEquals(parseAllowedAppOrigins(''), []);

  const missingOrigin = new Request('https://fn.local/bootstrap', { method: 'POST' });
  assertEquals(buildOriginScopedCorsHeaders(missingOrigin, allowed), null);

  const evilOrigin = new Request('https://fn.local/bootstrap', {
    method: 'POST',
    headers: { origin: 'https://evil.example.com' },
  });
  assertEquals(buildOriginScopedCorsHeaders(evilOrigin, allowed), null);

  const approvedOrigin = new Request('https://fn.local/bootstrap', {
    method: 'POST',
    headers: { origin: 'https://hrms.company.com' },
  });
  const headers = buildOriginScopedCorsHeaders(approvedOrigin, allowed);
  assertEquals(headers?.['Access-Control-Allow-Origin'], 'https://hrms.company.com');
  assertEquals(headers?.Vary, 'Origin');
});

Deno.test('Phase 2G.1.1 deliverAuthInvitationOrRecovery handles fresh invite, unactivated retry, and active conflict', async () => {
  const makeMockClient = (opts: {
    inviteError?: { code?: string; message?: string } | null;
    existingUser?: { uid: string } | null;
    resetError?: { message: string } | null;
  }) =>
    ({
      auth: {
        admin: {
          inviteUserByEmail: async () => ({ data: null, error: opts.inviteError ?? null }),
        },
        resetPasswordForEmail: async () => ({ data: null, error: opts.resetError ?? null }),
      },
      from: () => ({
        select: () => ({
          ilike: () => ({
            maybeSingle: async () => ({ data: opts.existingUser ?? null, error: null }),
          }),
        }),
      }),
    }) as unknown as Parameters<typeof deliverAuthInvitationOrRecovery>[0];

  const fresh = await deliverAuthInvitationOrRecovery(makeMockClient({}), {
    email: 'new.user@company.com',
    redirectTo: 'https://hrms.company.com/?mode=activate',
    data: { role: 'EMPLOYEE' },
  });
  assertEquals(fresh, { ok: true, deliveryMethod: 'invite' });

  const retryExistingUnactivated = await deliverAuthInvitationOrRecovery(
    makeMockClient({
      inviteError: { code: 'email_exists', message: 'User already registered' },
      existingUser: null,
    }),
    {
      email: 'retry.user@company.com',
      redirectTo: 'https://hrms.company.com/?mode=activate',
      data: { role: 'EMPLOYEE' },
    }
  );
  assertEquals(retryExistingUnactivated, { ok: true, deliveryMethod: 'recovery_resend' });

  const alreadyActive = await deliverAuthInvitationOrRecovery(
    makeMockClient({
      inviteError: { code: 'email_exists', message: 'User already registered' },
      existingUser: { uid: '00000000-0000-0000-0000-000000000001' },
    }),
    {
      email: 'active.user@company.com',
      data: { role: 'EMPLOYEE' },
    }
  );
  assertEquals(alreadyActive.ok, false);
  if (!alreadyActive.ok) {
    assertEquals(alreadyActive.code, 'USER_ALREADY_ACTIVE');
  }
});

Deno.test('Phase 2G.1.1 writeAuditLog redacts secret, token, and password keys from metadata', async () => {
  let capturedRow: Record<string, unknown> | null = null;
  const mockClient = {
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        capturedRow = row;
        return { error: null };
      },
    }),
  } as unknown as Parameters<typeof writeAuditLog>[0];

  await writeAuditLog(mockClient, {
    tenantId: 't1',
    eventType: 'USER_ACCOUNT_STATUS_UPDATED',
    outcome: 'SUCCESS',
    actorUid: 'u1',
    actorRole: 'TENANT_ADMIN',
    actorEmployeeId: 'E1',
    targetResourceType: 'users',
    targetResourceId: 'u2',
    metadata: {
      previousStatus: 'ACTIVE',
      nextStatus: 'SUSPENDED',
      password: 'must-be-redacted',
      bootstrapToken: 'must-be-redacted',
      secretKey: 'must-be-redacted',
    },
  });

  const meta = (capturedRow as unknown as { metadata: Record<string, unknown> }).metadata;
  assertEquals(meta.previousStatus, 'ACTIVE');
  assertEquals(meta.nextStatus, 'SUSPENDED');
  assertEquals('password' in meta, false);
  assertEquals('bootstrapToken' in meta, false);
  assertEquals('secretKey' in meta, false);
});
