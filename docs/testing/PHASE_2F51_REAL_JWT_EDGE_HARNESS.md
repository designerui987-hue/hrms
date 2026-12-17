# Phase 2F.5.2 — Real JWT Edge Function Test Harness (Staging `tqphoygneegkuvrruxxf`)

## Test Layer Separation
VetanOS keeps three distinct verification layers and never combines them into a single misleading result:
1. **Mocked Unit Tests (`npm.cmd test`):** Tests harness logic, credential validation, redaction, and `_shared/auth.ts` source guarantees without network calls.
2. **Database / RLS Runtime Tests ([tests/sql/01_verify_schema_and_rls_runtime.sql](../../tests/sql/01_verify_schema_and_rls_runtime.sql)):** Executes PostgreSQL 17 RLS policies and RPCs in GitHub Actions CI.
3. **Live Signed-JWT Edge Function Smoke Suite (`npm.cmd run test:staging-jwt`):** Signs in to staging Auth (`tqphoygneegkuvrruxxf`) using `auth.signInWithPassword`, verifies `public.users` + `public.tenants` identity before testing functions, and invokes deployed Edge Functions over HTTPS using real signed JWTs. Expired-JWT checks remain marked `SKIPPED` unless `STAGING_EXPIRED_JWT` is configured.

## Safety & Read-Only Guarantees
- **Staging Only:** `STAGING_SUPABASE_URL` must target `tqphoygneegkuvrruxxf`. Production project `umbvibudlumrbhpewgcd` is explicitly blocked.
- **No Mutations:** Never mutates `user_metadata`, passwords, roles, account status, or database records.
- **Single Client Lifecycle:** Retains the same authenticated `SupabaseClient` instance for sign-in, profile verification, and `signOut()` cleanup.
- **No Service-Role Key:** Uses `STAGING_SUPABASE_ANON_KEY` only. `.env.staging.test` is gitignored.

## Setup
1. Copy `.env.staging.test.example` to `.env.staging.test`:
   ```powershell
   Copy-Item .env.staging.test.example .env.staging.test
   ```
2. Populate `.env.staging.test` with:
   - `STAGING_SUPABASE_URL`, `STAGING_SUPABASE_ANON_KEY`, `STAGING_EXPECTED_TENANT_ID`
   - Five synthetic staging accounts (`TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`, `EMPLOYEE`, `PAYROLL_ADMIN`)
   - Optional negative-test accounts (`STAGING_INACTIVE_USER_*`, `STAGING_INACTIVE_TENANT_*`, `STAGING_EXPIRED_JWT`)
   - Optional cross-tenant accounts + synthetic leave-type markers (`STAGING_CROSS_TENANT_*`, `STAGING_PRIMARY_TENANT_LEAVE_MARKER`, `STAGING_CROSS_TENANT_LEAVE_MARKER`)

## Commands
- **Mocked unit & regression tests:**
  ```powershell
  npm.cmd run lint
  npm.cmd test
  npm.cmd run build
  ```
- **Live staging real-JWT smoke suite (only when `.env.staging.test` is configured):**
  ```powershell
  npm.cmd run test:staging-jwt
  ```
