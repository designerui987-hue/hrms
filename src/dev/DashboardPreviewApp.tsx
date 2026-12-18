import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  IndianRupee,
  Sparkles,
  UserPlus,
  Users,
} from 'lucide-react';
import { AuthContext, type AuthContextValue } from '../context/AuthContext';
import { ROLE_LABELS, buildAuthenticatedPersona } from '../services/userProfileService';
import { isLiveWorkspaceModule, useHrmsStore } from '../state/useHrmsStore';
import { todayDisplayIst } from '../utils/istDate';
import { WorkspaceShell } from '../components/WorkspaceShell';
import {
  BarChartCard,
  Button,
  Card,
  DonutChartCard,
  KpiStrip,
  PageHeader,
  SegmentedControl,
  StatusLabel,
} from '../components/ui';
import {
  isAttendanceUiPreviewEnabled,
  isEmployeesUiPreviewEnabled,
  isLeaveUiPreviewEnabled,
  PREVIEW_DASHBOARD_FIXTURES,
  PREVIEW_ROLE_PROFILES,
  type PreviewRole,
} from './previewUtils';
import { AttendancePreviewPanel } from './AttendancePreviewPanel';
import { EmployeesPreviewPanel } from './EmployeesPreviewPanel';
import { LeavePreviewPanel } from './LeavePreviewPanel';

function resolveInitialPreviewModule(): 'dashboard' | 'people' | 'attendance' | 'leave' {
  if (isEmployeesUiPreviewEnabled()) return 'people';
  if (isAttendanceUiPreviewEnabled()) return 'attendance';
  if (isLeaveUiPreviewEnabled()) return 'leave';
  return 'dashboard';
}

export function DashboardPreviewApp({
  initialModule = resolveInitialPreviewModule(),
}: {
  initialModule?: 'dashboard' | 'people' | 'attendance' | 'leave';
} = {}) {
  const [previewRole, setPreviewRole] = useState<PreviewRole>('TENANT_ADMIN');
  const [range, setRange] = useState<'today' | 'week' | 'month'>('week');

  const profile = PREVIEW_ROLE_PROFILES[previewRole];
  const persona = useMemo(() => buildAuthenticatedPersona(profile), [profile]);

  const previewAuthValue = useMemo<AuthContextValue>(
    () => ({
      authReady: true,
      signingIn: false,
      firebaseUser: {
        uid: profile.uid,
        email: profile.email,
        displayName: profile.displayName,
        photoURL: null,
        emailVerified: true,
      },
      userProfile: profile,
      authenticatedPersona: persona,
      profileResult: {
        status: 'ACTIVE',
        profile,
        title: 'Preview Active',
        message: 'Dev-only preview fixture',
      },
      authError: null,
      startupError: null,
      access: {
        canEnterWorkspace: true,
        mode: 'live',
        liveStatus: 'authenticated_active',
        denialTitle: null,
        denialMessage: null,
      },
      loginWithEmailPassword: async () => false,
      sendPasswordReset: async () => ({ ok: false, message: 'Disabled in preview' }),
      resendVerificationEmail: async () => {},
      refreshVerificationStatus: async () => true,
      changePassword: async () => {},
      logout: async () => {},
      refreshProfile: async () => {},
      revalidateSession: async () => true,
      clearAuthError: () => {},
    }),
    [persona, profile]
  );

  return (
    <AuthContext.Provider value={previewAuthValue}>
      <PreviewShellInner
        previewRole={previewRole}
        initialModule={initialModule}
        onChangeRole={(r) => setPreviewRole(r)}
        range={range}
        onChangeRange={setRange}
      />
    </AuthContext.Provider>
  );
}

function PreviewShellInner({
  previewRole,
  initialModule,
  onChangeRole,
  range,
  onChangeRange,
}: {
  previewRole: PreviewRole;
  initialModule: 'dashboard' | 'people' | 'attendance' | 'leave';
  onChangeRole: (role: PreviewRole) => void;
  range: 'today' | 'week' | 'month';
  onChangeRange: (r: 'today' | 'week' | 'month') => void;
}) {
  const profile = PREVIEW_ROLE_PROFILES[previewRole];
  const persona = useMemo(() => buildAuthenticatedPersona(profile), [profile]);
  const store = useHrmsStore({ mode: 'live', authenticatedPersona: persona });
  const [initialized, setInitialized] = useState(false);
  if (!initialized) {
    setInitialized(true);
    if (initialModule !== 'dashboard') {
      store.setActiveModule(initialModule);
    }
  }

  const isEmployee = previewRole === 'EMPLOYEE';
  const showPayroll = previewRole === 'TENANT_ADMIN' || previewRole === 'PAYROLL_ADMIN';
  const showAddEmployee = previewRole === 'TENANT_ADMIN' || previewRole === 'HR_ADMIN';
  const showApprovals =
    previewRole === 'TENANT_ADMIN' || previewRole === 'HR_ADMIN' || previewRole === 'MANAGER';

  return (
    <div className="min-h-screen flex flex-col">
      {/* Persistent DEMO DATA banner */}
      <div className="bg-[#14161c] text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-[12px] z-30">
        <div className="inline-flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-[#d97706] text-white font-semibold uppercase tracking-[0.06em] text-[10.5px]">
            DEMO DATA
          </span>
          <span className="text-white/85">
            Dev-only UI Preview (`?uiPreview=dashboard`) · Zero Supabase calls · Synthetic fixtures
          </span>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-white/65 mr-1">Preview Role:</span>
          {(Object.keys(PREVIEW_ROLE_PROFILES) as PreviewRole[]).map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => {
                onChangeRole(role);
                store.setActiveModule('dashboard');
                store.pushToast(`Switched preview role to ${ROLE_LABELS[role]}`);
              }}
              className={`px-2 py-1 rounded text-[11px] font-medium cursor-pointer transition-colors ${
                previewRole === role
                  ? 'bg-[#2b8bf2] text-white'
                  : 'bg-white/10 text-white/80 hover:bg-white/20'
              }`}
            >
              {role}
            </button>
          ))}
        </div>
      </div>

      <WorkspaceShell
        store={{ ...store, view: 'workspace' }}
        onSignOut={() =>
          store.pushToast('Preview Sign-Out', 'Supabase Auth is disabled in dev UI preview.')
        }
      >
        {store.activeModule === 'people' ? (
          <EmployeesPreviewPanel
            previewRole={previewRole}
            viewerEmployeeId={profile.employeeId}
            onNotify={(title, detail) => store.pushToast(title, detail)}
          />
        ) : store.activeModule === 'attendance' ? (
          <AttendancePreviewPanel
            previewRole={previewRole}
            viewerEmployeeId={profile.employeeId}
            onNotify={(title, detail) => store.pushToast(title, detail)}
          />
        ) : store.activeModule === 'leave' ? (
          <LeavePreviewPanel
            previewRole={previewRole}
            viewerEmployeeId={profile.employeeId}
            onNotify={(title, detail) => store.pushToast(title, detail)}
          />
        ) : isLiveWorkspaceModule(store.activeModule) && store.activeModule !== 'dashboard' ? (
          <Card variant="default" className="p-6 space-y-3 rounded-[10px]">
            <div className="text-[11px] uppercase tracking-[0.06em] text-[#2b8bf2] font-semibold">
              DEMO DATA · Module Preview
            </div>
            <h2 className="text-[18px] font-medium text-[#14161c] m-0">
              {store.activeModule.toUpperCase()} Module
            </h2>
            <p className="text-[13.5px] text-[#5b6270] m-0">
              In live mode this renders the live Supabase module. In `?uiPreview=dashboard` mode,
              live backend queries are disabled.
            </p>
            <div>
              <Button variant="secondary" size="sm" onClick={() => store.setActiveModule('dashboard')}>
                Return to Dashboard
              </Button>
            </div>
          </Card>
        ) : (
          <div className="space-y-6">
            <PageHeader
              eyebrow={`${ROLE_LABELS[profile.role]} · ${todayDisplayIst()} (IST)`}
              title={`Welcome back, ${profile.displayName.split(' ')[0]}`}
              actions={
                <SegmentedControl
                  ariaLabel="Dashboard date range"
                  value={range}
                  onChange={(v) => {
                    onChangeRange(v);
                    store.pushToast(`Dashboard range: ${v}`);
                  }}
                  options={[
                    { value: 'today', label: 'Today' },
                    { value: 'week', label: 'This Week' },
                    { value: 'month', label: 'This Month' },
                  ]}
                />
              }
            />

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-2.5">
              {showAddEmployee && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => store.pushToast('Quick Action: Add Employee')}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Add Employee</span>
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => store.setActiveModule('attendance')}
              >
                <Clock className="w-3.5 h-3.5 text-[#2b8bf2]" />
                <span>View Attendance</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => store.setActiveModule('leave')}>
                <Calendar className="w-3.5 h-3.5 text-[#2b8bf2]" />
                <span>Apply Leave</span>
              </Button>
              {showApprovals && (
                <Button variant="secondary" size="sm" onClick={() => store.setActiveModule('leave')}>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#16a34a]" />
                  <span>Review Requests</span>
                </Button>
              )}
              {showPayroll && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => store.setActiveModule('payroll')}
                >
                  <IndianRupee className="w-3.5 h-3.5 text-[#2b8bf2]" />
                  <span>Open Payroll</span>
                </Button>
              )}
            </div>

            {/* KPI Cards */}
            <KpiStrip
              items={
                isEmployee
                  ? [
                      {
                        id: 'emp-att',
                        label: 'Attendance Status',
                        value: 'Checked In',
                        sub: '09:14 IST · Office',
                        subTone: 'ok',
                      },
                      {
                        id: 'emp-leave',
                        label: 'Available Leave',
                        value: '14 Days',
                        sub: '8 PL · 6 CL',
                        subTone: 'accent',
                      },
                      {
                        id: 'emp-req',
                        label: 'Pending Requests',
                        value: 1,
                        sub: 'Awaiting manager review',
                        subTone: 'warn',
                      },
                      {
                        id: 'emp-pay',
                        label: 'Latest Payslip',
                        value: 'Nov 2026',
                        sub: 'Released in portal',
                        subTone: 'ok',
                      },
                    ]
                  : [
                      {
                        id: 'kpi-total',
                        label: 'Total Employees',
                        value: PREVIEW_DASHBOARD_FIXTURES.kpis.totalEmployees,
                        sub: 'Active company headcount',
                      },
                      {
                        id: 'kpi-present',
                        label: 'Present Today',
                        value: PREVIEW_DASHBOARD_FIXTURES.kpis.presentToday,
                        sub: '89.2% attendance rate',
                        subTone: 'ok',
                      },
                      {
                        id: 'kpi-leave',
                        label: 'Employees on Leave',
                        value: PREVIEW_DASHBOARD_FIXTURES.kpis.onLeave,
                        sub: 'Approved leave today',
                      },
                      {
                        id: 'kpi-pending',
                        label: 'Pending Approvals',
                        value: PREVIEW_DASHBOARD_FIXTURES.kpis.pendingApprovals,
                        sub: 'Leave & attendance requests',
                        subTone: 'warn',
                      },
                      {
                        id: 'kpi-open',
                        label: 'Open Positions',
                        value: PREVIEW_DASHBOARD_FIXTURES.kpis.openPositions,
                        sub: 'Recruitment · Coming Soon',
                      },
                      ...(showPayroll
                        ? [
                            {
                              id: 'kpi-payroll',
                              label: 'Payroll Status',
                              value: PREVIEW_DASHBOARD_FIXTURES.kpis.payrollStatus,
                              sub: 'December 2026 cycle',
                              subTone: 'accent' as const,
                            },
                          ]
                        : []),
                    ]
              }
            />

            {/* Visualizations & Activity */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              {!isEmployee && (
                <div className="xl:col-span-6 space-y-6">
                  <DonutChartCard
                    title="Workforce Distribution by Department"
                    subtitle="Synthetic preview breakdown"
                    centerLabel="Headcount"
                    slices={PREVIEW_DASHBOARD_FIXTURES.departments}
                  />
                  <BarChartCard
                    title="Attendance Overview"
                    subtitle={`Checked-in employees (${range})`}
                    data={PREVIEW_DASHBOARD_FIXTURES.attendanceBars}
                  />
                </div>
              )}

              <div className={`${isEmployee ? 'xl:col-span-12' : 'xl:col-span-6'} space-y-6`}>
                <Card variant="default" className="rounded-[10px] overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Users className="w-4 h-4 text-[#2b8bf2]" />
                      <h2 className="text-[14.5px] font-medium text-[#14161c] m-0">
                        Recent Activity
                      </h2>
                    </div>
                    <Sparkles className="w-3.5 h-3.5 text-[#7b7f8a]" />
                  </div>
                  <div className="divide-y divide-[#e6e7ea]">
                    {PREVIEW_DASHBOARD_FIXTURES.recentActivity.map((act) => (
                      <div
                        key={act.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-medium text-[#14161c] truncate">
                            {act.title}
                          </div>
                          <div className="text-[12px] text-[#7b7f8a] mt-0.5">
                            {act.actor} · {act.time}
                          </div>
                        </div>
                        <StatusLabel
                          tone={
                            act.status === 'PENDING'
                              ? 'warn'
                              : act.status === 'APPROVED' || act.status === 'COMPLETED'
                                ? 'ok'
                                : 'muted'
                          }
                        >
                          {act.status}
                        </StatusLabel>
                      </div>
                    ))}
                  </div>
                </Card>

                <Card variant="default" className="rounded-[10px] overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc] flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#2b8bf2]" />
                    <h2 className="text-[14.5px] font-medium text-[#14161c] m-0">
                      Upcoming Events
                    </h2>
                  </div>
                  <div className="divide-y divide-[#e6e7ea]">
                    {PREVIEW_DASHBOARD_FIXTURES.upcomingEvents.map((ev) => (
                      <div key={ev.id} className="px-5 py-3 flex items-center justify-between gap-3">
                        <div className="text-[13px] font-medium text-[#14161c]">{ev.title}</div>
                        <div className="text-[12px] text-[#7b7f8a] tabular-nums shrink-0">
                          {ev.date}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            </div>
          </div>
        )}
      </WorkspaceShell>
    </div>
  );
}
