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

export type DateFormatHint = 'AUTO' | 'DD/MM/YYYY' | 'MM/DD/YYYY';

export interface ParsedWorkbookResult {
  sheetName: string;
  rawHeaders: string[];
  rawRows: Array<Record<string, unknown>>;
  suggestedMapping: Partial<Record<BulkImportCanonicalField, string>>;
  fileChecksum: string;
  date1904: boolean;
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
const VALID_TYPES = new Set(['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN']);
const VALID_STATUSES = new Set(['ACTIVE', 'ON_LEAVE', 'INACTIVE', 'EXITED']);

const FIELD_SYNONYMS: Record<BulkImportCanonicalField, string[]> = {
  employeeCode: ['employee_code', 'employeecode', 'employee_id', 'employeeid', 'emp_code', 'empcode', 'code'],
  firstName: ['first_name', 'firstname', 'given_name', 'givenname'],
  lastName: ['last_name', 'lastname', 'surname', 'family_name', 'familyname'],
  workEmail: ['work_email', 'workemail', 'email', 'company_email', 'companyemail', 'official_email', 'officialemail'],
  department: ['department', 'dept'],
  designation: ['designation', 'title', 'job_title', 'jobtitle', 'role_title'],
  managerEmployeeCode: ['manager_employee_code', 'manageremployeecode', 'manager_id', 'managerid', 'manager_code', 'managercode'],
  joiningDate: ['joining_date', 'joiningdate', 'date_of_joining', 'dateofjoining', 'doj', 'start_date', 'startdate'],
  employmentType: ['employment_type', 'employmenttype', 'emp_type', 'emptype'],
  employmentStatus: ['employment_status', 'employmentstatus', 'status'],
  workLocation: ['work_location', 'worklocation', 'location', 'city', 'office'],
};

export function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= daysInMonth[month - 1];
}

function formatIsoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function normalizeExcelDateToIso(
  value: unknown,
  options?: { date1904?: boolean; dateFormatHint?: DateFormatHint }
): { ok: true; isoDate: string } | { ok: false; error: string } {
  const dateFormatHint = options?.dateFormatHint ?? 'AUTO';
  const date1904 = Boolean(options?.date1904);

  if (value === null || value === undefined) {
    return { ok: false, error: 'Missing joiningDate' };
  }

  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      return { ok: false, error: 'Invalid Date value for joiningDate' };
    }
    const useUtc =
      (value.getUTCHours() === 0 && value.getUTCMinutes() === 0 && value.getUTCSeconds() === 0) ||
      !(value.getHours() === 0 && value.getMinutes() === 0 && value.getSeconds() === 0);
    const y = useUtc ? value.getUTCFullYear() : value.getFullYear();
    const m = (useUtc ? value.getUTCMonth() : value.getMonth()) + 1;
    const d = useUtc ? value.getUTCDate() : value.getDate();
    if (!isValidCalendarDate(y, m, d)) {
      return { ok: false, error: 'Invalid calendar Date for joiningDate' };
    }
    return { ok: true, isoDate: formatIsoDate(y, m, d) };
  }

  if (typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()))) {
    const serial = typeof value === 'number' ? value : Number(value.trim());
    if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) {
      return { ok: false, error: `Invalid Excel serial date "${String(value)}" for joiningDate` };
    }
    const wholeDays = Math.floor(serial);
    if (!date1904 && wholeDays === 60) {
      // Excel 1900 date system treats serial 60 as non-existent 1900-02-29
      return { ok: false, error: `Invalid Excel serial date "${String(value)}" (1900-02-29 does not exist)` };
    }
    const baseMs = date1904
      ? Date.UTC(1904, 0, 1) + wholeDays * 86400000
      : Date.UTC(1899, 11, wholeDays < 60 ? 31 : 30) + wholeDays * 86400000;
    const dt = new Date(baseMs);
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    if (!isValidCalendarDate(y, m, d)) {
      return { ok: false, error: `Invalid Excel serial date "${String(value)}" for joiningDate` };
    }
    return { ok: true, isoDate: formatIsoDate(y, m, d) };
  }

  const str = String(value).trim();
  if (!str) {
    return { ok: false, error: 'Missing joiningDate' };
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(str);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { ok: false, error: `Invalid joiningDate "${str}"` };
    }
    return { ok: true, isoDate: formatIsoDate(y, m, d) };
  }

  // DD-MM-YYYY, DD/MM/YYYY, or MM/DD/YYYY
  const dmyMatch = /^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/.exec(str);
  if (dmyMatch) {
    const p1 = Number(dmyMatch[1]);
    const p2 = Number(dmyMatch[3]);
    const year = Number(dmyMatch[4]);

    let day: number;
    let month: number;

    if (dateFormatHint === 'DD/MM/YYYY') {
      day = p1;
      month = p2;
    } else if (dateFormatHint === 'MM/DD/YYYY') {
      month = p1;
      day = p2;
    } else {
      if (p1 > 12 && p2 <= 12) {
        day = p1;
        month = p2;
      } else if (p1 <= 12 && p2 > 12) {
        month = p1;
        day = p2;
      } else if (p1 <= 12 && p2 <= 12) {
        if (p1 === p2) {
          day = p1;
          month = p2;
        } else {
          return {
            ok: false,
            error: `Ambiguous joiningDate "${str}". Select DD/MM/YYYY or MM/DD/YYYY format, or use YYYY-MM-DD.`,
          };
        }
      } else {
        return { ok: false, error: `Invalid joiningDate "${str}"` };
      }
    }

    if (!isValidCalendarDate(year, month, day)) {
      return { ok: false, error: `Invalid calendar joiningDate "${str}"` };
    }
    return { ok: true, isoDate: formatIsoDate(year, month, day) };
  }

  return { ok: false, error: `Invalid joiningDate "${str}" (expected YYYY-MM-DD)` };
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

  const rawRows: Array<Record<string, unknown>> = [];
  for (let r = 1; r < matrix.length; r++) {
    const rowArr = matrix[r] ?? [];
    const obj: Record<string, unknown> = {};
    let hasValue = false;
    rawHeaders.forEach((h, idx) => {
      const cell = rowArr[idx];
      const strVal = cell instanceof Date ? cell.toISOString() : String(cell ?? '').trim();
      if (strVal) hasValue = true;
      obj[h] = cell instanceof Date || typeof cell === 'number' ? cell : String(cell ?? '').trim();
    });
    if (hasValue) {
      rawRows.push(obj);
    }
  }

  if (rawRows.length === 0) {
    throw new Error('No employee data rows found in worksheet.');
  }

  const suggestedMapping: Partial<Record<BulkImportCanonicalField, string>> = {};
  const usedHeaders = new Set<string>();
  for (const field of BULK_IMPORT_HEADERS) {
    const canonicalNorm = normalizeHeaderKey(field);
    const synonyms = FIELD_SYNONYMS[field];

    // Pass 1: exact normalized match to canonical field
    let match = rawHeaders.find(
      (h) => !usedHeaders.has(h) && normalizeHeaderKey(h) === canonicalNorm
    );
    // Pass 2: synonym match (handles underscores, spaces, camelCase)
    if (!match) {
      match = rawHeaders.find((h) => {
        if (usedHeaders.has(h)) return false;
        const norm = normalizeHeaderKey(h);
        const compact = norm.replace(/_/g, '');
        return synonyms.includes(norm) || synonyms.includes(compact);
      });
    }
    if (match) {
      suggestedMapping[field] = match;
      usedHeaders.add(match);
    }
  }

  return {
    sheetName: targetSheetName,
    rawHeaders,
    rawRows,
    suggestedMapping,
    fileChecksum: computeSimpleChecksum(buffer),
    date1904: Boolean(wb.Workbook?.WBProps?.date1904),
  };
}

export function validateMappedEmployeeRows(
  rawRows: Array<Record<string, unknown>>,
  mapping: Partial<Record<BulkImportCanonicalField, string>>,
  existingEmployees: Array<{ employeeId: string; workEmail: string }>,
  options?: { date1904?: boolean; dateFormatHint?: DateFormatHint }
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
    const getRaw = (field: BulkImportCanonicalField): unknown => {
      const col = mapping[field];
      return col ? raw[col] : '';
    };
    const getVal = (field: BulkImportCanonicalField) => {
      const val = getRaw(field);
      return val === null || val === undefined ? '' : String(val).trim();
    };

    const employeeCode = getVal('employeeCode').toUpperCase();
    const firstName = getVal('firstName');
    const lastName = getVal('lastName');
    const workEmail = getVal('workEmail').toLowerCase();
    const department = getVal('department');
    const designation = getVal('designation');
    const managerEmployeeCode = getVal('managerEmployeeCode').toUpperCase();
    const rawJoiningDate = getRaw('joiningDate');
    const dateResult = normalizeExcelDateToIso(rawJoiningDate, options);
    const joiningDate = dateResult.ok
      ? dateResult.isoDate
      : rawJoiningDate instanceof Date
        ? ''
        : String(rawJoiningDate ?? '').trim();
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

    if (!dateResult.ok) {
      errors.push(dateResult.error);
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
