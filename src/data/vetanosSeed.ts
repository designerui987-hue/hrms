import type { RoleCode } from '../rbac';

export type { RoleCode };
export type TenantId = string;

export type TaxRegime = 'NEW' | 'OLD';
export type EmployeeStatus = 'ACTIVE' | 'PROBATION' | 'ON_LEAVE';
export type AttendanceStatus = 'PRESENT' | 'LATE' | 'WFH' | 'ABSENT';
export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type LeaveTypeCode = 'PL' | 'CL' | 'SL' | 'CO';
export type PayrollStage = 'DRAFT' | 'CALCULATED' | 'REVIEWED' | 'LOCKED' | 'EXPORTED';

export interface LegalEntity {
  id: string;
  tenantId: TenantId;
  code: string;
  name: string;
  ptState: 'Karnataka' | 'Telangana' | 'Maharashtra';
  cin: string;
  pan: string;
  tan: string;
  pfCode: string;
  city: string;
}

export interface Persona {
  id: string;
  email: string;
  name: string;
  role: RoleCode;
  roleLabel: string;
  tenantId: TenantId;
  tenantName: string;
  employeeId?: string;
  summary: string;
}

export interface LeaveBalance {
  PL: number;
  CL: number;
  SL: number;
  CO: number;
}

export interface Employee {
  id: string;
  tenantId: TenantId;
  entityId: string;
  code: string;
  name: string;
  email: string;
  department: 'Platform Engineering' | 'Product & Design' | 'People & Culture' | 'Finance & Payroll';
  designation: string;
  managerId: string | null;
  location: string;
  joinDate: string;
  annualCtc: number;
  taxRegime: TaxRegime;
  pan: string;
  uan: string;
  bankLast4: string;
  status: EmployeeStatus;
  shift: 'General IST (09:30–18:30)' | 'Hybrid Flex (10:00–19:00)' | 'Product Core (09:00–18:00)';
  leaveBalance: LeaveBalance;
  avatarIndex: 0 | 1 | 2 | 3;
}

export interface AttendanceRecord {
  id: string;
  tenantId: TenantId;
  entityId: string;
  employeeId: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  workedHours: number;
  shift: string;
  status: AttendanceStatus;
  regularization?: {
    reason: string;
    requestedCheckIn: string;
    requestedCheckOut: string;
    status: ApprovalStatus;
  };
}

export interface LeaveRequest {
  id: string;
  tenantId: TenantId;
  entityId: string;
  employeeId: string;
  type: LeaveTypeCode;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: ApprovalStatus;
  appliedOn: string;
  decidedBy?: string;
}

export interface PublicHoliday {
  id: string;
  state: 'Karnataka' | 'Telangana' | 'Maharashtra' | 'National';
  date: string;
  name: string;
  day: string;
}

export type NotificationAudience = 'ADMIN_HR' | 'MANAGER' | 'PAYROLL' | 'EMPLOYEE';

export interface NotificationItem {
  id: string;
  tenantId: TenantId;
  title: string;
  detail: string;
  timestamp: string;
  read: boolean;
  audience: NotificationAudience;
  targetEmployeeId?: string;
  module: 'attendance' | 'leave' | 'payroll' | 'people';
}

export interface PayrollRunState {
  monthLabel: string;
  stage: PayrollStage;
  lopDaysByEmployee: Record<string, number>;
  lastUpdated: string;
}

export interface PayslipBreakdown {
  grossMonthly: number;
  basic: number;
  hra: number;
  specialAllowance: number;
  lopDeduction: number;
  epfEmployee: number;
  epfEmployer: number;
  esicEmployee: number;
  professionalTax: number;
  tdsMonthly: number;
  totalDeductions: number;
  netPay: number;
}

export const HALDEN_ASSETS = {
  skyFull:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_093712_934889a1-5507-486a-85e0-31c87bb725b2.png&w=2400&q=88',
  skySmall:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_093712_934889a1-5507-486a-85e0-31c87bb725b2.png&w=640&q=70',
  painting:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_093759_e422d95f-ccf0-42a4-ad64-da55c989689a.png&w=2400&q=88',
  hand:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_094238_0cb8b41c-6868-49d6-b48c-0012d95b2932.png&w=900&q=90',
  statues:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_094339_21b17037-cb1b-43e1-9e92-030a5e55fb67.png&w=1400&q=88',
  nightSky:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_094037_b5fcf34f-3245-4e3e-9e1d-9d2a2d441bf9.png&w=2400&q=88',
  avatars:
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261130_094139_ba6408ec-3977-49ad-bba9-e0e20f5f557a.png&w=200&q=85',
} as const;

export function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatINRCompact(amount: number): string {
  if (amount >= 10000000) {
    return `₹${(amount / 10000000).toFixed(2)} Cr`;
  }
  if (amount >= 100000) {
    return `₹${(amount / 100000).toFixed(2)} L`;
  }
  return formatINR(amount);
}
