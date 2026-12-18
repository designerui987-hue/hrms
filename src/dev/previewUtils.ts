import type { RoleCode } from '../data/vetanosSeed';
import type { UserProfile } from '../services/userProfileService';

export function isDashboardUiPreviewEnabled(
  search?: string,
  isDev: boolean = Boolean(import.meta.env?.DEV)
): boolean {
  if (!isDev) return false;
  const rawSearch =
    search !== undefined ? search : typeof window !== 'undefined' ? window.location.search : '';
  return new URLSearchParams(rawSearch).get('uiPreview') === 'dashboard';
}

export type PreviewRole = 'TENANT_ADMIN' | 'HR_ADMIN' | 'MANAGER' | 'EMPLOYEE' | 'PAYROLL_ADMIN';

export const PREVIEW_ROLE_PROFILES: Record<PreviewRole, UserProfile> = {
  TENANT_ADMIN: {
    uid: 'preview-tenant-admin',
    email: 'admin@demo-company.invalid',
    displayName: 'Ananya Deshmukh',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-0001',
    role: 'TENANT_ADMIN',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  HR_ADMIN: {
    uid: 'preview-hr-admin',
    email: 'hr@demo-company.invalid',
    displayName: 'Rohan Kulkarni',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-0002',
    role: 'HR_ADMIN',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  MANAGER: {
    uid: 'preview-manager',
    email: 'manager@demo-company.invalid',
    displayName: 'Kavita Iyer',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-0003',
    role: 'MANAGER',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  EMPLOYEE: {
    uid: 'preview-employee',
    email: 'employee@demo-company.invalid',
    displayName: 'Vikram Menon',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-0004',
    role: 'EMPLOYEE',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  PAYROLL_ADMIN: {
    uid: 'preview-payroll',
    email: 'payroll@demo-company.invalid',
    displayName: 'Meera Krishnan',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-0005',
    role: 'PAYROLL_ADMIN',
    status: 'ACTIVE',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
};

export interface PreviewDashboardFixtures {
  kpis: {
    totalEmployees: number;
    presentToday: number;
    onLeave: number;
    pendingApprovals: number;
    openPositions: number;
    payrollStatus: string;
  };
  departments: Array<{ label: string; value: number; color: string }>;
  attendanceBars: Array<{ label: string; value: number }>;
  recentActivity: Array<{
    id: string;
    title: string;
    actor: string;
    time: string;
    status: 'APPROVED' | 'PENDING' | 'COMPLETED';
  }>;
  upcomingEvents: Array<{ id: string; title: string; date: string; category: string }>;
}

export const PREVIEW_DASHBOARD_FIXTURES: PreviewDashboardFixtures = {
  kpis: {
    totalEmployees: 148,
    presentToday: 132,
    onLeave: 9,
    pendingApprovals: 7,
    openPositions: 5,
    payrollStatus: 'Review Pending',
  },
  departments: [
    { label: 'Engineering', value: 64, color: '#2b8bf2' },
    { label: 'Product & Design', value: 24, color: '#16a34a' },
    { label: 'Operations', value: 28, color: '#d97706' },
    { label: 'Finance & HR', value: 18, color: '#6366f1' },
    { label: 'Sales', value: 14, color: '#0ea5e9' },
  ],
  attendanceBars: [
    { label: 'Mon', value: 136 },
    { label: 'Tue', value: 140 },
    { label: 'Wed', value: 134 },
    { label: 'Thu', value: 138 },
    { label: 'Fri', value: 132 },
  ],
  recentActivity: [
    {
      id: 'a1',
      title: 'Earned Leave request (2 days)',
      actor: 'Vikram Menon · Engineering',
      time: '18 mins ago',
      status: 'PENDING',
    },
    {
      id: 'a2',
      title: 'Attendance regularization approved',
      actor: 'Kavita Iyer · Product',
      time: '1 hour ago',
      status: 'APPROVED',
    },
    {
      id: 'a3',
      title: 'December Payroll draft calculated',
      actor: 'Meera Krishnan · Finance',
      time: '3 hours ago',
      status: 'COMPLETED',
    },
  ],
  upcomingEvents: [
    { id: 'e1', title: 'Christmas Holiday (Tenant Calendar)', date: '25 Dec 2026', category: 'Holiday' },
    { id: 'e2', title: 'December Payroll Cutoff', date: '28 Dec 2026', category: 'Payroll' },
    { id: 'e3', title: 'Q4 Appraisal Kickoff', date: '04 Jan 2027', category: 'Performance' },
  ],
};

export const PREVIEW_ROLES: readonly RoleCode[] = [
  'TENANT_ADMIN',
  'HR_ADMIN',
  'MANAGER',
  'EMPLOYEE',
  'PAYROLL_ADMIN',
];
