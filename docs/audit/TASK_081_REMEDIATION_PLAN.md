# TASK 08.1 — Recovery and Remediation Plan

**Status:** Investigation is source-only. Live non-production catalog access is **BLOCKED** pending identification, non-production evidence and explicit project-specific authorization. No remediation or executable migration was created.

## Immediate blockers and approvals

1. Credential owner must confirm revocation/rotation of the exposed GitHub PAT. Removal from `.git/config` did not revoke it.
2. Provide a Supabase project reference and authoritative non-production designation; explicitly authorize read-only inspection of that project. Do not provide secrets in chat.
3. Provide least-privileged catalog access (read-only DB/catalog role or equivalent), plus read-only Storage project metadata access if available. No service-role credential should be used for ordinary catalog inspection.
4. No access should be granted to production data. If non-production cannot be positively established, the catalog phase remains stopped.

## Proposed migration recovery sequence

Filenames below are proposals only. Do not create them until live schema and migration-ledger reconciliation identifies whether original migration artifacts can be recovered. Their timestamps must be selected only after checking Supabase migration history; inserting older timestamps after later migrations have run can create drift. Definitions not supported by evidence remain blocked and must not be invented.

| Order / proposed filename | Purpose and objects (proposed only) | Dependencies | Risk / compatibility | Rollback considerations | Required tests and acceptance |
|---|---|---|---|---|---|
| 1. `YYYYMMDDHHMMSS_recovered_tenant_auth_foundation.sql` | Recover original `tenants`, `users`, role/profile trust, private schema and helper functions such as `set_updated_at`; include only definitions proven from source/catalog/history | Exact live catalog, migration ledger, Auth UID mapping, current profile data shape | **BLOCKED** pending evidence. Risk of duplicate objects or destructive mismatch is critical; cannot write from current inferred schema | Prefer forward-compatible additive recovery; rollback must not orphan tenants/users or invalidate Auth mapping. Define only after data-impact review | Fresh empty DB replay; profile/Auth linkage constraints; active/inactive tenant tests; grants and search-path checks; catalog matches approved baseline |
| 2. `YYYYMMDDHHMMSS_recovered_employee_identity_and_org.sql` | Recover employee master, manager relationship, invitations, membership linkage, effective-dated employment history and unique employee identifiers | Order 1; audited duplicate/orphan inventory using non-identifying counts; actual application contracts | **BLOCKED**; uniqueness/FK constraints could fail on existing duplicates or alter user lifecycle | Add constraints after validated cleanup plan; no automatic deletion/rewrites; documented downgrade strategy per constraint | Duplicate/orphan preflight; concurrent ID allocation; invitation acceptance/provision rollback; manager scope and tenant-crossing tests |
| 3. `YYYYMMDDHHMMSS_recovered_audit_and_tenant_rls.sql` | Recover audit table, append-only protections, tenant/user/employee RLS and common tenant scope helpers | Orders 1–2; complete table inventory; explicit five-role and platform role map | **P0 risk**; overly broad policy may expose data, overly narrow policy may block workflows | Policies should be reversible only through reviewed migration; preserve deny-by-default behavior. Never temporarily disable RLS on exposed tables | Positive/negative role × tenant matrix; direct SQL/API bypass tests; audit immutability; manager hierarchy changes; service-role route checks |
| 4. `YYYYMMDDHHMMSS_recovered_attendance_leave.sql` | Recover shifts, attendance, corrections, leave types/requests/balances/ledger/holidays and the three called atomic leave RPCs | Orders 1–3; confirmed policy and manager scope; actual leave semantics from deployed source | **P1**; ledger/backfill and idempotency can change balances | Preserve existing balances/history; use reconciliation and additive ledger migration; no destructive recalculation | Ledger reconciliation; correction actor/reason/timestamp; duplicate/retry/concurrency; leave apply/review/cancel atomicity; cross-tenant and manager-scope tests |
| 5. `YYYYMMDDHHMMSS_reconcile_payroll_dependencies.sql` | Reconcile helper, user/tenant/employee dependencies and existing payroll tables/RPCs; do not introduce statutory calculations | Orders 1–4; actual live payroll catalog and migration-ledger comparison | **P1**; payroll history is financially sensitive; avoid recreating existing migration 12/15/17 objects | No rewriting locked runs or historical payslips; use additive compatibility changes and explicit backup/restore plan | Payroll maker/checker, overlap, period, locked-run immutability, payslip scope, RPC ACL, export and audit consistency under database tests |
| 6. `YYYYMMDDHHMMSS_reconcile_bulk_import_integrity.sql` | Reconcile employee/import constraints and atomic import/audit/idempotency behavior; adopt SHA-256/canonical server-side binding after separate approved implementation | Orders 1–3; recovered employee schema; T08-04/05 backlog approval | **P1**; duplicate and retry behavior affects employee master integrity | Retain prior idempotency keys; deterministic migration plan; no re-import/delete of existing employees | SHA-256 known vectors; same-key concurrency; atomic audit failure injection; duplicate employee/email checks; tenant isolation |
| 7. `YYYYMMDDHHMMSS_recovered_storage_policies.sql` | Version Storage object policies for verified buckets; private employee documents and profile photos as approved | Non-production Storage catalog; employee/profile identity key; security design for public/private access | **P1**; a wrong policy can expose personal documents or make profile service fail | Prefer additive restrictive policies; bucket visibility changes need separate approval and migration plan; no bucket mutation during TASK 08.1 | Anonymous and cross-tenant denial; authorized employee/HR access; upload type/size/path checks; signed URL expiry; recovery/retention tests |

### Migration traceability work before authoring

For every live object, record: qualified object name, object type, normalized definition, owner, grants, RLS status/policies, dependencies, migration-ledger version, origin classification (tracked/historical/extension/manual/unknown), and evidence source. Compare source definitions to live definitions and check for drift. Recover historical original SQL where possible. A catalog snapshot describes current state but cannot establish historical order by itself.

## Security remediation sequence

1. Confirm PAT revoked/rotated; no automated credential action.
2. Establish non-production identity and read-only scope; run catalog inspection only after authorization.
3. Recover full tenant/profile/employee/audit RLS definitions and test service-role bypass boundaries.
4. Design platform Super Admin as a separate identity/authorization boundary; enumerate all helper/function/policy callsites and backward-compatibility effects before any role change.
5. Verify employee/Auth/invitation/manager FKs and unique constraints from the live catalog; use schema-only and aggregate checks, not employee row dumps.
6. Review payroll and import SQL ACL/search path/transaction logic; add isolated database concurrency and failure-injection tests after recovery.
7. Inspect Storage bucket visibility and policies; assess profile photo `getPublicUrl` behavior; plan private document storage separately.
8. Add database backups/recovery evidence and isolated restore test plan; do not change provider configuration under this task.

## CI improvements (proposed only)

- Pin and run Deno type-check/lint for all `supabase/functions` and shared modules.
- Replay the recovered migrations on an ephemeral PostgreSQL/Supabase environment; compare schema drift and fail when prerequisites are missing.
- Add DB-backed RLS matrix tests across tenants/roles/manager scope and platform boundary.
- Test security-definer function owner/search path/grants and RPC concurrency/rollback.
- Add Storage policy tests and synthetic-only fixtures.
- Keep staging deployment separate from PR validation; retire or replace stale Firebase workflow only after owner confirms it is unused. Do not dispatch the existing staging workflow during this task.

## Blocked items

- Live database schema, migration ledger, function ACLs, RLS, Auth linkage, Storage metadata and deployed Edge Functions are **NOT VERIFIED**.
- Project reference, region, non-production designation, specific read-only authorization and access role are not established.
- GitHub PAT revocation is not confirmed.
- Proposed migration SQL cannot be safely written from the available evidence and is intentionally not created.

## Acceptance criteria for a future authorized recovery task

- Owner identifies the project, confirms non-production and grants project-specific read-only scope.
- Catalog output contains schema metadata only; no employee rows, secrets or credential-bearing connection data.
- Every live object has traceability and origin classification; unexplained drift is listed.
- Proposed original/recovery migrations are reviewed against migration ledger and data compatibility before any execution approval.
- RLS and platform-role boundary tests prove cross-tenant and privilege-escalation denial.
- Employee identity, payroll/import atomicity, audit and Storage tests pass against disposable/local test infrastructure.
- No staging or production resource is modified without separate explicit approval.
