# TASK 08 — CI and Test Coverage Audit

**Audit date:** 15 December 2026  
**Scope:** Read-only review of project scripts, tests and `.github/workflows/`. No tests, builds, Supabase CLI commands, or workflows were run or dispatched during this audit.

## GitHub workflows

| Workflow | Trigger / purpose | Relevance to verification |
|---|---|---|
| `.github/workflows/ci.yml` | Push and pull request to `main` | Runs `npm ci`, `npm run lint`, `npm test`, and `npm run build` on Node 24. This is the only workflow that provides automated test/build checks for ordinary PRs. |
| `.github/workflows/deploy-staging.yml` | Manually dispatched Firebase staging deployment workflow | Before deployment, it installs Firebase `functions/` dependencies, runs `lint:functions`, `build:functions`, `npm test`, frontend lint and frontend build. These checks run only as part of this staging deployment workflow, not ordinary PR CI. It can change staging resources and was inspected as source only; it was not run. |
| `.github/workflows/staging-identity-preflight.yml` | Staging identity/deployment preflight | Preflight for staging deployment identity. It is not a migration or RLS test workflow. |

No workflow configures Supabase CLI/database services, validates migrations, exercises Storage policies, runs Supabase Edge Function checks, or performs database-backed authorization tests.

## Scripts and automated tests

`package.json` defines:

- `lint`: `tsc --noEmit` for the web TypeScript project.
- `test`: runs the enumerated `tsx --test tests/*.test.ts` suites, including auth, RBAC, tenant foundation, employee master/invitations, attendance, leave, audit viewer, payroll, payroll security, employee bulk import, and UI tests.
- `build`: Vite production build.
- `lint:functions` and `build:functions`: invoke `npm --prefix functions run lint/build`. The nested `functions/package.json` defines TypeScript checks/build for a legacy Firebase Cloud Functions package, not for `supabase/functions` Deno Edge Functions.

Tests are Node/TypeScript test-runner suites. The source contains behavioral unit tests and source-contract/file-inspection assertions. The repository does not include a Supabase database fixture, local Supabase config, RLS SQL test harness, or tests that connect to a live database. A suite name containing “integration” should not be interpreted as a live Supabase integration test without an environment-backed test setup.

## Coverage matrix

| Check | Exists? | Runs in current GitHub CI? | Requires Supabase environment? | Finding |
|---|---:|---:|---:|---|
| Frontend TypeScript/type check | Yes (`npm run lint`) | **Yes** | No | Present. |
| Frontend unit/source-contract tests | Yes (`npm test`) | **Yes** | No | Present; does not establish deployed schema/RLS behavior. |
| Frontend production build | Yes (`npm run build`) | **Yes** | No | Present. |
| Firebase `functions/` TypeScript lint/build scripts | Yes (`lint:functions`, `build:functions`) | **No** (they run in the manual Firebase staging workflow only) | No | Package identifies Firebase Admin/Functions dependencies. They do not validate Supabase Edge Functions. |
| Supabase Edge Function lint/type check | No repository script/config found | **No** | Usually no, with Deno tooling | Missing. No pinned Deno or `supabase/config.toml` found. |
| SQL migration syntax/application validation | No | **No** | Local PostgreSQL/Supabase CLI normally required | Missing. Migration prerequisites are not present in the migration chain, so a scratch apply is not currently reproducible from this checkout. |
| RLS policy tests | No Supabase SQL test harness found | **No** | Local DB or test project | Missing. |
| Tenant isolation tests at database/API level | Source/unit tests exist for tenant foundations and function request contracts | **Partially** via `npm test` | DB-backed checks require local/test Supabase | No full cross-tenant table-policy verification. |
| Authentication and authorization tests | Yes, frontend/helper and function source tests | **Yes** | No for unit/source checks; DB needed for policy truth | Useful partial coverage, not sufficient to prove live RLS. |
| Payroll security tests | Yes (`payrollIntegration`, `payrollE2EValidation`, `task0753PayrollRemediationSecurity`) | **Yes** through `npm test` | No live DB fixture visible | Source/integration-model checks; atomic SQL and policies are not executed against Postgres in CI. |
| Employee bulk-import tests | Yes (`task075PayrollBulkUploadAndRoles`, `task07531BulkImportRequest`) | **Yes** through `npm test` | No live DB fixture visible | Includes source assertions. Does not test RPC concurrency against Postgres. |
| Storage access/upload policy tests | No | **No** | Supabase Storage/local stack | Missing. |
| Backup/restore rehearsal | No | **No** | Non-production Supabase environment | Missing. |

## Recommended additions (not implemented)

1. Add a pinned Deno/Supabase Edge Function type-check and lint job, covering every function directory and shared module.
2. Restore a complete, ordered migration chain, then apply it to ephemeral PostgreSQL/Supabase in CI. Fail CI on missing prerequisites or migration drift.
3. Add database-backed RLS tests for each role and tenant, including own/team/all/none scope, platform-vs-tenant role denial, disabled users, manager changes, and cross-tenant IDs.
4. Exercise security-definer RPC grants and atomicity under concurrent duplicate import and payroll requests.
5. Test private Storage policies, signed access, file constraints, and tenant/employee path ownership.
6. Add a non-production backup/restore rehearsal as an operational acceptance check; do not run it from ordinary PR CI against shared staging or production.
7. Replace or clearly quarantine the legacy Firebase `functions/` package and its tests/docs only after confirming no deployment still uses it; avoid silently treating its `lint:functions` scripts as Edge Function validation.

## Execution result

No tests or builds were executed for this documentation task. Therefore this report makes no claim that any check passed in this session. The observed GitHub workflow configuration is evidence of what CI is configured to run, not evidence of the latest CI run result.
