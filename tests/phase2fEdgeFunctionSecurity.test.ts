import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FUNCTIONS_DIR = path.join(ROOT, 'supabase', 'functions');

function getFunctionNames(): string[] {
  return fs
    .readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== '_shared' && d.name !== 'node_modules')
    .map((d) => d.name)
    .sort();
}

describe('VetanOS Phase 2F — Edge Function Security & Staging Readiness', () => {
  it('declares verify_jwt = true in supabase/config.toml for all Edge Functions except documented pre-auth setup endpoints', () => {
    const configPath = path.join(ROOT, 'supabase', 'config.toml');
    assert.ok(fs.existsSync(configPath), 'supabase/config.toml must exist');
    const config = fs.readFileSync(configPath, 'utf8');
    const fnNames = getFunctionNames();
    assert.equal(fnNames.length, 45, 'Expected 45 Edge Functions under supabase/functions');

    const preAuthExceptions = new Set(['getInstallationStatus', 'bootstrapCompanyInstallation']);
    for (const fn of fnNames) {
      const expectedJwt = preAuthExceptions.has(fn) ? 'false' : 'true';
      const sectionRegex = new RegExp(`\\[functions\\.${fn}\\]\\s*\\r?\\nverify_jwt\\s*=\\s*${expectedJwt}`, 'm');
      assert.match(config, sectionRegex, `supabase/config.toml must enforce verify_jwt = ${expectedJwt} for ${fn}`);
    }
  });

  it('enforces handleCorsAndMethod (OPTIONS/POST) as first operation with no duplicate legacy OPTIONS branches', () => {
    const fnNames = getFunctionNames();
    for (const fn of fnNames) {
      const src = fs.readFileSync(path.join(FUNCTIONS_DIR, fn, 'index.ts'), 'utf8');
      if (fn === 'bootstrapCompanyInstallation' || fn === 'getInstallationStatus') {
        assert.match(src, /buildOriginScopedCorsHeaders/, `${fn} must enforce origin-scoped CORS`);
      } else {
        assert.match(
          src,
          /Deno\.serve\(async \(req: Request\) => \{\s*const preflight = handleCorsAndMethod\(req\);\s*if \(preflight\) return preflight;/,
          `${fn} must invoke handleCorsAndMethod(req) as its first handler operation`
        );
        assert.doesNotMatch(
          src,
          /req\.method === 'OPTIONS'/,
          `${fn} must not contain duplicate legacy OPTIONS branch`
        );
      }
      if (fn === 'completeEmployeeActivation') {
        assert.match(src, /authData\.user\.email_confirmed_at/, 'completeEmployeeActivation must require confirmed Auth user');
        assert.match(src, /rpc_complete_employee_activation_atomic/, 'completeEmployeeActivation must use atomic activation RPC');
      } else if (fn === 'getInstallationStatus') {
        assert.match(src, /from\('installation_state'\)/, 'getInstallationStatus must read installation_state');
        assert.doesNotMatch(src, /bootstrap_token_hash/, 'getInstallationStatus must never expose bootstrap_token_hash');
      } else if (fn === 'bootstrapCompanyInstallation') {
        assert.match(src, /VETANOS_INSTALL_BOOTSTRAP_SECRET/, 'bootstrapCompanyInstallation must require server bootstrap secret');
        assert.match(src, /rpc_begin_company_bootstrap/, 'bootstrapCompanyInstallation must use atomic bootstrap RPC');
      } else if (fn === 'reviewAttendanceCorrection') {
        assert.match(src, /verifyCaller\(req\)/, 'reviewAttendanceCorrection must call verifyCaller(req)');
        assert.match(src, /rpc_review_attendance_correction_atomic/, 'reviewAttendanceCorrection must use atomic review RPC');
      } else {
        assert.match(src, /verifyCaller\(req\)/, `${fn} must call verifyCaller(req)`);
      }
    }
  });

  it('never leaks raw database/RPC error.message into errorResponse across all 43 Edge Functions', () => {
    const fnNames = getFunctionNames();
    const rawLeakRegex = /errorResponse\([^)]*\b(?:err|error|rpcErr|insErr|updErr|fetchErr|authErr|insertErr|upsertErr|userInsErr)\??\.message/;
    for (const fn of fnNames) {
      const src = fs.readFileSync(path.join(FUNCTIONS_DIR, fn, 'index.ts'), 'utf8');
      assert.doesNotMatch(src, rawLeakRegex, `${fn} must not pass raw DB/Auth error.message to errorResponse`);
    }
  });

  it('enforces platform SUPER_ADMIN separation in _shared/auth.ts and _shared/payrollMappers.ts', () => {
    const authSrc = fs.readFileSync(path.join(FUNCTIONS_DIR, '_shared', 'auth.ts'), 'utf8');
    const payrollSrc = fs.readFileSync(path.join(FUNCTIONS_DIR, '_shared', 'payrollMappers.ts'), 'utf8');

    assert.match(authSrc, /if \(targetRole === 'SUPER_ADMIN'\) return false;/);
    assert.match(authSrc, /export function isHrOrAdmin\(role: RoleCode\): boolean \{\s*return role === 'TENANT_OWNER' \|\| role === 'TENANT_ADMIN' \|\| role === 'HR_ADMIN';/);
    assert.match(authSrc, /export function isTenantOwnerOrAdmin\(role: RoleCode\): boolean \{\s*return role === 'TENANT_OWNER' \|\| role === 'TENANT_ADMIN';/);
    assert.doesNotMatch(payrollSrc, /role === 'SUPER_ADMIN'/, 'payrollMappers must not grant SUPER_ADMIN tenant payroll permissions');
  });

  it('verifies atomic correction and activation RPCs in migration 20261217150000', () => {
    const migPath = path.join(
      ROOT,
      'supabase',
      'migrations',
      '20261217150000_phase_2f1_atomic_correction_and_activation_rpcs.sql'
    );
    assert.ok(fs.existsSync(migPath), 'Phase 2F.1 atomic RPC migration must exist');
    const sql = fs.readFileSync(migPath, 'utf8');

    assert.match(sql, /create or replace function public\.rpc_review_attendance_correction_atomic/i);
    assert.match(sql, /SELF_APPROVAL_PROHIBITED/);
    assert.match(sql, /MANAGER_SCOPE_VIOLATION/);
    assert.match(sql, /CORRECTION_ALREADY_DECIDED/);
    assert.match(sql, /for update/i);

    assert.match(sql, /create or replace function public\.rpc_complete_employee_activation_atomic/i);
    assert.match(sql, /PLATFORM_ROLE_PROHIBITED/);
    assert.match(sql, /TENANT_INACTIVE/);
    assert.match(sql, /INVITATION_EMAIL_MISMATCH/);
    assert.match(sql, /EMPLOYEE_ALREADY_LINKED/);
    assert.match(sql, /grant execute on function public\.rpc_review_attendance_correction_atomic[\s\S]*to service_role/i);
    assert.match(sql, /grant execute on function public\.rpc_complete_employee_activation_atomic[\s\S]*to service_role/i);
  });

  it('verifies every write handler uses either transactional RPC audit or auditFailureResponse', () => {
    const fnNames = getFunctionNames();
    for (const fn of fnNames) {
      const src = fs.readFileSync(path.join(FUNCTIONS_DIR, fn, 'index.ts'), 'utf8');
      if (src.includes('writeAuditLog(')) {
        assert.match(
          src,
          /auditFailureResponse\(/,
          `${fn} must return structured auditFailureResponse when writeAuditLog fails after commit`
        );
      }
    }
  });

  it('hardens updateOwnPersonalProfile against path traversal and empty updates', () => {
    const src = fs.readFileSync(path.join(FUNCTIONS_DIR, 'updateOwnPersonalProfile', 'index.ts'), 'utf8');
    assert.match(src, /photoPath\.includes\('\\\\'\)/);
    assert.match(src, /photoPath\.includes\('%'\)/);
    assert.match(src, /Object\.keys\(patch\)\.length === 0/);
  });

  it('verifies _shared/auth.ts sanitizeDbError maps domain tokens without exposing raw SQL internals', () => {
    const authSrc = fs.readFileSync(path.join(FUNCTIONS_DIR, '_shared', 'auth.ts'), 'utf8');
    assert.match(authSrc, /MAKER_CHECKER_VIOLATION/);
    assert.match(authSrc, /INVALID_STAGE/);
    assert.match(authSrc, /OVERLAPPING_LEAVE_REQUEST/);
    assert.match(authSrc, /return \{ message: fallbackMessage, status: fallbackStatus \};/);
  });
});
