# VetanOS Single-Company Installation & Auth Flow Architecture

VetanOS operates as a **single-company installation** backed by one dedicated Supabase project while retaining `tenants`, `tenant_id`, PostgreSQL RLS, and server-side RBAC internally.

## Installation State Machine (`public.installation_state`)
- `NOT_CONFIGURED`: Initial empty state before company bootstrap.
- `BOOTSTRAP_PENDING`: Company tenant, first `TENANT_ADMIN` employee, and invitation created; awaiting email verification and password setup.
- `CONFIGURED`: Initial `TENANT_ADMIN` completed activation; first-time setup is permanently disabled.
- `RECOVERY_REQUIRED`: Bootstrap encountered an email delivery or transient failure; safe idempotent retry is permitted with the same installer bootstrap code.

## End-to-End Flow
1. Pre-login UI calls `getInstallationStatus` (`verify_jwt = false`, read-only, non-secret status only).
2. Unconfigured installations open `CompanySetupWizard` and submit company settings, first `TENANT_ADMIN` details, and the one-time server-only `VETANOS_INSTALL_BOOTSTRAP_SECRET` to `bootstrapCompanyInstallation`.
3. `rpc_begin_company_bootstrap` atomically locks `installation_state`, enforces the single-company invariant, creates `tenants`, `employees`, and `invitations`, and `inviteUserByEmail` sends the activation link.
4. The administrator verifies their email, sets a `>= 12`-character password in `SetPasswordView`, and `completeEmployeeActivation` (`rpc_complete_employee_activation_atomic`) links `public.users` + `employees.user_uid`, marks the invitation `ACCEPTED`, and transitions `installation_state` to `CONFIGURED`.
5. HR/Tenant Admins invite subsequent employees from `LiveEmployeeDirectoryPanel` (`createEmployee` + `inviteEmployee`), which sends real Supabase Auth invitations without temporary passwords.
