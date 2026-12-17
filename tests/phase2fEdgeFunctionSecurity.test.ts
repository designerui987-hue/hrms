import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const FUNCTIONS_DIR = path.join(ROOT, 'supabase', 'functions');

function getFunctionNames(): string[] {
  return fs
    .readdirSync(FUNCTIONS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== '_shared')
    .map((d) => d.name)
    .sort();
}

describe('VetanOS Phase 2F — Edge Function Security & Staging Readiness', () => {
  it('declares verify_jwt = true in supabase/config.toml for all 43 Edge Functions', () => {
    const configPath = path.join(ROOT, 'supabase', 'config.toml');
    assert.ok(fs.existsSync(configPath), 'supabase/config.toml must exist');
    const config = fs.readFileSync(configPath, 'utf8');
    const fnNames = getFunctionNames();
    assert.equal(fnNames.length, 43, 'Expected 43 Edge Functions under supabase/functions');

    for (const fn of fnNames) {
      const sectionRegex = new RegExp(`\\[functions\\.${fn}\\]\\s*\\r?\\nverify_jwt\\s*=\\s*true`, 'm');
      assert.match(config, sectionRegex, `supabase/config.toml must enforce verify_jwt = true for ${fn}`);
    }
    assert.doesNotMatch(config, /verify_jwt\s*=\s*false/, 'No function may disable verify_jwt without explicit justification');
  });

  it('enforces handleCorsAndMethod (OPTIONS/POST) and verifyCaller (or verified auth) across all 43 functions', () => {
    const fnNames = getFunctionNames();
    for (const fn of fnNames) {
      const src = fs.readFileSync(path.join(FUNCTIONS_DIR, fn, 'index.ts'), 'utf8');
      assert.match(src, /handleCorsAndMethod\(req\)/, `${fn} must use handleCorsAndMethod(req)`);
      if (fn === 'completeEmployeeActivation') {
        assert.match(src, /authData\.user\.email_confirmed_at/, 'completeEmployeeActivation must require confirmed Auth user');
        assert.match(src, /inv\.role === 'SUPER_ADMIN'/, 'completeEmployeeActivation must block SUPER_ADMIN activation');
        assert.match(src, /\.from\('tenants'\)[\s\S]*tenant\.status !== 'ACTIVE'/, 'completeEmployeeActivation must verify tenant is ACTIVE');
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

  it('enforces atomic PENDING claim in reviewAttendanceCorrection before mutating attendance_records', () => {
    const src = fs.readFileSync(path.join(FUNCTIONS_DIR, 'reviewAttendanceCorrection', 'index.ts'), 'utf8');
    const claimIdx = src.indexOf(".eq('status', 'PENDING')");
    const attMutateIdx = src.indexOf("from('attendance_records')");
    assert.ok(claimIdx > -1, 'reviewAttendanceCorrection must filter update by status = PENDING');
    assert.ok(attMutateIdx > -1 && claimIdx < attMutateIdx, 'atomic PENDING claim must occur before mutating attendance_records');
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
