import { useCallback, useMemo, useState } from 'react';
import type { Persona } from '../data/vetanosSeed';
import type { SessionMode } from '../context/AuthContext';
import {
  addDaysIsoIst,
  currentFiscalYearLabelIst,
  currentMonthLabelIst,
  formatIsoDateDisplay,
  formatIsoDateLong,
  todayDisplayIst,
  todayIsoIst,
} from '../utils/istDate';

export {
  addDaysIsoIst,
  currentFiscalYearLabelIst,
  currentMonthLabelIst,
  formatIsoDateDisplay,
  formatIsoDateLong,
  todayDisplayIst,
  todayIsoIst,
};

export type AppView = 'landing' | 'login' | 'workspace';
export type LiveWorkspaceModule = 'dashboard' | 'people' | 'attendance' | 'leave' | 'payroll';
export type UpcomingWorkspaceModule =
  | 'recruitment'
  | 'performance'
  | 'exit'
  | 'timesheets'
  | 'assets'
  | 'reports';
export type WorkspaceModule = LiveWorkspaceModule | UpcomingWorkspaceModule;

export interface ToastMessage {
  id: string;
  title: string;
  detail?: string;
  tone?: 'success' | 'info' | 'warning' | 'error';
}

const LIVE_MODULES: readonly LiveWorkspaceModule[] = [
  'dashboard',
  'people',
  'attendance',
  'leave',
  'payroll',
];

export function isLiveWorkspaceModule(mod: WorkspaceModule): mod is LiveWorkspaceModule {
  return (LIVE_MODULES as readonly string[]).includes(mod);
}

export interface HrmsStoreAuthContext {
  mode: SessionMode;
  authenticatedPersona: Persona | null;
}

const UNAUTHENTICATED_PERSONA: Persona = {
  id: 'unauthenticated',
  email: '',
  name: 'Guest',
  role: 'EMPLOYEE',
  roleLabel: 'Employee',
  tenantId: '',
  tenantName: '',
  summary: 'Not signed in',
};

export function useHrmsStore(authContext?: HrmsStoreAuthContext) {
  const sessionMode: SessionMode = authContext?.mode ?? 'live';
  const authenticatedPersona = authContext?.authenticatedPersona ?? null;

  const [view, setView] = useState<AppView>('landing');
  const [activeModule, setActiveModuleState] = useState<WorkspaceModule>('dashboard');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const isLiveAuthenticated = sessionMode === 'live' && authenticatedPersona !== null;

  const pushToast = useCallback((title: string, detail?: string) => {
    const id = `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, title, detail }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const persona: Persona = authenticatedPersona ?? UNAUTHENTICATED_PERSONA;
  const tenantId = persona.tenantId;
  const isEmployeeSelfService = persona.role === 'EMPLOYEE';

  const setActiveModule = useCallback((mod: WorkspaceModule) => {
    setActiveModuleState(mod);
  }, []);

  const openWorkspaceModule = useCallback((mod: WorkspaceModule = 'dashboard') => {
    setActiveModuleState(mod);
    setView('workspace');
  }, []);

  const todayIso = useMemo(() => todayIsoIst(), []);
  const todayDisplay = useMemo(() => todayDisplayIst(), []);
  const currentMonthLabel = useMemo(() => currentMonthLabelIst(), []);
  const currentFiscalYear = useMemo(() => currentFiscalYearLabelIst(), []);

  return {
    view,
    setView,
    activeModule,
    setActiveModule,
    openWorkspaceModule,
    sessionMode,
    isLiveAuthenticated,
    persona,
    tenantId,
    isEmployeeSelfService,
    toasts,
    pushToast,
    dismissToast,
    todayIso,
    todayDisplay,
    currentMonthLabel,
    currentFiscalYear,
  };
}

export type HrmsStore = ReturnType<typeof useHrmsStore>;
