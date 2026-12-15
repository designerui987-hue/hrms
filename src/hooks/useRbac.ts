import { useMemo } from 'react';
import { useAuth } from '../context/AuthContext';
import {
  AuthorizationDecision,
  AuthorizationResourceContext,
  Permission,
  RbacModule,
  TrustedAuthPrincipal,
  authorizeAction,
  buildLiveRbacPrincipal,
  canAccessModule,
  getAccessibleModules,
  getPermissionsForRole,
} from '../rbac';

export interface UseRbacResult {
  principal: TrustedAuthPrincipal | null;
  isLiveSession: boolean;
  permissions: readonly Permission[];
  accessibleModules: RbacModule[];
  can: (permission: Permission, context?: AuthorizationResourceContext) => boolean;
  evaluate: (permission: Permission, context?: AuthorizationResourceContext) => AuthorizationDecision;
  canAccessModule: (moduleId: RbacModule) => boolean;
}

/**
 * React hook exposing centralized RBAC checks derived ONLY from
 * verified Firebase Auth + Firestore `/users/{uid}` profile.
 */
export function useRbac(): UseRbacResult {
  const auth = useAuth();
  const isLiveSession = auth.access.mode === 'live';

  const principal = useMemo<TrustedAuthPrincipal | null>(() => {
    if (isLiveSession) {
      return buildLiveRbacPrincipal(auth.firebaseUser, auth.userProfile);
    }
    return null;
  }, [auth.firebaseUser, auth.userProfile, isLiveSession]);

  const requiredEnvironment = isLiveSession ? 'live' : undefined;

  const permissions = useMemo<readonly Permission[]>(() => {
    if (!principal) return [];
    if (isLiveSession && (!principal.emailVerified || principal.status !== 'ACTIVE')) {
      return [];
    }
    return getPermissionsForRole(principal.role);
  }, [isLiveSession, principal]);

  const accessibleModules = useMemo<RbacModule[]>(
    () => getAccessibleModules(principal, requiredEnvironment),
    [principal, requiredEnvironment]
  );

  return useMemo<UseRbacResult>(
    () => ({
      principal,
      isLiveSession,
      permissions,
      accessibleModules,
      can: (permission, context) =>
        authorizeAction(principal, permission, {
          environment: requiredEnvironment,
          ...context,
        }).allowed,
      evaluate: (permission, context) =>
        authorizeAction(principal, permission, {
          environment: requiredEnvironment,
          ...context,
        }),
      canAccessModule: (moduleId) => canAccessModule(principal, moduleId, requiredEnvironment),
    }),
    [accessibleModules, isLiveSession, permissions, principal, requiredEnvironment]
  );
}
