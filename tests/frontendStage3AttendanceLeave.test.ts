import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  PREVIEW_ATTENDANCE_CORRECTIONS,
  PREVIEW_ATTENDANCE_RECORDS,
  PREVIEW_HOLIDAYS,
  PREVIEW_LEAVE_REQUESTS,
  isAttendanceUiPreviewEnabled,
  isLeaveUiPreviewEnabled,
} from '../src/dev/previewUtils';
import {
  buildAttendanceCalendarMonth,
  canReviewRequest,
  computeAttendanceDashboardMetrics,
  validateCorrectionRequestInput,
  validateLeaveApplicationInput,
} from '../src/services/attendanceLeaveStage3Utils';

const attPreviewSource = readFileSync(
  resolve(process.cwd(), 'src/dev/AttendancePreviewPanel.tsx'),
  'utf8'
);
const leavePreviewSource = readFileSync(
  resolve(process.cwd(), 'src/dev/LeavePreviewPanel.tsx'),
  'utf8'
);
const liveAttSource = readFileSync(
  resolve(process.cwd(), 'src/components/live/LiveAttendanceView.tsx'),
  'utf8'
);
const liveLeaveSource = readFileSync(
  resolve(process.cwd(), 'src/components/live/LiveLeaveView.tsx'),
  'utf8'
);

test('buildAttendanceCalendarMonth maps PRESENT, WFH, HOLIDAY, LEAVE, and totals accurately', () => {
  const cal = buildAttendanceCalendarMonth({
    year: 2026,
    month: 12,
    records: PREVIEW_ATTENDANCE_RECORDS,
    holidays: PREVIEW_HOLIDAYS,
    leaveRequests: PREVIEW_LEAVE_REQUESTS,
    todayIso: '2026-12-18',
  });
  assert.equal(cal.days.length, 42);
  const christmas = cal.days.find((d) => d.isoDate === '2026-12-25');
  assert.equal(christmas?.kind, 'HOLIDAY');
  const leaveDay = cal.days.find((d) => d.isoDate === '2026-12-21');
  assert.equal(leaveDay?.kind, 'ON_LEAVE');
  const wfhDay = cal.days.find((d) => d.isoDate === '2026-12-18');
  assert.equal(wfhDay?.kind, 'WFH');
  assert.ok(cal.totals.workedMinutes >= 545);
});

test('computeAttendanceDashboardMetrics computes today counts and pending corrections', () => {
  const metrics = computeAttendanceDashboardMetrics(
    PREVIEW_ATTENDANCE_RECORDS,
    PREVIEW_ATTENDANCE_CORRECTIONS,
    '2026-12-18'
  );
  assert.equal(metrics.presentToday, 2);
  assert.equal(metrics.lateArrivals, 1);
  assert.equal(metrics.workingRemotely, 1);
  assert.equal(metrics.pendingCorrections, 1);
});

test('validateCorrectionRequestInput and validateLeaveApplicationInput enforce date, reason, and balance rules', () => {
  assert.equal(
    validateCorrectionRequestInput({
      workDate: 'bad',
      requestedStatus: 'PRESENT',
      reason: 'Forgot punch',
    }).valid,
    false
  );
  assert.equal(
    validateCorrectionRequestInput({
      workDate: '2026-12-18',
      requestedStatus: 'PRESENT',
      requestedCheckInTime: '18:00',
      requestedCheckOutTime: '09:00',
      reason: 'Missed morning punch',
    }).valid,
    false
  );
  assert.equal(
    validateCorrectionRequestInput({
      workDate: '2026-12-18',
      requestedStatus: 'PRESENT',
      requestedCheckInTime: '09:30',
      requestedCheckOutTime: '18:30',
      reason: 'Missed morning punch',
    }).valid,
    true
  );

  // Exceeding balance
  const overBalance = validateLeaveApplicationInput({
    leaveType: 'PL',
    fromDate: '2026-12-21',
    toDate: '2026-12-24',
    dayUnit: 'FULL_DAY',
    reason: 'Year end travel',
    availableBalance: 2,
    holidays: PREVIEW_HOLIDAYS,
  });
  assert.equal(overBalance.valid, false);
  assert.equal(overBalance.requestedDays, 4);

  // Valid request excluding Christmas (25th)
  const validLeave = validateLeaveApplicationInput({
    leaveType: 'PL',
    fromDate: '2026-12-24',
    toDate: '2026-12-25',
    dayUnit: 'FULL_DAY',
    reason: 'Family holiday trip',
    availableBalance: 5,
    holidays: PREVIEW_HOLIDAYS,
  });
  assert.equal(validLeave.valid, true);
  assert.equal(validLeave.requestedDays, 1);
});

test('canReviewRequest prevents self-approval and enforces role restrictions', () => {
  assert.equal(
    canReviewRequest({
      callerRole: 'MANAGER',
      callerEmployeeId: 'EMP-1003',
      targetEmployeeId: 'EMP-1003',
    }),
    false
  );
  assert.equal(
    canReviewRequest({
      callerRole: 'EMPLOYEE',
      callerEmployeeId: 'EMP-1004',
      targetEmployeeId: 'EMP-1006',
    }),
    false
  );
  assert.equal(
    canReviewRequest({
      callerRole: 'MANAGER',
      callerEmployeeId: 'EMP-1003',
      targetEmployeeId: 'EMP-1004',
    }),
    true
  );
});

test('?uiPreview=attendance and ?uiPreview=leave are dev-only, Supabase-free, and never leaked into live views', () => {
  assert.equal(isAttendanceUiPreviewEnabled('?uiPreview=attendance', true), true);
  assert.equal(isAttendanceUiPreviewEnabled('?uiPreview=attendance', false), false);
  assert.equal(isLeaveUiPreviewEnabled('?uiPreview=leave', true), true);
  assert.equal(isLeaveUiPreviewEnabled('?uiPreview=leave', false), false);

  for (const src of [attPreviewSource, leavePreviewSource]) {
    assert.equal(src.includes('getSupabaseClient'), false);
    assert.equal(src.includes('invokeSupabaseFunction'), false);
  }
  for (const src of [liveAttSource, liveLeaveSource]) {
    assert.equal(src.includes('PREVIEW_ATTENDANCE_RECORDS'), false);
    assert.equal(src.includes('PREVIEW_LEAVE_REQUESTS'), false);
  }
});
