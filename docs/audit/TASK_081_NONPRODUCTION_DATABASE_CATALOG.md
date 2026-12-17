# TASK 08.1 — Non-Production Database Catalog Audit

**Inspection date:** 15 December 2026  
**Repository baseline:** local `main` and live GitHub `main` both at `d0984b20c8f52e004540932f2e5a73e524d9f289`  
**Result:** **BLOCKED — no live database connection was attempted.**

## Environment identity, authorization and inspection scope

| Required fact | Status | Evidence / reason |
|---|---|---|
| Supabase project reference | **BLOCKED / not established** | No project reference was supplied. `supabase/config.toml` is absent. The ignored `.env` and untracked `supabase/.temp/` were not read because they may contain credentials or project connection metadata. |
| Environment designation | **BLOCKED / not established** | No authoritative non-production label or project owner attestation is available. A project name or ref alone would not prove non-production. |
| Evidence the target is non-production | **BLOCKED** | No approved environment registry, project settings, or owner confirmation supplied. |
| Authorization to inspect that specific project | **BLOCKED** | The task requires explicit authorization for an identified project. The user requested TASK 08.1 but did not identify a Supabase ref/environment to inspect. |
| Connection method / available permissions | **NOT APPLICABLE** | No connection was attempted. No service-role key, database password, or connection string was read or used. |
| Scope | **Source-only** | Local tracked SQL, application/Edge Function source, CI and Git history. No live catalog, Auth, Storage, or Edge Function metadata queries. |

The task's stop condition is met: without positive non-production identification and project-specific authorization, connecting would be unsafe. No database credentials were used. The previously exposed GitHub credential has not been confirmed revoked; it was not used.

## Catalog inventory

**Live catalog inventory:** none. Every live database item requested below is **NOT VERIFIED** because no project was identified or accessed. The following is a source inventory only, not a substitute for database catalog results.

| Catalog area | Live result | Repository evidence |
|---|---|---|
| Schemas, tables, columns, types, defaults | **NOT VERIFIED** | Four SQL migrations declare seven payroll/import tables. No complete foundational schema migration or generated database types are tracked. |
| Primary/foreign/unique/check constraints | **NOT VERIFIED** | Payroll/import migration declarations are described in `TASK_08_SUPABASE_FOUNDATION_AUDIT.md`. Constraints for core identity/attendance/leave/audit tables are absent from tracked SQL. |
| Indexes, sequences, enums, views/materialized views | **NOT VERIFIED** | Six explicit non-constraint indexes appear in the four migrations; no tracked view/materialized-view or enum definition found. Live objects may differ. |
| Functions/RPCs and execution grants | **NOT VERIFIED** | Source declares payroll/import SQL functions and calls leave RPCs without tracked definitions. Live signatures and ACLs unknown. |
| Triggers and trigger functions | **NOT VERIFIED** | Six triggers are declared in migrations; `private.set_updated_at()` is referenced but not defined in tracked migrations. Live definitions unknown. |
| RLS status, policies, table/schema grants, default privileges | **NOT VERIFIED** | Payroll/import RLS declarations exist in source; foundational table policies and live effective privileges unknown. |
| Extensions | **NOT VERIFIED** | UUID generation is used; no tracked extension/bootstrap migration. Live extension list not queried. |
| Auth schema and profile linkage | **NOT VERIFIED** | Edge code reads `public.users` by verified Supabase Auth UID. No live Auth or FK metadata queried. |
| Storage buckets and object policies | **NOT VERIFIED** | Client code names bucket `profile-photos` and calls `getPublicUrl`; bucket visibility, objects and policies were not queried. |
| Edge Function deployment inventory/configuration | **NOT VERIFIED** | 43 endpoint folders plus `_shared` exist in source. Deployed functions, versions and secrets were not queried. |
| Backups/PITR/restore metadata | **NOT VERIFIED** | No provider settings or recovery metadata queried. |

## Source SQL object inventory (not live catalog)

Tracked SQL declares `salary_structures`, `payroll_runs`, `payslips`, `payroll_approval_history`, `employee_import_batches`, `salary_components`, and `salary_structure_templates`. The source also alters `salary_structures` and `employee_import_batches` in later migrations. Full columns, constraints, indexes, policies, grants, functions and triggers from these files are enumerated in [TASK_08_SUPABASE_FOUNDATION_AUDIT.md](TASK_08_SUPABASE_FOUNDATION_AUDIT.md).

Source-only RPC calls with no tracked SQL definition: `rpc_apply_leave_atomic`, `rpc_cancel_leave_atomic`, and `rpc_review_leave_atomic`. Source-only helper dependencies without tracked definitions: `private.set_updated_at()`, `private.owns_employee_record(text,text)`, and `private.current_user_tenant_admin(text)`.

## Evidence limits

- Repository evidence establishes what is checked in, not what is currently deployed.
- No employee rows, table contents, aggregates, or personal information were retrieved.
- No database statement was sent. No migration was applied. No project settings or Storage/Auth settings were changed.
- The database comparison, origin classification for live objects, and exact non-production schema recovery remain **BLOCKED** until the project is identified, proven non-production, and expressly authorized for read-only inspection.

## Required access before continuing

Provide the Supabase project reference and explicitly authorize read-only inspection of that specific project. Also provide or identify authoritative evidence that the project is non-production (for example, owner confirmation plus environment designation from the Supabase organization/project inventory). A read-only catalog role or equivalent least-privileged access is required. Do not send service-role keys, database passwords, or connection strings in chat.
