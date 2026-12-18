import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, Users } from 'lucide-react';
import type { EmployeeDirectoryDto } from '../../services/employeeMasterService';
import { buildOrgHierarchy, type OrgNode } from '../../services/employeeStage2Utils';
import { Avatar, Card, EmptyState, StatusLabel } from '../ui';

interface OrgChartPanelProps {
  employees: readonly EmployeeDirectoryDto[];
  onSelectEmployee: (emp: EmployeeDirectoryDto) => void;
}

function OrgTreeBranch({
  node,
  depth = 0,
  expanded,
  onToggle,
  onSelect,
}: {
  node: OrgNode;
  depth?: number;
  expanded: Record<string, boolean>;
  onToggle: (id: string) => void;
  onSelect: (emp: EmployeeDirectoryDto) => void;
}) {
  const hasReports = node.reports.length > 0;
  const isOpen = expanded[node.employee.employeeId] ?? depth < 2;

  return (
    <div className={depth > 0 ? 'ml-6 pl-4 border-l border-[#e6e7ea]' : ''}>
      <div className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-[8px] hover:bg-[#f8fafc] transition-colors">
        <div className="flex items-center gap-2.5 min-w-0">
          {hasReports ? (
            <button
              type="button"
              aria-label={isOpen ? 'Collapse team' : 'Expand team'}
              onClick={() => onToggle(node.employee.employeeId)}
              className="w-6 h-6 rounded border border-[#e6e7ea] bg-white flex items-center justify-center text-[#5b6270] hover:text-[#14161c] cursor-pointer shrink-0"
            >
              {isOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
          ) : (
            <span className="w-6 h-6 shrink-0" />
          )}
          <Avatar name={node.employee.displayName} size="sm" />
          <button
            type="button"
            onClick={() => onSelect(node.employee)}
            className="text-left min-w-0 cursor-pointer"
          >
            <div className="text-[13.5px] font-medium text-[#14161c] hover:text-[#2b8bf2] truncate">
              {node.employee.displayName}
            </div>
            <div className="text-[12px] text-[#7b7f8a] truncate">
              {node.employee.designation} · {node.employee.department} ({node.employee.employeeId})
            </div>
          </button>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {hasReports && (
            <span className="text-[11.5px] text-[#5b6270] tabular-nums">
              {node.reports.length} direct {node.reports.length === 1 ? 'report' : 'reports'}
            </span>
          )}
          <StatusLabel tone={node.employee.employmentStatus === 'ACTIVE' ? 'ok' : 'warn'}>
            {node.employee.employmentStatus}
          </StatusLabel>
        </div>
      </div>

      {hasReports && isOpen && (
        <div className="space-y-1">
          {node.reports.map((child) => (
            <OrgTreeBranch
              key={child.employee.employeeId}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function OrgChartPanel({ employees, onSelectEmployee }: OrgChartPanelProps) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const hierarchy = useMemo(() => buildOrgHierarchy(employees, search), [employees, search]);

  const toggleNode = (id: string) => {
    setExpanded((prev) => ({ ...prev, [id]: !(prev[id] ?? true) }));
  };

  if (employees.length === 0) {
    return (
      <EmptyState
        message="No organisation hierarchy available. Employee records with reporting manager assignments will appear here."
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-[320px]">
          <Search className="w-4 h-4 text-[#7b7f8a] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="Search organisation chart"
            placeholder="Search name, ID, department..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-[38px] pl-9 pr-3 rounded-[8px] border border-[#e6e7ea] bg-white text-[13px] focus:border-[#2b8bf2] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hierarchy.departmentCounts.map((d) => (
            <span
              key={d.department}
              className="px-2.5 py-1 rounded-[6px] border border-[#e6e7ea] bg-white text-[12px] text-[#14161c]"
            >
              {d.department}: <strong className="tabular-nums">{d.count}</strong>
            </span>
          ))}
        </div>
      </div>

      <Card variant="default" className="rounded-[10px] p-4 space-y-2">
        <div className="flex items-center gap-2 pb-2 border-b border-[#e6e7ea] text-[13px] font-medium text-[#14161c]">
          <Users className="w-4 h-4 text-[#2b8bf2]" />
          <span>Reporting Hierarchy</span>
        </div>
        {hierarchy.roots.length === 0 ? (
          <EmptyState bordered={false} message="No matching employees found in the org chart." />
        ) : (
          <div className="space-y-1">
            {hierarchy.roots.map((root) => (
              <OrgTreeBranch
                key={root.employee.employeeId}
                node={root}
                expanded={expanded}
                onToggle={toggleNode}
                onSelect={onSelectEmployee}
              />
            ))}
          </div>
        )}
      </Card>

      {hierarchy.missingManagerEmployees.length > 0 && (
        <Card variant="info" className="rounded-[10px] p-4 space-y-2">
          <div className="text-[12.5px] font-medium text-[#14161c]">
            Top-Level / Missing Reporting Manager ({hierarchy.missingManagerEmployees.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {hierarchy.missingManagerEmployees.map((emp) => (
              <button
                key={emp.id}
                type="button"
                onClick={() => onSelectEmployee(emp)}
                className="px-2.5 py-1 rounded-[6px] border border-[#e6e7ea] bg-white hover:border-[#2b8bf2] text-[12px] text-[#14161c] cursor-pointer"
              >
                {emp.displayName} ({emp.employeeId})
              </button>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
