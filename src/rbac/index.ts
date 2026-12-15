import type { UserProfile } from '../services/userProfileService';
import type { TrustedAuthPrincipal } from '../../functions/src/rbac';

/**
 * Frontend RBAC barrel — re-exports the single canonical RBAC foundation from
 * `functions/src/rbac` (pure TypeScript, zero Node/Admin SDK imports) so frontend UI,
 * domain logic, tests, and Firebase Cloud Functions evaluate identical permission rules.
 */
export * from '../../functions/src/rbac';

/**
 * Constructs a `live` TrustedAuthPrincipal strictly from verified Firebase Auth +
 * Firestore `/users/{uid}` profile. Returns null if either is absent.
 */
export function buildLiveRbacPrincipal(
  authUser: { uid: string; email: string | null; emailVerified: boolean } | null | undefined,
  userProfile: UserProfile | null | undefined
): TrustedAuthPrincipal | null {
  if (!authUser || !userProfile) {
    return null;
  }
  const authUid = authUser.uid.trim();
  const profileUid = userProfile.uid.trim();
  if (!authUid || authUid !== profileUid) {
    return null;
  }
  const authEmail = (authUser.email ?? '').trim().toLowerCase();
  const profileEmail = userProfile.email.trim().toLowerCase();
  if (!authEmail || authEmail !== profileEmail) {
    return null;
  }

  return {
    uid: profileUid,
    email: profileEmail,
    emailVerified: authUser.emailVerified === true,
    tenantId: userProfile.tenantId,
    employeeId: userProfile.employeeId,
    role: userProfile.role,
    status: userProfile.status,
    sessionMode: 'live',
  };
}
