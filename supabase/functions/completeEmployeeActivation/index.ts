import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  errorResponse,
  handleCorsAndMethod,
  jsonResponse,
  sanitizeDbError,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return errorResponse('Missing Authorization header.', 401);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return errorResponse('Server Supabase environment variables are not configured.', 500);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authErr } = await userClient.auth.getUser();
  if (authErr || !authData.user || !authData.user.email || !authData.user.email_confirmed_at) {
    return errorResponse('Verified authentication is required for activation.', 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const cleanEmail = authData.user.email.trim().toLowerCase();

  const { data: rpcRes, error: rpcErr } = await adminClient.rpc('rpc_complete_employee_activation_atomic', {
    p_auth_uid: authData.user.id,
    p_email: cleanEmail,
  });

  if (rpcErr || !rpcRes) {
    const safe = sanitizeDbError(rpcErr, 'Unable to complete account activation.', 400);
    return errorResponse(safe.message, safe.status);
  }

  const result = rpcRes as Record<string, unknown>;
  if (result.expired === true) {
    return errorResponse('Invitation has expired.', 400);
  }

  return jsonResponse({
    activated: Boolean(result.activated),
    tenantId: result.tenantId,
    employeeId: result.employeeId,
    role: result.role,
  });
});
