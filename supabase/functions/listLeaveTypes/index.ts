import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { corsHeaders, errorResponse, handleCorsAndMethod, jsonResponse, verifyCaller } from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;
  const { adminClient, caller } = verified;

  const { data, error } = await adminClient
    .from('leave_types')
    .select('code, name, is_paid, allow_half_day, allow_negative_balance, is_active')
    .eq('tenant_id', caller.tenantId)
    .eq('is_active', true)
    .order('code', { ascending: true });

  if (error) return errorResponse('Unable to load leave types.', 400);

  return jsonResponse({ leaveTypes: data ?? [] });
});
