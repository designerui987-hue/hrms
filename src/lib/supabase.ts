import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedSupabase: SupabaseClient | null = null;

const PRODUCTION_PROJECT_REF = 'umbvibudlumrbhpewgcd';

export function assertSafeEnvironmentTarget(
  url: string,
  options: { isDev?: boolean; allowProduction?: boolean } = {}
): void {
  const isDev = options.isDev ?? Boolean(import.meta.env?.DEV);
  const allowProduction =
    options.allowProduction ?? import.meta.env?.VITE_ALLOW_PRODUCTION_TARGET === 'true';
  if (isDev && !allowProduction && url.includes(`${PRODUCTION_PROJECT_REF}.supabase.co`)) {
    throw new Error(
      `Startup guard blocked local dev execution against production Supabase project (${PRODUCTION_PROJECT_REF}). Configure .env.local for staging or set VITE_ALLOW_PRODUCTION_TARGET=true only for authorized production builds.`
    );
  }
}

export function getSupabaseClient(): SupabaseClient {
  if (cachedSupabase) {
    return cachedSupabase;
  }

  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

  if (!url || !key) {
    throw new Error(
      'Missing Supabase configuration. Please set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.'
    );
  }

  assertSafeEnvironmentTarget(url);

  cachedSupabase = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  return cachedSupabase;
}

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(
    import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  );
}

/**
 * Invokes a Supabase Edge Function with JSON payload and normalizes errors
 * into a structured `{ code, message }` shape compatible with service error handlers.
 */
export async function invokeSupabaseFunction<TReq, TRes>(
  functionName: string,
  payload: TReq
): Promise<TRes> {
  const supabase = getSupabaseClient();
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData?.session?.access_token) {
    const { data: refreshed } = await supabase.auth.refreshSession();
    if (!refreshed?.session?.access_token) {
      throw Object.assign(
        new Error('Your authentication session has expired or is missing. Please sign in again.'),
        { code: 'functions/unauthenticated' }
      );
    }
  }

  const { data, error } = await supabase.functions.invoke<TRes>(functionName, {
    body: payload as Record<string, unknown>,
  });

  if (error) {
    const ctx = (error as { context?: Response }).context;
    const status = typeof ctx?.status === 'number' ? ctx.status : 0;
    const rawMessage = error.message || `Supabase Edge Function (${functionName}) failed.`;
    let message = rawMessage;

    if (
      status === 0 &&
      /Failed to send a request to the Edge Function|FunctionsFetchError|NetworkError|fetch/i.test(
        rawMessage
      )
    ) {
      message = `Unable to reach the '${functionName}' Edge Function. Verify your network connection and confirm the Edge Function is deployed to Supabase with CORS enabled.`;
    }

    if (ctx && typeof ctx.json === 'function') {
      try {
        const parsed = (await ctx.json()) as { error?: unknown; message?: unknown };
        if (typeof parsed?.error === 'string' && parsed.error.trim()) {
          message = parsed.error.trim();
        } else if (typeof parsed?.message === 'string' && parsed.message.trim()) {
          message = parsed.message.trim();
        }
      } catch {
        // ignore non-JSON error body
      }
    }
    const code =
      status === 400
        ? 'functions/invalid-argument'
        : status === 409
          ? 'functions/already-exists'
          : status === 404
            ? 'functions/not-found'
            : status === 401
              ? 'functions/unauthenticated'
              : status === 403
                ? 'functions/permission-denied'
                : 'functions/unavailable';
    throw Object.assign(new Error(message), { code });
  }

  return data as TRes;
}

/**
 * Invokes a pre-authentication public Edge Function (such as getInstallationStatus
 * or bootstrapCompanyInstallation) without requiring an active user JWT.
 */
export async function invokePublicSupabaseFunction<TReq, TRes>(
  functionName: string,
  payload: TReq
): Promise<TRes> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.functions.invoke<TRes>(functionName, {
    body: payload as Record<string, unknown>,
  });

  if (error) {
    const ctx = (error as { context?: Response }).context;
    const status = typeof ctx?.status === 'number' ? ctx.status : 0;
    let message = error.message || `Supabase Edge Function (${functionName}) failed.`;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const parsed = (await ctx.json()) as { error?: unknown; message?: unknown };
        if (typeof parsed?.error === 'string' && parsed.error.trim()) {
          message = parsed.error.trim();
        } else if (typeof parsed?.message === 'string' && parsed.message.trim()) {
          message = parsed.message.trim();
        }
      } catch {
        // ignore non-JSON error body
      }
    }
    const code =
      status === 429
        ? 'functions/resource-exhausted'
        : status === 409
          ? 'functions/already-exists'
          : status === 403
            ? 'functions/permission-denied'
            : status === 400
              ? 'functions/invalid-argument'
              : 'functions/unavailable';
    throw Object.assign(new Error(message), { code });
  }

  return data as TRes;
}
