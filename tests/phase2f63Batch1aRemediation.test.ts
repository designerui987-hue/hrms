import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readFn(fn: string): string {
  return fs.readFileSync(path.join(ROOT, 'supabase/functions', fn, 'index.ts'), 'utf8');
}

describe('Phase 2F.6.3 — Batch 1A Data-Minimization & Keyset Pagination', () => {
  it('verifies all 5 Batch 1A list endpoints use keysetCursor pagination and return hasMore + nextCursor', () => {
    const listFns = [
      'listEmployees',
      'listAttendanceRecords',
      'listAttendanceCorrections',
      'listLeaveRequests',
      'listEmployeeInvitations',
    ];

    for (const fn of listFns) {
      const src = readFn(fn);
      assert.match(src, /parseKeysetCursor\(/, `${fn} must validate cursor with parseKeysetCursor`);
      assert.match(src, /paginateKeysetRows\(/, `${fn} must compute nextCursor and hasMore via paginateKeysetRows`);
      assert.match(src, /nextCursor/, `${fn} must return nextCursor`);
      assert.match(src, /hasMore/, `${fn} must return hasMore`);
      assert.doesNotMatch(src, /nextCursor:\s*null/, `${fn} must not hardcode nextCursor: null`);
    }
  });

  it('verifies listEmployees strips userUid/photoPath and gates personal PII to HR or self only', () => {
    const src = readFn('listEmployees');
    assert.doesNotMatch(src, /userUid:/, 'listEmployees must not expose userUid');
    assert.doesNotMatch(src, /photoPath:/, 'listEmployees must not expose raw photoPath');
    assert.match(src, /if \(isHr \|\| isSelf\)/, 'listEmployees must gate personal PII to HR or self');
    assert.match(src, /order\('display_name',\s*\{\s*ascending:\s*true\s*\}\)\s*\.order\('id'/, 'listEmployees must use unique id tie-breaker');
  });

  it('verifies listLeaveRequests & getLeaveDashboard strip UIDs/idempotencyKey and minimize onLeaveToday', () => {
    const leaveReqSrc = readFn('listLeaveRequests');
    assert.match(leaveReqSrc, /includeCancellationReason:\s*isHr \|\| String\(row\.employee_id\) === caller\.employeeId/);

    const dashSrc = readFn('getLeaveDashboard');
    assert.match(dashSrc, /mapOnLeaveTodaySummary/, 'getLeaveDashboard must use minimal mapOnLeaveTodaySummary');
    assert.doesNotMatch(dashSrc, /mapLeaveRequestRow/, 'getLeaveDashboard must not expose full leave request DTOs in onLeaveToday');
  });

  it('verifies listEmployeeInvitations remains restricted to isHrOrAdmin (SUPER_ADMIN excluded)', () => {
    const src = readFn('listEmployeeInvitations');
    assert.match(src, /if \(!isHrOrAdmin\(caller\.role\)\)/);
  });
});
