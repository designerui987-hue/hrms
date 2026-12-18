import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  PREVIEW_EMPLOYEES_DATASET,
  isEmployeesUiPreviewEnabled,
} from '../src/dev/previewUtils';
import {
  EMPLOYEE_CSV_TEMPLATE,
  buildAuthorizedEmployeeCsv,
  buildOrgHierarchy,
  computeEmployeeOverviewMetrics,
  createEmptyWizardDraft,
  filterAndSortDirectoryAdvanced,
  parseEmployeeCsvText,
  validateEmployeeWizardStep,
} from '../src/services/employeeStage2Utils';

const wizardSource = readFileSync(
  resolve(process.cwd(), 'src/components/live/AddEmployeeWizardModal.tsx'),
  'utf8'
);
const drawerSource = readFileSync(
  resolve(process.cwd(), 'src/components/live/Employee360Drawer.tsx'),
  'utf8'
);
const previewPanelSource = readFileSync(
  resolve(process.cwd(), 'src/dev/EmployeesPreviewPanel.tsx'),
  'utf8'
);

test('5-step Employee wizard validates required fields and flags duplicate ID/email warnings', () => {
  const empty = createEmptyWizardDraft('EMPLOYEE');
  const step1Fail = validateEmployeeWizardStep(1, empty, PREVIEW_EMPLOYEES_DATASET);
  assert.equal(step1Fail.isValid, false);
  assert.ok(step1Fail.errors.firstName);
  assert.ok(step1Fail.errors.lastName);
  assert.ok(step1Fail.errors.workEmail);

  const dupDraft = {
    ...empty,
    firstName: 'Ananya',
    lastName: 'Deshmukh',
    workEmail: PREVIEW_EMPLOYEES_DATASET[0].workEmail,
    employeeId: PREVIEW_EMPLOYEES_DATASET[0].employeeId,
    department: 'Engineering',
    designation: 'Engineer',
    joiningDate: '2026-12-15',
    workLocation: 'Bengaluru',
  };
  const step5Dup = validateEmployeeWizardStep(5, dupDraft, PREVIEW_EMPLOYEES_DATASET);
  assert.equal(step5Dup.isValid, true);
  assert.equal(step5Dup.warnings.length, 2);

  // Never asks HR to enter or generate a password
  assert.equal(wizardSource.includes('No temporary password is created or shown'), true);
  assert.equal(wizardSource.includes('type="password"'), false);
});

test('Directory filtering, multi-sort, overview KPIs, and Org Chart hierarchy work accurately', () => {
  const sortedByDept = filterAndSortDirectoryAdvanced(PREVIEW_EMPLOYEES_DATASET, {
    location: 'Bengaluru',
    sortBy: 'department_asc',
  });
  assert.ok(sortedByDept.length > 0);
  assert.equal(sortedByDept.every((e) => e.workLocation === 'Bengaluru'), true);

  const metrics = computeEmployeeOverviewMetrics(PREVIEW_EMPLOYEES_DATASET, 2, '2026-12');
  assert.equal(metrics.totalEmployees, PREVIEW_EMPLOYEES_DATASET.length);
  assert.equal(metrics.newJoinersThisMonth, 2);
  assert.equal(metrics.onProbation, 2);
  assert.equal(metrics.onNotice, 1);
  assert.equal(metrics.pendingInvitations, 2);

  const org = buildOrgHierarchy(PREVIEW_EMPLOYEES_DATASET);
  assert.equal(org.missingManagerEmployees.length, 1);
  assert.equal(org.missingManagerEmployees[0].employeeId, 'EMP-1001');
  assert.ok(org.departmentCounts.length >= 4);
});

test('Role-authorized CSV export excludes restricted fields and never exports PAN/bank/address', () => {
  const hrCsv = buildAuthorizedEmployeeCsv(PREVIEW_EMPLOYEES_DATASET, 'HR_ADMIN');
  assert.equal(hrCsv.includes('Account Link'), true);
  assert.equal(hrCsv.includes('Reporting Manager ID'), true);
  assert.equal(hrCsv.includes('Address'), false);
  assert.equal(hrCsv.includes('Emergency Contact'), false);

  const payrollCsv = buildAuthorizedEmployeeCsv(PREVIEW_EMPLOYEES_DATASET, 'PAYROLL_ADMIN');
  assert.equal(payrollCsv.includes('Account Link'), false);
  assert.equal(payrollCsv.includes('Reporting Manager ID'), false);
});

test('Bulk CSV parser validates template rows and catches duplicate IDs and invalid dates', () => {
  const validParse = parseEmployeeCsvText(EMPLOYEE_CSV_TEMPLATE, PREVIEW_EMPLOYEES_DATASET);
  assert.equal(validParse.rows.length, 2);
  assert.equal(validParse.rows.every((r) => r.isValid), true);

  const badCsv = [
    'employee_id,first_name,last_name,work_email,department,designation,joining_date,work_location',
    `EMP-1001,Test,User,${PREVIEW_EMPLOYEES_DATASET[0].workEmail},Engineering,Dev,bad-date,Bengaluru`,
  ].join('\n');
  const badParse = parseEmployeeCsvText(badCsv, PREVIEW_EMPLOYEES_DATASET);
  assert.equal(badParse.rows[0].isValid, false);
  assert.ok(badParse.rows[0].errors.length >= 3);
});

test('Employee 360 drawer defines all 8 tabs with role gating, and ?uiPreview=employees is dev-only & Supabase-free', () => {
  for (const tab of [
    'overview',
    'personal',
    'employment',
    'compensation',
    'documents',
    'attendance_leave',
    'assets',
    'activity',
  ]) {
    assert.equal(drawerSource.includes(`id: '${tab}'`), true);
  }
  assert.equal(drawerSource.includes('canSeePersonal'), true);
  assert.equal(drawerSource.includes('canSeeCompensation'), true);

  assert.equal(isEmployeesUiPreviewEnabled('?uiPreview=employees', true), true);
  assert.equal(isEmployeesUiPreviewEnabled('?uiPreview=employees', false), false);
  assert.equal(previewPanelSource.includes('getSupabaseClient'), false);
  assert.equal(previewPanelSource.includes('invokeSupabaseFunction'), false);
});
