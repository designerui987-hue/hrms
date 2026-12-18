import React from 'react';
import { Calendar, Sparkles } from 'lucide-react';
import { Card, DonutChartCard, KpiStrip, ProgressListCard, StatusLabel } from '../ui';
import type { EmployeeDirectoryDto } from '../../services/employeeMasterService';
import { computeEmployeeOverviewMetrics } from '../../services/employeeStage2Utils';

interface EmployeeOverviewStripProps {
  employees: readonly EmployeeDirectoryDto[];
  pendingInvitations?: number;
  isDemoPreview?: boolean;
  onSelectEmployee?: (emp: EmployeeDirectoryDto) => void;
}

const TYPE_COLORS: Record<string, string> = {
  FULL_TIME: '#2b8bf2',
  CONTRACT: '#d97706',
  INTERN: '#16a34a',
  CONSULTANT: '#6366f1',
};

export function EmployeeOverviewStrip({
  employees,
  pendingInvitations = 0,
  isDemoPreview = false,
  onSelectEmployee,
}: EmployeeOverviewStripProps) {
  const metrics = computeEmployeeOverviewMetrics(employees, pendingInvitations);

  return (
    <div className="space-y-6">
      <KpiStrip
        items={[
          {
            id: 'emp-total',
            label: 'Total Employees',
            value: metrics.totalEmployees,
            sub: isDemoPreview ? 'Demo fixture headcount' : 'Loaded tenant records',
          },
          {
            id: 'emp-active',
            label: 'Active Employees',
            value: metrics.activeEmployees,
            subTone: 'ok',
            sub: 'Currently active',
          },
          {
            id: 'emp-new',
            label: 'New Joiners This Month',
            value: metrics.newJoinersThisMonth,
            subTone: 'accent',
            sub: 'Joined in current month',
          },
          {
            id: 'emp-probation',
            label: 'On Probation',
            value: metrics.onProbation,
            subTone: 'warn',
            sub: 'Probation tracking',
          },
          {
            id: 'emp-notice',
            label: 'On Notice',
            value: metrics.onNotice,
            subTone: metrics.onNotice > 0 ? 'danger' : 'muted',
            sub: 'Notice period active',
          },
          {
            id: 'emp-invites',
            label: 'Pending Invitations',
            value: metrics.pendingInvitations,
            sub: 'Awaiting activation',
          },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6">
          <ProgressListCard
            title="Department-Wise Headcount"
            subtitle={isDemoPreview ? 'Synthetic preview distribution' : 'Live directory breakdown'}
            items={metrics.departmentBreakdown.map((d) => ({
              id: d.department,
              label: d.department,
              valueText: `${d.count} ${d.count === 1 ? 'employee' : 'employees'}`,
              percent: Math.round((d.count / Math.max(metrics.totalEmployees, 1)) * 100),
            }))}
          />
        </div>

        <div className="lg:col-span-6">
          <DonutChartCard
            title="Employment Type Distribution"
            subtitle="Full-time, contract, intern, consultant"
            centerLabel="Employees"
            slices={metrics.employmentTypeBreakdown.map((t) => ({
              label: t.type,
              value: t.count,
              color: TYPE_COLORS[t.type] ?? '#64748b',
            }))}
          />
        </div>
      </div>

      {isDemoPreview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card variant="default" className="rounded-[10px] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between">
              <div className="text-[14px] font-medium text-[#14161c]">
                Recent Employee Changes
              </div>
              <StatusLabel tone="warn">DEMO DATA</StatusLabel>
            </div>
            <div className="divide-y divide-[#e6e7ea]">
              {employees.slice(0, 3).map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => onSelectEmployee?.(emp)}
                  className="w-full text-left px-5 py-3 hover:bg-[#fafbfc] flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div>
                    <div className="text-[13px] font-medium text-[#14161c]">{emp.displayName}</div>
                    <div className="text-[12px] text-[#7b7f8a]">
                      {emp.designation} · {emp.department}
                    </div>
                  </div>
                  <StatusLabel tone="ok">{emp.employmentStatus}</StatusLabel>
                </button>
              ))}
            </div>
          </Card>

          <Card variant="default" className="rounded-[10px] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between">
              <div className="inline-flex items-center gap-2 text-[14px] font-medium text-[#14161c]">
                <Calendar className="w-4 h-4 text-[#2b8bf2]" />
                <span>Upcoming Anniversaries &amp; Birthdays</span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#d97706]">
                <Sparkles className="w-3 h-3" />
                <span>Synthetic Preview</span>
              </span>
            </div>
            <div className="divide-y divide-[#e6e7ea]">
              <div className="px-5 py-3 flex items-center justify-between text-[13px]">
                <span className="font-medium text-[#14161c]">Ananya Deshmukh · 3-Year Anniversary</span>
                <span className="text-[#7b7f8a] tabular-nums">22 Dec</span>
              </div>
              <div className="px-5 py-3 flex items-center justify-between text-[13px]">
                <span className="font-medium text-[#14161c]">Rohan Kulkarni · Birthday</span>
                <span className="text-[#7b7f8a] tabular-nums">27 Dec</span>
              </div>
              <div className="px-5 py-3 flex items-center justify-between text-[13px]">
                <span className="font-medium text-[#14161c]">Kavita Iyer · 2-Year Anniversary</span>
                <span className="text-[#7b7f8a] tabular-nums">03 Jan</span>
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
