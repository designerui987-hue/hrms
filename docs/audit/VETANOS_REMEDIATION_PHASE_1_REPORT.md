# VetanOS — Remediation Phase 1 Report

**Date:** 2026-12-17  
**Branch:** `fix/remediation-phase-1` (branched from `main` @ `7841b7b`)  
**Status:** Implemented and verified locally; **not** merged to `main` and **not** deployed to Supabase (awaiting explicit approval).

---

## 1. Findings Addressed & Security Impact

1. **Platform vs. Tenant Role Separation (`supabase/functions/_shared/auth.ts`):**
   - **Before:** `isHrOrAdmin` and `isTenantOwnerOrAdmin` returned `true` for `SUPER_ADMIN`, and `TENANT_OWNER` could assign `SUPER_ADMIN` via `ASSIGNABLE_ROLES_BY_CALLER`.
   - **Fix:** Removed `SUPER_ADMIN` from `isHrOrAdmin`, `isTenantOwnerOrAdmin`, and `TENANT_ASSIGNABLE_ROLES`. Added `isPlatformSuperAdmin(role)` and explicitly blocked `targetRole === 'SUPER_ADMIN'` in `canCallerAssignRole`.
   - **Impact:** Prevents platform-level `SUPER_ADMIN` from implicitly acting as a tenant HR/Admin/Audit user, and prevents any tenant role from minting a `SUPER_ADMIN` account.
2. **Legacy `functions/` TypeScript Failure (`functions/tsconfig.json`, `functions/src/invitation/emailAdapter.ts`):**
   - **Before:** `npm.cmd run lint:functions` failed with `TS5108: Option 'moduleResolution=node10' has been removed`, and `functions/src/index.ts` failed due to unreferenced legacy `firebase-admin`/`firebase-functions` imports.
   - **Fix:** Trace confirmed `src/` and `tests/` import only the pure domain/RBAC/type modules (`functions/src/rbac/*`, `functions/src/payroll/types.ts`, `provisioningCore.ts`, `payrollAuthorizationCore.ts`, and `type InvitationEmailPayload` from `emailAdapter.ts`), never `functions/src/index.ts`. Updated `functions/tsconfig.json` to `"module": "esnext"`, `"moduleResolution": "bundler"`, `"exclude": ["src/index.ts"]`, and used `globalThis.process` safely in `emailAdapter.ts`.
   - **Impact:** Preserves all shared RBAC/payroll types and tests while restoring `npm.cmd run lint:functions` and `npm.cmd run build:functions` to exit code `0`.
3. **Audit-Log Keyset Cursor Pagination (`supabase/functions/_shared/auditCursor.ts`, `supabase/functions/listAuditLogs/index.ts`):**
   - **Before:** `listAuditLogs` hardcoded `nextCursor: null` even when `hasMore: true`.
   - **Fix:** Added `encodeAuditCursor`, `parseAuditCursor`, and `paginateAuditRows` in `_shared/auditCursor.ts`. `listAuditLogs` now orders deterministically by `(occurred_at DESC, event_id DESC)`, validates cursors (returning `400` on malformed cursors), applies keyset `or(...)` filtering, and returns `nextCursor` when `hasMore` is true.
4. **Overlapping Payroll RLS Policies (`supabase/migrations/20261217133000_fix_payroll_rls_policies.sql`):**
   - **Before:** `salary_components_payroll_write` and `salary_templates_payroll_write` used `FOR ALL`, overlapping `*_payroll_read` (`FOR SELECT`).
   - **Fix:** Created migration `20261217133000_fix_payroll_rls_policies.sql` dropping `*_payroll_write` and creating explicit `FOR INSERT`, `FOR UPDATE`, and `FOR DELETE` policies gated by `private.is_payroll_or_owner(tenant_id)`.
5. **Stale Firebase/Firestore User-Facing Copy (`LiveDashboardView.tsx`, `peopleDashboardService.ts`):**
   - Replaced `"Firestore"` / `"Confirm Firestore rules are published."` with `"the directory service"`.

---

## 2. Changed Files

- [supabase/functions/_shared/auth.ts](file:///e:/HRMS/supabase/functions/_shared/auth.ts)
- [supabase/functions/_shared/auditCursor.ts](file:///e:/HRMS/supabase/functions/_shared/auditCursor.ts) (new)
- [supabase/functions/listAuditLogs/index.ts](file:///e:/HRMS/supabase/functions/listAuditLogs/index.ts)
- [supabase/migrations/20261217133000_fix_payroll_rls_policies.sql](file:///e:/HRMS/supabase/migrations/20261217133000_fix_payroll_rls_policies.sql) (new)
- [functions/tsconfig.json](file:///e:/HRMS/functions/tsconfig.json)
- [functions/src/invitation/emailAdapter.ts](file:///e:/HRMS/functions/src/invitation/emailAdapter.ts)
- [src/components/live/LiveDashboardView.tsx](file:///e:/HRMS/src/components/live/LiveDashboardView.tsx)
- [src/services/peopleDashboardService.ts](file:///e:/HRMS/src/services/peopleDashboardService.ts)
- [tests/remediationPhase1.test.ts](file:///e:/HRMS/tests/remediationPhase1.test.ts) (new)
- [package.json](file:///e:/HRMS/package.json)

---

## 3. Test & Verification Results

| Check | Result | Details |
|---|---|---|
| `npm.cmd run lint` | **PASSED** (`0`) | `tsc --noEmit` — 0 errors |
| `npm.cmd test` | **PASSED** (`0`) | `148/148` tests passing across `20` suites (`0` failed, `0` skipped) |
| `npm.cmd run build` | **PASSED** (`0`) | `vite build` — built in `719ms` |
| `npm.cmd run lint:functions` | **PASSED** (`0`) | `tsc --noEmit` in `functions/` — 0 errors |
| `npm.cmd run build:functions` | **PASSED** (`0`) | `tsc` in `functions/` — 0 errors |
| Live Supabase DB / Edge Function Execution | **NOT EXECUTED** | Blocked by strict Phase 1 boundary (no migrations applied, no Edge Functions deployed, no DB mutations) |
| Live Browser E2E (`http://localhost:3000`) | **NOT EXECUTED** | Blocked by missing Chrome remote debugging (`DevToolsActivePort` ENOENT) |

---

## 4. Remaining Risks & Deployment Prerequisites

- **Deployment Prerequisites (after approval):**
  1. Merge `fix/remediation-phase-1` into `main` via PR.
  2. Apply `supabase/migrations/20261217133000_fix_payroll_rls_policies.sql` to Supabase (`umbvibudlumrbhpewgcd`).
  3. Redeploy `listAuditLogs` and all Edge Functions importing `_shared/auth.ts` with `verify_jwt: true`.
  4. Enable **Leaked Password Protection** in Supabase Auth settings.
- **Remaining Risks:**
  - Live keyset pagination on `listAuditLogs` and updated RLS policies have been verified via unit/static tests and await live execution after deployment approval.
  - Statutory payroll calculations (PF, ESIC, PT, TDS) remain intentionally disabled pending approved financial/legal specifications.
