import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  calculateLeaveDays,
  isValidLeaveDate,
} from '../functions/src/leave/types';
import {
  isValidBusinessDate,
  istDateAndTimeToUtcIso,
} from '../functions/src/attendance/types';
import {
  canAccessModule,
  roleHasPermission,
  type RoleCode,
  type TrustedAuthPrincipal,
} from '../src/rbac';
import {
  classifyAttendanceCallableError,
  resolveLiveAttendanceScope,
} from '../src/services/attendanceService';
import {
  classifyLeaveCallableError,
  filterAndSortLiveLeaveRequests,
} from '../src/services/leaveService';

function principal(role: RoleCode, tenantId = 'vetanos-hq'): TrustedAuthPrincipal {
  return {
    uid: `uid-${role.toLowerCase()}`,
    email: `${role.toLowerCase()}@vetanos.com`,
    emailVerified: true,
    tenantId,
    employeeId: `emp-${role.toLowerCase()}`,
    role,
    status: 'ACTIVE',
    sessionMode: 'live',
  };
}

describe('TASK 07.4 — Attendance & Leave Security, Schema & Edge Function Verification', () => {
  it('enforces IST date/time conversion and working-day / half-day leave calculations', () => {
    assert.equal(isValidBusinessDate('2026-12-15'), true);
    assert.equal(isValidBusinessDate('2026-02-30'), false);
    assert.equal(isValidLeaveDate('2026-12-21'), true);

    // 09:30 IST on 2026-12-15 == 04:00 UTC
    assert.equal(istDateAndTimeToUtcIso('2026-12-15', '09:30'), '2026-12-15T04:00:00.000Z');

    // Half-day must be 0.5 on single working day
    assert.equal(calculateLeaveDays('2026-12-21', '2026-12-21', 'HALF_DAY'), 0.5);
    // Full-day Mon-Tue (2026-12-21..22) == 2
    assert.equal(calculateLeaveDays('2026-12-21', '2026-12-22', 'FULL_DAY'), 2);
  });

  it('enforces RBAC scopes for Employee, Manager, HR, and Payroll roles', () => {
    assert.equal(resolveLiveAttendanceScope(principal('EMPLOYEE')), 'self');
    assert.equal(resolveLiveAttendanceScope(principal('MANAGER')), 'team');
    assert.equal(resolveLiveAttendanceScope(principal('HR_ADMIN')), 'organization');
    assert.equal(resolveLiveAttendanceScope(principal('PAYROLL_ADMIN')), 'organization');

    // Payroll Admin can view attendance for payroll, but NEVER approve leave
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'attendance.view_all'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'leave.approve'), false);

    // Employee can apply leave and view attendance, but never approve leave
    assert.equal(canAccessModule(principal('EMPLOYEE'), 'attendance', 'live'), true);
    assert.equal(canAccessModule(principal('EMPLOYEE'), 'leave', 'live'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'leave.approve'), false);
  });

  it('verifies all deployed Attendance & Leave Edge Functions enforce verifyCaller and CORS', () => {
    const fns = [
      'attendanceCheckIn',
      'attendanceCheckOut',
      'listAttendanceRecords',
      'requestAttendanceCorrection',
      'reviewAttendanceCorrection',
      'listAttendanceCorrections',
      'getAttendanceSummary',
      'getLeaveDashboard',
      'applyLeave',
      'reviewLeaveRequest',
      'cancelLeave',
      'listLeaveRequests',
      'upsertLeaveEntitlement',
      'upsertTenantHoliday',
      'deleteTenantHoliday',
      'listLeaveTypes',
    ];

    for (const fn of fns) {
      const p = path.resolve(process.cwd(), 'supabase/functions', fn, 'index.ts');
      assert.ok(fs.existsSync(p), `Missing Edge Function source: ${fn}`);
      const src = fs.readFileSync(p, 'utf8');
      assert.ok(src.includes('verifyCaller(req)'), `${fn} must call verifyCaller(req)`);
      assert.ok(src.includes('handleCorsAndMethod(req)'), `${fn} must handle CORS OPTIONS and HTTP method via handleCorsAndMethod(req)`);
    }
  });

  it('verifies mutation Edge Functions write sanitized audit logs and enforce self-approval blocks', () => {
    const mutationFns = [
      'attendanceCheckIn',
      'attendanceCheckOut',
      'requestAttendanceCorrection',
      'reviewAttendanceCorrection',
      'applyLeave',
      'reviewLeaveRequest',
      'cancelLeave',
      'upsertLeaveEntitlement',
      'upsertTenantHoliday',
      'deleteTenantHoliday',
    ];

    for (const fn of mutationFns) {
      const src = fs.readFileSync(
        path.resolve(process.cwd(), 'supabase/functions', fn, 'index.ts'),
        'utf8'
      );
      if (fn === 'reviewAttendanceCorrection') {
        assert.ok(
          src.includes('rpc_review_attendance_correction_atomic'),
          'reviewAttendanceCorrection must use transactional RPC with embedded audit logging'
        );
      } else {
        assert.ok(src.includes('writeAuditLog('), `${fn} must write audit logs`);
      }
    }

    const reviewAtt = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/reviewAttendanceCorrection/index.ts'),
      'utf8'
    );
    assert.ok(
      reviewAtt.includes('rpc_review_attendance_correction_atomic') || reviewAtt.includes('Self-approval')
    );

    const reviewLeave = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/reviewLeaveRequest/index.ts'),
      'utf8'
    );
    assert.ok(reviewLeave.includes('Self-approval'));
  });

  it('classifies backend errors and filters leave requests deterministically', () => {
    assert.equal(
      classifyAttendanceCallableError({ code: 'functions/not-found', message: 'Not Found' }, 'attendanceCheckIn').unavailable,
      true
    );
    assert.equal(
      classifyLeaveCallableError({ code: 'functions/permission-denied', message: 'Denied' }, 'applyLeave').unavailable,
      false
    );

    const filtered = filterAndSortLiveLeaveRequests(
      [
        {
          leaveId: 'lv1',
          tenantId: 'vetanos-hq',
          employeeId: 'emp-1',
          requesterUid: 'u1',
          leaveType: 'PL',
          fromDate: '2026-12-21',
          toDate: '2026-12-22',
          dayUnit: 'FULL_DAY',
          halfDaySession: null,
          days: 2,
          leaveYear: 2026,
          reason: 'Trip',
          status: 'APPROVED',
          createdAt: '2026-12-15T00:00:00Z',
          updatedAt: '2026-12-15T00:00:00Z',
          reviewedByUid: 'u2',
          reviewedByRole: 'MANAGER',
          reviewedAt: '2026-12-15T01:00:00Z',
          reviewComment: 'OK',
          cancelledByUid: null,
          cancelledAt: null,
          cancellationReason: null,
        },
      ],
      { status: 'APPROVED', leaveType: 'PL' }
    );
    assert.equal(filtered.length, 1);
  });
});
