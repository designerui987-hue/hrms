import React, { useState } from 'react';
import { FileText, Laptop, Lock, Mail, Upload } from 'lucide-react';
import type { RoleCode } from '../../data/vetanosSeed';
import type { EmployeeDirectoryDto } from '../../services/employeeMasterService';
import { Avatar, Button, Card, SlideOverDrawer, StatusLabel, Tabs } from '../ui';

export type Profile360Tab =
  | 'overview'
  | 'personal'
  | 'employment'
  | 'compensation'
  | 'documents'
  | 'attendance_leave'
  | 'assets'
  | 'activity';

interface Employee360DrawerProps {
  employee: EmployeeDirectoryDto | null;
  onClose: () => void;
  viewerRole: RoleCode;
  viewerEmployeeId: string;
  isDemoPreview?: boolean;
  onEditClick?: (emp: EmployeeDirectoryDto) => void;
  onInviteClick?: () => void;
}

export function Employee360Drawer({
  employee,
  onClose,
  viewerRole,
  viewerEmployeeId,
  isDemoPreview = false,
  onEditClick,
  onInviteClick,
}: Employee360DrawerProps) {
  const [activeTab, setActiveTab] = useState<Profile360Tab>('overview');
  const [demoDocs, setDemoDocs] = useState<Array<{ id: string; name: string; category: string; status: string }>>([
    { id: 'doc1', name: 'Appointment_Letter.pdf', category: 'Employment', status: 'VERIFIED' },
    { id: 'doc2', name: 'NDA_Signed.pdf', category: 'Compliance', status: 'VERIFIED' },
  ]);

  if (!employee) return null;

  const isSelf = employee.employeeId === viewerEmployeeId;
  const isHr =
    viewerRole === 'TENANT_OWNER' ||
    viewerRole === 'TENANT_ADMIN' ||
    viewerRole === 'HR_ADMIN' ||
    viewerRole === 'HR_EXECUTIVE';
  const isPayroll = viewerRole === 'PAYROLL_ADMIN' || viewerRole === 'PAYROLL_REVIEWER';
  const canSeePersonal = isHr || isSelf;
  const canSeeCompensation = isHr || isPayroll || isSelf;

  const accountBadge =
    employee.accountLinked === true
      ? { tone: 'ok' as const, label: 'LINKED' }
      : employee.accountLinked === false
        ? { tone: 'muted' as const, label: 'NOT INVITED' }
        : { tone: 'muted' as const, label: 'RESTRICTED' };

  return (
    <SlideOverDrawer
      open={Boolean(employee)}
      onClose={onClose}
      title={employee.displayName}
      subtitle={`${employee.employeeId} · ${employee.designation}`}
      maxWidthClass="max-w-[720px]"
    >
      <div className="space-y-5">
        {/* Identity Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border border-[#e6e7ea] rounded-[10px] p-4 bg-[#fafbfc]">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={employee.displayName} size="md" status={employee.employmentStatus === 'ACTIVE' ? 'online' : 'away'} />
            <div className="min-w-0">
              <div className="text-[15px] font-medium text-[#14161c] truncate">
                {employee.displayName}
              </div>
              <div className="text-[12.5px] text-[#5b6270] truncate">{employee.workEmail}</div>
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                <StatusLabel tone={employee.employmentStatus === 'ACTIVE' ? 'ok' : 'warn'}>
                  {employee.employmentStatus}
                </StatusLabel>
                <StatusLabel tone={accountBadge.tone}>{accountBadge.label}</StatusLabel>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {employee.accountLinked === false && isHr && onInviteClick && (
              <Button variant="secondary" size="sm" onClick={onInviteClick}>
                <Mail className="w-3.5 h-3.5" />
                <span>Send Invitation</span>
              </Button>
            )}
            {isHr && onEditClick && (
              <Button variant="primary" size="sm" onClick={() => onEditClick(employee)}>
                Edit Record
              </Button>
            )}
          </div>
        </div>

        {/* 8 Tabs */}
        <Tabs<Profile360Tab>
          activeId={activeTab}
          onChange={setActiveTab}
          ariaLabel="Employee 360 profile tabs"
          items={[
            { id: 'overview', label: 'Overview' },
            { id: 'personal', label: 'Personal' },
            { id: 'employment', label: 'Employment' },
            { id: 'compensation', label: 'Compensation' },
            { id: 'documents', label: 'Documents' },
            { id: 'attendance_leave', label: 'Attendance & Leave' },
            { id: 'assets', label: 'Assets' },
            { id: 'activity', label: 'Activity' },
          ]}
        />

        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-[13px]">
            <Card variant="default" className="p-4 rounded-[8px]">
              <div className="text-[11px] uppercase text-[#7b7f8a]">Department &amp; Role</div>
              <div className="font-medium text-[#14161c] mt-1">{employee.department}</div>
              <div className="text-[#5b6270]">{employee.designation}</div>
            </Card>
            <Card variant="default" className="p-4 rounded-[8px]">
              <div className="text-[11px] uppercase text-[#7b7f8a]">Reporting Manager</div>
              <div className="font-medium text-[#14161c] mt-1">
                {employee.managerId || 'Not assigned / Restricted'}
              </div>
              <div className="text-[#5b6270]">{employee.workLocation}</div>
            </Card>
            <Card variant="default" className="p-4 rounded-[8px]">
              <div className="text-[11px] uppercase text-[#7b7f8a]">Employment Timeline</div>
              <div className="font-medium text-[#14161c] mt-1">Joined {employee.joiningDate}</div>
              <div className="text-[#5b6270]">{employee.employmentType}</div>
            </Card>
            <Card variant="default" className="p-4 rounded-[8px]">
              <div className="text-[11px] uppercase text-[#7b7f8a]">Contact</div>
              <div className="font-medium text-[#14161c] mt-1">{employee.workEmail}</div>
              <div className="text-[#5b6270]">
                {canSeePersonal ? employee.phone || 'Phone not set' : 'Personal phone restricted'}
              </div>
            </Card>
          </div>
        )}

        {activeTab === 'personal' &&
          (!canSeePersonal ? (
            <Card variant="info" className="p-5 rounded-[8px] flex items-center gap-3 text-[13px] text-[#5b6270]">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Personal email, phone, address, and emergency contacts are restricted to HR and the employee.</span>
            </Card>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-[13px]">
              <Card variant="default" className="p-4 rounded-[8px]">
                <div className="text-[11px] uppercase text-[#7b7f8a]">Personal Email</div>
                <div className="font-medium text-[#14161c] mt-1">{employee.personalEmail || '—'}</div>
              </Card>
              <Card variant="default" className="p-4 rounded-[8px]">
                <div className="text-[11px] uppercase text-[#7b7f8a]">Phone</div>
                <div className="font-medium text-[#14161c] mt-1">{employee.phone || '—'}</div>
              </Card>
              <Card variant="default" className="p-4 rounded-[8px]">
                <div className="text-[11px] uppercase text-[#7b7f8a]">Address</div>
                <div className="font-medium text-[#14161c] mt-1">{employee.address || '—'}</div>
              </Card>
              <Card variant="default" className="p-4 rounded-[8px]">
                <div className="text-[11px] uppercase text-[#7b7f8a]">Emergency Contact</div>
                <div className="font-medium text-[#14161c] mt-1">{employee.emergencyContact || '—'}</div>
              </Card>
            </div>
          ))}

        {activeTab === 'employment' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-[13px]">
            <Card variant="default" className="p-4 rounded-[8px]">
              <div className="text-[11px] uppercase text-[#7b7f8a]">Employee ID</div>
              <div className="font-medium text-[#14161c] mt-1">{employee.employeeId}</div>
            </Card>
            <Card variant="default" className="p-4 rounded-[8px]">
              <div className="text-[11px] uppercase text-[#7b7f8a]">Designation &amp; Department</div>
              <div className="font-medium text-[#14161c] mt-1">
                {employee.designation} · {employee.department}
              </div>
            </Card>
            <Card variant="default" className="p-4 rounded-[8px]">
              <div className="text-[11px] uppercase text-[#7b7f8a]">Work Location</div>
              <div className="font-medium text-[#14161c] mt-1">{employee.workLocation}</div>
            </Card>
            <Card variant="default" className="p-4 rounded-[8px]">
              <div className="text-[11px] uppercase text-[#7b7f8a]">Joining Date</div>
              <div className="font-medium text-[#14161c] mt-1">{employee.joiningDate}</div>
            </Card>
          </div>
        )}

        {activeTab === 'compensation' &&
          (!canSeeCompensation ? (
            <Card variant="info" className="p-5 rounded-[8px] flex items-center gap-3 text-[13px] text-[#5b6270]">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Compensation details are restricted to authorized HR, Payroll, and the employee.</span>
            </Card>
          ) : (
            <Card variant="default" className="p-5 rounded-[8px] space-y-2 text-[13px]">
              <div className="font-medium text-[#14161c]">Compensation Overview</div>
              <p className="text-[#5b6270] m-0">
                {isDemoPreview
                  ? 'DEMO DATA: Base salary structure assigned (no statutory calculation displayed here).'
                  : 'Configured salary structures and payslips are managed under the Payroll module.'}
              </p>
            </Card>
          ))}

        {activeTab === 'documents' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-medium text-[#14161c]">
                Employee Documents {isDemoPreview && <span className="text-[#d97706]">(Local Preview Only)</span>}
              </div>
              {isDemoPreview && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setDemoDocs((prev) => [
                      ...prev,
                      {
                        id: `doc-${prev.length + 1}`,
                        name: `HR_Document_${prev.length + 1}.pdf`,
                        category: 'Onboarding',
                        status: 'PENDING_VERIFICATION',
                      },
                    ])
                  }
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Simulate Upload</span>
                </Button>
              )}
            </div>
            <div className="divide-y divide-[#e6e7ea] border border-[#e6e7ea] rounded-[8px] bg-white">
              {demoDocs.map((doc) => (
                <div key={doc.id} className="px-4 py-3 flex items-center justify-between text-[13px]">
                  <div className="flex items-center gap-2.5">
                    <FileText className="w-4 h-4 text-[#2b8bf2]" />
                    <div>
                      <div className="font-medium text-[#14161c]">{doc.name}</div>
                      <div className="text-[11.5px] text-[#7b7f8a]">{doc.category}</div>
                    </div>
                  </div>
                  <StatusLabel tone={doc.status === 'VERIFIED' ? 'ok' : 'warn'}>{doc.status}</StatusLabel>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'attendance_leave' && (
          <Card variant="info" className="p-5 rounded-[8px] text-[13px] text-[#5b6270]">
            Attendance logs and leave balances for {employee.displayName} are surfaced from the
            Attendance &amp; Leave modules according to your RBAC scope.
          </Card>
        )}

        {activeTab === 'assets' && (
          <Card variant="info" className="p-5 rounded-[8px] space-y-2 text-[13px]">
            <div className="inline-flex items-center gap-2 font-medium text-[#14161c]">
              <Laptop className="w-4 h-4 text-[#2b8bf2]" />
              <span>Asset Management · Coming Soon</span>
            </div>
            <p className="text-[#5b6270] m-0">
              Hardware assignment registers and asset return workflows will be activated in the
              Resources stage.
            </p>
          </Card>
        )}

        {activeTab === 'activity' && (
          <Card variant="default" className="p-4 rounded-[8px] space-y-2 text-[13px]">
            <div className="font-medium text-[#14161c]">Record Audit Metadata</div>
            <div className="text-[#5b6270]">Created: {employee.createdAt}</div>
            <div className="text-[#5b6270]">Last Updated: {employee.updatedAt}</div>
          </Card>
        )}
      </div>
    </SlideOverDrawer>
  );
}
