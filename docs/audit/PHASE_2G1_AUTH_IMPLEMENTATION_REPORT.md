# Phase 2G.1 — Implementation & Verification Report

- **Branch:** `feature/phase-2g1-single-company-auth-workflow` (from `main` @ `beb7d3d4348827e12ca6d179d84c6ef5551c4591`)

## 1. Reused vs. Added vs. Changed
- **Reused:** `AuthContext`, `authService`, `userProfileService`, `rbac/`, `invitationService`, `employeeMasterService`, `_shared/auth.ts`, `completeEmployeeActivation`, `updateEmployeeAccountStatus`, `rpc_complete_employee_activation_atomic`.
- **Added:**
  - Migration (not applied to hosted DBs): `supabase/migrations/20261218100000_phase_2g1_single_company_installation.sql`
  - Edge Functions (not deployed): `getInstallationStatus`, `bootstrapCompanyInstallation`
  - Frontend: `src/services/installationService.ts`, `src/components/CompanySetupWizard.tsx`, `src/components/SetPasswordView.tsx`
  - Tests: `tests/phase2g1SingleCompanyAuthWorkflow.test.ts`
- **Changed:**
  - `supabase/functions/_shared/auth.ts`, `supabase/config.toml`
  - `supabase/functions/inviteEmployee/index.ts`, `resendEmployeeInvitation/index.ts`, `provisionEmployeeAccount/index.ts` (retired temporary-password path with HTTP `410`), `updateEmployeeAccountStatus/index.ts` (added last-`TENANT_ADMIN` protection & `signOut(targetUid, 'global')`)
  - `src/lib/supabase.ts` (`assertSafeEnvironmentTarget` production guard + `invokePublicSupabaseFunction`), `src/services/provisioningPolicy.ts` (`MIN_PASSWORD_LENGTH = 12`), `src/services/authService.ts`, `src/services/accountProvisioningService.ts`, `src/components/LoginView.tsx`, `src/components/live/LiveEmployeeDirectoryPanel.tsx`

## 2. Outstanding Manual Installation Prerequisites
- Apply `20261218100000_phase_2g1_single_company_installation.sql` to target Supabase environment.
- Deploy all Edge Functions including `getInstallationStatus` and `bootstrapCompanyInstallation`.
- Set server-only secrets `VETANOS_INSTALL_BOOTSTRAP_SECRET` and `VETANOS_ALLOWED_APP_ORIGINS` in Supabase Edge Function secrets.
- Configure Supabase Auth email templates / SMTP and leaked-password protection on the target project plan.

## 3. Security Limitations & Unresolved Issues
- **Session Revocation Guarantees (Phase 2G.1.1):** `updateEmployeeAccountStatus` disables sign-in and refresh-token exchange immediately via Supabase Auth `ban_duration: '876000h'` and updates `public.users.status`. It does **not** claim `auth.admin.signOut(uid)` (since the Admin API requires a user JWT rather than a UID). Existing short-lived access tokens remain cryptographically valid until `exp`, while every protected Edge Function (`verifyCaller`) and RLS-protected query rejects `INACTIVE`/`SUSPENDED` profiles immediately. Configuring a shorter JWT expiry in Supabase Auth settings further tightens this window.
- **Bootstrap Origin & Rate-Limiting (Phase 2G.1.1):** `bootstrapCompanyInstallation` requires `VETANOS_ALLOWED_APP_ORIGINS`, rejects missing/unapproved `Origin` headers with `403` (no wildcard CORS), validates IANA timezone/workweek/payload bounds, and scopes failure rate-limiting to platform-provided `cf-connecting-ip` (or email fallback) rather than a global lockout.
- **Invitation Retry (Phase 2G.1.1):** `deliverAuthInvitationOrRecovery` handles existing unactivated `auth.users` identities via `resetPasswordForEmail` without creating duplicate Auth users or returning temporary passwords.
- Supabase leaked-password protection is a hosted Auth setting and cannot be enabled from repository code alone.
- Mandatory MFA enrollment for `TENANT_ADMIN` is recommended as a follow-up hosted Auth policy.
