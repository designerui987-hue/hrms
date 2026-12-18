import React, { useMemo, useState } from 'react';
import { Download, LayoutGrid, List, Search, Upload, UserPlus } from 'lucide-react';
import type { RoleCode } from '../data/vetanosSeed';
import { getAssignableRoles } from '../services/provisioningPolicy';
import {
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_TYPES,
  type EmployeeDirectoryDto,
  type EmploymentStatus,
  type EmploymentType,
} from '../services/employeeMasterService';
import {
  EMPLOYEE_CSV_TEMPLATE,
  buildAuthorizedEmployeeCsv,
  filterAndSortDirectoryAdvanced,
  parseEmployeeCsvText,
  type EmployeeWizardDraft,
  type Stage2SortField,
} from '../services/employeeStage2Utils';
import { AddEmployeeWizardModal } from '../components/live/AddEmployeeWizardModal';
import { Employee360Drawer } from '../components/live/Employee360Drawer';
import { EmployeeOverviewStrip } from '../components/live/EmployeeOverviewStrip';
import { OrgChartPanel } from '../components/live/OrgChartPanel';
import {
  Avatar,
  Button,
  Card,
  DataTable,
  PageHeader,
  StatusLabel,
  Tabs,
  type DataTableColumn,
} from '../components/ui';
import { PREVIEW_EMPLOYEES_DATASET, type PreviewRole } from './previewUtils';

interface EmployeesPreviewPanelProps {
  previewRole: PreviewRole;
  viewerEmployeeId: string;
  onNotify: (title: string, detail?: string) => void;
}

type Stage2SubTab = 'overview' | 'directory' | 'orgChart' | 'bulkImport';

export function EmployeesPreviewPanel({
  previewRole,
  viewerEmployeeId,
  onNotify,
}: EmployeesPreviewPanelProps) {
  const [employees, setEmployees] = useState<EmployeeDirectoryDto[]>(PREVIEW_EMPLOYEES_DATASET);
  const [subTab, setSubTab] = useState<Stage2SubTab>('directory');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');

  // Directory filters
  const [query, setQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<EmploymentStatus | 'ALL'>('ALL');
  const [typeFilter, setTypeFilter] = useState<EmploymentType | 'ALL'>('ALL');
  const [sortBy, setSortBy] = useState<Stage2SortField>('name_asc');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  // Modals & Drawers
  const [wizardOpen, setWizardOpen] = useState(false);
  const [selected, setSelected] = useState<EmployeeDirectoryDto | null>(null);

  // Bulk CSV simulation
  const [csvText, setCsvText] = useState(EMPLOYEE_CSV_TEMPLATE);

  const canManage = previewRole === 'TENANT_ADMIN' || previewRole === 'HR_ADMIN';
  const canViewComp =
    previewRole === 'TENANT_ADMIN' ||
    previewRole === 'HR_ADMIN' ||
    previewRole === 'PAYROLL_ADMIN';
  const assignableRoles = getAssignableRoles(previewRole as RoleCode);

  const scopedEmployees = useMemo(() => {
    if (previewRole === 'EMPLOYEE') {
      return employees.filter((e) => e.employeeId === viewerEmployeeId);
    }
    if (previewRole === 'MANAGER') {
      return employees.filter(
        (e) => e.employeeId === viewerEmployeeId || e.managerId === viewerEmployeeId
      );
    }
    return employees;
  }, [employees, previewRole, viewerEmployeeId]);

  const filteredEmployees = useMemo(
    () =>
      filterAndSortDirectoryAdvanced(scopedEmployees, {
        query,
        department: deptFilter,
        location: locationFilter,
        employmentStatus: statusFilter,
        employmentType: typeFilter,
        sortBy,
      }),
    [scopedEmployees, query, deptFilter, locationFilter, statusFilter, typeFilter, sortBy]
  );

  const totalPages = Math.max(1, Math.ceil(filteredEmployees.length / pageSize));
  const pagedEmployees = filteredEmployees.slice((page - 1) * pageSize, page * pageSize);

  const departments = useMemo(
    () => Array.from(new Set(scopedEmployees.map((e) => e.department))).sort(),
    [scopedEmployees]
  );
  const locations = useMemo(
    () => Array.from(new Set(scopedEmployees.map((e) => e.workLocation))).sort(),
    [scopedEmployees]
  );

  const parsedCsv = useMemo(
    () => parseEmployeeCsvText(csvText, employees),
    [csvText, employees]
  );

  const handleWizardSubmit = async (draft: EmployeeWizardDraft) => {
    const newId = draft.employeeId.trim() || `EMP-${1010 + employees.length}`;
    const displayName = [draft.firstName, draft.middleName, draft.lastName]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ');
    const created: EmployeeDirectoryDto = {
      id: `demo-emp-${Date.now()}`,
      tenantId: 'demo-preview-company',
      employeeId: newId,
      firstName: draft.firstName.trim(),
      lastName: draft.lastName.trim(),
      displayName,
      workEmail: draft.workEmail.trim().toLowerCase(),
      department: draft.department.trim(),
      designation: draft.designation.trim(),
      managerId: draft.managerId.trim() || null,
      joiningDate: draft.joiningDate.trim(),
      employmentType: draft.employmentType,
      employmentStatus: draft.employmentStatus,
      workLocation: draft.workLocation.trim(),
      accountLinked: false,
      phone: draft.phone.trim() || null,
      personalEmail: draft.personalEmail.trim() || null,
      address: draft.address.trim() || null,
      emergencyContact: draft.emergencyContact.trim() || null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setEmployees((prev) => [created, ...prev]);
    onNotify(
      'Demo Employee Added',
      `${created.displayName} (${created.employeeId}) added to local preview state.`
    );
  };

  const handleCsvExport = () => {
    const csv = buildAuthorizedEmployeeCsv(filteredEmployees, previewRole as RoleCode);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vetanos-employees-${previewRole.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('CSV Exported', `${filteredEmployees.length} authorized employee rows exported.`);
  };

  const handleSimulateBulkImport = () => {
    const valid = parsedCsv.rows.filter((r) => r.isValid);
    if (valid.length === 0) return;
    const added: EmployeeDirectoryDto[] = valid.map((r, i) => ({
      id: `demo-bulk-${Date.now()}-${i}`,
      tenantId: 'demo-preview-company',
      employeeId: r.employeeId || `EMP-${2100 + employees.length + i}`,
      firstName: r.firstName,
      lastName: r.lastName,
      displayName: `${r.firstName} ${r.lastName}`.trim(),
      workEmail: r.workEmail,
      department: r.department,
      designation: r.designation,
      managerId: r.managerId || null,
      joiningDate: r.joiningDate,
      employmentType: r.employmentType,
      employmentStatus: r.employmentStatus,
      workLocation: r.workLocation,
      accountLinked: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    setEmployees((prev) => [...added, ...prev]);
    setSubTab('directory');
    onNotify('Demo Bulk Import Applied', `${added.length} synthetic employees added locally.`);
  };

  const columns: DataTableColumn<EmployeeDirectoryDto>[] = [
    {
      key: 'name',
      header: 'Employee',
      render: (e) => (
        <div className="flex items-center gap-2.5">
          <Avatar name={e.displayName} size="sm" />
          <div>
            <div className="font-medium text-[#14161c]">{e.displayName}</div>
            <div className="text-[11.5px] text-[#7b7f8a]">{e.workEmail}</div>
          </div>
        </div>
      ),
    },
    { key: 'id', header: 'Employee ID', render: (e) => e.employeeId },
    { key: 'dept', header: 'Department', render: (e) => e.department },
    { key: 'desig', header: 'Designation', render: (e) => e.designation },
    { key: 'loc', header: 'Location', render: (e) => e.workLocation },
    { key: 'join', header: 'Joining Date', render: (e) => e.joiningDate },
    {
      key: 'status',
      header: 'Status',
      render: (e) => (
        <StatusLabel tone={e.employmentStatus === 'ACTIVE' ? 'ok' : 'warn'}>
          {e.employmentStatus}
        </StatusLabel>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={`Employee Management · Preview Role: ${previewRole}`}
        title="People & Organisation"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={handleCsvExport}>
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </Button>
            {canManage && (
              <Button variant="primary" size="sm" onClick={() => setWizardOpen(true)}>
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Employee</span>
              </Button>
            )}
          </div>
        }
      />

      <Tabs<Stage2SubTab>
        activeId={subTab}
        onChange={setSubTab}
        ariaLabel="Employee management views"
        items={[
          { id: 'directory', label: 'Employee Directory', badge: filteredEmployees.length },
          { id: 'overview', label: 'Overview' },
          { id: 'orgChart', label: 'Organisation Chart' },
          ...(canManage ? [{ id: 'bulkImport' as const, label: 'Bulk CSV Import' }] : []),
        ]}
      />

      {subTab === 'overview' && (
        <EmployeeOverviewStrip
          employees={scopedEmployees}
          pendingInvitations={scopedEmployees.filter((e) => e.accountLinked === false).length}
          isDemoPreview
          onSelectEmployee={setSelected}
        />
      )}

      {subTab === 'directory' && (
        <div className="space-y-4">
          <Card variant="default" className="p-4 rounded-[10px] space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div className="lg:col-span-2 relative">
                <Search className="w-4 h-4 text-[#7b7f8a] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Search preview employees"
                  placeholder="Search name, ID, email, designation..."
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  className="w-full h-[38px] pl-9 pr-3 rounded-[8px] border border-[#e6e7ea] text-[13px]"
                />
              </div>
              <select
                aria-label="Department filter"
                value={deptFilter}
                onChange={(e) => {
                  setDeptFilter(e.target.value);
                  setPage(1);
                }}
                className="h-[38px] px-3 rounded-[8px] border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="ALL">All Departments</option>
                {departments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                aria-label="Location filter"
                value={locationFilter}
                onChange={(e) => {
                  setLocationFilter(e.target.value);
                  setPage(1);
                }}
                className="h-[38px] px-3 rounded-[8px] border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="ALL">All Locations</option>
                {locations.map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
              </select>
              <select
                aria-label="Status filter"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as EmploymentStatus | 'ALL');
                  setPage(1);
                }}
                className="h-[38px] px-3 rounded-[8px] border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="ALL">All Statuses</option>
                {EMPLOYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                aria-label="Sort employees"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as Stage2SortField)}
                className="h-[38px] px-3 rounded-[8px] border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="name_asc">Name (A–Z)</option>
                <option value="name_desc">Name (Z–A)</option>
                <option value="id_asc">Employee ID</option>
                <option value="joining_desc">Newest Joiners</option>
                <option value="department_asc">Department</option>
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <select
                  aria-label="Employment type filter"
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value as EmploymentType | 'ALL');
                    setPage(1);
                  }}
                  className="h-[34px] px-2.5 rounded-[6px] border border-[#e6e7ea] bg-white text-[12.5px]"
                >
                  <option value="ALL">All Employment Types</option>
                  {EMPLOYMENT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="inline-flex items-center gap-1">
                <Button
                  variant={viewMode === 'list' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setViewMode('list')}
                >
                  <List className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant={viewMode === 'grid' ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setViewMode('grid')}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </Card>

          {viewMode === 'list' ? (
            <DataTable
              rows={pagedEmployees}
              columns={columns}
              getRowKey={(e) => e.id}
              onRowClick={setSelected}
              minWidthClassName="min-w-[740px]"
              emptyMessage="No matching synthetic employees."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {pagedEmployees.map((emp) => (
                <Card
                  key={emp.id}
                  variant="interactive"
                  onClick={() => setSelected(emp)}
                  className="p-4 rounded-[10px] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Avatar name={emp.displayName} size="sm" />
                    <StatusLabel tone={emp.employmentStatus === 'ACTIVE' ? 'ok' : 'warn'}>
                      {emp.employmentStatus}
                    </StatusLabel>
                  </div>
                  <div className="font-medium text-[#14161c]">{emp.displayName}</div>
                  <div className="text-[12px] text-[#5b6270]">
                    {emp.designation} · {emp.department}
                  </div>
                  <div className="text-[11.5px] text-[#7b7f8a]">
                    {emp.employeeId} · {emp.workLocation}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {/* Pagination */}
          <div className="flex items-center justify-between text-[12.5px] text-[#5b6270]">
            <span>
              Page {page} of {totalPages} ({filteredEmployees.length} employees)
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {subTab === 'orgChart' && (
        <OrgChartPanel employees={scopedEmployees} onSelectEmployee={setSelected} />
      )}

      {subTab === 'bulkImport' && canManage && (
        <Card variant="default" className="p-5 rounded-[10px] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-medium text-[#14161c] m-0">
                CSV Bulk Import Simulation (DEMO DATA)
              </h3>
              <p className="text-[12.5px] text-[#7b7f8a] m-0 mt-0.5">
                Validates headers, duplicates, and dates locally without calling Supabase.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={parsedCsv.rows.filter((r) => r.isValid).length === 0}
              onClick={handleSimulateBulkImport}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                Import {parsedCsv.rows.filter((r) => r.isValid).length} Valid Demo Rows
              </span>
            </Button>
          </div>
          <textarea
            aria-label="CSV import input"
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full min-h-[120px] p-3 rounded-[8px] border border-[#e6e7ea] font-mono text-[12px]"
          />
          <div className="space-y-1.5 text-[12.5px]">
            {parsedCsv.rows.map((r) => (
              <div
                key={r.rowNumber}
                className={`px-3 py-2 rounded-[6px] border flex items-center justify-between ${
                  r.isValid
                    ? 'border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]'
                    : 'border-[#fecaca] bg-[#fff5f5] text-[#991b1b]'
                }`}
              >
                <span>
                  Row {r.rowNumber}: {r.firstName} {r.lastName} ({r.workEmail})
                </span>
                <span>{r.isValid ? 'VALID' : r.errors.join('; ')}</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <AddEmployeeWizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        assignableRoles={assignableRoles}
        canInvite={canManage}
        canViewCompensation={canViewComp}
        existingEmployees={employees}
        isDemoPreview
        onSubmitWizard={handleWizardSubmit}
      />

      <Employee360Drawer
        employee={selected}
        onClose={() => setSelected(null)}
        viewerRole={previewRole as RoleCode}
        viewerEmployeeId={viewerEmployeeId}
        isDemoPreview
        onInviteClick={() => onNotify('Demo Invitation', 'Invitation simulated locally (no email sent).')}
      />
    </div>
  );
}
