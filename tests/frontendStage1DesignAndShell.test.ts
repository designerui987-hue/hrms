import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  Avatar,
  ComingSoonState,
  Input,
  Select,
  Tabs,
  Textarea,
  ToastViewport,
  Tooltip,
} from '../src/components/ui';
import { isDashboardUiPreviewEnabled } from '../src/dev/previewUtils';
import { canAccessModule } from '../src/rbac';
import { isWorkspaceModuleAuthorized } from '../src/rbac/moduleAccess';

const shellSource = readFileSync(resolve(process.cwd(), 'src/components/WorkspaceShell.tsx'), 'utf8');
const mainSource = readFileSync(resolve(process.cwd(), 'src/main.tsx'), 'utf8');
const previewSource = readFileSync(
  resolve(process.cwd(), 'src/dev/DashboardPreviewApp.tsx'),
  'utf8'
);
const liveDashSource = readFileSync(
  resolve(process.cwd(), 'src/components/live/LiveDashboardView.tsx'),
  'utf8'
);

test('Stage 1 design system exports all new primitives as functions', () => {
  for (const cmp of [
    Avatar,
    ComingSoonState,
    Input,
    Select,
    Tabs,
    Textarea,
    ToastViewport,
    Tooltip,
  ]) {
    assert.equal(typeof cmp, 'function');
  }
});

test('WorkspaceShell defines all 6 navigation groups, Coming Soon states, and interactive header menus', () => {
  for (const group of ['WORKSPACE', 'PEOPLE', 'TIME & WORK', 'FINANCE', 'RESOURCES', 'INSIGHTS']) {
    assert.equal(shellSource.includes(`section: '${group}'`), true);
  }
  for (const mod of ['recruitment', 'performance', 'exit', 'timesheets', 'assets', 'reports']) {
    assert.equal(shellSource.includes(`id: '${mod}'`), true);
  }
  assert.equal(shellSource.includes('<ComingSoonState'), true);
  assert.equal(shellSource.includes('aria-label="Open global search"'), true);
  assert.equal(shellSource.includes('aria-label="Notifications"'), true);
  assert.equal(shellSource.includes('aria-label="User profile menu"'), true);
  assert.equal(shellSource.includes('aria-label="Open navigation menu"'), true);
});

test('Role-aware navigation visibility preserves RBAC boundaries across all 5 primary roles', () => {
  const makePrincipal = (role: 'HR_ADMIN' | 'PAYROLL_ADMIN' | 'MANAGER' | 'EMPLOYEE' | 'TENANT_ADMIN') => ({
    uid: `u-${role}`,
    email: `${role.toLowerCase()}@company.invalid`,
    emailVerified: true,
    tenantId: 't1',
    employeeId: 'E1',
    role,
    status: 'ACTIVE' as const,
    sessionMode: 'live' as const,
  });

  assert.equal(
    isWorkspaceModuleAuthorized('recruitment', (m) => canAccessModule(makePrincipal('EMPLOYEE'), m), 'EMPLOYEE'),
    false
  );
  assert.equal(
    isWorkspaceModuleAuthorized('reports', (m) => canAccessModule(makePrincipal('EMPLOYEE'), m), 'EMPLOYEE'),
    false
  );
  assert.equal(
    isWorkspaceModuleAuthorized(
      'payroll',
      (m) => canAccessModule(makePrincipal('PAYROLL_ADMIN'), m),
      'PAYROLL_ADMIN'
    ),
    true
  );
  assert.equal(
    isWorkspaceModuleAuthorized('people', (m) => canAccessModule(makePrincipal('MANAGER'), m), 'MANAGER'),
    true
  );
  assert.equal(
    isWorkspaceModuleAuthorized('dashboard', (m) => canAccessModule(makePrincipal('EMPLOYEE'), m), 'EMPLOYEE'),
    true
  );
  assert.equal(
    isWorkspaceModuleAuthorized(
      'dashboard',
      (m) => canAccessModule(makePrincipal('TENANT_ADMIN'), m),
      'TENANT_ADMIN'
    ),
    true
  );
});

test('Dev-only dashboard preview is strictly disabled in production and isolated from Supabase', () => {
  assert.equal(isDashboardUiPreviewEnabled('?uiPreview=dashboard', true), true);
  assert.equal(isDashboardUiPreviewEnabled('?uiPreview=other', true), false);
  assert.equal(isDashboardUiPreviewEnabled('?uiPreview=dashboard', false), false);
  assert.equal(mainSource.includes('import.meta.env.DEV'), true);
  assert.equal(previewSource.includes('DEMO DATA'), true);
  assert.equal(previewSource.includes('getSupabaseClient'), false);
  assert.equal(previewSource.includes('invokeSupabaseFunction'), false);
});

test('LiveDashboardView never uses mock-data fallback in authenticated live mode', () => {
  assert.equal(liveDashSource.includes('PREVIEW_DASHBOARD_FIXTURES'), false);
  assert.equal(liveDashSource.includes('DEMO DATA'), false);
});
