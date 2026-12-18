import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import {
  errorResponse,
  handleCorsAndMethod,
  isHrOrAdmin,
  verifyCaller,
} from '../_shared/auth.ts';

/**
 * Phase 2G.1 security policy:
 * Direct temporary-password provisioning is retired. All employee accounts must
 * be provisioned via `inviteEmployee` so employees verify their company email
 * and set their own password during activation.
 */
Deno.serve(async (req: Request) => {
  const preflight = handleCorsAndMethod(req);
  if (preflight) return preflight;

  const verified = await verifyCaller(req);
  if (verified instanceof Response) return verified;

  if (!isHrOrAdmin(verified.caller.role)) {
    return errorResponse('Only HR/Tenant Administrators can manage employee accounts.', 403);
  }

  return errorResponse(
    'Direct temporary-password provisioning is retired. Use the Employee Invitation workflow (inviteEmployee) so the employee verifies their email and chooses their own password.',
    410
  );
});
