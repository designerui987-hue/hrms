import type { RoleCode } from '../data/vetanosSeed';
import type {
  AttendanceCorrectionDoc,
  AttendanceRecordDoc,
} from '../services/attendanceService';
import type { EmployeeDirectoryDto } from '../services/employeeMasterService';
import type {
  LeaveBalanceDoc,
  LeaveRequestDoc,
  TenantHolidayDoc,
} from '../services/leaveService';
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

export function isEmployeesUiPreviewEnabled(
  search?: string,
  isDev: boolean = Boolean(import.meta.env?.DEV)
): boolean {
  if (!isDev) return false;
  const rawSearch =
    search !== undefined ? search : typeof window !== 'undefined' ? window.location.search : '';
  return new URLSearchParams(rawSearch).get('uiPreview') === 'employees';
}

export function isAttendanceUiPreviewEnabled(
  search?: string,
  isDev: boolean = Boolean(import.meta.env?.DEV)
): boolean {
  if (!isDev) return false;
  const rawSearch =
    search !== undefined ? search : typeof window !== 'undefined' ? window.location.search : '';
  return new URLSearchParams(rawSearch).get('uiPreview') === 'attendance';
}

export function isLeaveUiPreviewEnabled(
  search?: string,
  isDev: boolean = Boolean(import.meta.env?.DEV)
): boolean {
  if (!isDev) return false;
  const rawSearch =
    search !== undefined ? search : typeof window !== 'undefined' ? window.location.search : '';
  return new URLSearchParams(rawSearch).get('uiPreview') === 'leave';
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

export const PREVIEW_EMPLOYEES_DATASET: EmployeeDirectoryDto[] = [
  {
    id: 'demo-emp-1',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1001',
    firstName: 'Ananya',
    lastName: 'Deshmukh',
    displayName: 'Ananya Deshmukh',
    workEmail: 'ananya.deshmukh@demo-company.invalid',
    department: 'Engineering',
    designation: 'VP of Engineering',
    managerId: null,
    joiningDate: '2023-04-10',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Bengaluru',
    accountLinked: true,
    phone: '+91 98000 00001',
    createdAt: '2023-04-10T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'demo-emp-2',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1002',
    firstName: 'Rohan',
    lastName: 'Kulkarni',
    displayName: 'Rohan Kulkarni',
    workEmail: 'rohan.kulkarni@demo-company.invalid',
    department: 'People & HR',
    designation: 'HR Director',
    managerId: 'EMP-1001',
    joiningDate: '2023-08-15',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Bengaluru',
    accountLinked: true,
    phone: '+91 98000 00002',
    createdAt: '2023-08-15T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'demo-emp-3',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1003',
    firstName: 'Kavita',
    lastName: 'Iyer',
    displayName: 'Kavita Iyer',
    workEmail: 'kavita.iyer@demo-company.invalid',
    department: 'Product & Design',
    designation: 'Engineering Manager',
    managerId: 'EMP-1001',
    joiningDate: '2024-01-20',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Hyderabad',
    accountLinked: true,
    phone: '+91 98000 00003',
    createdAt: '2024-01-20T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'demo-emp-4',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1004',
    firstName: 'Vikram',
    lastName: 'Menon',
    displayName: 'Vikram Menon',
    workEmail: 'vikram.menon@demo-company.invalid',
    department: 'Engineering',
    designation: 'Senior Software Engineer',
    managerId: 'EMP-1003',
    joiningDate: '2024-06-03',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Bengaluru',
    accountLinked: true,
    phone: '+91 98000 00004',
    createdAt: '2024-06-03T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'demo-emp-5',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1005',
    firstName: 'Meera',
    lastName: 'Krishnan',
    displayName: 'Meera Krishnan',
    workEmail: 'meera.krishnan@demo-company.invalid',
    department: 'Finance',
    designation: 'Payroll Lead',
    managerId: 'EMP-1001',
    joiningDate: '2024-09-12',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Pune',
    accountLinked: true,
    phone: '+91 98000 00005',
    createdAt: '2024-09-12T09:00:00.000Z',
    updatedAt: '2026-12-01T09:00:00.000Z',
  },
  {
    id: 'demo-emp-6',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1006',
    firstName: 'Siddharth',
    lastName: 'Joshi',
    displayName: 'Siddharth Joshi',
    workEmail: 'siddharth.joshi@demo-company.invalid',
    department: 'QA & DevOps',
    designation: 'Staff SRE',
    managerId: 'EMP-1003',
    joiningDate: '2026-12-02',
    employmentType: 'FULL_TIME',
    employmentStatus: 'PROBATION',
    workLocation: 'Remote',
    accountLinked: false,
    createdAt: '2026-12-02T09:00:00.000Z',
    updatedAt: '2026-12-02T09:00:00.000Z',
  },
  {
    id: 'demo-emp-7',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1007',
    firstName: 'Neha',
    lastName: 'Kapoor',
    displayName: 'Neha Kapoor',
    workEmail: 'neha.kapoor@demo-company.invalid',
    department: 'Product & Design',
    designation: 'Product Designer',
    managerId: 'EMP-1003',
    joiningDate: '2025-03-11',
    employmentType: 'CONTRACT',
    employmentStatus: 'ON_NOTICE',
    workLocation: 'Bengaluru',
    accountLinked: true,
    createdAt: '2025-03-11T09:00:00.000Z',
    updatedAt: '2026-12-10T09:00:00.000Z',
  },
  {
    id: 'demo-emp-8',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1008',
    firstName: 'Arjun',
    lastName: 'Verma',
    displayName: 'Arjun Verma',
    workEmail: 'arjun.verma@demo-company.invalid',
    department: 'Engineering',
    designation: 'Software Engineer Intern',
    managerId: 'EMP-1004',
    joiningDate: '2026-12-10',
    employmentType: 'INTERN',
    employmentStatus: 'PROBATION',
    workLocation: 'Hyderabad',
    accountLinked: false,
    createdAt: '2026-12-10T09:00:00.000Z',
    updatedAt: '2026-12-10T09:00:00.000Z',
  },
];

export const PREVIEW_SHIFTS = [
  {
    id: 'sh-1',
    name: 'IST General Shift',
    timing: '09:30 – 18:30 IST',
    graceMinutes: 15,
    workingDays: 'Mon – Fri',
  },
  {
    id: 'sh-2',
    name: 'SRE Rotational Shift',
    timing: '11:00 – 20:00 IST',
    graceMinutes: 15,
    workingDays: 'Mon – Fri',
  },
];

export const PREVIEW_HOLIDAYS: TenantHolidayDoc[] = [
  {
    holidayId: 'hol-1',
    tenantId: 'demo-preview-company',
    date: '2026-12-25',
    name: 'Christmas Day',
    state: 'ALL',
    optional: false,
    createdByUid: 'demo-hr',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    holidayId: 'hol-2',
    tenantId: 'demo-preview-company',
    date: '2027-01-01',
    name: 'New Year Day',
    state: 'ALL',
    optional: false,
    createdByUid: 'demo-hr',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

export type PreviewAttendanceRecord = AttendanceRecordDoc & { workMode?: 'OFFICE' | 'WFH' };

export const PREVIEW_ATTENDANCE_RECORDS: PreviewAttendanceRecord[] = [
  {
    attendanceId: 'att-1',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1001',
    userUid: 'preview-tenant-admin',
    workDate: '2026-12-18',
    checkInAt: '2026-12-18T03:55:00.000Z',
    checkOutAt: null,
    attendanceStatus: 'PRESENT',
    source: 'WEB_SELF_SERVICE',
    checkInState: 'CHECKED_IN',
    workedMinutes: 0,
    latestCorrectionId: null,
    latestCorrectionStatus: null,
    createdByUid: 'preview-tenant-admin',
    updatedByUid: 'preview-tenant-admin',
    workMode: 'OFFICE',
    createdAt: '2026-12-18T03:55:00.000Z',
    updatedAt: '2026-12-18T03:55:00.000Z',
  },
  {
    attendanceId: 'att-2',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1004',
    userUid: 'preview-employee',
    workDate: '2026-12-18',
    checkInAt: '2026-12-18T04:20:00.000Z',
    checkOutAt: null,
    attendanceStatus: 'LATE',
    source: 'WEB_SELF_SERVICE',
    checkInState: 'CHECKED_IN',
    workedMinutes: 0,
    latestCorrectionId: null,
    latestCorrectionStatus: null,
    createdByUid: 'preview-employee',
    updatedByUid: 'preview-employee',
    workMode: 'WFH',
    createdAt: '2026-12-18T04:20:00.000Z',
    updatedAt: '2026-12-18T04:20:00.000Z',
  },
  {
    attendanceId: 'att-3',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1003',
    userUid: 'preview-manager',
    workDate: '2026-12-17',
    checkInAt: '2026-12-17T03:50:00.000Z',
    checkOutAt: '2026-12-17T12:55:00.000Z',
    attendanceStatus: 'PRESENT',
    source: 'WEB_SELF_SERVICE',
    checkInState: 'CHECKED_OUT',
    workedMinutes: 545,
    latestCorrectionId: null,
    latestCorrectionStatus: null,
    createdByUid: 'preview-manager',
    updatedByUid: 'preview-manager',
    workMode: 'OFFICE',
    createdAt: '2026-12-17T03:50:00.000Z',
    updatedAt: '2026-12-17T12:55:00.000Z',
  },
];

export const PREVIEW_ATTENDANCE_CORRECTIONS: AttendanceCorrectionDoc[] = [
  {
    correctionId: 'cor-1',
    attendanceId: 'att-2',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1004',
    requesterUid: 'preview-employee',
    workDate: '2026-12-17',
    originalSnapshot: {
      checkInAt: null,
      checkOutAt: null,
      attendanceStatus: 'ABSENT',
      workedMinutes: 0,
      checkInState: 'NOT_CHECKED_IN',
    },
    requestedCheckInAt: '2026-12-17T04:00:00.000Z',
    requestedCheckOutAt: '2026-12-17T12:45:00.000Z',
    requestedStatus: 'PRESENT',
    reason: 'Worked remotely during sprint deployment; forgot to check in.',
    status: 'PENDING',
    reviewedByUid: null,
    reviewedByRole: null,
    reviewedAt: null,
    reviewReason: null,
    appliedSnapshot: null,
    createdAt: '2026-12-17T14:00:00.000Z',
    updatedAt: '2026-12-17T14:00:00.000Z',
  },
];

export const PREVIEW_LEAVE_BALANCES: LeaveBalanceDoc = {
  balanceId: 'bal-2026',
  tenantId: 'demo-preview-company',
  employeeId: 'EMP-1004',
  leaveYear: 2026,
  entitlements: {
    PL: { allocated: 18, used: 4, pending: 2, available: 12 },
    CL: { allocated: 8, used: 2, pending: 0, available: 6 },
    SL: { allocated: 10, used: 1, pending: 0, available: 9 },
    CO: { allocated: 2, used: 0, pending: 0, available: 2 },
  },
  updatedByUid: 'demo-hr',
  updatedAt: '2026-12-15T00:00:00.000Z',
};

export const PREVIEW_LEAVE_REQUESTS: LeaveRequestDoc[] = [
  {
    leaveId: 'lv-1',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1004',
    requesterUid: 'preview-employee',
    leaveType: 'PL',
    fromDate: '2026-12-23',
    toDate: '2026-12-24',
    dayUnit: 'FULL_DAY',
    halfDaySession: null,
    days: 2,
    leaveYear: 2026,
    reason: 'Family travel before holiday',
    status: 'PENDING',
    reviewedByUid: null,
    reviewedByRole: null,
    reviewedAt: null,
    reviewComment: null,
    cancelledByUid: null,
    cancelledAt: null,
    cancellationReason: null,
    idempotencyKey: 'demo-lv-1',
    createdAt: '2026-12-16T09:00:00.000Z',
    updatedAt: '2026-12-16T09:00:00.000Z',
  },
  {
    leaveId: 'lv-2',
    tenantId: 'demo-preview-company',
    employeeId: 'EMP-1006',
    requesterUid: 'preview-emp-6',
    leaveType: 'CL',
    fromDate: '2026-12-21',
    toDate: '2026-12-21',
    dayUnit: 'FULL_DAY',
    halfDaySession: null,
    days: 1,
    leaveYear: 2026,
    reason: 'Personal errand',
    status: 'APPROVED',
    reviewedByUid: 'preview-manager',
    reviewedByRole: 'MANAGER',
    reviewedAt: '2026-12-13T10:00:00.000Z',
    reviewComment: null,
    cancelledByUid: null,
    cancelledAt: null,
    cancellationReason: null,
    idempotencyKey: 'demo-lv-2',
    createdAt: '2026-12-12T09:00:00.000Z',
    updatedAt: '2026-12-13T10:00:00.000Z',
  },
];
