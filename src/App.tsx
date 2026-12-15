/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useEffect, useRef } from 'react';
import { MotionConfig } from 'motion/react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { LandingPage } from './components/LandingPage';
import { LoginView } from './components/LoginView';
import { useAuth } from './context/AuthContext';
import { useRbac } from './hooks/useRbac';
import { isWorkspaceModuleAuthorized } from './rbac/moduleAccess';
import { WorkspaceModule, useHrmsStore } from './state/useHrmsStore';

const WorkspaceShell = lazy(() =>
  import('./components/WorkspaceShell').then((m) => ({ default: m.WorkspaceShell }))
);
const LiveAttendanceView = lazy(() =>
  import('./components/live/LiveAttendanceView').then((m) => ({ default: m.LiveAttendanceView }))
);
const LiveDashboardView = lazy(() =>
  import('./components/live/LiveDashboardView').then((m) => ({ default: m.LiveDashboardView }))
);
const LivePeopleView = lazy(() =>
  import('./components/live/LivePeopleView').then((m) => ({ default: m.LivePeopleView }))
);
const LiveLeaveView = lazy(() =>
  import('./components/live/LiveLeaveView').then((m) => ({ default: m.LiveLeaveView }))
);
const LivePayrollView = lazy(() =>
  import('./components/live/LivePayrollView').then((m) => ({ default: m.LivePayrollView }))
);

function ModuleLoadingFallback() {
  return (
    <div className="min-h-[260px] flex items-center justify-center gap-3 text-[13.5px] text-[#7b7f8a]">
      <Loader2 className="w-4 h-4 animate-spin text-[#2b8bf2]" />
      <span>Loading VetanOS module...</span>
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class WorkspaceErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#bdbdbd] p-[6px] flex items-center justify-center">
          <div className="max-w-[520px] w-full bg-white border border-[#e6e7ea] p-8 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
              <div>
                <h1 className="text-[18px] font-medium text-[#14161c] m-0">
                  Workspace Recovery Required
                </h1>
                <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-1.5 leading-relaxed">
                  {this.state.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-[40px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium cursor-pointer transition-colors"
            >
              Reload VetanOS
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function VetanOSAppContent() {
  const auth = useAuth();
  const store = useHrmsStore({
    mode: auth.access.mode,
    authenticatedPersona: auth.authenticatedPersona,
  });
  const rbac = useRbac();
  const activeModuleAuthorized = isWorkspaceModuleAuthorized(
    store.activeModule,
    rbac.canAccessModule,
    rbac.principal?.role ?? store.persona.role
  );

  // Automatically enter the workspace once a live Firebase sign-in resolves to an ACTIVE profile
  const prevLiveStatusRef = useRef(auth.access.liveStatus);
  useEffect(() => {
    const prev = prevLiveStatusRef.current;
    prevLiveStatusRef.current = auth.access.liveStatus;
    if (
      store.view === 'login' &&
      auth.access.liveStatus === 'authenticated_active' &&
      prev !== 'authenticated_active'
    ) {
      store.openWorkspaceModule('dashboard');
    }
  }, [auth.access.liveStatus, store]);

  const handleOpenWorkspaceFromLanding = (mod?: WorkspaceModule) => {
    const target = mod ?? 'dashboard';
    if (auth.access.canEnterWorkspace) {
      store.openWorkspaceModule(target);
      return;
    }
    store.setActiveModule(target);
    store.setView('login');
  };

  const handleSignOut = async () => {
    await auth.logout();
    store.setView('login');
  };

  if (store.view === 'landing') {
    return (
      <LandingPage
        onOpenLogin={() => store.setView('login')}
        onOpenWorkspace={handleOpenWorkspaceFromLanding}
      />
    );
  }

  if (store.view === 'login') {
    return (
      <LoginView
        onBackToLanding={() => store.setView('landing')}
        onEnterWorkspace={() => store.openWorkspaceModule('dashboard')}
      />
    );
  }

  // Workspace view: strictly gated by Firebase Auth + ACTIVE Firestore profile
  if (auth.access.liveStatus === 'loading' && !auth.access.canEnterWorkspace) {
    return (
      <div className="min-h-screen bg-[#bdbdbd] p-[6px] flex items-center justify-center">
        <div className="max-w-[460px] w-full bg-white border border-[#e6e7ea] p-8 flex items-center gap-3.5">
          <Loader2 className="w-5 h-5 text-[#2b8bf2] animate-spin shrink-0" />
          <div>
            <div className="text-[15.5px] font-medium text-[#14161c]">
              Restoring VetanOS session
            </div>
            <div className="text-[13px] text-[#7b7f8a] mt-0.5">
              Verifying Supabase Authentication and user profile...
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!auth.access.canEnterWorkspace || !auth.userProfile) {
    return (
      <LoginView
        onBackToLanding={() => store.setView('landing')}
        onEnterWorkspace={() => store.openWorkspaceModule('dashboard')}
      />
    );
  }

  return (
    <Suspense fallback={<ModuleLoadingFallback />}>
      <WorkspaceShell store={store} onSignOut={() => void handleSignOut()}>
        <Suspense fallback={<ModuleLoadingFallback />}>
          {!activeModuleAuthorized ? null : (
            <>
              {store.activeModule === 'dashboard' && (
                <LiveDashboardView
                  userProfile={auth.userProfile}
                  onNavigate={store.setActiveModule}
                />
              )}
              {store.activeModule === 'people' && (
                <LivePeopleView
                  userProfile={auth.userProfile}
                  onNavigate={store.setActiveModule}
                />
              )}
              {store.activeModule === 'attendance' && (
                <LiveAttendanceView userProfile={auth.userProfile} />
              )}
              {store.activeModule === 'leave' && (
                <LiveLeaveView userProfile={auth.userProfile} />
              )}
              {store.activeModule === 'payroll' && (
                <LivePayrollView userProfile={auth.userProfile} />
              )}
            </>
          )}
        </Suspense>
      </WorkspaceShell>
    </Suspense>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <WorkspaceErrorBoundary>
        <VetanOSAppContent />
      </WorkspaceErrorBoundary>
    </MotionConfig>
  );
}
