import type { RoleCode } from '../data/vetanosSeed';
import type {
  EmployeeDirectoryDto,
  EmploymentStatus,
  EmploymentType,
} from './employeeMasterService';

export type Stage2SortField =
  | 'name_asc'
  | 'name_desc'
  | 'id_asc'
  | 'joining_desc'
  | 'department_asc';

export type WorkMode = 'OFFICE' | 'HYBRID' | 'REMOTE';

export interface EmployeeWizardDraft {
  // Step 1: Personal
  firstName: string;
  middleName: string;
  lastName: string;
  preferredName: string;
  dateOfBirth: string;
  gender: string;
  workEmail: string;
  personalEmail: string;
  phone: string;
  address: string;
  emergencyContact: string;
  // Step 2: Employment
  employeeId: string;
  department: string;
  designation: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  joiningDate: string;
  probationEndDate: string;
  workLocation: string;
  workMode: WorkMode;
  managerId: string;
  shift: string;
  legalEntity: string;
  // Step 3: Compensation overview (authorized roles only)
  annualCtcDisplay: string;
  currency: string;
  compensationEffectiveDate: string;
  // Step 4: Access & onboarding
  createLoginAccount: boolean;
  inviteRole: RoleCode;
}

export function createEmptyWizardDraft(defaultRole: RoleCode = 'EMPLOYEE'): EmployeeWizardDraft {
  return {
    firstName: '',
    middleName: '',
    lastName: '',
    preferredName: '',
    dateOfBirth: '',
    gender: '',
    workEmail: '',
    personalEmail: '',
    phone: '',
    address: '',
    emergencyContact: '',
    employeeId: '',
    department: '',
    designation: '',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    joiningDate: '',
    probationEndDate: '',
    workLocation: '',
    workMode: 'HYBRID',
    managerId: '',
    shift: 'IST General (09:30–18:30)',
    legalEntity: 'VetanOS India Pvt. Ltd.',
    annualCtcDisplay: '',
    currency: 'INR',
    compensationEffectiveDate: '',
    createLoginAccount: true,
    inviteRole: defaultRole,
  };
}

export interface WizardValidationResult {
  errors: Partial<Record<keyof EmployeeWizardDraft, string>>;
  warnings: string[];
  isValid: boolean;
}

export function validateEmployeeWizardStep(
  step: 1 | 2 | 3 | 4 | 5,
  draft: EmployeeWizardDraft,
  existingEmployees: ReadonlyArray<{ employeeId: string; workEmail: string }> = []
): WizardValidationResult {
  const errors: Partial<Record<keyof EmployeeWizardDraft, string>> = {};
  const warnings: string[] = [];

  if (step === 1 || step === 5) {
    if (!draft.firstName.trim()) errors.firstName = 'First name is required.';
    if (!draft.lastName.trim()) errors.lastName = 'Last name is required.';
    const email = draft.workEmail.trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.workEmail = 'A valid company work email is required.';
    } else if (existingEmployees.some((e) => e.workEmail.trim().toLowerCase() === email)) {
      warnings.push(`Work email "${email}" already exists in this directory.`);
    }
    if (
      draft.personalEmail.trim() &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.personalEmail.trim())
    ) {
      errors.personalEmail = 'Personal email format is invalid.';
    }
  }

  if (step === 2 || step === 5) {
    const empId = draft.employeeId.trim();
    if (empId && !/^[a-zA-Z0-9_-]{1,64}$/.test(empId)) {
      errors.employeeId = 'Employee ID may contain only letters, numbers, underscores, and hyphens.';
    } else if (
      empId &&
      existingEmployees.some((e) => e.employeeId.trim().toLowerCase() === empId.toLowerCase())
    ) {
      warnings.push(`Employee ID "${empId}" already exists in this directory.`);
    }
    if (!draft.department.trim()) errors.department = 'Department is required.';
    if (!draft.designation.trim()) errors.designation = 'Designation is required.';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.joiningDate.trim())) {
      errors.joiningDate = 'Joining date is required (YYYY-MM-DD).';
    }
    if (!draft.workLocation.trim()) errors.workLocation = 'Work location is required.';
  }

  if (step === 3 || step === 5) {
    if (draft.annualCtcDisplay.trim() && Number.isNaN(Number(draft.annualCtcDisplay.trim()))) {
      errors.annualCtcDisplay = 'Enter a numeric annual compensation amount.';
    }
  }

  return {
    errors,
    warnings,
    isValid: Object.keys(errors).length === 0,
  };
}

export interface DirectoryFilterParams {
  query?: string;
  department?: string;
  location?: string;
  employmentStatus?: EmploymentStatus | 'ALL';
  employmentType?: EmploymentType | 'ALL';
  managerId?: string;
  joiningFrom?: string;
  joiningTo?: string;
  sortBy?: Stage2SortField;
}

export function filterAndSortDirectoryAdvanced(
  employees: readonly EmployeeDirectoryDto[],
  params: DirectoryFilterParams
): EmployeeDirectoryDto[] {
  const q = (params.query ?? '').trim().toLowerCase();
  const dept = params.department && params.department !== 'ALL' ? params.department : null;
  const loc = params.location && params.location !== 'ALL' ? params.location : null;
  const status =
    params.employmentStatus && params.employmentStatus !== 'ALL' ? params.employmentStatus : null;
  const empType =
    params.employmentType && params.employmentType !== 'ALL' ? params.employmentType : null;
  const mgr = params.managerId && params.managerId !== 'ALL' ? params.managerId : null;
  const from = (params.joiningFrom ?? '').trim();
  const to = (params.joiningTo ?? '').trim();

  const filtered = employees.filter((e) => {
    if (dept && e.department !== dept) return false;
    if (loc && e.workLocation !== loc) return false;
    if (status && e.employmentStatus !== status) return false;
    if (empType && e.employmentType !== empType) return false;
    if (mgr && (e.managerId ?? '') !== mgr) return false;
    if (from && e.joiningDate < from) return false;
    if (to && e.joiningDate > to) return false;
    if (!q) return true;
    return (
      e.displayName.toLowerCase().includes(q) ||
      e.employeeId.toLowerCase().includes(q) ||
      e.workEmail.toLowerCase().includes(q) ||
      e.designation.toLowerCase().includes(q) ||
      e.department.toLowerCase().includes(q)
    );
  });

  const sortBy = params.sortBy ?? 'name_asc';
  return [...filtered].sort((a, b) => {
    if (sortBy === 'name_desc') {
      const cmp = b.displayName.localeCompare(a.displayName);
      return cmp !== 0 ? cmp : a.employeeId.localeCompare(b.employeeId);
    }
    if (sortBy === 'id_asc') {
      return a.employeeId.localeCompare(b.employeeId);
    }
    if (sortBy === 'joining_desc') {
      const cmp = b.joiningDate.localeCompare(a.joiningDate);
      return cmp !== 0 ? cmp : a.employeeId.localeCompare(b.employeeId);
    }
    if (sortBy === 'department_asc') {
      const cmp = a.department.localeCompare(b.department);
      return cmp !== 0 ? cmp : a.displayName.localeCompare(b.displayName);
    }
    const cmp = a.displayName.localeCompare(b.displayName);
    return cmp !== 0 ? cmp : a.employeeId.localeCompare(b.employeeId);
  });
}

export function computeEmployeeOverviewMetrics(
  employees: readonly EmployeeDirectoryDto[],
  pendingInvitations = 0,
  currentMonthPrefix?: string
) {
  const month =
    currentMonthPrefix ?? new Date().toISOString().slice(0, 7);
  const deptMap = new Map<string, number>();
  const typeMap = new Map<string, number>();

  let activeEmployees = 0;
  let newJoinersThisMonth = 0;
  let onProbation = 0;
  let onNotice = 0;

  for (const e of employees) {
    if (e.employmentStatus === 'ACTIVE') activeEmployees += 1;
    if (e.employmentStatus === 'PROBATION') onProbation += 1;
    if (e.employmentStatus === 'ON_NOTICE') onNotice += 1;
    if (e.joiningDate.startsWith(month)) newJoinersThisMonth += 1;

    deptMap.set(e.department, (deptMap.get(e.department) ?? 0) + 1);
    typeMap.set(e.employmentType, (typeMap.get(e.employmentType) ?? 0) + 1);
  }

  return {
    totalEmployees: employees.length,
    activeEmployees,
    newJoinersThisMonth,
    onProbation,
    onNotice,
    pendingInvitations,
    departmentBreakdown: Array.from(deptMap.entries())
      .map(([department, count]) => ({ department, count }))
      .sort((a, b) => b.count - a.count),
    employmentTypeBreakdown: Array.from(typeMap.entries())
      .map(([type, count]) => ({ type, count }))
      .sort((a, b) => b.count - a.count),
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates a CSV containing ONLY directory-safe, role-authorized fields.
 * Never exports PAN, bank details, emergency contacts, or personal addresses.
 */
export function buildAuthorizedEmployeeCsv(
  employees: readonly EmployeeDirectoryDto[],
  callerRole: RoleCode
): string {
  const canSeeAccountLink =
    callerRole === 'TENANT_OWNER' ||
    callerRole === 'TENANT_ADMIN' ||
    callerRole === 'HR_ADMIN' ||
    callerRole === 'HR_EXECUTIVE';
  const canSeeManager = callerRole !== 'PAYROLL_ADMIN' && callerRole !== 'PAYROLL_REVIEWER';

  const headers = [
    'Employee ID',
    'Name',
    'Work Email',
    'Department',
    'Designation',
    ...(canSeeManager ? ['Reporting Manager ID'] : []),
    'Location',
    'Joining Date',
    'Employment Type',
    'Employment Status',
    ...(canSeeAccountLink ? ['Account Link'] : []),
  ];

  const rows = employees.map((e) =>
    [
      e.employeeId,
      e.displayName,
      e.workEmail,
      e.department,
      e.designation,
      ...(canSeeManager ? [e.managerId ?? ''] : []),
      e.workLocation,
      e.joiningDate,
      e.employmentType,
      e.employmentStatus,
      ...(canSeeAccountLink
        ? [e.accountLinked === true ? 'LINKED' : e.accountLinked === false ? 'UNINVITED' : 'RESTRICTED']
        : []),
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\n');
}

export interface OrgNode {
  employee: EmployeeDirectoryDto;
  reports: OrgNode[];
}

export function buildOrgHierarchy(
  employees: readonly EmployeeDirectoryDto[],
  searchQuery = ''
): {
  roots: OrgNode[];
  missingManagerEmployees: EmployeeDirectoryDto[];
  departmentCounts: Array<{ department: string; count: number }>;
} {
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? employees.filter(
        (e) =>
          e.displayName.toLowerCase().includes(q) ||
          e.employeeId.toLowerCase().includes(q) ||
          e.department.toLowerCase().includes(q) ||
          e.designation.toLowerCase().includes(q)
      )
    : employees;

  const byId = new Map<string, OrgNode>();
  for (const emp of filtered) {
    byId.set(emp.employeeId, { employee: emp, reports: [] });
  }

  const roots: OrgNode[] = [];
  const missingManagerEmployees: EmployeeDirectoryDto[] = [];
  const deptCounts = new Map<string, number>();

  for (const emp of filtered) {
    deptCounts.set(emp.department, (deptCounts.get(emp.department) ?? 0) + 1);
    const node = byId.get(emp.employeeId)!;
    const mgrId = emp.managerId?.trim();
    if (!mgrId) {
      missingManagerEmployees.push(emp);
      roots.push(node);
    } else if (byId.has(mgrId) && mgrId !== emp.employeeId) {
      byId.get(mgrId)!.reports.push(node);
    } else {
      roots.push(node);
    }
  }

  return {
    roots,
    missingManagerEmployees,
    departmentCounts: Array.from(deptCounts.entries())
      .map(([department, count]) => ({ department, count }))
      .sort((a, b) => b.count - a.count),
  };
}

export const EMPLOYEE_CSV_TEMPLATE = [
  'employee_id,first_name,last_name,work_email,department,designation,joining_date,employment_type,employment_status,work_location,manager_id',
  'EMP-2001,Aarav,Sharma,aarav.sharma@company.invalid,Engineering,Senior Software Engineer,2026-12-01,FULL_TIME,ACTIVE,Bengaluru,EMP-1001',
  'EMP-2002,Diya,Patel,diya.patel@company.invalid,Product & Design,Product Designer,2026-12-05,FULL_TIME,PROBATION,Bengaluru,EMP-1002',
].join('\n');

export interface ParsedCsvImportRow {
  rowNumber: number;
  employeeId: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  designation: string;
  joiningDate: string;
  employmentType: EmploymentType;
  employmentStatus: EmploymentStatus;
  workLocation: string;
  managerId: string;
  errors: string[];
  isValid: boolean;
}

export function parseEmployeeCsvText(
  csvText: string,
  existingEmployees: ReadonlyArray<{ employeeId: string; workEmail: string }>
): { headers: string[]; rows: ParsedCsvImportRow[] } {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return { headers: [], rows: [] };
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const idx = (name: string) => headers.indexOf(name);

  const seenIds = new Set<string>(existingEmployees.map((e) => e.employeeId.trim().toLowerCase()));
  const seenEmails = new Set<string>(existingEmployees.map((e) => e.workEmail.trim().toLowerCase()));

  const rows: ParsedCsvImportRow[] = lines.slice(1).map((line, i) => {
    const cols = line.split(',').map((c) => c.trim());
    const get = (name: string) => {
      const colIdx = idx(name);
      return colIdx >= 0 ? (cols[colIdx] ?? '') : '';
    };

    const employeeId = get('employee_id');
    const firstName = get('first_name');
    const lastName = get('last_name');
    const workEmail = get('work_email').toLowerCase();
    const department = get('department');
    const designation = get('designation');
    const joiningDate = get('joining_date');
    const employmentType = (get('employment_type') || 'FULL_TIME') as EmploymentType;
    const employmentStatus = (get('employment_status') || 'ACTIVE') as EmploymentStatus;
    const workLocation = get('work_location');
    const managerId = get('manager_id');

    const errors: string[] = [];
    if (!firstName) errors.push('Missing first_name');
    if (!lastName) errors.push('Missing last_name');
    if (!workEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail)) {
      errors.push('Invalid work_email');
    } else if (seenEmails.has(workEmail)) {
      errors.push(`Duplicate work_email: ${workEmail}`);
    } else {
      seenEmails.add(workEmail);
    }

    if (employeeId) {
      if (seenIds.has(employeeId.toLowerCase())) {
        errors.push(`Duplicate employee_id: ${employeeId}`);
      } else {
        seenIds.add(employeeId.toLowerCase());
      }
    }

    if (!department) errors.push('Missing department');
    if (!designation) errors.push('Missing designation');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(joiningDate)) errors.push('Invalid joining_date (YYYY-MM-DD)');
    if (!workLocation) errors.push('Missing work_location');

    return {
      rowNumber: i + 2,
      employeeId,
      firstName,
      lastName,
      workEmail,
      department,
      designation,
      joiningDate,
      employmentType,
      employmentStatus,
      workLocation,
      managerId,
      errors,
      isValid: errors.length === 0,
    };
  });

  return { headers, rows };
}
