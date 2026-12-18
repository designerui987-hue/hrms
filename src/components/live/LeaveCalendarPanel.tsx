import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import type { LeaveRequestDoc, LeaveTypeCode, TenantHolidayDoc } from '../../services/leaveService';
import { Button, Card, SlideOverDrawer, StatusLabel } from '../ui';

interface LeaveCalendarPanelProps {
  requests: readonly LeaveRequestDoc[];
  holidays: readonly TenantHolidayDoc[];
  todayIso: string;
  canViewReasons: boolean;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function LeaveCalendarPanel({
  requests,
  holidays,
  todayIso,
  canViewReasons,
}: LeaveCalendarPanelProps) {
  const [initYear, initMonth] = todayIso.split('-').map(Number);
  const [year, setYear] = useState(initYear || 2026);
  const [month, setMonth] = useState(initMonth || 12);
  const [typeFilter, setTypeFilter] = useState<LeaveTypeCode | 'ALL'>('ALL');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const days = useMemo(() => {
    const first = new Date(Date.UTC(year, month - 1, 1));
    const startDow = (first.getUTCDay() + 6) % 7;
    const gridStart = new Date(Date.UTC(year, month - 1, 1 - startDow));

    return Array.from({ length: 42 }, (_, idx) => {
      const d = new Date(gridStart.getTime() + idx * 86_400_000);
      const iso = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
        d.getUTCDate()
      ).padStart(2, '0')}`;
      const dayLeaves = requests.filter(
        (r) =>
          r.status === 'APPROVED' &&
          (typeFilter === 'ALL' || r.leaveType === typeFilter) &&
          r.fromDate <= iso &&
          r.toDate >= iso
      );
      const holiday = holidays.find((h) => h.date === iso);
      const isWeekend = d.getUTCDay() === 0 || d.getUTCDay() === 6;
      return {
        iso,
        day: d.getUTCDate(),
        inMonth: d.getUTCMonth() + 1 === month,
        dayLeaves,
        holiday,
        isWeekend,
      };
    });
  }, [year, month, requests, holidays, typeFilter]);

  const selectedCell = days.find((d) => d.iso === selectedDate) ?? null;

  return (
    <div className="space-y-4">
      <Card variant="default" className="p-4 rounded-[10px] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-[#2b8bf2]" />
            <h3 className="text-[16px] font-medium text-[#14161c] m-0">
              {MONTH_NAMES[month - 1]} {year} · Leave Calendar
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter leave type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as LeaveTypeCode | 'ALL')}
              className="h-[34px] px-2.5 rounded-[6px] border border-[#e6e7ea] bg-white text-[12.5px]"
            >
              <option value="ALL">All Leave Types</option>
              <option value="PL">Privilege Leave</option>
              <option value="CL">Casual Leave</option>
              <option value="SL">Sick Leave</option>
              <option value="CO">Compensatory Off</option>
            </select>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Previous leave month"
              onClick={() => {
                if (month === 1) {
                  setYear((y) => y - 1);
                  setMonth(12);
                } else {
                  setMonth((m) => m - 1);
                }
              }}
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              aria-label="Next leave month"
              onClick={() => {
                if (month === 12) {
                  setYear((y) => y + 1);
                  setMonth(1);
                } else {
                  setMonth((m) => m + 1);
                }
              }}
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="text-center text-[11px] font-semibold uppercase text-[#7b7f8a] py-1">
              {d}
            </div>
          ))}
          {days.map((cell) => (
            <button
              key={cell.iso}
              type="button"
              onClick={() => setSelectedDate(cell.iso)}
              className={`min-h-[64px] p-1.5 rounded-[8px] border text-left flex flex-col justify-between cursor-pointer ${
                !cell.inMonth
                  ? 'bg-[#fafafa] border-[#f0f1f3] opacity-50'
                  : cell.holiday
                    ? 'bg-[#f8fafc] border-[#cbd5e1]'
                    : cell.isWeekend
                      ? 'bg-[#f9fafb] border-[#e5e7eb]'
                      : 'bg-white border-[#e6e7ea] hover:border-[#2b8bf2]'
              }`}
            >
              <span className="text-[11.5px] font-semibold tabular-nums text-[#14161c]">
                {cell.day}
              </span>
              <div className="space-y-0.5">
                {cell.holiday && (
                  <div className="text-[10px] font-medium text-[#334155] truncate">
                    {cell.holiday.name}
                  </div>
                )}
                {cell.dayLeaves.length > 0 && (
                  <div className="text-[10px] font-medium px-1 py-0.5 rounded bg-[#eef5fe] text-[#1f78dc]">
                    {cell.dayLeaves.length} on leave
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      </Card>

      <SlideOverDrawer
        open={Boolean(selectedCell)}
        onClose={() => setSelectedDate(null)}
        title={selectedCell ? `Leave & Holiday · ${selectedCell.iso}` : ''}
      >
        {selectedCell && (
          <div className="space-y-4 text-[13px]">
            {selectedCell.holiday && (
              <Card variant="info" className="p-3.5 rounded-[8px]">
                Public Holiday: <strong>{selectedCell.holiday.name}</strong>
              </Card>
            )}
            {selectedCell.dayLeaves.length === 0 ? (
              <div className="text-[#7b7f8a]">No approved leave entries on this date.</div>
            ) : (
              <div className="space-y-2.5">
                {selectedCell.dayLeaves.map((lv) => (
                  <Card key={lv.leaveId} variant="default" className="p-3.5 rounded-[8px] space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[#14161c]">
                        {lv.employeeId} · {lv.leaveType}
                      </span>
                      <StatusLabel tone="ok">APPROVED</StatusLabel>
                    </div>
                    <div className="text-[12px] text-[#5b6270]">
                      {lv.fromDate} → {lv.toDate} ({lv.days} day{lv.days === 1 ? '' : 's'})
                    </div>
                    {canViewReasons && lv.reason && (
                      <div className="text-[12px] text-[#7b7f8a]">Reason: {lv.reason}</div>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>
    </div>
  );
}
