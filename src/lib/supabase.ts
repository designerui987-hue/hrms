import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedSupabase: SupabaseClient | null = null;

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
