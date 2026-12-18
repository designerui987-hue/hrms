import { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './context/AuthContext.tsx';
import {
  isAttendanceUiPreviewEnabled,
  isDashboardUiPreviewEnabled,
  isEmployeesUiPreviewEnabled,
  isLeaveUiPreviewEnabled,
} from './dev/previewUtils.ts';
import './index.css';

const DashboardPreviewApp = import.meta.env.DEV
  ? lazy(() =>
      import('./dev/DashboardPreviewApp.tsx').then((m) => ({ default: m.DashboardPreviewApp }))
    )
  : null;

const previewEnabled =
  isDashboardUiPreviewEnabled() ||
  isEmployeesUiPreviewEnabled() ||
  isAttendanceUiPreviewEnabled() ||
  isLeaveUiPreviewEnabled();

createRoot(document.getElementById('root')!).render(
  previewEnabled && DashboardPreviewApp ? (
    <Suspense fallback={null}>
      <DashboardPreviewApp />
    </Suspense>
  ) : (
    <AuthProvider>
      <App />
    </AuthProvider>
  )
);
