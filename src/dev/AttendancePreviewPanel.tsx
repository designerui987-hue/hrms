import React, { useMemo, useState } from 'react';
import { Check, LogIn, LogOut, RotateCcw, X } from 'lucide-react';
import type { RoleCode } from '../data/vetanosSeed';
import type {
  AttendanceCorrectionDoc,
  AttendanceRecordDoc,
  CorrectableAttendanceStatus,
} from '../services/attendanceService';
import { formatMinutesAsHours, formatUtcIsoToIstTime } from '../services/attendanceService';
import {
  canReviewRequest,
  computeAttendanceDashboardMetrics,
  validateCorrectionRequestInput,
} from '../services/attendanceLeaveStage3Utils';
import { todayDisplayIst, todayIsoIst } from '../utils/istDate';
import { AttendanceCalendarGrid } from '../components/live/AttendanceCalendarGrid';
import {
  Button,
  Card,
  DataTable,
  Input,
  KpiStrip,
  PageHeader,
  Select,
  StatusLabel,
  Tabs,
  type DataTableColumn,
} from '../components/ui';
import {
  PREVIEW_ATTENDANCE_CORRECTIONS,
  PREVIEW_ATTENDANCE_RECORDS,
  PREVIEW_EMPLOYEES_DATASET,
  PREVIEW_HOLIDAYS,
  PREVIEW_LEAVE_REQUESTS,
  PREVIEW_SHIFTS,
  type PreviewAttendanceRecord,
  type PreviewRole,
} from './previewUtils';

interface AttendancePreviewPanelProps {
  previewRole: PreviewRole;
  viewerEmployeeId: string;
  onNotify: (title: string, detail?: string) => void;
}

type AttendancePreviewTab = 'my' | 'team' | 'hr' | 'calendar' | 'corrections' | 'shifts';

export function AttendancePreviewPanel({
  previewRole,
  viewerEmployeeId,
  onNotify,
}: AttendancePreviewPanelProps) {
  const todayIso = todayIsoIst();
  const [records, setRecords] = useState<PreviewAttendanceRecord[]>(PREVIEW_ATTENDANCE_RECORDS);
  const [corrections, setCorrections] = useState<AttendanceCorrectionDoc[]>(
    PREVIEW_ATTENDANCE_CORRECTIONS
  );
  const [tab, setTab] = useState<AttendancePreviewTab>('my');
  const [workMode, setWorkMode] = useState<'OFFICE' | 'WFH'>('OFFICE');

  // Correction form
  const [corDate, setCorDate] = useState(todayIso);
  const [corStatus, setCorStatus] = useState<CorrectableAttendanceStatus>('PRESENT');
  const [corIn, setCorIn] = useState('09:30');
  const [corOut, setCorOut] = useState('18:30');
  const [corReason, setCorReason] = useState('');
  const [corError, setCorError] = useState<string | null>(null);

  const isHr = previewRole === 'TENANT_ADMIN' || previewRole === 'HR_ADMIN';
  const isManager = previewRole === 'MANAGER';

  const scopedRecords = useMemo(() => {
    if (previewRole === 'EMPLOYEE' || previewRole === 'PAYROLL_ADMIN') {
      return records.filter((r) => r.employeeId === viewerEmployeeId);
    }
    if (isManager) {
      const teamIds = new Set(
        PREVIEW_EMPLOYEES_DATASET.filter(
          (e) => e.employeeId === viewerEmployeeId || e.managerId === viewerEmployeeId
        ).map((e) => e.employeeId)
      );
      return records.filter((r) => teamIds.has(r.employeeId));
    }
    return records;
  }, [records, previewRole, viewerEmployeeId, isManager]);

  const myTodayRecord = records.find(
    (r) => r.employeeId === viewerEmployeeId && r.workDate === todayIso
  );

  const metrics = useMemo(
    () => computeAttendanceDashboardMetrics(scopedRecords, corrections, todayIso),
    [scopedRecords, corrections, todayIso]
  );

  const handleCheckIn = () => {
    if (myTodayRecord) {
      onNotify('Already Checked In', 'Duplicate check-in prevented.');
      return;
    }
    const nowIso = new Date().toISOString();
    const next: PreviewAttendanceRecord = {
      attendanceId: `att-${Date.now()}`,
      tenantId: 'demo-preview-company',
      employeeId: viewerEmployeeId,
      userUid: 'preview-user',
      workDate: todayIso,
      checkInAt: nowIso,
      checkOutAt: null,
      attendanceStatus: 'PRESENT',
      source: 'WEB_SELF_SERVICE',
      checkInState: 'CHECKED_IN',
      workedMinutes: 0,
      latestCorrectionId: null,
      latestCorrectionStatus: null,
      createdByUid: 'preview-user',
      updatedByUid: 'preview-user',
      workMode,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setRecords((prev) => [next, ...prev]);
    onNotify('Demo Check-In Recorded', `Checked in (${workMode}) for ${todayIso}.`);
  };

  const handleCheckOut = () => {
    if (!myTodayRecord || myTodayRecord.checkOutAt) return;
    const nowIso = new Date().toISOString();
    setRecords((prev) =>
      prev.map((r) =>
        r.attendanceId === myTodayRecord.attendanceId
          ? {
              ...r,
              checkOutAt: nowIso,
              checkInState: 'CHECKED_OUT',
              workedMinutes: 510,
              updatedAt: nowIso,
            }
          : r
      )
    );
    onNotify('Demo Check-Out Recorded', `Checked out for ${todayIso}.`);
  };

  const handleSubmitCorrection = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateCorrectionRequestInput({
      workDate: corDate,
      requestedStatus: corStatus,
      requestedCheckInTime: corIn,
      requestedCheckOutTime: corOut,
      reason: corReason,
    });
    if (!check.valid) {
      setCorError(check.error);
      return;
    }
    setCorError(null);
    const nowIso = new Date().toISOString();
    const next: AttendanceCorrectionDoc = {
      correctionId: `cor-${Date.now()}`,
      attendanceId: myTodayRecord?.attendanceId ?? `att-${corDate}`,
      tenantId: 'demo-preview-company',
      employeeId: viewerEmployeeId,
      requesterUid: 'preview-user',
      workDate: corDate,
      originalSnapshot: {
        checkInAt: myTodayRecord?.checkInAt ?? null,
        checkOutAt: myTodayRecord?.checkOutAt ?? null,
        attendanceStatus: myTodayRecord?.attendanceStatus ?? 'ABSENT',
        workedMinutes: myTodayRecord?.workedMinutes ?? 0,
        checkInState: myTodayRecord?.checkInState ?? 'NOT_CHECKED_IN',
      },
      requestedCheckInAt: `${corDate}T04:00:00.000Z`,
      requestedCheckOutAt: `${corDate}T13:00:00.000Z`,
      requestedStatus: corStatus,
      reason: corReason.trim(),
      status: 'PENDING',
      reviewedByUid: null,
      reviewedByRole: null,
      reviewedAt: null,
      reviewReason: null,
      appliedSnapshot: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setCorrections((prev) => [next, ...prev]);
    setCorReason('');
    onNotify('Demo Correction Submitted', `Pending review for ${corDate}.`);
  };

  const handleReviewCorrection = (
    correctionId: string,
    decision: 'APPROVED' | 'REJECTED',
    targetEmpId: string
  ) => {
    if (
      !canReviewRequest({
        callerRole: previewRole as RoleCode,
        callerEmployeeId: viewerEmployeeId,
        targetEmployeeId: targetEmpId,
      })
    ) {
      onNotify('Self-Approval Blocked', 'You cannot approve or reject your own correction.');
      return;
    }
    setCorrections((prev) =>
      prev.map((c) => (c.correctionId === correctionId ? { ...c, status: decision } : c))
    );
    onNotify(`Correction ${decision}`, `Demo request ${correctionId} marked ${decision}.`);
  };

  const handleResetDemo = () => {
    setRecords(PREVIEW_ATTENDANCE_RECORDS);
    setCorrections(PREVIEW_ATTENDANCE_CORRECTIONS);
    onNotify('Demo Data Reset', 'Attendance preview fixtures restored.');
  };

  const columns: DataTableColumn<PreviewAttendanceRecord>[] = [
    { key: 'emp', header: 'Employee ID', render: (r) => r.employeeId },
    { key: 'date', header: 'Date', render: (r) => r.workDate },
    { key: 'in', header: 'Check-In (IST)', render: (r) => formatUtcIsoToIstTime(r.checkInAt) },
    { key: 'out', header: 'Check-Out (IST)', render: (r) => formatUtcIsoToIstTime(r.checkOutAt) },
    { key: 'mode', header: 'Work Mode', render: (r) => r.workMode ?? 'OFFICE' },
    { key: 'hrs', header: 'Worked', render: (r) => formatMinutesAsHours(r.workedMinutes) },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusLabel tone={r.attendanceStatus === 'PRESENT' ? 'ok' : 'warn'}>
          {r.attendanceStatus}
        </StatusLabel>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Attendance Preview · ${todayDisplayIst()} (IST)`}
        title="Attendance & Regularization"
        actions={
          <Button variant="secondary" size="sm" onClick={handleResetDemo}>
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Demo Data</span>
          </Button>
        }
      />

      <KpiStrip
        items={[
          { id: 'att-p', label: 'Present Today', value: metrics.presentToday, subTone: 'ok' },
          { id: 'att-a', label: 'Absent Today', value: metrics.absentToday },
          { id: 'att-l', label: 'Late Arrivals', value: metrics.lateArrivals, subTone: 'warn' },
          { id: 'att-wfh', label: 'Working Remotely', value: metrics.workingRemotely, subTone: 'accent' },
          { id: 'att-lv', label: 'On Leave', value: metrics.onLeave },
          {
            id: 'att-cor',
            label: 'Pending Corrections',
            value: metrics.pendingCorrections,
            subTone: metrics.pendingCorrections > 0 ? 'warn' : 'muted',
          },
        ]}
      />

      <Tabs<AttendancePreviewTab>
        activeId={tab}
        onChange={setTab}
        ariaLabel="Attendance preview tabs"
        items={[
          { id: 'my', label: 'My Attendance' },
          ...(isManager || isHr ? [{ id: 'team' as const, label: 'Team Attendance' }] : []),
          ...(isHr ? [{ id: 'hr' as const, label: 'HR Attendance' }] : []),
          { id: 'calendar', label: 'Attendance Calendar' },
          { id: 'corrections', label: 'Attendance Corrections', badge: metrics.pendingCorrections },
          { id: 'shifts', label: 'Shifts' },
        ]}
      />

      {tab === 'my' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card variant="default" className="lg:col-span-5 p-5 rounded-[10px] space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11.5px] uppercase text-[#7b7f8a]">Today · {todayIso}</div>
                <div className="text-[16px] font-medium text-[#14161c]">
                  {PREVIEW_SHIFTS[0].name} ({PREVIEW_SHIFTS[0].timing})
                </div>
              </div>
              <StatusLabel tone={myTodayRecord ? 'ok' : 'muted'}>
                {myTodayRecord ? myTodayRecord.checkInState : 'NOT CHECKED IN'}
              </StatusLabel>
            </div>
            <div className="flex items-center gap-2">
              <Select
                label="Work Mode"
                value={workMode}
                onChange={(e) => setWorkMode(e.target.value as 'OFFICE' | 'WFH')}
              >
                <option value="OFFICE">Office</option>
                <option value="WFH">Work From Home</option>
              </Select>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={Boolean(myTodayRecord)}
                onClick={handleCheckIn}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Check In</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={!myTodayRecord || Boolean(myTodayRecord.checkOutAt)}
                onClick={handleCheckOut}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Check Out</span>
              </Button>
            </div>
          </Card>

          <div className="lg:col-span-7">
            <DataTable
              rows={scopedRecords.filter((r) => r.employeeId === viewerEmployeeId)}
              columns={columns}
              getRowKey={(r) => r.attendanceId}
              emptyMessage="No personal attendance records yet."
            />
          </div>
        </div>
      )}

      {(tab === 'team' || tab === 'hr') && (
        <DataTable
          rows={scopedRecords}
          columns={columns}
          getRowKey={(r) => r.attendanceId}
          emptyMessage="No attendance records in this scope."
        />
      )}

      {tab === 'calendar' && (
        <AttendanceCalendarGrid
          records={scopedRecords}
          holidays={PREVIEW_HOLIDAYS}
          leaveRequests={PREVIEW_LEAVE_REQUESTS}
          todayIso={todayIso}
        />
      )}

      {tab === 'corrections' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Card variant="default" className="lg:col-span-5 p-5 rounded-[10px]">
            <form onSubmit={handleSubmitCorrection} className="space-y-3">
              <div className="text-[14.5px] font-medium text-[#14161c]">
                Request Attendance Correction
              </div>
              {corError && <div className="text-[12px] text-[#dc2626]">{corError}</div>}
              <Input
                label="Date"
                type="date"
                value={corDate}
                onChange={(e) => setCorDate(e.target.value)}
              />
              <Select
                label="Requested Status"
                value={corStatus}
                onChange={(e) => setCorStatus(e.target.value as CorrectableAttendanceStatus)}
              >
                <option value="PRESENT">PRESENT</option>
                <option value="LATE">LATE</option>
                <option value="HALF_DAY">HALF_DAY</option>
              </Select>
              <div className="grid grid-cols-2 gap-2">
                <Input label="Check-In" type="time" value={corIn} onChange={(e) => setCorIn(e.target.value)} />
                <Input label="Check-Out" type="time" value={corOut} onChange={(e) => setCorOut(e.target.value)} />
              </div>
              <Input
                label="Reason"
                value={corReason}
                onChange={(e) => setCorReason(e.target.value)}
                placeholder="Explain missed punch or remote work..."
              />
              <Button type="submit" variant="primary" size="sm">
                Submit Demo Correction
              </Button>
            </form>
          </Card>

          <div className="lg:col-span-7 space-y-3">
            {corrections.map((c) => (
              <Card key={c.correctionId} variant="default" className="p-4 rounded-[10px] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[13.5px] font-medium text-[#14161c]">
                    {c.employeeId} · {c.workDate} → {c.requestedStatus}
                  </div>
                  <StatusLabel tone={c.status === 'APPROVED' ? 'ok' : c.status === 'REJECTED' ? 'danger' : 'warn'}>
                    {c.status}
                  </StatusLabel>
                </div>
                <div className="text-[12.5px] text-[#5b6270]">{c.reason}</div>
                {c.status === 'PENDING' && (isManager || isHr) && (
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={c.employeeId === viewerEmployeeId}
                      onClick={() => handleReviewCorrection(c.correctionId, 'APPROVED', c.employeeId)}
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={c.employeeId === viewerEmployeeId}
                      onClick={() => handleReviewCorrection(c.correctionId, 'REJECTED', c.employeeId)}
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        </div>
      )}

      {tab === 'shifts' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {PREVIEW_SHIFTS.map((sh) => (
            <Card key={sh.id} variant="default" className="p-5 rounded-[10px] space-y-1.5">
              <div className="text-[15px] font-medium text-[#14161c]">{sh.name}</div>
              <div className="text-[13px] text-[#5b6270]">{sh.timing}</div>
              <div className="text-[12px] text-[#7b7f8a]">
                Working Days: {sh.workingDays} · Grace: {sh.graceMinutes} mins
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
