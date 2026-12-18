# Phase 2G.1 — Auth, Installation & Provisioning Architecture Audit

- **Branch:** `feature/phase-2g1-single-company-auth-workflow` (from `main` @ `beb7d3d4348827e12ca6d179d84c6ef5551c4591`)
- **Target Architecture:** Single-company VetanOS installation backed by dedicated Supabase Auth, PostgreSQL RLS, and Supabase Edge Functions.

## 1. Existing Reusable Components & Services
- **Frontend Auth & Profile:** `src/context/AuthContext.tsx`, `src/services/authService.ts`, `src/services/userProfileService.ts`, `src/rbac/`, `src/components/LoginView.tsx`.
- **Employee & Invitation Services:** `src/services/employeeMasterService.ts`, `src/services/invitationService.ts`, `src/services/provisioningPolicy.ts`.
- **Backend Edge Functions & RPCs:** `supabase/functions/_shared/auth.ts`, `completeEmployeeActivation`, `inviteEmployee`, `resendEmployeeInvitation`, `revokeEmployeeInvitation`, `listEmployeeInvitations`, `createEmployee`, `updateEmployeeAccountStatus`, and `rpc_complete_employee_activation_atomic` in `20261217150000_phase_2f1_atomic_correction_and_activation_rpcs.sql`.

## 2. Confirmed Gaps & Security Remediations Required
1. **No First-Run Installation State Machine or Company Bootstrap:** No singleton `installation_state` table, read-only status endpoint, or atomic first-company + first-`TENANT_ADMIN` bootstrap workflow exists.
2. **Invitations Do Not Send Real Supabase Auth Emails:** `inviteEmployee` and `resendEmployeeInvitation` only insert/update `public.invitations` rows without calling `adminClient.auth.admin.inviteUserByEmail(...)`.
3. **Insecure Temporary Password Path in `provisionEmployeeAccount`:** Currently generates/accepts plaintext `initialPassword` and returns it to the administrator, violating the zero-plaintext-password / employee-sets-own-password requirement.
4. **Password Policy Below 12-Char Requirement:** `MIN_PASSWORD_LENGTH` in `src/services/provisioningPolicy.ts` is `8` instead of `12`+.
5. **Last Active `TENANT_ADMIN` & Session Revocation Gaps:** `updateEmployeeAccountStatus` does not prevent deactivating the last active `TENANT_ADMIN` and does not call `auth.admin.signOut` to revoke active refresh sessions.
6. **Stale Firebase Terminology & Missing Production Startup Guard:** `AuthContext`, `userProfileService`, and `accountProvisioningService` contain legacy Firebase/Firestore labels, and `src/lib/supabase.ts` lacks a local/dev guard against accidental production project targeting (`umbvibudlumrbhpewgcd`).
