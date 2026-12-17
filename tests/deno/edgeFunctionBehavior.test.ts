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
