# Phase 2F.5.1 — Real JWT Edge Function Test Harness (Staging `tqphoygneegkuvrruxxf`)

## Purpose
Executes authenticated, read-only smoke and authorization tests against deployed Supabase Edge Functions (`getAttendanceSummary`, `listLeaveTypes`) on staging project `tqphoygneegkuvrruxxf` using real signed Supabase Auth JWTs.

## Safety Rules
- **Staging Only:** `STAGING_SUPABASE_URL` must point to `tqphoygneegkuvrruxxf`. Production project `umbvibudlumrbhpewgcd` is explicitly blocked.
- **No Service-Role Key:** The harness uses `STAGING_SUPABASE_ANON_KEY` and `auth.signInWithPassword` only.
- **No Secrets in Git:** `.env.staging.test` is gitignored. Never commit credentials, passwords, or JWTs.

## Setup
1. Copy `.env.staging.test.example` to `.env.staging.test`:
   ```powershell
   Copy-Item .env.staging.test.example .env.staging.test
   ```
2. Populate `.env.staging.test` with the staging anon key and the five synthetic staging test accounts (`TENANT_ADMIN`, `HR_ADMIN`, `MANAGER`, `EMPLOYEE`, `PAYROLL_ADMIN`), plus optional negative-test accounts (`STAGING_INACTIVE_USER_*`, `STAGING_INACTIVE_TENANT_*`, `STAGING_CROSS_TENANT_*`, `STAGING_EXPIRED_JWT`).

## Commands
- **Run unit tests for the harness (mocked, no network):**
  ```powershell
  npm.cmd test
  ```
- **Run live staging real-JWT smoke suite:**
  ```powershell
  npm.cmd run test:staging-jwt
  ```
