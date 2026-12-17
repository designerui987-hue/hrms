import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  buildListEmployeesQueryParams,
  getAccountLinkDisplay,
} from '../src/components/live/LiveEmployeeDirectoryPanel';

const panelSource = readFileSync(
  resolve(process.cwd(), 'src/components/live/LiveEmployeeDirectoryPanel.tsx'),
  'utf8'
);
const listEmployeesSource = readFileSync(
  resolve(process.cwd(), 'supabase/functions/listEmployees/index.ts'),
  'utf8'
);

test('getAccountLinkDisplay distinguishes true, false, and omitted (undefined) accountLinked', () => {
  assert.deepEqual(getAccountLinkDisplay(true), { label: 'LINKED', tone: 'ok' });
  assert.deepEqual(getAccountLinkDisplay(false), { label: 'UNINVITED', tone: 'muted' });
  assert.deepEqual(getAccountLinkDisplay(false, 'NOT INVITED'), {
    label: 'NOT INVITED',
    tone: 'muted',
  });
  assert.deepEqual(getAccountLinkDisplay(undefined), { label: 'RESTRICTED', tone: 'muted' });
  assert.deepEqual(getAccountLinkDisplay(undefined, 'NOT INVITED'), {
    label: 'RESTRICTED',
    tone: 'muted',
  });
});

test('LiveEmployeeDirectoryPanel never treats omitted accountLinked as uninvited', () => {
  assert.equal(panelSource.includes('selected.accountLinked === false && canInvite'), true);
  assert.equal(panelSource.includes('!selected.accountLinked'), false);
  assert.equal(panelSource.includes('getAccountLinkDisplay('), true);
});

test('buildListEmployeesQueryParams sends server-side filters/sort and resets cursor when omitted', () => {
  const initial = buildListEmployeesQueryParams({
    search: '  priya  ',
    department: 'Engineering',
    employmentStatus: 'ACTIVE',
    sortBy: 'joining_desc',
    pageSize: 25,
  });
  assert.deepEqual(initial, {
    search: 'priya',
    department: 'Engineering',
    employmentStatus: 'ACTIVE',
    sort: 'joining_desc',
    pageSize: 25,
  });
  assert.equal('cursor' in initial, false);

  const allReset = buildListEmployeesQueryParams({
    search: '   ',
    department: 'ALL',
    employmentStatus: 'ALL',
    sortBy: 'id_asc',
  });
  assert.deepEqual(allReset, {
    search: undefined,
    department: undefined,
    employmentStatus: undefined,
    sort: 'id_asc',
    pageSize: 25,
  });

  const nextPage = buildListEmployeesQueryParams({
    search: 'priya',
    department: 'Engineering',
    employmentStatus: 'ACTIVE',
    sortBy: 'name_desc',
    cursor: 'abc-cursor',
  });
  assert.equal(nextPage.cursor, 'abc-cursor');
  assert.equal(nextPage.sort, 'name_desc');
});

test('LiveEmployeeDirectoryPanel resets cursor on filter/sort changes and passes server-side params', () => {
  assert.equal(panelSource.includes('setNextCursor(null);'), true);
  assert.equal(panelSource.includes('setHasMore(false);'), true);
  assert.equal(
    panelSource.includes('}, [debouncedQuery, deptFilter, statusFilter, sortBy]);'),
    true
  );
  assert.equal(panelSource.includes('buildListEmployeesQueryParams({'), true);
});

test('listEmployees Edge Function validates sort, search, and cursor and gates accountLinked', () => {
  for (const mode of ['name_asc', 'name_desc', 'id_asc', 'joining_desc']) {
    assert.equal(listEmployeesSource.includes(`${mode}:`), true);
  }
  assert.equal(listEmployeesSource.includes("errorResponse('Invalid sort parameter.', 400)"), true);
  assert.equal(listEmployeesSource.includes("errorResponse('Invalid search parameter.', 400)"), true);
  assert.equal(listEmployeesSource.includes('escapePostgrestIlikePattern(search)'), true);
  assert.equal(listEmployeesSource.includes('parseKeysetCursor(body.cursor, sortCfg.cursorKind, sortField)'), true);
  assert.equal(listEmployeesSource.includes('if (isHr || isSelf)'), true);
  assert.equal(listEmployeesSource.includes('base.accountLinked = Boolean(row.user_uid);'), true);
});

test('listEmployees returns scope-complete, filter-independent departments metadata without PII', () => {
  assert.equal(listEmployeesSource.includes(".select('department')"), true);
  assert.equal(listEmployeesSource.includes('extractSortedDepartments('), true);
  assert.equal(listEmployeesSource.includes('departments,'), true);

  // Department metadata query must apply tenant + scope filters, not search/status/department/limit
  const deptSectionStart = listEmployeesSource.indexOf('let deptQuery = adminClient');
  const deptSectionEnd = listEmployeesSource.indexOf('if (department) query = query.eq');
  assert.equal(deptSectionStart > -1 && deptSectionEnd > deptSectionStart, true);
  const deptSection = listEmployeesSource.slice(deptSectionStart, deptSectionEnd);
  assert.equal(deptSection.includes(".eq('tenant_id', caller.tenantId)"), true);
  assert.equal(deptSection.includes("scope === 'self'"), true);
  assert.equal(deptSection.includes("scope === 'team'"), true);
  assert.equal(deptSection.includes('.limit('), false);
});

test('LiveEmployeeDirectoryPanel populates department filter from server metadata instead of loaded pages', () => {
  assert.equal(
    panelSource.includes('setDepartments(Array.isArray(res.departments) ? res.departments : []);'),
    true
  );
  assert.equal(panelSource.includes('knownDepartments'), false);
});
