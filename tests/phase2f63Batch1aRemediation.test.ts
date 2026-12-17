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
    assert.match(src, /\.order\(sortCfg\.column,\s*\{\s*ascending:\s*sortCfg\.ascending\s*\}\)\s*\.order\('id',\s*\{\s*ascending:\s*sortCfg\.ascending\s*\}\)/, 'listEmployees must use unique id tie-breaker');
  });

  it('verifies listLeaveRequests & getLeaveDashboard gate reviewComment/cancellationReason and minimize onLeaveToday', () => {
    const leaveReqSrc = readFn('listLeaveRequests');
    assert.match(leaveReqSrc, /includeCancellationReason:\s*canSeePrivateReview/);
    assert.match(leaveReqSrc, /includeReviewComment:\s*canSeePrivateReview/);

    const dashSrc = readFn('getLeaveDashboard');
    assert.match(dashSrc, /mapOnLeaveTodaySummary/, 'getLeaveDashboard must use minimal mapOnLeaveTodaySummary');
    assert.doesNotMatch(dashSrc, /mapLeaveRequestRow/, 'getLeaveDashboard must not expose full leave request DTOs in onLeaveToday');
  });

  it('verifies listAttendanceCorrections gates reviewReason and snapshots by role and status', () => {
    const src = readFn('listAttendanceCorrections');
    assert.match(src, /includeReviewReason:\s*canSeeFull/);
    assert.match(src, /includeAppliedSnapshot:\s*canSeeFull/);
    assert.match(src, /includeOriginalSnapshot:\s*canSeeFull \|\| String\(row\.status\) === 'PENDING'/);
  });

  it('verifies EmployeeDirectoryDto omits userUid/photoPath and marks managerId optional', () => {
    const svcSrc = fs.readFileSync(path.join(ROOT, 'src/services/employeeMasterService.ts'), 'utf8');
    const ifaceMatch = svcSrc.match(/export interface EmployeeDirectoryDto \{[\s\S]*?\}/);
    assert.ok(ifaceMatch, 'EmployeeDirectoryDto must exist');
    assert.doesNotMatch(ifaceMatch[0], /\buserUid\b/);
    assert.doesNotMatch(ifaceMatch[0], /\bphotoPath\b/);
    assert.match(ifaceMatch[0], /managerId\?:\s*string \| null;/);
  });

  it('verifies listEmployeeInvitations remains restricted to isHrOrAdmin (SUPER_ADMIN excluded)', () => {
    const src = readFn('listEmployeeInvitations');
    assert.match(src, /if \(!isHrOrAdmin\(caller\.role\)\)/);
  });
});
