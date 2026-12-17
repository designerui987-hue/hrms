import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FORBIDDEN_PROD_PROJECT_REF,
  HarnessConfigError,
  loadStagingHarnessConfig,
  runStagingJwtSmokeSuite,
  sanitizeDetail,
  STAGING_PROJECT_REF,
  type AuthAdapter,
  type SignedInSession,
} from './staging/realJwtEdgeHarness';

function makeValidEnv(): Record<string, string> {
  return {
    STAGING_SUPABASE_URL: `https://${STAGING_PROJECT_REF}.supabase.co`,
    STAGING_SUPABASE_ANON_KEY: 'anon-staging-placeholder',
    STAGING_EXPECTED_TENANT_ID: 'staging-tenant-alpha',
    STAGING_TENANT_ADMIN_EMAIL: 'ta@staging.test',
    STAGING_TENANT_ADMIN_PASSWORD: 'pw1',
    STAGING_HR_ADMIN_EMAIL: 'hr@staging.test',
    STAGING_HR_ADMIN_PASSWORD: 'pw2',
    STAGING_MANAGER_EMAIL: 'mgr@staging.test',
    STAGING_MANAGER_PASSWORD: 'pw3',
    STAGING_EMPLOYEE_EMAIL: 'emp@staging.test',
    STAGING_EMPLOYEE_PASSWORD: 'pw4',
    STAGING_PAYROLL_ADMIN_EMAIL: 'pay@staging.test',
    STAGING_PAYROLL_ADMIN_PASSWORD: 'pw5',
  };
}

function makeMockAuth(
  overrides: Partial<Record<string, { role?: string; tenant_id?: string; status?: string; tenantStatus?: string; signOutErr?: Error; signInErr?: Error }>> = {}
): { auth: AuthAdapter; signedOutEmails: string[] } {
  const signedOutEmails: string[] = [];
  const roleByPrefix: Record<string, string> = {
    'ta@': 'TENANT_ADMIN',
    'hr@': 'HR_ADMIN',
    'mgr@': 'MANAGER',
    'emp@': 'EMPLOYEE',
    'pay@': 'PAYROLL_ADMIN',
  };

  const auth: AuthAdapter = {
    async signIn(email): Promise<SignedInSession> {
      const ov = overrides[email];
      if (ov?.signInErr) throw ov.signInErr;
      const prefix = Object.keys(roleByPrefix).find((p) => email.startsWith(p));
      const defaultRole = prefix ? roleByPrefix[prefix] : 'EMPLOYEE';
      const uid = `uid-${email}`;
      return {
        accessToken: `jwt-for-${email}`,
        authUid: uid,
        authEmail: email.toLowerCase(),
        async fetchProvisionedProfile() {
          return {
            uid,
            email: email.toLowerCase(),
            tenant_id: ov?.tenant_id ?? 'staging-tenant-alpha',
            role: ov?.role ?? defaultRole,
            status: ov?.status ?? 'ACTIVE',
            tenantStatus: ov?.tenantStatus ?? 'ACTIVE',
          };
        },
        async signOut() {
          if (ov?.signOutErr) throw ov.signOutErr;
          signedOutEmails.push(email);
        },
      };
    },
  };

  return { auth, signedOutEmails };
}

describe('Phase 2F.5.2 — Hardened Real JWT Edge Function Test Harness (Mocked Unit Suite)', () => {
  it('fails clearly when required staging credentials or STAGING_EXPECTED_TENANT_ID are missing', () => {
    assert.throws(
      () => loadStagingHarnessConfig({ STAGING_SUPABASE_URL: `https://${STAGING_PROJECT_REF}.supabase.co` }),
      (err: unknown) => {
        assert.ok(err instanceof HarnessConfigError);
        assert.ok(err.missingVars.includes('STAGING_SUPABASE_ANON_KEY'));
        assert.ok(err.missingVars.includes('STAGING_EXPECTED_TENANT_ID'));
        assert.ok(err.missingVars.includes('STAGING_TENANT_ADMIN_EMAIL'));
        return true;
      }
    );
  });

  it('refuses to run against the forbidden production project ref', () => {
    const env = makeValidEnv();
    env.STAGING_SUPABASE_URL = `https://${FORBIDDEN_PROD_PROJECT_REF}.supabase.co`;
    assert.throws(
      () => loadStagingHarnessConfig(env),
      (err: unknown) => err instanceof HarnessConfigError && err.message.includes(FORBIDDEN_PROD_PROJECT_REF)
    );
  });

  it('redacts Bearer tokens, JWTs, and passwords from diagnostic output', () => {
    const redacted = sanitizeDetail('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig password=secret');
    assert.doesNotMatch(redacted, /eyJhbGci/);
    assert.doesNotMatch(redacted, /secret/);
    assert.match(redacted, /\[REDACTED/);
  });

  it('proves _shared/auth.ts derives authorization strictly from public.users and tenants, never user_metadata', () => {
    const authSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/_shared/auth.ts'),
      'utf8'
    );
    assert.doesNotMatch(authSrc, /user_metadata|app_metadata/);
    assert.match(authSrc, /\.from\('users'\)\s*\.select\('uid, email, display_name, tenant_id, employee_id, role, status'\)/);
    assert.match(authSrc, /\.from\('tenants'\)\s*\.select\('id, status'\)/);
    assert.match(authSrc, /tenant\.status !== 'ACTIVE'/);
    assert.match(authSrc, /profile\.status !== 'ACTIVE'/);

    const harnessSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'tests/staging/realJwtEdgeHarness.ts'),
      'utf8'
    );
    assert.doesNotMatch(harnessSrc, /updateUser\(/, 'Smoke harness must never mutate Auth user metadata');
  });

  it('verifies pre-flight identity, 5 identities, 405, negative checks, cross-tenant markers, and session signOut', async () => {
    const env = {
      ...makeValidEnv(),
      STAGING_INACTIVE_USER_EMAIL: 'inactive@staging.test',
      STAGING_INACTIVE_USER_PASSWORD: 'pw6',
      STAGING_INACTIVE_TENANT_EMAIL: 'suspended@staging.test',
      STAGING_INACTIVE_TENANT_PASSWORD: 'pw7',
      STAGING_CROSS_TENANT_EMAIL: 'cross@staging.test',
      STAGING_CROSS_TENANT_PASSWORD: 'pw8',
      STAGING_PRIMARY_TENANT_LEAVE_MARKER: 'ALPHA_ONLY',
      STAGING_CROSS_TENANT_LEAVE_MARKER: 'BETA_ONLY',
    };
    const cfg = loadStagingHarnessConfig(env);
    const { auth, signedOutEmails } = makeMockAuth();

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const authHeader = (init?.headers as Record<string, string>)?.Authorization ?? '';
      const method = init?.method ?? 'POST';

      if (method === 'GET') {
        return new Response(JSON.stringify({ error: 'Method not allowed. Use POST.' }), { status: 405 });
      }
      if (!authHeader || authHeader.includes('not.a.valid.jwt')) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
      }
      if (authHeader.includes('inactive@')) {
        return new Response(JSON.stringify({ error: 'Your VetanOS account is not ACTIVE.' }), { status: 403 });
      }
      if (authHeader.includes('suspended@')) {
        return new Response(JSON.stringify({ error: 'Tenant is inactive or suspended.' }), { status: 403 });
      }
      if (url.endsWith('/getAttendanceSummary')) {
        const scope = authHeader.includes('emp@')
          ? 'self'
          : authHeader.includes('mgr@')
            ? 'team'
            : 'organization';
        return new Response(JSON.stringify({ scope, totalRecords: 0 }), { status: 200 });
      }
      if (url.endsWith('/listLeaveTypes')) {
        const codes = authHeader.includes('cross@')
          ? [{ code: 'BETA_ONLY' }]
          : [{ code: 'ALPHA_ONLY' }];
        return new Response(JSON.stringify({ leaveTypes: codes }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    };

    const summary = await runStagingJwtSmokeSuite(cfg, { auth, fetchImpl: mockFetch });
    assert.equal(summary.suiteType, 'LIVE_SIGNED_JWT_EDGE_SMOKE');
    assert.equal(summary.failed, 0);
    assert.equal(summary.cleanupFailures, 0);
    // Expired JWTs were not provided, so those 2 checks remain SKIPPED
    assert.equal(summary.skipped, 2);
    assert.equal(signedOutEmails.length, 8);
  });

  it('rejects arbitrary sign-in errors as failures rather than authz passes and records cleanup failures', async () => {
    const env = {
      ...makeValidEnv(),
      STAGING_INACTIVE_USER_EMAIL: 'inactive@staging.test',
      STAGING_INACTIVE_USER_PASSWORD: 'wrong-password',
    };
    const cfg = loadStagingHarnessConfig(env);
    const { auth } = makeMockAuth({
      'inactive@staging.test': { signInErr: new Error('Invalid login credentials') },
      'emp@staging.test': { signOutErr: new Error('Sign-out network failure') },
    });

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const authHeader = (init?.headers as Record<string, string>)?.Authorization ?? '';
      const method = init?.method ?? 'POST';
      if (method === 'GET') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405 });
      if (!authHeader || authHeader.includes('not.a.valid.jwt')) return new Response(JSON.stringify({}), { status: 401 });
      if (url.endsWith('/getAttendanceSummary')) {
        const scope = authHeader.includes('emp@') ? 'self' : authHeader.includes('mgr@') ? 'team' : 'organization';
        return new Response(JSON.stringify({ scope }), { status: 200 });
      }
      return new Response(JSON.stringify({ leaveTypes: [] }), { status: 200 });
    };

    const summary = await runStagingJwtSmokeSuite(cfg, { auth, fetchImpl: mockFetch });
    assert.equal(summary.infrastructureFailures, 1);
    assert.equal(summary.cleanupFailures, 1);
    // Cross-tenant (without markers) + 2 expired JWTs + inactive tenant = 4 skipped
    assert.equal(summary.skipped, 4);
  });

  it('fails pre-flight identity check when provisioned public.users role or tenant_id mismatches', async () => {
    const cfg = loadStagingHarnessConfig(makeValidEnv());
    const { auth } = makeMockAuth({
      'emp@staging.test': { role: 'HR_ADMIN', tenant_id: 'wrong-tenant' },
    });
    const mockFetch: typeof fetch = async (_input, init) => {
      const authHeader = (init?.headers as Record<string, string>)?.Authorization ?? '';
      if (!authHeader || authHeader.includes('not.a.valid.jwt')) return new Response(JSON.stringify({}), { status: 401 });
      return new Response(JSON.stringify({ scope: 'organization', leaveTypes: [] }), { status: 200 });
    };

    const summary = await runStagingJwtSmokeSuite(cfg, { auth, fetchImpl: mockFetch });
    const empPreFlight = summary.results.find((r) => r.name === 'EMPLOYEE: verified Auth identity and provisioned profile');
    assert.equal(empPreFlight?.status, 'FAIL');
    assert.equal(empPreFlight?.category, 'INFRASTRUCTURE');
  });
});
