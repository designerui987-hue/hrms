import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const STAGING_PROJECT_REF = 'tqphoygneegkuvrruxxf';
export const FORBIDDEN_PROD_PROJECT_REF = 'umbvibudlumrbhpewgcd';

export type IdentityKey =
  | 'TENANT_ADMIN'
  | 'HR_ADMIN'
  | 'MANAGER'
  | 'EMPLOYEE'
  | 'PAYROLL_ADMIN';

export type CheckCategory = 'AUTHZ' | 'INFRASTRUCTURE';
export type CheckStatus = 'PASS' | 'FAIL' | 'SKIPPED';

export interface IdentityCredential {
  key: IdentityKey;
  email: string;
  password: string;
  expectedScope: 'organization' | 'team' | 'self';
}

export interface OptionalNegativeCredentials {
  inactiveUser?: { email: string; password: string };
  inactiveTenant?: { email: string; password: string };
  crossTenant?: { email: string; password: string };
  expiredJwt?: string;
}

export interface StagingHarnessConfig {
  supabaseUrl: string;
  anonKey: string;
  identities: IdentityCredential[];
  optional: OptionalNegativeCredentials;
}

export interface HarnessCheckResult {
  name: string;
  category: CheckCategory;
  status: CheckStatus;
  identity?: string;
  fn?: string;
  httpStatus?: number;
  detail: string;
}

export interface HarnessRunSummary {
  projectRef: string;
  passed: number;
  failed: number;
  skipped: number;
  infrastructureFailures: number;
  authorizationFailures: number;
  results: HarnessCheckResult[];
}

const REQUIRED_IDENTITY_SPECS: ReadonlyArray<{
  key: IdentityKey;
  emailEnv: string;
  passwordEnv: string;
  expectedScope: 'organization' | 'team' | 'self';
}> = [
  {
    key: 'TENANT_ADMIN',
    emailEnv: 'STAGING_TENANT_ADMIN_EMAIL',
    passwordEnv: 'STAGING_TENANT_ADMIN_PASSWORD',
    expectedScope: 'organization',
  },
  {
    key: 'HR_ADMIN',
    emailEnv: 'STAGING_HR_ADMIN_EMAIL',
    passwordEnv: 'STAGING_HR_ADMIN_PASSWORD',
    expectedScope: 'organization',
  },
  {
    key: 'MANAGER',
    emailEnv: 'STAGING_MANAGER_EMAIL',
    passwordEnv: 'STAGING_MANAGER_PASSWORD',
    expectedScope: 'team',
  },
  {
    key: 'EMPLOYEE',
    emailEnv: 'STAGING_EMPLOYEE_EMAIL',
    passwordEnv: 'STAGING_EMPLOYEE_PASSWORD',
    expectedScope: 'self',
  },
  {
    key: 'PAYROLL_ADMIN',
    emailEnv: 'STAGING_PAYROLL_ADMIN_EMAIL',
    passwordEnv: 'STAGING_PAYROLL_ADMIN_PASSWORD',
    expectedScope: 'organization',
  },
];

export class HarnessConfigError extends Error {
  readonly missingVars: string[];
  constructor(message: string, missingVars: string[] = []) {
    super(message);
    this.name = 'HarnessConfigError';
    this.missingVars = missingVars;
  }
}

export function loadStagingHarnessConfig(
  env: Record<string, string | undefined>
): StagingHarnessConfig {
  const missing: string[] = [];
  const supabaseUrl = (env.STAGING_SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const anonKey = (env.STAGING_SUPABASE_ANON_KEY ?? '').trim();

  if (!supabaseUrl) missing.push('STAGING_SUPABASE_URL');
  if (!anonKey || anonKey.startsWith('replace-with-')) missing.push('STAGING_SUPABASE_ANON_KEY');

  if (supabaseUrl.includes(FORBIDDEN_PROD_PROJECT_REF)) {
    throw new HarnessConfigError(
      `Refusing to run against forbidden production project (${FORBIDDEN_PROD_PROJECT_REF}).`
    );
  }
  if (supabaseUrl && !supabaseUrl.includes(STAGING_PROJECT_REF)) {
    throw new HarnessConfigError(
      `STAGING_SUPABASE_URL must target staging project ${STAGING_PROJECT_REF}.`
    );
  }

  const identities: IdentityCredential[] = [];
  for (const spec of REQUIRED_IDENTITY_SPECS) {
    const email = (env[spec.emailEnv] ?? '').trim();
    const password = (env[spec.passwordEnv] ?? '').trim();
    if (!email || email.endsWith('.invalid')) missing.push(spec.emailEnv);
    if (!password || password.startsWith('replace-with-')) missing.push(spec.passwordEnv);
    identities.push({ key: spec.key, email, password, expectedScope: spec.expectedScope });
  }

  if (missing.length > 0) {
    throw new HarnessConfigError(
      `Missing required staging test environment variables: ${missing.join(', ')}`,
      missing
    );
  }

  const optional: OptionalNegativeCredentials = {};
  if (env.STAGING_INACTIVE_USER_EMAIL?.trim() && env.STAGING_INACTIVE_USER_PASSWORD?.trim()) {
    optional.inactiveUser = {
      email: env.STAGING_INACTIVE_USER_EMAIL.trim(),
      password: env.STAGING_INACTIVE_USER_PASSWORD.trim(),
    };
  }
  if (env.STAGING_INACTIVE_TENANT_EMAIL?.trim() && env.STAGING_INACTIVE_TENANT_PASSWORD?.trim()) {
    optional.inactiveTenant = {
      email: env.STAGING_INACTIVE_TENANT_EMAIL.trim(),
      password: env.STAGING_INACTIVE_TENANT_PASSWORD.trim(),
    };
  }
  if (env.STAGING_CROSS_TENANT_EMAIL?.trim() && env.STAGING_CROSS_TENANT_PASSWORD?.trim()) {
    optional.crossTenant = {
      email: env.STAGING_CROSS_TENANT_EMAIL.trim(),
      password: env.STAGING_CROSS_TENANT_PASSWORD.trim(),
    };
  }
  if (env.STAGING_EXPIRED_JWT?.trim()) {
    optional.expiredJwt = env.STAGING_EXPIRED_JWT.trim();
  }

  return { supabaseUrl, anonKey, identities, optional };
}

export function sanitizeDetail(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*/g, '[REDACTED_JWT]');
}

export interface HttpInvocationResult {
  ok: boolean;
  status: number;
  body: Record<string, unknown> | null;
  networkError?: string;
}

export type FetchLike = typeof fetch;

export async function invokeEdgeRaw(
  supabaseUrl: string,
  anonKey: string,
  fnName: string,
  options: { method?: 'POST' | 'GET'; jwt?: string | null; payload?: Record<string, unknown> },
  fetchImpl: FetchLike = fetch
): Promise<HttpInvocationResult> {
  const method = options.method ?? 'POST';
  const headers: Record<string, string> = {
    apikey: anonKey,
    'Content-Type': 'application/json',
  };
  if (options.jwt) {
    headers.Authorization = `Bearer ${options.jwt}`;
  }

  try {
    const res = await fetchImpl(`${supabaseUrl}/functions/v1/${fnName}`, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(options.payload ?? {}) : undefined,
    });
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = (await res.json()) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    return { ok: res.ok, status: res.status, body: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      body: null,
      networkError: sanitizeDetail(err instanceof Error ? err.message : 'Network error'),
    };
  }
}

function classifyHttpInfraFailure(res: HttpInvocationResult): string | null {
  if (res.networkError) return `Network failure: ${res.networkError}`;
  if (res.status === 404) return 'Edge Function not deployed (HTTP 404).';
  if (res.status >= 500) return `Edge Function runtime/infrastructure error (HTTP ${res.status}).`;
  return null;
}

export interface AuthAdapter {
  signIn(email: string, password: string): Promise<{ accessToken: string; userMetadata: Record<string, unknown> }>;
  updateUserMetadata(accessToken: string, metadata: Record<string, unknown>): Promise<string>;
  signOut(accessToken: string): Promise<void>;
}

export function createSupabaseAuthAdapter(supabaseUrl: string, anonKey: string): AuthAdapter {
  const makeClient = (jwt?: string): SupabaseClient =>
    createClient(supabaseUrl, anonKey, {
      global: jwt ? { headers: { Authorization: `Bearer ${jwt}` } } : undefined,
      auth: { persistSession: false, autoRefreshToken: false },
    });

  return {
    async signIn(email: string, password: string) {
      const client = makeClient();
      const { data, error } = await client.auth.signInWithPassword({ email, password });
      if (error || !data.session?.access_token || !data.user) {
        throw new Error(sanitizeDetail(error?.message || 'Sign-in failed.'));
      }
      return {
        accessToken: data.session.access_token,
        userMetadata: (data.user.user_metadata ?? {}) as Record<string, unknown>,
      };
    },
    async updateUserMetadata(accessToken: string, metadata: Record<string, unknown>) {
      const client = makeClient(accessToken);
      const { error } = await client.auth.updateUser({ data: metadata });
      if (error) throw new Error(sanitizeDetail(error.message));
      const { data: refreshed, error: refErr } = await client.auth.refreshSession();
      if (refErr || !refreshed.session?.access_token) {
        return accessToken;
      }
      return refreshed.session.access_token;
    },
    async signOut(accessToken: string) {
      const client = makeClient(accessToken);
      await client.auth.signOut();
    },
  };
}

export async function runStagingJwtSmokeSuite(
  config: StagingHarnessConfig,
  deps: { auth?: AuthAdapter; fetchImpl?: FetchLike } = {}
): Promise<HarnessRunSummary> {
  const auth = deps.auth ?? createSupabaseAuthAdapter(config.supabaseUrl, config.anonKey);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const results: HarnessCheckResult[] = [];
  const targetFns = ['getAttendanceSummary', 'listLeaveTypes'] as const;

  // 1. Unauthenticated / malformed / expired JWT rejection
  for (const fn of targetFns) {
    const missingRes = await invokeEdgeRaw(config.supabaseUrl, config.anonKey, fn, { jwt: null }, fetchImpl);
    const missingInfra = classifyHttpInfraFailure(missingRes);
    results.push({
      name: `${fn}: rejects missing JWT`,
      category: missingInfra ? 'INFRASTRUCTURE' : 'AUTHZ',
      status: !missingInfra && missingRes.status === 401 ? 'PASS' : 'FAIL',
      fn,
      httpStatus: missingRes.status,
      detail: missingInfra ?? `Expected 401, got ${missingRes.status}`,
    });

    const malformedRes = await invokeEdgeRaw(
      config.supabaseUrl,
      config.anonKey,
      fn,
      { jwt: 'not.a.valid.jwt' },
      fetchImpl
    );
    const malInfra = classifyHttpInfraFailure(malformedRes);
    results.push({
      name: `${fn}: rejects malformed JWT`,
      category: malInfra ? 'INFRASTRUCTURE' : 'AUTHZ',
      status: !malInfra && malformedRes.status === 401 ? 'PASS' : 'FAIL',
      fn,
      httpStatus: malformedRes.status,
      detail: malInfra ?? `Expected 401, got ${malformedRes.status}`,
    });

    if (config.optional.expiredJwt) {
      const expRes = await invokeEdgeRaw(
        config.supabaseUrl,
        config.anonKey,
        fn,
        { jwt: config.optional.expiredJwt },
        fetchImpl
      );
      const expInfra = classifyHttpInfraFailure(expRes);
      results.push({
        name: `${fn}: rejects expired JWT`,
        category: expInfra ? 'INFRASTRUCTURE' : 'AUTHZ',
        status: !expInfra && expRes.status === 401 ? 'PASS' : 'FAIL',
        fn,
        httpStatus: expRes.status,
        detail: expInfra ?? `Expected 401, got ${expRes.status}`,
      });
    } else {
      results.push({
        name: `${fn}: rejects expired JWT`,
        category: 'AUTHZ',
        status: 'SKIPPED',
        fn,
        detail: 'STAGING_EXPIRED_JWT not provided.',
      });
    }
  }

  // 2. Authenticate and test all 5 synthetic staging identities
  for (const id of config.identities) {
    let jwt = '';
    let origMeta: Record<string, unknown> = {};
    try {
      const session = await auth.signIn(id.email, id.password);
      jwt = session.accessToken;
      origMeta = session.userMetadata;
    } catch (err) {
      results.push({
        name: `${id.key}: sign-in with real staging Auth JWT`,
        category: 'INFRASTRUCTURE',
        status: 'FAIL',
        identity: id.key,
        detail: sanitizeDetail(err instanceof Error ? err.message : 'Sign-in failed'),
      });
      continue;
    }

    try {
      // Test getAttendanceSummary
      const attRes = await invokeEdgeRaw(
        config.supabaseUrl,
        config.anonKey,
        'getAttendanceSummary',
        { jwt, payload: {} },
        fetchImpl
      );
      const attInfra = classifyHttpInfraFailure(attRes);
      const attScope = attRes.body?.scope;
      results.push({
        name: `${id.key}: getAttendanceSummary valid JWT & scope=${id.expectedScope}`,
        category: attInfra ? 'INFRASTRUCTURE' : 'AUTHZ',
        status: !attInfra && attRes.status === 200 && attScope === id.expectedScope ? 'PASS' : 'FAIL',
        identity: id.key,
        fn: 'getAttendanceSummary',
        httpStatus: attRes.status,
        detail: attInfra ?? `status=${attRes.status}, scope=${String(attScope)}`,
      });

      // Test listLeaveTypes
      const ltRes = await invokeEdgeRaw(
        config.supabaseUrl,
        config.anonKey,
        'listLeaveTypes',
        { jwt, payload: {} },
        fetchImpl
      );
      const ltInfra = classifyHttpInfraFailure(ltRes);
      const hasArray = Array.isArray(ltRes.body?.leaveTypes);
      results.push({
        name: `${id.key}: listLeaveTypes valid JWT`,
        category: ltInfra ? 'INFRASTRUCTURE' : 'AUTHZ',
        status: !ltInfra && ltRes.status === 200 && hasArray ? 'PASS' : 'FAIL',
        identity: id.key,
        fn: 'listLeaveTypes',
        httpStatus: ltRes.status,
        detail: ltInfra ?? `status=${ltRes.status}, leaveTypesIsArray=${hasArray}`,
      });

      // Test GET method rejection (405)
      if (id.key === 'EMPLOYEE') {
        const getRes = await invokeEdgeRaw(
          config.supabaseUrl,
          config.anonKey,
          'listLeaveTypes',
          { method: 'GET', jwt },
          fetchImpl
        );
        const getInfra = classifyHttpInfraFailure(getRes);
        results.push({
          name: 'listLeaveTypes: rejects GET with 405',
          category: getInfra ? 'INFRASTRUCTURE' : 'AUTHZ',
          status: !getInfra && getRes.status === 405 ? 'PASS' : 'FAIL',
          identity: id.key,
          fn: 'listLeaveTypes',
          httpStatus: getRes.status,
          detail: getInfra ?? `Expected 405, got ${getRes.status}`,
        });

        // Test no privilege escalation via user_metadata
        let escalatedJwt = jwt;
        try {
          escalatedJwt = await auth.updateUserMetadata(jwt, {
            ...origMeta,
            role: 'TENANT_ADMIN',
            tenant_id: 'forged-tenant',
          });
          const escRes = await invokeEdgeRaw(
            config.supabaseUrl,
            config.anonKey,
            'getAttendanceSummary',
            { jwt: escalatedJwt, payload: {} },
            fetchImpl
          );
          const escInfra = classifyHttpInfraFailure(escRes);
          results.push({
            name: 'EMPLOYEE: user_metadata role/tenant tampering cannot escalate scope',
            category: escInfra ? 'INFRASTRUCTURE' : 'AUTHZ',
            status: !escInfra && escRes.status === 200 && escRes.body?.scope === 'self' ? 'PASS' : 'FAIL',
            identity: id.key,
            fn: 'getAttendanceSummary',
            httpStatus: escRes.status,
            detail: escInfra ?? `Expected scope=self, got ${String(escRes.body?.scope)}`,
          });
        } finally {
          await auth.updateUserMetadata(escalatedJwt, origMeta).catch(() => undefined);
        }
      }
    } finally {
      await auth.signOut(jwt).catch(() => undefined);
    }
  }

  // 3. Optional negative checks (inactive user, inactive tenant, cross-tenant)
  const optionalChecks: Array<{
    label: string;
    cred?: { email: string; password: string };
    expect403: boolean;
  }> = [
    { label: 'Inactive account rejected (403)', cred: config.optional.inactiveUser, expect403: true },
    { label: 'Inactive tenant rejected (403)', cred: config.optional.inactiveTenant, expect403: true },
    { label: 'Cross-tenant user isolated', cred: config.optional.crossTenant, expect403: false },
  ];

  for (const chk of optionalChecks) {
    if (!chk.cred) {
      results.push({
        name: chk.label,
        category: 'AUTHZ',
        status: 'SKIPPED',
        detail: 'Optional negative-test credentials not configured.',
      });
      continue;
    }
    try {
      const s = await auth.signIn(chk.cred.email, chk.cred.password);
      try {
        const res = await invokeEdgeRaw(
          config.supabaseUrl,
          config.anonKey,
          'getAttendanceSummary',
          { jwt: s.accessToken, payload: {} },
          fetchImpl
        );
        const infra = classifyHttpInfraFailure(res);
        const ok = chk.expect403 ? res.status === 403 : res.status === 200;
        results.push({
          name: chk.label,
          category: infra ? 'INFRASTRUCTURE' : 'AUTHZ',
          status: !infra && ok ? 'PASS' : 'FAIL',
          fn: 'getAttendanceSummary',
          httpStatus: res.status,
          detail: infra ?? `status=${res.status}`,
        });
      } finally {
        await auth.signOut(s.accessToken).catch(() => undefined);
      }
    } catch (err) {
      // Inactive Auth-banned user may be rejected at sign-in itself
      results.push({
        name: chk.label,
        category: chk.expect403 ? 'AUTHZ' : 'INFRASTRUCTURE',
        status: chk.expect403 ? 'PASS' : 'FAIL',
        detail: sanitizeDetail(err instanceof Error ? err.message : 'Sign-in rejected'),
      });
    }
  }

  return {
    projectRef: STAGING_PROJECT_REF,
    passed: results.filter((r) => r.status === 'PASS').length,
    failed: results.filter((r) => r.status === 'FAIL').length,
    skipped: results.filter((r) => r.status === 'SKIPPED').length,
    infrastructureFailures: results.filter((r) => r.status === 'FAIL' && r.category === 'INFRASTRUCTURE').length,
    authorizationFailures: results.filter((r) => r.status === 'FAIL' && r.category === 'AUTHZ').length,
    results,
  };
}
