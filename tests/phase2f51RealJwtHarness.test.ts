import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FORBIDDEN_PROD_PROJECT_REF,
  HarnessConfigError,
  loadStagingHarnessConfig,
  runStagingJwtSmokeSuite,
  sanitizeDetail,
  STAGING_PROJECT_REF,
  type AuthAdapter,
} from './staging/realJwtEdgeHarness';

function makeValidEnv(): Record<string, string> {
  return {
    STAGING_SUPABASE_URL: `https://${STAGING_PROJECT_REF}.supabase.co`,
    STAGING_SUPABASE_ANON_KEY: 'anon-staging-placeholder',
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

describe('Phase 2F.5.1 — Real JWT Edge Function Test Harness', () => {
  it('fails clearly when required staging credentials are missing without exposing secrets', () => {
    assert.throws(
      () => loadStagingHarnessConfig({ STAGING_SUPABASE_URL: `https://${STAGING_PROJECT_REF}.supabase.co` }),
      (err: unknown) => {
        assert.ok(err instanceof HarnessConfigError);
        assert.ok(err.missingVars.includes('STAGING_SUPABASE_ANON_KEY'));
        assert.ok(err.missingVars.includes('STAGING_TENANT_ADMIN_EMAIL'));
        assert.ok(err.missingVars.includes('STAGING_PAYROLL_ADMIN_PASSWORD'));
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

  it('redacts Bearer tokens and JWTs from diagnostic output', () => {
    const redacted = sanitizeDetail('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig failed');
    assert.doesNotMatch(redacted, /eyJhbGci/);
    assert.match(redacted, /\[REDACTED/);
  });

  it('verifies all 5 identities, JWT rejections, 405 method check, and user_metadata non-escalation', async () => {
    const env = {
      ...makeValidEnv(),
      STAGING_INACTIVE_USER_EMAIL: 'inactive@staging.test',
      STAGING_INACTIVE_USER_PASSWORD: 'pw6',
      STAGING_INACTIVE_TENANT_EMAIL: 'suspended@staging.test',
      STAGING_INACTIVE_TENANT_PASSWORD: 'pw7',
      STAGING_EXPIRED_JWT: 'expired.jwt.token',
    };
    const cfg = loadStagingHarnessConfig(env);

    const metadataUpdates: Array<Record<string, unknown>> = [];
    const signedOutTokens: string[] = [];

    const mockAuth: AuthAdapter = {
      async signIn(email) {
        return { accessToken: `jwt-for-${email}`, userMetadata: { original: true } };
      },
      async updateUserMetadata(token, metadata) {
        metadataUpdates.push(metadata);
        return token;
      },
      async signOut(token) {
        signedOutTokens.push(token);
      },
    };

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const authHeader = (init?.headers as Record<string, string>)?.Authorization ?? '';
      const method = init?.method ?? 'POST';

      if (method === 'GET') {
        return new Response(JSON.stringify({ error: 'Method not allowed. Use POST.' }), { status: 405 });
      }
      if (!authHeader || authHeader.includes('not.a.valid.jwt') || authHeader.includes('expired.jwt.token')) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
      }
      if (authHeader.includes('inactive@') || authHeader.includes('suspended@')) {
        return new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 });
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
        return new Response(JSON.stringify({ leaveTypes: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
    };

    const summary = await runStagingJwtSmokeSuite(cfg, { auth: mockAuth, fetchImpl: mockFetch });
    assert.equal(summary.failed, 0);
    assert.equal(summary.infrastructureFailures, 0);
    assert.equal(summary.authorizationFailures, 0);
    assert.ok(summary.passed >= 18);
    // Proves Employee metadata was restored back to original after escalation test
    assert.equal(metadataUpdates.length, 2);
    assert.deepEqual(metadataUpdates[1], { original: true });
    assert.equal(signedOutTokens.length, 7);
  });

  it('separates infrastructure failures (404/5xx/network) from authorization failures', async () => {
    const cfg = loadStagingHarnessConfig(makeValidEnv());
    const mockAuth: AuthAdapter = {
      async signIn(email) {
        return { accessToken: `jwt-for-${email}`, userMetadata: {} };
      },
      async updateUserMetadata(token) {
        return token;
      },
      async signOut() {},
    };
    const mockFetch404: typeof fetch = async () =>
      new Response(JSON.stringify({ error: 'Function not found' }), { status: 404 });

    const summary = await runStagingJwtSmokeSuite(cfg, { auth: mockAuth, fetchImpl: mockFetch404 });
    assert.ok(summary.infrastructureFailures > 0);
    assert.equal(summary.authorizationFailures, 0);
  });
});
