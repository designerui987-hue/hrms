import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Home } from 'lucide-react';
import type { AttendanceRecordDoc } from '../../services/attendanceService';
import type { LeaveRequestDoc, TenantHolidayDoc } from '../../services/leaveService';
import {
  buildAttendanceCalendarMonth,
  type CalendarDayCell,
  type CalendarDayKind,
} from '../../services/attendanceLeaveStage3Utils';
import { formatMinutesAsHours, formatUtcIsoToIstTime } from '../../services/attendanceService';
import { Button, Card, SlideOverDrawer, StatusLabel } from '../ui';

interface AttendanceCalendarGridProps {
  records: readonly AttendanceRecordDoc[];
  holidays?: readonly TenantHolidayDoc[];
  leaveRequests?: readonly LeaveRequestDoc[];
  todayIso: string;
}

const KIND_STYLE: Record<CalendarDayKind, { bg: string; label: string; short: string }> = {
  PRESENT: { bg: 'bg-[#f0fdf4] border-[#bbf7d0] text-[#166534]', label: 'Present', short: 'P' },
  LATE: { bg: 'bg-[#fffbeb] border-[#fde68a] text-[#92400e]', label: 'Late', short: 'L' },
  ABSENT: { bg: 'bg-[#fff5f5] border-[#fecaca] text-[#991b1b]', label: 'Absent', short: 'A' },
  WFH: { bg: 'bg-[#eff6ff] border-[#bfdbfe] text-[#1e40af]', label: 'Work From Home', short: 'WFH' },
  HALF_DAY: { bg: 'bg-[#eef5fe] border-[#cde2fc] text-[#1f78dc]', label: 'Half Day', short: 'HD' },
  PENDING_CORRECTION: { bg: 'bg-[#fff7ed] border-[#fed7aa] text-[#9a3412]', label: 'Pending Correction', short: 'PC' },
  ON_LEAVE: { bg: 'bg-[#f5f3ff] border-[#ddd6fe] text-[#5b21b6]', label: 'Leave', short: 'LV' },
  HOLIDAY: { bg: 'bg-[#f8fafc] border-[#cbd5e1] text-[#334155]', label: 'Holiday', short: 'HOL' },
  WEEK_OFF: { bg: 'bg-[#f9fafb] border-[#e5e7eb] text-[#6b7280]', label: 'Weekly Off', short: 'WO' },
  UNRECORDED: { bg: 'bg-white border-[#e6e7ea] text-[#9ca3af]', label: 'Unrecorded', short: '—' },
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function AttendanceCalendarGrid({
  records,
  holidays = [],
  leaveRequests = [],
  todayIso,
}: AttendanceCalendarGridProps) {
  const [initialYear, initialMonth] = todayIso.split('-').map(Number);
  const [year, setYear] = useState(initialYear || 2026);
  const [month, setMonth] = useState(initialMonth || 12);
  const [selectedDay, setSelectedDay] = useState<CalendarDayCell | null>(null);

  const calendar = useMemo(
    () => buildAttendanceCalendarMonth({ year, month, records, holidays, leaveRequests, todayIso }),
    [year, month, records, holidays, leaveRequests, todayIso]
  );

  const goPrev = () => {
    if (month === 1) {
      setYear((y) => y - 1);
      setMonth(12);
    } else {
      setMonth((m) => m - 1);
    }
  };

  const goNext = () => {
    if (month === 12) {
      setYear((y) => y + 1);
      setMonth(1);
    } else {
      setMonth((m) => m + 1);
    }
  };

  const goToday = () => {
    const [y, m] = todayIso.split('-').map(Number);
    if (y && m) {
      setYear(y);
      setMonth(m);
    }
  };

  return (
    <div className="space-y-4">
      <Card variant="default" className="p-4 rounded-[10px] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[16px] font-medium text-[#14161c] m-0">
              {MONTH_NAMES[month - 1]} {year}
            </h3>
            <p className="text-[12px] text-[#7b7f8a] m-0 mt-0.5">
              Present: {calendar.totals.present} · Late: {calendar.totals.late} · WFH:{' '}
              {calendar.totals.wfh} · Leave: {calendar.totals.leave} · Absent: {calendar.totals.absent} ·
              Worked: {formatMinutesAsHours(calendar.totals.workedMinutes)}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={goPrev} aria-label="Previous month">
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button variant="secondary" size="sm" onClick={goToday}>
              Today
            </Button>
            <Button variant="secondary" size="sm" onClick={goNext} aria-label="Next month">
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
          {(['PRESENT', 'LATE', 'WFH', 'ABSENT', 'ON_LEAVE', 'HOLIDAY', 'WEEK_OFF'] as const).map(
            (k) => (
              <span
                key={k}
                className={`px-2 py-0.5 rounded border font-medium ${KIND_STYLE[k].bg}`}
              >
                {KIND_STYLE[k].short} · {KIND_STYLE[k].label}
              </span>
            )
          )}
        </div>

        {/* 7-column Grid */}
        <div className="grid grid-cols-7 gap-1.5 text-center">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="text-[11px] font-semibold uppercase text-[#7b7f8a] py-1">
              {d}
            </div>
          ))}
          {calendar.days.map((cell) => {
            const st = KIND_STYLE[cell.kind];
            const isToday = cell.isoDate === todayIso;
            return (
              <button
                key={cell.isoDate}
                type="button"
                onClick={() => setSelectedDay(cell)}
                className={`min-h-[60px] p-1.5 rounded-[8px] border text-left flex flex-col justify-between cursor-pointer transition-colors ${
                  cell.inCurrentMonth ? st.bg : 'bg-[#fafafa] border-[#f0f1f3] opacity-50'
                } ${isToday ? 'ring-2 ring-[#2b8bf2]' : ''}`}
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-[11.5px] font-semibold tabular-nums">
                    {cell.dayOfMonth}
                  </span>
                  {cell.kind === 'WFH' && <Home className="w-3 h-3" />}
                </div>
                <span className="text-[10.5px] font-medium">{st.short}</span>
              </button>
            );
          })}
        </div>
      </Card>

      <SlideOverDrawer
        open={Boolean(selectedDay)}
        onClose={() => setSelectedDay(null)}
        title={selectedDay ? `Attendance Detail · ${selectedDay.isoDate}` : ''}
        subtitle={selectedDay ? KIND_STYLE[selectedDay.kind].label : ''}
      >
        {selectedDay && (
          <div className="space-y-4 text-[13px]">
            <StatusLabel tone="accent">{KIND_STYLE[selectedDay.kind].label}</StatusLabel>
            {selectedDay.record ? (
              <div className="border border-[#e6e7ea] rounded-[8px] p-4 space-y-2">
                <div>Check-In (IST): {formatUtcIsoToIstTime(selectedDay.record.checkInAt)}</div>
                <div>Check-Out (IST): {formatUtcIsoToIstTime(selectedDay.record.checkOutAt)}</div>
                <div>Worked: {formatMinutesAsHours(selectedDay.record.workedMinutes)}</div>
                <div>
                  Work Mode: {(selectedDay.record as AttendanceRecordDoc & { workMode?: string }).workMode || 'OFFICE'}
                </div>
              </div>
            ) : selectedDay.holiday ? (
              <div className="border border-[#e6e7ea] rounded-[8px] p-4">
                Public Holiday: <strong>{selectedDay.holiday.name}</strong>
              </div>
            ) : (
              <div className="text-[#7b7f8a]">No attendance punch recorded for this date.</div>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
