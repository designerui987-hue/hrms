import React, { useState } from 'react';
import { Calendar, Check, RotateCcw, X } from 'lucide-react';
import type { RoleCode } from '../data/vetanosSeed';
import {
  LEAVE_TYPE_LABELS,
  type LeaveDayUnit,
  type LeaveRequestDoc,
  type LeaveTypeCode,
} from '../services/leaveService';
import {
  canReviewRequest,
  validateLeaveApplicationInput,
} from '../services/attendanceLeaveStage3Utils';
import { todayIsoIst } from '../utils/istDate';
import { LeaveCalendarPanel } from '../components/live/LeaveCalendarPanel';
import {
  Button,
  Card,
  Input,
  KpiStrip,
  PageHeader,
  Select,
  StatusLabel,
  Tabs,
} from '../components/ui';
import {
  PREVIEW_HOLIDAYS,
  PREVIEW_LEAVE_BALANCES,
  PREVIEW_LEAVE_REQUESTS,
  PREVIEW_SHIFTS,
  type PreviewRole,
} from './previewUtils';

interface LeavePreviewPanelProps {
  previewRole: PreviewRole;
  viewerEmployeeId: string;
  onNotify: (title: string, detail?: string) => void;
}

type LeavePreviewTab = 'overview' | 'apply' | 'approvals' | 'calendar' | 'holidays';

export function LeavePreviewPanel({
  previewRole,
  viewerEmployeeId,
  onNotify,
}: LeavePreviewPanelProps) {
  const todayIso = todayIsoIst();
  const [requests, setRequests] = useState<LeaveRequestDoc[]>(PREVIEW_LEAVE_REQUESTS);
  const [tab, setTab] = useState<LeavePreviewTab>('overview');

  // Apply leave form
  const [leaveType, setLeaveType] = useState<LeaveTypeCode>('PL');
  const [fromDate, setFromDate] = useState('2026-12-28');
  const [toDate, setToDate] = useState('2026-12-29');
  const [dayUnit, setDayUnit] = useState<LeaveDayUnit>('FULL_DAY');
  const [reason, setReason] = useState('');
  const [applyError, setApplyError] = useState<string | null>(null);

  const canApprove =
    previewRole === 'TENANT_ADMIN' || previewRole === 'HR_ADMIN' || previewRole === 'MANAGER';
  const bal = PREVIEW_LEAVE_BALANCES.entitlements;

  const previewValidation = validateLeaveApplicationInput({
    leaveType,
    fromDate,
    toDate,
    dayUnit,
    reason,
    availableBalance: bal[leaveType]?.available ?? null,
    holidays: PREVIEW_HOLIDAYS,
  });

  const handleApplyLeave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewValidation.valid) {
      setApplyError(previewValidation.error);
      return;
    }
    setApplyError(null);
    const nowIso = new Date().toISOString();
    const next: LeaveRequestDoc = {
      leaveId: `lv-${Date.now()}`,
      tenantId: 'demo-preview-company',
      employeeId: viewerEmployeeId,
      requesterUid: 'preview-user',
      leaveType,
      fromDate,
      toDate,
      dayUnit,
      halfDaySession: null,
      days: previewValidation.requestedDays,
      leaveYear: 2026,
      reason: reason.trim(),
      status: 'PENDING',
      reviewedByUid: null,
      reviewedByRole: null,
      reviewedAt: null,
      reviewComment: null,
      cancelledByUid: null,
      cancelledAt: null,
      cancellationReason: null,
      idempotencyKey: `demo-lv-${Date.now()}`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setRequests((prev) => [next, ...prev]);
    setReason('');
    setTab('overview');
    onNotify(
      'Demo Leave Submitted',
      `${leaveType} (${next.days} day${next.days === 1 ? '' : 's'}) marked PENDING.`
    );
  };

  const handleReviewLeave = (
    leaveId: string,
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
      onNotify('Self-Approval Blocked', 'You cannot approve or reject your own leave request.');
      return;
    }
    setRequests((prev) =>
      prev.map((r) => (r.leaveId === leaveId ? { ...r, status: decision } : r))
    );
    onNotify(`Leave ${decision}`, `Demo leave request ${leaveId} updated.`);
  };

  const pendingCount = requests.filter((r) => r.status === 'PENDING').length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Leave Management Preview · Role: ${previewRole}`}
        title="Leave & Holidays"
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setRequests(PREVIEW_LEAVE_REQUESTS);
              onNotify('Demo Data Reset', 'Leave preview fixtures restored.');
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Demo Data</span>
          </Button>
        }
      />

      <KpiStrip
        items={(['PL', 'CL', 'SL', 'CO'] as LeaveTypeCode[]).map((code) => ({
          id: `bal-${code}`,
          label: LEAVE_TYPE_LABELS[code],
          value: `${bal[code]?.available ?? 0} Days`,
          sub: `Used: ${bal[code]?.used ?? 0} · Pending: ${bal[code]?.pending ?? 0}`,
          subTone: 'accent',
        }))}
      />

      <Tabs<LeavePreviewTab>
        activeId={tab}
        onChange={setTab}
        ariaLabel="Leave preview tabs"
        items={[
          { id: 'overview', label: 'Leave Overview' },
          { id: 'apply', label: 'Apply Leave' },
          ...(canApprove ? [{ id: 'approvals' as const, label: 'Leave Approvals', badge: pendingCount }] : []),
          { id: 'calendar', label: 'Leave Calendar' },
          { id: 'holidays', label: 'Holidays & Shifts' },
        ]}
      />

      {tab === 'overview' && (
        <div className="space-y-3">
          {requests.map((r) => (
            <Card key={r.leaveId} variant="default" className="p-4 rounded-[10px] flex items-center justify-between gap-3">
              <div>
                <div className="text-[13.5px] font-medium text-[#14161c]">
                  {r.employeeId} · {LEAVE_TYPE_LABELS[r.leaveType]} ({r.days} day{r.days === 1 ? '' : 's'})
                </div>
                <div className="text-[12px] text-[#5b6270]">
                  {r.fromDate} → {r.toDate} · {r.reason}
                </div>
              </div>
              <StatusLabel tone={r.status === 'APPROVED' ? 'ok' : r.status === 'REJECTED' ? 'danger' : 'warn'}>
                {r.status}
              </StatusLabel>
            </Card>
          ))}
        </div>
      )}

      {tab === 'apply' && (
        <Card variant="default" className="max-w-[620px] p-5 rounded-[10px]">
          <form onSubmit={handleApplyLeave} className="space-y-4">
            <div className="text-[15px] font-medium text-[#14161c]">Apply for Leave (Demo Simulation)</div>
            {applyError && <div className="text-[12.5px] text-[#dc2626]">{applyError}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <Select
                label="Leave Type"
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value as LeaveTypeCode)}
              >
                {(['PL', 'CL', 'SL', 'CO'] as LeaveTypeCode[]).map((c) => (
                  <option key={c} value={c}>
                    {LEAVE_TYPE_LABELS[c]} (Avail: {bal[c]?.available ?? 0})
                  </option>
                ))}
              </Select>
              <Select
                label="Duration Unit"
                value={dayUnit}
                onChange={(e) => setDayUnit(e.target.value as LeaveDayUnit)}
              >
                <option value="FULL_DAY">Full Day(s)</option>
                <option value="HALF_DAY">Half Day</option>
              </Select>
              <Input label="Start Date" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              <Input label="End Date" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </div>
            <Input
              label="Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Provide reason for leave..."
            />
            <div className="text-[12.5px] text-[#5b6270] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#2b8bf2]" />
              <span>
                Calculated working days (excluding holidays/weekends):{' '}
                <strong>{previewValidation.requestedDays}</strong>
              </span>
            </div>
            <Button type="submit" variant="primary" size="sm">
              Submit Demo Leave Request
            </Button>
          </form>
        </Card>
      )}

      {tab === 'approvals' && canApprove && (
        <div className="space-y-3">
          {requests
            .filter((r) => r.status === 'PENDING')
            .map((r) => (
              <Card key={r.leaveId} variant="default" className="p-4 rounded-[10px] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[13.5px] font-medium text-[#14161c]">
                    {r.employeeId} · {LEAVE_TYPE_LABELS[r.leaveType]} ({r.days} days)
                  </div>
                  <div className="text-[12px] text-[#5b6270]">
                    {r.fromDate} → {r.toDate} · {r.reason}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={r.employeeId === viewerEmployeeId}
                    onClick={() => handleReviewLeave(r.leaveId, 'APPROVED', r.employeeId)}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Approve</span>
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={r.employeeId === viewerEmployeeId}
                    onClick={() => handleReviewLeave(r.leaveId, 'REJECTED', r.employeeId)}
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Reject</span>
                  </Button>
                </div>
              </Card>
            ))}
        </div>
      )}

      {tab === 'calendar' && (
        <LeaveCalendarPanel
          requests={requests}
          holidays={PREVIEW_HOLIDAYS}
          todayIso={todayIso}
          canViewReasons={canApprove}
        />
      )}

      {tab === 'holidays' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {PREVIEW_HOLIDAYS.map((h) => (
            <Card key={h.holidayId} variant="default" className="p-4 rounded-[10px] flex items-center justify-between">
              <div className="font-medium text-[13.5px] text-[#14161c]">{h.name}</div>
              <div className="text-[12.5px] text-[#7b7f8a] tabular-nums">{h.date}</div>
            </Card>
          ))}
          {PREVIEW_SHIFTS.map((s) => (
            <Card key={s.id} variant="info" className="p-4 rounded-[10px] space-y-1">
              <div className="font-medium text-[13.5px] text-[#14161c]">{s.name}</div>
              <div className="text-[12px] text-[#5b6270]">{s.timing} · {s.workingDays}</div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
