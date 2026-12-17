import { createClient } from '@supabase/supabase-js';

export const STAGING_PROJECT_REF = 'tqphoygneegkuvrruxxf';
export const FORBIDDEN_PROD_PROJECT_REF = 'umbvibudlumrbhpewgcd';

export type IdentityKey =
  | 'TENANT_ADMIN'
  | 'HR_ADMIN'
  | 'MANAGER'
  | 'EMPLOYEE'
  | 'PAYROLL_ADMIN';

export type CheckCategory = 'AUTHZ' | 'INFRASTRUCTURE' | 'CLEANUP';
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
  crossTenant?: {
    email: string;
    password: string;
    primaryLeaveMarker?: string;
    crossTenantLeaveMarker?: string;
  };
  expiredJwt?: string;
}

export interface StagingHarnessConfig {
  supabaseUrl: string;
  anonKey: string;
  expectedTenantId: string;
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
  suiteType: 'LIVE_SIGNED_JWT_EDGE_SMOKE';
  projectRef: string;
  passed: number;
  failed: number;
  skipped: number;
  infrastructureFailures: number;
  authorizationFailures: number;
  cleanupFailures: number;
  results: HarnessCheckResult[];
}

export interface VerifiedProfileRecord {
  uid: string;
  email: string;
  tenant_id: string;
  role: string;
  status: string;
  tenantStatus: string;
}

export interface SignedInSession {
  accessToken: string;
  authUid: string;
  authEmail: string;
  fetchProvisionedProfile(): Promise<VerifiedProfileRecord | null>;
  signOut(): Promise<void>;
}

export interface AuthAdapter {
  signIn(email: string, password: string): Promise<SignedInSession>;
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

export function validateStagingSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new HarnessConfigError('Missing required staging test environment variables: STAGING_SUPABASE_URL', [
      'STAGING_SUPABASE_URL',
    ]);
  }
  if (trimmed.includes(FORBIDDEN_PROD_PROJECT_REF)) {
    throw new HarnessConfigError(
      `Refusing to run against forbidden production project (${FORBIDDEN_PROD_PROJECT_REF}).`
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new HarnessConfigError('STAGING_SUPABASE_URL must be a valid HTTPS URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new HarnessConfigError('STAGING_SUPABASE_URL must use https://.');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new HarnessConfigError('STAGING_SUPABASE_URL must not contain embedded credentials.');
  }
  if (parsed.hostname !== `${STAGING_PROJECT_REF}.supabase.co`) {
    throw new HarnessConfigError(
      `STAGING_SUPABASE_URL hostname must equal ${STAGING_PROJECT_REF}.supabase.co.`
    );
  }
  if (parsed.port !== '') {
    throw new HarnessConfigError('STAGING_SUPABASE_URL must not specify a custom port.');
  }
  if ((parsed.pathname !== '/' && parsed.pathname !== '') || parsed.search !== '' || parsed.hash !== '') {
    throw new HarnessConfigError('STAGING_SUPABASE_URL must not contain a path, query string, or fragment.');
  }

  return `https://${STAGING_PROJECT_REF}.supabase.co`;
}

export function loadStagingHarnessConfig(
  env: Record<string, string | undefined>
): StagingHarnessConfig {
  const missing: string[] = [];
  const rawUrl = (env.STAGING_SUPABASE_URL ?? '').trim();
  const anonKey = (env.STAGING_SUPABASE_ANON_KEY ?? '').trim();
  const expectedTenantId = (env.STAGING_EXPECTED_TENANT_ID ?? '').trim();

  if (!rawUrl) missing.push('STAGING_SUPABASE_URL');
  if (!anonKey || anonKey.startsWith('replace-with-')) missing.push('STAGING_SUPABASE_ANON_KEY');
  if (!expectedTenantId || expectedTenantId.startsWith('replace-with-')) {
    missing.push('STAGING_EXPECTED_TENANT_ID');
  }

  const supabaseUrl = rawUrl ? validateStagingSupabaseUrl(rawUrl) : '';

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
      primaryLeaveMarker: env.STAGING_PRIMARY_TENANT_LEAVE_MARKER?.trim() || undefined,
      crossTenantLeaveMarker: env.STAGING_CROSS_TENANT_LEAVE_MARKER?.trim() || undefined,
    };
  }
  if (env.STAGING_EXPIRED_JWT?.trim()) {
    optional.expiredJwt = env.STAGING_EXPIRED_JWT.trim();
  }

  return { supabaseUrl, anonKey, expectedTenantId, identities, optional };
}

export function sanitizeDetail(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9\-_.]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*/g, '[REDACTED_JWT]')
    .replace(/password\s*[:=]\s*\S+/gi, 'password=[REDACTED]');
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

/**
 * Creates a single authenticated SupabaseClient per sign-in and retains that exact
 * client/session for profile verification and signOut() cleanup.
 */
export function createSupabaseAuthAdapter(supabaseUrl: string, anonKey: string): AuthAdapter {
  return {
    async signIn(email: string, password: string): Promise<SignedInSession> {
      const sessionClient = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await sessionClient.auth.signInWithPassword({ email, password });
      if (error || !data.session?.access_token || !data.user) {
        throw new Error(sanitizeDetail(error?.message || 'Sign-in failed.'));
      }
      const authUid = data.user.id;
      const authEmail = (data.user.email ?? '').trim().toLowerCase();
      const accessToken = data.session.access_token;

      return {
        accessToken,
        authUid,
        authEmail,
        async fetchProvisionedProfile(): Promise<VerifiedProfileRecord | null> {
          const { data: userRow, error: userErr } = await sessionClient
            .from('users')
            .select('uid, email, tenant_id, role, status')
            .eq('uid', authUid)
            .maybeSingle();

          if (userErr || !userRow) return null;

          const { data: tenantRow, error: tenantErr } = await sessionClient
            .from('tenants')
            .select('status')
            .eq('id', userRow.tenant_id)
            .maybeSingle();

          if (tenantErr || !tenantRow) return null;

          return {
            uid: String(userRow.uid),
            email: String(userRow.email).trim().toLowerCase(),
            tenant_id: String(userRow.tenant_id),
            role: String(userRow.role),
            status: String(userRow.status),
            tenantStatus: String(tenantRow.status),
          };
        },
        async signOut(): Promise<void> {
          const { error: signOutErr } = await sessionClient.auth.signOut({ scope: 'local' });
          if (signOutErr) {
            throw new Error(sanitizeDetail(signOutErr.message));
          }
        },
      };
    },
  };
}

function isAuthBannedError(message: string): boolean {
  return /user is banned|account.*disabled|banned/i.test(message);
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

  let primaryLeaveCodes: string[] | null = null;

  // 2. Authenticate, verify identity/profile/tenant, and test all 5 synthetic staging identities
  for (const id of config.identities) {
    let session: SignedInSession;
    try {
      session = await auth.signIn(id.email, id.password);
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
      // Pre-flight identity & server-side profile verification (read-only)
      const expectedEmail = id.email.trim().toLowerCase();
      if (!session.authUid || session.authEmail !== expectedEmail) {
        results.push({
          name: `${id.key}: verified Auth identity and provisioned profile`,
          category: 'INFRASTRUCTURE',
          status: 'FAIL',
          identity: id.key,
          detail: 'Authenticated Auth UID/email mismatch against configured synthetic identity.',
        });
        continue;
      }

      const profile = await session.fetchProvisionedProfile();
      const profileValid =
        profile !== null &&
        profile.uid === session.authUid &&
        profile.email === expectedEmail &&
        profile.role === id.key &&
        profile.tenant_id === config.expectedTenantId &&
        profile.status === 'ACTIVE' &&
        profile.tenantStatus === 'ACTIVE';

      results.push({
        name: `${id.key}: verified Auth identity and provisioned profile`,
        category: 'INFRASTRUCTURE',
        status: profileValid ? 'PASS' : 'FAIL',
        identity: id.key,
        detail: profileValid
          ? `uid=${profile.uid}, role=${profile.role}, tenant=${profile.tenant_id}, status=ACTIVE`
          : 'Provisioned public.users / public.tenants check failed (missing row, role/tenant mismatch, or inactive status).',
      });

      if (!profileValid) continue;

      // Test getAttendanceSummary
      const attRes = await invokeEdgeRaw(
        config.supabaseUrl,
        config.anonKey,
        'getAttendanceSummary',
        { jwt: session.accessToken, payload: {} },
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
        { jwt: session.accessToken, payload: {} },
        fetchImpl
      );
      const ltInfra = classifyHttpInfraFailure(ltRes);
      const leaveTypes = Array.isArray(ltRes.body?.leaveTypes)
        ? (ltRes.body.leaveTypes as Array<Record<string, unknown>>)
        : null;
      if (leaveTypes && primaryLeaveCodes === null) {
        primaryLeaveCodes = leaveTypes.map((lt) => String(lt.code ?? ''));
      }
      results.push({
        name: `${id.key}: listLeaveTypes valid JWT`,
        category: ltInfra ? 'INFRASTRUCTURE' : 'AUTHZ',
        status: !ltInfra && ltRes.status === 200 && leaveTypes !== null ? 'PASS' : 'FAIL',
        identity: id.key,
        fn: 'listLeaveTypes',
        httpStatus: ltRes.status,
        detail: ltInfra ?? `status=${ltRes.status}, leaveTypesCount=${leaveTypes ? leaveTypes.length : 'invalid'}`,
      });

      // Test GET method rejection (405)
      if (id.key === 'EMPLOYEE') {
        const getRes = await invokeEdgeRaw(
          config.supabaseUrl,
          config.anonKey,
          'listLeaveTypes',
          { method: 'GET', jwt: session.accessToken },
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
      }
    } finally {
      try {
        await session.signOut();
      } catch (cleanupErr) {
        results.push({
          name: `${id.key}: session signOut cleanup`,
          category: 'CLEANUP',
          status: 'FAIL',
          identity: id.key,
          detail: sanitizeDetail(cleanupErr instanceof Error ? cleanupErr.message : 'Sign-out failed'),
        });
      }
    }
  }

  // 3. Optional negative checks (inactive user, inactive tenant)
  const negativeChecks: Array<{
    label: string;
    cred?: { email: string; password: string };
    expectedErrorPattern: RegExp;
  }> = [
    {
      label: 'Inactive account rejected (403)',
      cred: config.optional.inactiveUser,
      expectedErrorPattern: /not ACTIVE|inactive|suspended/i,
    },
    {
      label: 'Inactive tenant rejected (403)',
      cred: config.optional.inactiveTenant,
      expectedErrorPattern: /tenant is inactive|suspended/i,
    },
  ];

  for (const chk of negativeChecks) {
    if (!chk.cred) {
      results.push({
        name: chk.label,
        category: 'AUTHZ',
        status: 'SKIPPED',
        detail: 'Optional negative-test credentials not configured.',
      });
      continue;
    }

    let negSession: SignedInSession | null = null;
    try {
      negSession = await auth.signIn(chk.cred.email, chk.cred.password);
    } catch (err) {
      const msg = sanitizeDetail(err instanceof Error ? err.message : 'Sign-in failed');
      const genuinelyBanned = isAuthBannedError(msg);
      results.push({
        name: chk.label,
        category: genuinelyBanned ? 'AUTHZ' : 'INFRASTRUCTURE',
        status: genuinelyBanned ? 'PASS' : 'FAIL',
        detail: genuinelyBanned ? `Auth-banned account rejected: ${msg}` : `Sign-in failed (not an authz pass): ${msg}`,
      });
      continue;
    }

    try {
      const res = await invokeEdgeRaw(
        config.supabaseUrl,
        config.anonKey,
        'getAttendanceSummary',
        { jwt: negSession.accessToken, payload: {} },
        fetchImpl
      );
      const infra = classifyHttpInfraFailure(res);
      const errMsg = String(res.body?.error ?? '');
      const matched403 = res.status === 403 && chk.expectedErrorPattern.test(errMsg);
      results.push({
        name: chk.label,
        category: infra ? 'INFRASTRUCTURE' : 'AUTHZ',
        status: !infra && matched403 ? 'PASS' : 'FAIL',
        fn: 'getAttendanceSummary',
        httpStatus: res.status,
        detail: infra ?? `status=${res.status}, error=${sanitizeDetail(errMsg)}`,
      });
    } finally {
      try {
        await negSession.signOut();
      } catch (cleanupErr) {
        results.push({
          name: `${chk.label}: session signOut cleanup`,
          category: 'CLEANUP',
          status: 'FAIL',
          detail: sanitizeDetail(cleanupErr instanceof Error ? cleanupErr.message : 'Sign-out failed'),
        });
      }
    }
  }

  // 4. Cross-tenant marker isolation check (requires distinct markers & bidirectional proof)
  const cross = config.optional.crossTenant;
  const hasDistinctMarkers =
    Boolean(cross?.primaryLeaveMarker) &&
    Boolean(cross?.crossTenantLeaveMarker) &&
    cross!.primaryLeaveMarker !== cross!.crossTenantLeaveMarker;

  if (!cross || !hasDistinctMarkers || primaryLeaveCodes === null) {
    results.push({
      name: 'Cross-tenant marker isolation',
      category: 'AUTHZ',
      status: 'SKIPPED',
      detail:
        'Requires STAGING_CROSS_TENANT_* credentials, distinct STAGING_PRIMARY_TENANT_LEAVE_MARKER & STAGING_CROSS_TENANT_LEAVE_MARKER, and primary leaveTypes response.',
    });
  } else {
    let crossSession: SignedInSession | null = null;
    try {
      crossSession = await auth.signIn(cross.email, cross.password);
      const expectedCrossEmail = cross.email.trim().toLowerCase();
      const crossProfile =
        crossSession.authUid && crossSession.authEmail === expectedCrossEmail
          ? await crossSession.fetchProvisionedProfile()
          : null;

      const crossProfileValid =
        crossProfile !== null &&
        crossProfile.uid === crossSession.authUid &&
        crossProfile.email === expectedCrossEmail &&
        crossProfile.status === 'ACTIVE' &&
        crossProfile.tenantStatus === 'ACTIVE' &&
        crossProfile.tenant_id !== config.expectedTenantId;

      if (!crossProfileValid) {
        results.push({
          name: 'Cross-tenant marker isolation',
          category: 'AUTHZ',
          status: 'SKIPPED',
          detail:
            'Cross-tenant identity did not resolve to an active profile in a tenant distinct from STAGING_EXPECTED_TENANT_ID.',
        });
      } else {
        const crossLt = await invokeEdgeRaw(
          config.supabaseUrl,
          config.anonKey,
          'listLeaveTypes',
          { jwt: crossSession.accessToken, payload: {} },
          fetchImpl
        );
        const infra = classifyHttpInfraFailure(crossLt);
        const crossCodes = Array.isArray(crossLt.body?.leaveTypes)
          ? (crossLt.body.leaveTypes as Array<Record<string, unknown>>).map((lt) => String(lt.code ?? ''))
          : null;

        if (infra || crossLt.status !== 200 || crossCodes === null) {
          results.push({
            name: 'Cross-tenant marker isolation',
            category: infra ? 'INFRASTRUCTURE' : 'AUTHZ',
            status: 'FAIL',
            fn: 'listLeaveTypes',
            httpStatus: crossLt.status,
            detail: infra ?? `Unexpected status=${crossLt.status} from cross-tenant listLeaveTypes.`,
          });
        } else {
          const primarySawOwnMarker = primaryLeaveCodes.includes(cross.primaryLeaveMarker!);
          const crossSawOwnMarker = crossCodes.includes(cross.crossTenantLeaveMarker!);
          const primarySawCrossMarker = primaryLeaveCodes.includes(cross.crossTenantLeaveMarker!);
          const crossSawPrimaryMarker = crossCodes.includes(cross.primaryLeaveMarker!);

          if (primarySawCrossMarker || crossSawPrimaryMarker) {
            results.push({
              name: 'Cross-tenant marker isolation',
              category: 'AUTHZ',
              status: 'FAIL',
              fn: 'listLeaveTypes',
              httpStatus: crossLt.status,
              detail: `Cross-tenant leak detected: primarySawCrossMarker=${primarySawCrossMarker}, crossSawPrimaryMarker=${crossSawPrimaryMarker}`,
            });
          } else if (!primarySawOwnMarker || !crossSawOwnMarker) {
            results.push({
              name: 'Cross-tenant marker isolation',
              category: 'AUTHZ',
              status: 'SKIPPED',
              fn: 'listLeaveTypes',
              httpStatus: crossLt.status,
              detail: `Marker fixture proof incomplete: primarySawOwnMarker=${primarySawOwnMarker}, crossSawOwnMarker=${crossSawOwnMarker}`,
            });
          } else {
            results.push({
              name: 'Cross-tenant marker isolation',
              category: 'AUTHZ',
              status: 'PASS',
              fn: 'listLeaveTypes',
              httpStatus: crossLt.status,
              detail: `Bidirectional isolation verified (tenant=${crossProfile.tenant_id} != ${config.expectedTenantId}).`,
            });
          }
        }
      }
    } catch (err) {
      results.push({
        name: 'Cross-tenant marker isolation',
        category: 'INFRASTRUCTURE',
        status: 'FAIL',
        detail: sanitizeDetail(err instanceof Error ? err.message : 'Cross-tenant sign-in failed'),
      });
    } finally {
      if (crossSession) {
        try {
          await crossSession.signOut();
        } catch (cleanupErr) {
          results.push({
            name: 'Cross-tenant marker isolation: session signOut cleanup',
            category: 'CLEANUP',
            status: 'FAIL',
            detail: sanitizeDetail(cleanupErr instanceof Error ? cleanupErr.message : 'Sign-out failed'),
          });
        }
      }
    }
  }

  return {
    suiteType: 'LIVE_SIGNED_JWT_EDGE_SMOKE',
    projectRef: STAGING_PROJECT_REF,
    passed: results.filter((r) => r.status === 'PASS').length,
    failed: results.filter((r) => r.status === 'FAIL').length,
    skipped: results.filter((r) => r.status === 'SKIPPED').length,
    infrastructureFailures: results.filter((r) => r.status === 'FAIL' && r.category === 'INFRASTRUCTURE').length,
    authorizationFailures: results.filter((r) => r.status === 'FAIL' && r.category === 'AUTHZ').length,
    cleanupFailures: results.filter((r) => r.status === 'FAIL' && r.category === 'CLEANUP').length,
    results,
  };
}
