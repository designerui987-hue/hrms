import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

describe('Phase 2F.5.5 — leave_types.is_paid Schema & listLeaveTypes Contract', () => {
  it('ensures every column projected by listLeaveTypes exists in cumulative migrations', () => {
    const fnSrc = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/listLeaveTypes/index.ts'),
      'utf8'
    );
    const selectMatch = fnSrc.match(/\.select\('([^']+)'\)/);
    assert.ok(selectMatch, 'listLeaveTypes must specify an explicit column projection');
    const projectedCols = selectMatch[1].split(',').map((c) => c.trim());

    const baseMig = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261214150000_attendance_shifts_and_leave_foundation.sql'),
      'utf8'
    );
    const addMig = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261217170000_add_leave_types_is_paid.sql'),
      'utf8'
    );
    const combinedSql = `${baseMig}\n${addMig}`;

    for (const col of projectedCols) {
      const colRegex = new RegExp(`\\b${col}\\b`, 'm');
      assert.match(combinedSql, colRegex, `Column "${col}" projected by listLeaveTypes must exist in migrations`);
    }
    assert.match(
      addMig,
      /alter table public\.leave_types\s+add column if not exists is_paid boolean not null default true;/i
    );
  });

  it('verifies listLeaveTypes enforces method guard, verifyCaller, tenant scoping, and empty-array 200 fallback', () => {
    const fnSrc = fs.readFileSync(
      path.join(ROOT, 'supabase/functions/listLeaveTypes/index.ts'),
      'utf8'
    );
    assert.match(fnSrc, /handleCorsAndMethod\(req\)/);
    assert.match(fnSrc, /verifyCaller\(req\)/);
    assert.match(fnSrc, /\.eq\('tenant_id',\s*caller\.tenantId\)/);
    assert.match(fnSrc, /\.eq\('is_active',\s*true\)/);
    assert.match(fnSrc, /return jsonResponse\(\{\s*leaveTypes:\s*data \?\? \[\]\s*\}\);/);
  });

  it('verifies historical migration 20261214150000 was not modified for is_paid', () => {
    const baseMig = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261214150000_attendance_shifts_and_leave_foundation.sql'),
      'utf8'
    );
    assert.doesNotMatch(baseMig, /\bis_paid\b/);
  });
});
