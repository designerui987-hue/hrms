# TASK 08.1 — Migration History Recovery

**Repository baseline:** `main` / `d0984b20c8f52e004540932f2e5a73e524d9f289`  
**Live database comparison:** **BLOCKED** — no authorized, positively identified non-production project.

## Repository baseline revalidation

- `git.exe` at `C:\Users\TT-USER\AppData\Local\Programs\Git\cmd\git.exe` reports local branch `main` and HEAD `d0984b20c8f52e004540932f2e5a73e524d9f289`.
- Read-only `git ls-remote origin refs/heads/main` reports the same SHA.
- Local `origin/main` remains stale at `3fe9ec64ccc2451385f7c8c0d0df6b0643c0dee6`; therefore Git prints `[ahead 4]`, although live remote `main` matches local HEAD.
- The worktree had six untracked paths before this report set: five existing reports and `supabase/.temp/`. The four new TASK 08.1 reports add four more untracked reports. Nothing was reset, checked out over, deleted, stashed, committed, pushed or fetched.
- Current tracked migration inventory remains exactly four files. No `supabase/config.toml`, seed file, schema snapshot, SQL test harness or generated database type file is tracked.

## Tracked migrations

| Ordered file | Source definitions | Historical evidence |
|---|---|---|
| `20261215120000_payroll_and_bulk_import_schema_rls.sql` | Payroll structures/runs/payslips/history/import batches, helper, RLS, grants, triggers and indexes | Added by commit `3ac68cd` (TASK 07.5). Depends on foundational tables and helpers absent from earlier history. |
| `20261215150000_payroll_components_and_templates.sql` | Salary component/template tables, salary-structure columns, policies, indexes and updated-at triggers | Added by `6e1c7da` (TASK 07.5.2); amended by `277fbd5`. |
| `20261215170000_task0753_payroll_remediation.sql` | Platform/tenant payroll helper correction, salary overlap trigger, atomic payroll RPCs and service-role grants | Added by `277fbd5`. |
| `20261215180000_task07531_bulk_import_atomic.sql` | Import batch columns and atomic import RPC/service-role grant | Added by `0034ddbe`; merged into `d0984b2`. |

Historical investigation found no deleted foundational `.sql` or schema file. Commit `a24df49` has “Supabase core schema/RLS” in its message but changes no SQL/schema files. Firebase-to-Supabase commit `bedd3d3` deletes Firebase assets and updates application/services but adds no foundational migration. Those are historical Git findings. They do not prove that no separately managed live schema exists.

## Live schema comparison matrix

| Object/dependency | Tracked source | Live non-production status | Required next evidence |
|---|---|---|---|
| `public.tenants`, `public.users`, `public.employees`, `public.invitations` | Referenced by Edge Functions and payroll FKs; no DDL found | **BLOCKED / unknown** | Catalog definitions, constraints, grants, RLS, migration ledger |
| Core attendance, corrections, shifts, holidays, leave requests/balances/ledger | Referenced by Edge Functions; no DDL found | **BLOCKED / unknown** | Catalog definitions and policies; verify leave RPC definitions |
| `public.audit_logs` | Written/read by shared Edge code; no DDL found | **BLOCKED / unknown** | DDL, append-only controls, tenant policy, indexes and retention |
| Payroll/import tables (7) | DDL in four tracked migrations | **BLOCKED / unknown** | Compare actual definitions and applied migration ledger |
| Private helper functions | Three dependencies are untracked; payroll helper is tracked | **BLOCKED / unknown** | Function definitions, owners, search paths and `proacl` grants |
| Leave atomic RPCs | Called by Edge Functions; not defined in tracked SQL | **BLOCKED / unknown** | Definitions, signatures, execution grants and source origin |
| Storage bucket `profile-photos` | Client reference only | **BLOCKED / unknown** | Bucket metadata and `storage.objects` policies |
| Database migration ledger | No local Supabase config/CLI setup to query it | **BLOCKED / unknown** | Read-only migration-history query and approved migration artifacts |

## Dependency map from checked-in code

```text
tenants + users + auth/profile helper definitions
  ├─ payroll schema FKs and authorization helper
  ├─ employees + invitations + employee identity/profile linkage
  │    └─ employee activation, manager scope, attendance and leave
  ├─ private.set_updated_at() → salary/payroll/template update triggers
  ├─ private.owns_employee_record() → own salary and payslip policies
  ├─ private.current_user_tenant_admin() → import batch read policy
  └─ audit_logs + append-only/access policy → all audited Edge workflows

employees + leave policy/balance ledger
  └─ rpc_apply_leave_atomic / rpc_review_leave_atomic / rpc_cancel_leave_atomic

salary_structures + payroll_runs + payslips + approval_history
  └─ payroll migrations 12:00 → components 15:00 → remediation 17:00

employees + employee_import_batches
  └─ bulkImportEmployees → rpc_commit_employee_bulk_import (18:00)
```

The first group is an inferred dependency graph from FK references and Edge Function queries; it is not a verified live creation order.

## Recovery strategy and limitations

Do not write a synthetic “baseline” from application queries. First obtain a read-only catalog and migration-ledger snapshot from a specifically authorized non-production project. Compare every live object to Git history, available CI/deployment artifacts and provider migration history. For each object, mark origin as tracked migration, historical migration, Supabase default/extension, manual, or unknown. Capture actual definitions only after validating that they contain no secrets or personal data.

If historical source is found, restore its original migration artifact only through a separately reviewed change after confirming migration ledger state and fresh-database replay implications. If source cannot be recovered, prepare a reconciled schema baseline and migration ledger plan; do not assume the live database is correct or retroactively insert migration timestamps without approval. TASK 08.1 creates no SQL migration files.

The live comparison and origin classification remain **BLOCKED**. A proposed ordering and migration-by-migration risk/test plan is in [TASK_081_REMEDIATION_PLAN.md](TASK_081_REMEDIATION_PLAN.md).
