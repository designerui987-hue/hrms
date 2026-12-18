# Runbook: Account Recovery & Deactivation

## Deactivating or Suspending an Account
1. Authorized administrators call `updateEmployeeAccountStatus` (`INACTIVE` or `SUSPENDED`) with an optional audit `reason`.
2. `rpc_guard_account_status_change` locks active `TENANT_ADMIN` rows and blocks deactivation if the target is the last active Tenant Administrator (`LAST_TENANT_ADMIN_PROTECTED`).
3. Supabase Auth updates `ban_duration = '876000h'`, blocking future sign-ins and refresh-token exchanges. (The Admin API `signOut(jwt)` requires a user JWT and is not invoked with a UID; `updateEmployeeAccountStatus` explicitly reports `refreshSessionsRevoked: false`, `refreshBlockedViaBan: true`, and `immediateAccessBlocked: true`.)
4. All protected Edge Functions (`verifyCaller`) and PostgreSQL RLS policies immediately reject `INACTIVE`/`SUSPENDED` profiles even before an existing access token's `exp` is reached.
5. All `employees`, attendance, leave, payroll, and `audit_logs` history is preserved.

## Reactivating an Account & Password Recovery
- **Reactivation:** Authorized administrators call `updateEmployeeAccountStatus` with `nextStatus = 'ACTIVE'`, lifting the Auth ban and recording an audit event.
- **Password Recovery:** Users click **Forgot Password?** on `LoginView`, receive a neutral non-enumerating confirmation, and set a new `>= 12`-character password via `SetPasswordView`.
