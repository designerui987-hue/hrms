# VetanOS Single-Company Installation & Auth Flow Architecture

VetanOS operates as a **single-company installation** backed by one dedicated Supabase project while retaining `tenants`, `tenant_id`, PostgreSQL RLS, and server-side RBAC internally.

## Installation State Machine (`public.installation_state`)
- `NOT_CONFIGURED`: Initial empty state before company bootstrap.
- `BOOTSTRAP_PENDING`: Company tenant, first `TENANT_ADMIN` employee, and invitation created; awaiting email verification and password setup.
- `CONFIGURED`: Initial `TENANT_ADMIN` completed activation; first-time setup is permanently disabled.
- `RECOVERY_REQUIRED`: Bootstrap encountered an email delivery or transient failure; safe idempotent retry is permitted with the same installer bootstrap code.

## End-to-End Flow
1. Pre-login UI calls `getInstallationStatus` (`verify_jwt = false`, read-only, non-secret status only, origin-scoped CORS when `VETANOS_ALLOWED_APP_ORIGINS` is set).
2. Unconfigured installations open `CompanySetupWizard` and submit company settings, first `TENANT_ADMIN` details, and the one-time server-only `VETANOS_INSTALL_BOOTSTRAP_SECRET` to `bootstrapCompanyInstallation` (strictly requiring `VETANOS_ALLOWED_APP_ORIGINS` and an approved `Origin` header, with no wildcard CORS and per-source rate-limiting via `cf-connecting-ip`).
3. `rpc_begin_company_bootstrap` atomically locks `installation_state`, enforces the single-company invariant, creates `tenants`, `employees`, and `invitations`, and `deliverAuthInvitationOrRecovery` sends the activation link (safely retrying existing unactivated Auth identities).
4. The administrator verifies their email, sets a `>= 12`-character password in `SetPasswordView`, and `completeEmployeeActivation` (`rpc_complete_employee_activation_atomic`) links `public.users` + `employees.user_uid`, marks the invitation `ACCEPTED`, and transitions `installation_state` to `CONFIGURED`.
5. HR/Tenant Admins invite subsequent employees from `LiveEmployeeDirectoryPanel` (`createEmployee` + `inviteEmployee`), which sends real Supabase Auth invitations without temporary passwords.

## Session & Deactivation Guarantees
- Every protected Edge Function (`verifyCaller`) and RLS-protected database query enforces `public.users.status = 'ACTIVE'` immediately.
- Account deactivation/suspension sets `ban_duration = '876000h'` (blocking sign-in and token refresh) and updates `public.users.status` atomically; existing access tokens remain cryptographically valid only until `exp` and are rejected on all protected Edge Functions and RLS queries immediately.
