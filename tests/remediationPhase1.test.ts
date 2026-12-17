import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { roleHasPermission } from '../functions/src/rbac';
import {
  encodeAuditCursor,
  paginateAuditRows,
  parseAuditCursor,
} from '../supabase/functions/_shared/auditCursor';
import {
  isPayrollMakerRole,
  isPayrollReviewerRole,
} from '../supabase/functions/_shared/payrollMappers';

describe('VetanOS Remediation Phase 1 — Security, Pagination & RLS Regression Suite', () => {
  it('1. Enforces strict platform vs. tenant role separation in _shared/auth.ts', () => {
    const authSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/_shared/auth.ts'),
      'utf8'
    );

    const isHrBlock =
      authSrc.match(/export function isHrOrAdmin[\s\S]*?\n\}/)?.[0] ?? '';
    const isOwnerBlock =
      authSrc.match(/export function isTenantOwnerOrAdmin[\s\S]*?\n\}/)?.[0] ?? '';
    const assignBlock =
      authSrc.match(/const TENANT_ASSIGNABLE_ROLES[\s\S]*?export function canCallerAssignRole[\s\S]*?\n\}/)?.[0] ?? '';

    assert.ok(isHrBlock.length > 0 && isOwnerBlock.length > 0 && assignBlock.length > 0);
    assert.doesNotMatch(isHrBlock, /SUPER_ADMIN/);
    assert.doesNotMatch(isOwnerBlock, /SUPER_ADMIN/);
    assert.match(assignBlock, /if \(targetRole === 'SUPER_ADMIN'\) return false/);
    assert.doesNotMatch(assignBlock, /SUPER_ADMIN:\s*SUPPORTED_ROLES/);
    assert.match(authSrc, /export function isPlatformSuperAdmin/);
  });

  it('2. Verifies tenant role boundaries, payroll Maker-Checker, and cross-tenant isolation', () => {
    // 5 primary tenant roles
    assert.equal(roleHasPermission('TENANT_OWNER', 'administration.provision_users'), true);
    assert.equal(roleHasPermission('HR_ADMIN', 'people.create'), true);
    assert.equal(roleHasPermission('HR_ADMIN', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.prepare'), true);
    assert.equal(roleHasPermission('PAYROLL_ADMIN', 'payroll.approve'), false);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.approve'), true);
    assert.equal(roleHasPermission('PAYROLL_REVIEWER', 'payroll.prepare'), false);
    assert.equal(roleHasPermission('MANAGER', 'leave.approve'), true);
    assert.equal(roleHasPermission('MANAGER', 'payroll.view_all'), false);
    assert.equal(roleHasPermission('EMPLOYEE', 'payroll.view_own'), true);
    assert.equal(roleHasPermission('EMPLOYEE', 'people.create'), false);

    // Platform SUPER_ADMIN excluded from tenant payroll maker/reviewer
    assert.equal(isPayrollMakerRole('SUPER_ADMIN'), false);
    assert.equal(isPayrollReviewerRole('SUPER_ADMIN'), false);

    // Cross-tenant & Maker/Checker enforcement in Edge Functions
    const reviewSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/reviewPayrollRun/index.ts'),
      'utf8'
    );
    assert.match(reviewSrc, /rpc_review_payroll_run/);
    assert.match(reviewSrc, /MAKER_CHECKER_VIOLATION/);
  });

  it('3. Audit log keyset cursor pagination encodes, validates, rejects malformed cursors, and paginates deterministically', () => {
    const c1 = encodeAuditCursor('2026-12-17T10:00:00.000Z', 'evt_100');
    const parsed = parseAuditCursor(c1);
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.cursor.occurredAt, '2026-12-17T10:00:00.000Z');
      assert.equal(parsed.cursor.eventId, 'evt_100');
    }

    assert.equal(parseAuditCursor('bad-cursor').ok, false);
    assert.equal(parseAuditCursor('not-a-date::evt_1').ok, false);
    assert.equal(parseAuditCursor('2026-12-17T10:00:00Z::bad id;drop table').ok, false);
    assert.equal(parseAuditCursor(12345).ok, false);

    const page1Rows = [
      { occurred_at: '2026-12-17T10:03:00Z', event_id: 'evt_3' },
      { occurred_at: '2026-12-17T10:02:00Z', event_id: 'evt_2' },
      { occurred_at: '2026-12-17T10:01:00Z', event_id: 'evt_1' },
    ];
    const p1 = paginateAuditRows(page1Rows, 2);
    assert.equal(p1.items.length, 2);
    assert.equal(p1.hasMore, true);
    assert.equal(p1.nextCursor, '2026-12-17T10:02:00Z::evt_2');

    const p2 = paginateAuditRows([page1Rows[2]], 2);
    assert.equal(p2.items.length, 1);
    assert.equal(p2.hasMore, false);
    assert.equal(p2.nextCursor, null);

    const listAuditSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/functions/listAuditLogs/index.ts'),
      'utf8'
    );
    assert.match(listAuditSrc, /parseAuditCursor/);
    assert.match(listAuditSrc, /paginateAuditRows/);
    assert.match(listAuditSrc, /\.order\('event_id', \{ ascending: false \}\)/);
    assert.match(listAuditSrc, /\.eq\('tenant_id', caller\.tenantId\)/);
  });

  it('4. Payroll RLS remediation migration splits FOR ALL write policies into INSERT/UPDATE/DELETE', () => {
    const sql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261217133000_fix_payroll_rls_policies.sql'),
      'utf8'
    );
    assert.match(sql, /drop policy if exists salary_components_payroll_write/i);
    assert.match(sql, /drop policy if exists salary_templates_payroll_write/i);
    assert.match(sql, /for insert to authenticated/i);
    assert.match(sql, /for update to authenticated/i);
    assert.match(sql, /for delete to authenticated/i);
    assert.match(sql, /private\.is_payroll_or_owner\(tenant_id\)/i);
  });

  it('5. Removes stale Firestore error copy from Dashboard UI and service', () => {
    const dashSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/live/LiveDashboardView.tsx'),
      'utf8'
    );
    const svcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/peopleDashboardService.ts'),
      'utf8'
    );
    assert.doesNotMatch(dashSrc, /Confirm Firestore rules/i);
    assert.doesNotMatch(svcSrc, /Unable to load tenant accounts from Firestore/i);
  });
});
