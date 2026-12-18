# Runbook: First-Time Company Setup

## Prerequisites
1. Apply all Supabase migrations including `20261218100000_phase_2g1_single_company_installation.sql`.
2. Deploy Edge Functions (`getInstallationStatus`, `bootstrapCompanyInstallation`, `completeEmployeeActivation`, and employee/invitation functions).
3. Configure Edge Function secrets in Supabase:
   - `VETANOS_INSTALL_BOOTSTRAP_SECRET` (one-time high-entropy installer code)
   - `VETANOS_ALLOWED_APP_ORIGINS` (comma-separated approved UI origins, e.g. `https://hrms.yourcompany.com`)
4. Configure `.env.local` (or deployment build env) with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.

## Setup Steps
1. Open the VetanOS login page; click **Open Setup Wizard** (or navigate to `/?mode=setup`).
2. Enter company metadata, first `TENANT_ADMIN` details, and the `VETANOS_INSTALL_BOOTSTRAP_SECRET`.
3. Open the invitation email in the administrator's inbox, set a `>= 12`-character password, and complete activation.
4. Verify `installation_state.status` is now `CONFIGURED` and first-time setup is permanently disabled.
