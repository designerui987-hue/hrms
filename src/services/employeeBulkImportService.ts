import * as XLSX from 'xlsx';
import { invokeSupabaseFunction } from '../lib/supabase';

export const BULK_IMPORT_HEADERS = [
  'employeeCode',
  'firstName',
  'lastName',
  'workEmail',
  'department',
  'designation',
  'managerEmployeeCode',
  'joiningDate',
  'employmentType',
  'employmentStatus',
  'workLocation',
] as const;

export type BulkImportCanonicalField = (typeof BULK_IMPORT_HEADERS)[number];

export const MANDATORY_IMPORT_FIELDS: readonly BulkImportCanonicalField[] = [
  'employeeCode',
  'firstName',
  'lastName',
  'workEmail',
  'department',
  'designation',
  'joiningDate',
  'workLocation',
];

export interface SyntheticEmployeeImportRow {
  employeeCode: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  designation: string;
  managerEmployeeCode: string;
  joiningDate: string;
  employmentType: 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERN';
  employmentStatus: 'ACTIVE' | 'ON_LEAVE' | 'INACTIVE' | 'EXITED';
  workLocation: string;
}

/** 10 synthetic staging/test employee records matching VetanOS TASK 07.5 spec. */
export const SYNTHETIC_EMPLOYEE_IMPORT_ROWS: readonly SyntheticEmployeeImportRow[] = [
  {
    employeeCode: 'TEST-EMP-101',
    firstName: 'Aarav',
    lastName: 'Sharma',
    workEmail: 'aarav.sharma@vetanos-test.example',
    department: 'Engineering',
    designation: 'Engineering Manager',
    managerEmployeeCode: '',
    joiningDate: '2025-01-15',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Bengaluru',
  },
  {
    employeeCode: 'TEST-EMP-102',
    firstName: 'Diya',
    lastName: 'Nair',
    workEmail: 'diya.nair@vetanos-test.example',
    department: 'Engineering',
    designation: 'Senior Software Engineer',
    managerEmployeeCode: 'TEST-EMP-101',
    joiningDate: '2025-02-01',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Bengaluru',
  },
  {
    employeeCode: 'TEST-EMP-103',
    firstName: 'Rohan',
    lastName: 'Kulkarni',
    workEmail: 'rohan.kulkarni@vetanos-test.example',
    department: 'People Ops',
    designation: 'HR Business Partner',
    managerEmployeeCode: '',
    joiningDate: '2025-02-10',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Pune',
  },
  {
    employeeCode: 'TEST-EMP-104',
    firstName: 'Meera',
    lastName: 'Iyer',
    workEmail: 'meera.iyer@vetanos-test.example',
    department: 'Finance',
    designation: 'Payroll Specialist',
    managerEmployeeCode: '',
    joiningDate: '2025-03-01',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Chennai',
  },
  {
    employeeCode: 'TEST-EMP-105',
    firstName: 'Kabir',
    lastName: 'Verma',
    workEmail: 'kabir.verma@vetanos-test.example',
    department: 'Product',
    designation: 'Product Manager',
    managerEmployeeCode: 'TEST-EMP-101',
    joiningDate: '2025-03-15',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Mumbai',
  },
  {
    employeeCode: 'TEST-EMP-106',
    firstName: 'Ananya',
    lastName: 'Deshmukh',
    workEmail: 'ananya.deshmukh@vetanos-test.example',
    department: 'Design',
    designation: 'UX Designer',
    managerEmployeeCode: 'TEST-EMP-105',
    joiningDate: '2025-04-01',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Pune',
  },
  {
    employeeCode: 'TEST-EMP-107',
    firstName: 'Vikram',
    lastName: 'Reddy',
    workEmail: 'vikram.reddy@vetanos-test.example',
    department: 'Engineering',
    designation: 'QA Automation Engineer',
    managerEmployeeCode: 'TEST-EMP-101',
    joiningDate: '2025-04-20',
    employmentType: 'CONTRACT',
    employmentStatus: 'ACTIVE',
    workLocation: 'Hyderabad',
  },
  {
    employeeCode: 'TEST-EMP-108',
    firstName: 'Sneha',
    lastName: 'Patel',
    workEmail: 'sneha.patel@vetanos-test.example',
    department: 'Customer Success',
    designation: 'Implementation Lead',
    managerEmployeeCode: 'TEST-EMP-105',
    joiningDate: '2025-05-05',
    employmentType: 'FULL_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Ahmedabad',
  },
  {
    employeeCode: 'TEST-EMP-109',
    firstName: 'Arjun',
    lastName: 'Menon',
    workEmail: 'arjun.menon@vetanos-test.example',
    department: 'Engineering',
    designation: 'Software Engineering Intern',
    managerEmployeeCode: 'TEST-EMP-102',
    joiningDate: '2025-06-01',
    employmentType: 'INTERN',
    employmentStatus: 'ACTIVE',
    workLocation: 'Bengaluru',
  },
  {
    employeeCode: 'TEST-EMP-110',
    firstName: 'Pooja',
    lastName: 'Bhat',
    workEmail: 'pooja.bhat@vetanos-test.example',
    department: 'Finance',
    designation: 'Accounts Executive',
    managerEmployeeCode: 'TEST-EMP-104',
    joiningDate: '2025-06-15',
    employmentType: 'PART_TIME',
    employmentStatus: 'ACTIVE',
    workLocation: 'Bengaluru',
  },
];

export interface ParsedWorkbookResult {
  sheetName: string;
  rawHeaders: string[];
  rawRows: Array<Record<string, string>>;
  suggestedMapping: Partial<Record<BulkImportCanonicalField, string>>;
  fileChecksum: string;
}

export interface ValidatedImportRow {
  rowNumber: number;
  employeeCode: string;
  firstName: string;
  lastName: string;
  workEmail: string;
  department: string;
  designation: string;
  managerEmployeeCode: string;
  joiningDate: string;
  employmentType: string;
  employmentStatus: string;
  workLocation: string;
  errors: string[];
  isValid: boolean;
}

export interface BulkImportResponse {
  batchId: string | null;
  duplicateBatch: boolean;
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  totalRows: number;
  successCount: number;
  failedCount: number;
  rowErrors?: Array<{ rowNumber: number; employeeCode: string; workEmail: string; error: string }>;
  message?: string;
}

const DISALLOWED_HEADER_PATTERN = /password|passcode|pan|aadhaar|aadhar|bank|ifsc|accountnumber|ssn|secret/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_REGEX = /^[a-zA-Z0-9_-]{2,40}$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const VALID_TYPES = new Set(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN']);
const VALID_STATUSES = new Set(['ACTIVE', 'ON_LEAVE', 'INACTIVE', 'EXITED']);

const FIELD_SYNONYMS: Record<BulkImportCanonicalField, string[]> = {
  employeeCode: ['employeecode', 'employee_code', 'employeeid', 'employee_id', 'empcode', 'code'],
  firstName: ['firstname', 'first_name', 'givenname'],
  lastName: ['lastname', 'last_name', 'surname', 'familyname'],
  workEmail: ['workemail', 'work_email', 'email', 'companyemail', 'officialemail'],
  department: ['department', 'dept'],
  designation: ['designation', 'title', 'jobtitle', 'role_title'],
  managerEmployeeCode: ['manageremployeecode', 'manager_employee_code', 'managerid', 'manager_id', 'managercode'],
  joiningDate: ['joiningdate', 'joining_date', 'doj', 'startdate'],
  employmentType: ['employmenttype', 'employment_type', 'emptype'],
  employmentStatus: ['employmentstatus', 'employment_status', 'status'],
  workLocation: ['worklocation', 'work_location', 'location', 'city', 'office'],
};

function normalizeHeaderKey(header: string): string {
  return header.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

export function buildBulkImportTemplateWorkbook(includeSyntheticSample = true): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const importRows = includeSyntheticSample
    ? SYNTHETIC_EMPLOYEE_IMPORT_ROWS.map((r) => ({ ...r }))
    : [
        {
          employeeCode: 'EMP-1001',
          firstName: 'Sample',
          lastName: 'Employee',
          workEmail: 'sample.employee@company.com',
          department: 'Engineering',
          designation: 'Software Engineer',
          managerEmployeeCode: '',
          joiningDate: '2026-01-15',
          employmentType: 'FULL_TIME',
          employmentStatus: 'ACTIVE',
          workLocation: 'Bengaluru',
        },
      ];
  const importSheet = XLSX.utils.json_to_sheet(importRows, {
    header: [...BULK_IMPORT_HEADERS],
  });
  XLSX.utils.book_append_sheet(wb, importSheet, 'Employee_Import');

  const fieldGuideRows = [
    { Field: 'employeeCode', Mandatory: 'YES', Format: 'Alphanumeric/dash (2-40 chars)', Example: 'TEST-EMP-101', Notes: 'Unique within tenant' },
    { Field: 'firstName', Mandatory: 'YES', Format: 'Text (1-80 chars)', Example: 'Aarav', Notes: 'Legal or preferred first name' },
    { Field: 'lastName', Mandatory: 'YES', Format: 'Text (1-80 chars)', Example: 'Sharma', Notes: 'Family/last name' },
    { Field: 'workEmail', Mandatory: 'YES', Format: 'Company email', Example: 'aarav.sharma@vetanos-test.example', Notes: 'Unique within tenant' },
    { Field: 'department', Mandatory: 'YES', Format: 'Text', Example: 'Engineering', Notes: 'Department name' },
    { Field: 'designation', Mandatory: 'YES', Format: 'Text', Example: 'Engineering Manager', Notes: 'Job title' },
    { Field: 'managerEmployeeCode', Mandatory: 'NO', Format: 'Existing or in-batch employeeCode', Example: 'TEST-EMP-101', Notes: 'Leave blank for top-level' },
    { Field: 'joiningDate', Mandatory: 'YES', Format: 'YYYY-MM-DD', Example: '2025-01-15', Notes: 'ISO date' },
    { Field: 'employmentType', Mandatory: 'NO', Format: 'FULL_TIME | PART_TIME | CONTRACT | INTERN', Example: 'FULL_TIME', Notes: 'Defaults to FULL_TIME' },
    { Field: 'employmentStatus', Mandatory: 'NO', Format: 'ACTIVE | ON_LEAVE | INACTIVE | EXITED', Example: 'ACTIVE', Notes: 'Defaults to ACTIVE' },
    { Field: 'workLocation', Mandatory: 'YES', Format: 'City / Office', Example: 'Bengaluru', Notes: 'Primary work location' },
    { Field: 'SECURITY_NOTE', Mandatory: 'N/A', Format: 'Do NOT include passwords, PAN, Aadhaar, or bank details', Example: '-', Notes: 'Rejected by server if present' },
  ];
  const guideSheet = XLSX.utils.json_to_sheet(fieldGuideRows);
  XLSX.utils.book_append_sheet(wb, guideSheet, 'Field_Guide');

  const roleMatrixRows = [
    { Role: 'SUPER_ADMIN', Scope: 'Platform', PeopleBulkImport: 'YES (platform)', Payroll: 'YES (platform)', SelfService: 'YES' },
    { Role: 'TENANT_OWNER', Scope: 'Tenant', PeopleBulkImport: 'YES', Payroll: 'YES (Maker+Checker)', SelfService: 'YES' },
    { Role: 'TENANT_ADMIN', Scope: 'Tenant', PeopleBulkImport: 'YES', Payroll: 'NO (RBAC separation)', SelfService: 'YES' },
    { Role: 'HR_ADMIN', Scope: 'Tenant', PeopleBulkImport: 'YES', Payroll: 'NO', SelfService: 'YES' },
    { Role: 'HR_EXECUTIVE', Scope: 'Tenant', PeopleBulkImport: 'NO', Payroll: 'NO', SelfService: 'YES' },
    { Role: 'PAYROLL_ADMIN', Scope: 'Tenant', PeopleBulkImport: 'NO', Payroll: 'YES (Maker)', SelfService: 'YES' },
    { Role: 'PAYROLL_REVIEWER', Scope: 'Tenant', PeopleBulkImport: 'NO', Payroll: 'YES (Checker)', SelfService: 'YES' },
    { Role: 'MANAGER', Scope: 'Direct Reports', PeopleBulkImport: 'NO', Payroll: 'NO (Own Payslips)', SelfService: 'YES' },
    { Role: 'EMPLOYEE', Scope: 'Self', PeopleBulkImport: 'NO', Payroll: 'NO (Own Payslips)', SelfService: 'YES' },
  ];
  const roleSheet = XLSX.utils.json_to_sheet(roleMatrixRows);
  XLSX.utils.book_append_sheet(wb, roleSheet, 'Role_Screen_Test_Matrix');

  return wb;
}

export function downloadBulkImportTemplate(includeSyntheticSample = true): void {
  const wb = buildBulkImportTemplateWorkbook(includeSyntheticSample);
  XLSX.writeFile(wb, 'VetanOS_Employee_Bulk_Upload_Template.xlsx');
}

export function computeSimpleChecksum(data: ArrayBuffer | Uint8Array): string {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[i] + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `fnv-${(h1 >>> 0).toString(16).padStart(8, '0')}-${(h2 >>> 0).toString(16).padStart(8, '0')}-${bytes.length}`;
}

export function parseEmployeeExcelBuffer(buffer: ArrayBuffer): ParsedWorkbookResult {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const targetSheetName =
    wb.SheetNames.find((n) => n.toLowerCase() === 'employee_import') ?? wb.SheetNames[0];

  if (!targetSheetName) {
    throw new Error('Workbook contains no readable worksheets.');
  }

  const sheet = wb.Sheets[targetSheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  if (!matrix || matrix.length < 2) {
    throw new Error(`Worksheet "${targetSheetName}" must include a header row and at least one data row.`);
  }

  const rawHeaders = (matrix[0] ?? []).map((cell) => String(cell ?? '').trim()).filter(Boolean);
  if (rawHeaders.length === 0) {
    throw new Error('Header row is empty.');
  }

  const forbidden = rawHeaders.find((h) => DISALLOWED_HEADER_PATTERN.test(h));
  if (forbidden) {
    throw new Error(`Disallowed sensitive column "${forbidden}" detected. Remove passwords, PAN, Aadhaar, or bank columns before uploading.`);
  }

  const rawRows: Array<Record<string, string>> = [];
  for (let r = 1; r < matrix.length; r++) {
    const rowArr = matrix[r] ?? [];
    const obj: Record<string, string> = {};
    let hasValue = false;
    rawHeaders.forEach((h, idx) => {
      const val = String(rowArr[idx] ?? '').trim();
      if (val) hasValue = true;
      obj[h] = val;
    });
    if (hasValue) {
      rawRows.push(obj);
    }
  }

  if (rawRows.length === 0) {
    throw new Error('No employee data rows found in worksheet.');
  }

  const suggestedMapping: Partial<Record<BulkImportCanonicalField, string>> = {};
  for (const field of BULK_IMPORT_HEADERS) {
    const synonyms = FIELD_SYNONYMS[field];
    const match = rawHeaders.find((h) => {
      const norm = normalizeHeaderKey(h);
      return norm === field.toLowerCase() || synonyms.includes(norm.replace(/_/g, '')) || synonyms.includes(norm);
    });
    if (match) {
      suggestedMapping[field] = match;
    }
  }

  return {
    sheetName: targetSheetName,
    rawHeaders,
    rawRows,
    suggestedMapping,
    fileChecksum: computeSimpleChecksum(buffer),
  };
}

export function validateMappedEmployeeRows(
  rawRows: Array<Record<string, string>>,
  mapping: Partial<Record<BulkImportCanonicalField, string>>,
  existingEmployees: Array<{ employeeId: string; workEmail: string }>
): ValidatedImportRow[] {
  const existingCodes = new Set(existingEmployees.map((e) => e.employeeId.trim().toUpperCase()));
  const existingEmails = new Set(existingEmployees.map((e) => e.workEmail.trim().toLowerCase()));

  const batchCodes = new Set<string>();
  rawRows.forEach((r) => {
    const col = mapping.employeeCode;
    const code = col ? String(r[col] ?? '').trim().toUpperCase() : '';
    if (CODE_REGEX.test(code)) batchCodes.add(code);
  });

  const seenCodes = new Set<string>();
  const seenEmails = new Set<string>();

  return rawRows.map((raw, idx) => {
    const getVal = (field: BulkImportCanonicalField) => {
      const col = mapping[field];
      return col ? String(raw[col] ?? '').trim() : '';
    };

    const employeeCode = getVal('employeeCode').toUpperCase();
    const firstName = getVal('firstName');
    const lastName = getVal('lastName');
    const workEmail = getVal('workEmail').toLowerCase();
    const department = getVal('department');
    const designation = getVal('designation');
    const managerEmployeeCode = getVal('managerEmployeeCode').toUpperCase();
    const joiningDate = getVal('joiningDate');
    const employmentType = (getVal('employmentType') || 'FULL_TIME').toUpperCase();
    const employmentStatus = (getVal('employmentStatus') || 'ACTIVE').toUpperCase();
    const workLocation = getVal('workLocation');

    const errors: string[] = [];
    if (!employeeCode || !CODE_REGEX.test(employeeCode)) {
      errors.push('Invalid or missing employeeCode');
    } else if (existingCodes.has(employeeCode)) {
      errors.push(`employeeCode "${employeeCode}" already exists in tenant`);
    } else if (seenCodes.has(employeeCode)) {
      errors.push(`Duplicate employeeCode "${employeeCode}" in file`);
    }

    if (!firstName) errors.push('Missing firstName');
    if (!lastName) errors.push('Missing lastName');
    if (!department) errors.push('Missing department');
    if (!designation) errors.push('Missing designation');
    if (!workLocation) errors.push('Missing workLocation');

    if (!workEmail || !EMAIL_REGEX.test(workEmail)) {
      errors.push('Invalid or missing workEmail');
    } else if (existingEmails.has(workEmail)) {
      errors.push(`workEmail "${workEmail}" already exists in tenant`);
    } else if (seenEmails.has(workEmail)) {
      errors.push(`Duplicate workEmail "${workEmail}" in file`);
    }

    if (!ISO_DATE_REGEX.test(joiningDate) || Number.isNaN(Date.parse(joiningDate))) {
      errors.push('Invalid joiningDate (expected YYYY-MM-DD)');
    }
    if (!VALID_TYPES.has(employmentType)) {
      errors.push(`Invalid employmentType "${employmentType}"`);
    }
    if (!VALID_STATUSES.has(employmentStatus)) {
      errors.push(`Invalid employmentStatus "${employmentStatus}"`);
    }

    if (managerEmployeeCode) {
      if (managerEmployeeCode === employeeCode) {
        errors.push('Employee cannot report to themselves');
      } else if (!existingCodes.has(managerEmployeeCode) && !batchCodes.has(managerEmployeeCode)) {
        errors.push(`Manager "${managerEmployeeCode}" not found in tenant or file`);
      }
    }

    if (employeeCode) seenCodes.add(employeeCode);
    if (workEmail) seenEmails.add(workEmail);

    return {
      rowNumber: idx + 2,
      employeeCode,
      firstName,
      lastName,
      workEmail,
      department,
      designation,
      managerEmployeeCode,
      joiningDate,
      employmentType,
      employmentStatus,
      workLocation,
      errors,
      isValid: errors.length === 0,
    };
  });
}

export function downloadBulkImportErrorReport(rows: ValidatedImportRow[]): void {
  const invalidRows = rows.filter((r) => !r.isValid);
  const reportRows = invalidRows.map((r) => ({
    rowNumber: r.rowNumber,
    employeeCode: r.employeeCode,
    firstName: r.firstName,
    lastName: r.lastName,
    workEmail: r.workEmail,
    errors: r.errors.join('; '),
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(reportRows);
  XLSX.utils.book_append_sheet(wb, ws, 'Import_Errors');
  XLSX.writeFile(wb, 'VetanOS_Bulk_Import_Error_Report.xlsx');
}

export async function callBulkImportEmployees(params: {
  fileName: string;
  fileChecksum: string;
  rows: ValidatedImportRow[];
}): Promise<BulkImportResponse> {
  return invokeSupabaseFunction<Record<string, unknown>, BulkImportResponse>('bulkImportEmployees', {
    fileName: params.fileName,
    fileChecksum: params.fileChecksum,
    rows: params.rows.map((r) => ({
      rowNumber: r.rowNumber,
      employeeCode: r.employeeCode,
      firstName: r.firstName,
      lastName: r.lastName,
      workEmail: r.workEmail,
      department: r.department,
      designation: r.designation,
      managerEmployeeCode: r.managerEmployeeCode || null,
      joiningDate: r.joiningDate,
      employmentType: r.employmentType,
      employmentStatus: r.employmentStatus,
      workLocation: r.workLocation,
    })),
  });
}
