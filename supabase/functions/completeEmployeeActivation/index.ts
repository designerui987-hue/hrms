import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { errorResponse, handleCorsAndMethod, jsonResponse, writeAuditLog } from '../_shared/auth.ts';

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

  const { data: existingProfile } = await adminClient
    .from('users')
    .select('uid, tenant_id, employee_id, role')
    .eq('uid', authData.user.id)
    .maybeSingle();

  if (existingProfile) {
    return jsonResponse({
      activated: false,
      tenantId: existingProfile.tenant_id,
      employeeId: existingProfile.employee_id,
      role: existingProfile.role,
    });
  }

  const { data: inv } = await adminClient
    .from('invitations')
    .select('*')
    .eq('email', cleanEmail)
    .eq('status', 'INVITED')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!inv) {
    return errorResponse('No active invitation found for this email.', 404);
  }

  if (new Date(inv.expires_at).getTime() < Date.now()) {
    await adminClient.from('invitations').update({ status: 'EXPIRED' }).eq('id', inv.id);
    return errorResponse('Invitation has expired.', 400);
  }

  if (inv.role === 'SUPER_ADMIN') {
    return errorResponse('Platform Super Admin role cannot be activated via tenant invitation.', 403);
  }

  const { data: tenant, error: tenantErr } = await adminClient
    .from('tenants')
    .select('id, status')
    .eq('id', inv.tenant_id)
    .maybeSingle();

  if (tenantErr || !tenant || tenant.status !== 'ACTIVE') {
    return errorResponse('Tenant is inactive or suspended.', 403);
  }

  const { data: emp } = await adminClient
    .from('employees')
    .select('display_name')
    .eq('tenant_id', inv.tenant_id)
    .eq('employee_id', inv.employee_id)
    .maybeSingle();

  const displayName = emp?.display_name ?? cleanEmail;

  const { error: userInsErr } = await adminClient.from('users').insert({
    uid: authData.user.id,
    email: cleanEmail,
    display_name: displayName,
    tenant_id: inv.tenant_id,
    employee_id: inv.employee_id,
    role: inv.role,
    status: 'ACTIVE',
  });

  if (userInsErr) return errorResponse('Unable to complete account activation.', 400);

  const { error: empUpdErr } = await adminClient
    .from('employees')
    .update({ user_uid: authData.user.id })
    .eq('tenant_id', inv.tenant_id)
    .eq('employee_id', inv.employee_id);

  if (empUpdErr) {
    return errorResponse('Account activated, but employee profile linking failed.', 500);
  }

  const { error: invUpdErr } = await adminClient
    .from('invitations')
    .update({ status: 'ACCEPTED', accepted_at: new Date().toISOString() })
    .eq('id', inv.id);

  if (invUpdErr) {
    return errorResponse('Account activated, but invitation status update failed.', 500);
  }

  await writeAuditLog(adminClient, {
    tenantId: inv.tenant_id,
    eventType: 'EMPLOYEE_INVITATION_ACCEPTED',
    outcome: 'SUCCESS',
    actorUid: authData.user.id,
    actorRole: inv.role,
    actorEmployeeId: inv.employee_id,
    targetResourceType: 'invitations',
    targetResourceId: inv.id,
    targetEmployeeId: inv.employee_id,
  });

  return jsonResponse({
    activated: true,
    tenantId: inv.tenant_id,
    employeeId: inv.employee_id,
    role: inv.role,
  });
});
