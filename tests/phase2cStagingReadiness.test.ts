import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DEFAULT_SIGNED_PHOTO_EXPIRY_SECONDS,
  clampSignedPhotoExpirySeconds,
  createSignedProfilePhotoUrl,
  resolveEmployeeProfilePhotoUrl,
} from '../src/services/profilePhotoService';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');

describe('VetanOS Phase 2C — RLS Qualification, Leave RPC Guards & Signed Photo URLs', () => {
  it('1. Eliminates all ambiguous unqualified correlated tenant_id/id references in RLS subqueries across all 9 migrations', () => {
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    assert.equal(files.length, 9);

    for (const file of files) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      const policies = sql.match(/create policy[\s\S]*?;/gi) ?? [];
      for (const policy of policies) {
        // Inside exists (...) subqueries, `= tenant_id` without a table prefix is a tautology bug
        const subqueries = policy.match(/exists\s*\([\s\S]*?\)\s*(?:\)|;|\bor\b|\band\b)/gi) ?? [];
        for (const sub of subqueries) {
          assert.doesNotMatch(
            sub,
            /=\s*tenant_id\b/i,
            `Unqualified correlated '= tenant_id' found in ${file}:\n${sub}`
          );
          assert.doesNotMatch(
            sub,
            /=\s*id\b/i,
            `Unqualified correlated '= id' found in ${file}:\n${sub}`
          );
        }
      }
    }
  });

  it('2. Hardens Storage profile-photos RLS with split_part (no LIKE wildcard injection), active tenant check, and UPDATE with check', () => {
    const sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '20261214130000_employee_master_invitations_and_storage.sql'),
      'utf8'
    );
    assert.doesNotMatch(sql, /name\s+like\s+/i);
    assert.match(sql, /split_part\(storage\.objects\.name, '\/', 2\) = u\.tenant_id/);
    assert.match(sql, /split_part\(storage\.objects\.name, '\/', 4\) = u\.employee_id/);
    assert.match(sql, /u\.role <> 'SUPER_ADMIN'/);
    assert.match(sql, /t\.status = 'ACTIVE'/);

    const updatePolicy =
      sql.match(/create policy "profile_photos_update_own"[\s\S]*?;/i)?.[0] ?? '';
    assert.match(updatePolicy, /with check\s*\(/i);
  });

  it('3. Enforces actor-tenant validation and self-approval block inside Leave RPCs', () => {
    const sql = fs.readFileSync(
      path.join(MIGRATIONS_DIR, '20261214150000_attendance_shifts_and_leave_foundation.sql'),
      'utf8'
    );
    assert.match(sql, /UNAUTHORIZED_ACTOR/);
    assert.match(sql, /SELF_APPROVAL_PROHIBITED/);
    assert.match(sql, /p_reviewer_uid = v_req\.requester_uid/);
  });

  it('4. Replaces getPublicUrl with createSignedUrl in profilePhotoService and handles expiry clamping & errors', async () => {
    const svcSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/profilePhotoService.ts'),
      'utf8'
    );
    assert.doesNotMatch(svcSrc, /getPublicUrl/);
    assert.match(svcSrc, /createSignedUrl/);

    assert.equal(clampSignedPhotoExpirySeconds(undefined), DEFAULT_SIGNED_PHOTO_EXPIRY_SECONDS);
    assert.equal(clampSignedPhotoExpirySeconds(10), 60);
    assert.equal(clampSignedPhotoExpirySeconds(99999), 3600);
    assert.equal(clampSignedPhotoExpirySeconds(600), 600);

    let callCount = 0;
    const mockBucket = {
      createSignedUrl: async (storagePath: string, expiresIn: number) => {
        callCount += 1;
        return {
          data: { signedUrl: `https://signed.example/${storagePath}?exp=${expiresIn}&n=${callCount}` },
          error: null,
        };
      },
    };

    const url1 = await createSignedProfilePhotoUrl('tenants/t1/employees/E1/profile/a.jpg', {
      expiresInSeconds: 180,
      bucketClient: mockBucket,
    });
    assert.match(url1, /\?exp=180&n=1$/);

    const resolved = await resolveEmployeeProfilePhotoUrl('tenants/t1/employees/E1/profile/a.jpg', {
      expiresInSeconds: 120,
      bucketClient: mockBucket,
    });
    assert.match(resolved ?? '', /\?exp=120&n=2$/);

    const failingBucket = {
      createSignedUrl: async () => ({ data: null, error: { message: 'Object not found' } }),
    };
    await assert.rejects(
      () =>
        createSignedProfilePhotoUrl('tenants/t1/employees/E1/profile/missing.jpg', {
          bucketClient: failingBucket,
        }),
      /Object not found/
    );
    const safeNull = await resolveEmployeeProfilePhotoUrl(
      'tenants/t1/employees/E1/profile/missing.jpg',
      { bucketClient: failingBucket }
    );
    assert.equal(safeNull, null);
  });
});
