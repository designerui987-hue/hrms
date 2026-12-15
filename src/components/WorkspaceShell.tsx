import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarDays,
  Clock,
  Command,
  ExternalLink,
  IndianRupee,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useRbac } from '../hooks/useRbac';
import { HrmsStore, WorkspaceModule } from '../state/useHrmsStore';
import {
  isEmployeeSelfServiceRole,
  isWorkspaceModuleAuthorized,
} from '../rbac/moduleAccess';
import { ModalDialog } from './ui';

interface WorkspaceShellProps {
  store: HrmsStore;
  onSignOut: () => void;
  children: React.ReactNode;
}

const SIDEBAR_PREF_KEY = 'vetanos_sidebar_collapsed_v1';

const NAV_ITEMS: Array<{
  id: WorkspaceModule;
  label: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Overview', section: 'Workspace', icon: LayoutDashboard },
  { id: 'people', label: 'People & Org', section: 'Core HR', icon: Users },
  { id: 'attendance', label: 'Attendance', section: 'Time & Leave', icon: Clock },
  { id: 'leave', label: 'Leave & Holidays', section: 'Time & Leave', icon: CalendarDays },
  { id: 'payroll', label: 'India Payroll', section: 'Finance & Insights', icon: IndianRupee },
];

const MODULE_TITLES: Record<WorkspaceModule, string> = {
  dashboard: 'Executive Overview',
  people: 'People & Org Chart',
  attendance: 'Attendance & Shifts',
  leave: 'Leave & Holiday Calendar',
  payroll: 'India Payroll Pipeline',
};

export function WorkspaceShell({
  store,
  onSignOut,
  children,
}: WorkspaceShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_PREF_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdSelectedIdx, setCmdSelectedIdx] = useState(0);

  const rbac = useRbac();
  const isEmployeePortal = isEmployeeSelfServiceRole(rbac.principal?.role ?? store.persona.role);
  const visibleNavItems = useMemo(() => {
    const employeeOverrides: Partial<Record<WorkspaceModule, { label: string; section: string }>> = {
      dashboard: { label: 'My Home', section: 'My Workspace' },
      attendance: { label: 'My Attendance', section: 'My Work' },
      leave: { label: 'My Leave & Holidays', section: 'My Work' },
      people: { label: 'My Profile', section: 'My Information' },
      payroll: { label: 'My Payslips', section: 'My Compensation' },
    };
    return NAV_ITEMS.filter((item) =>
      isWorkspaceModuleAuthorized(
        item.id,
        rbac.canAccessModule,
        rbac.principal?.role ?? store.persona.role
      )
    ).map((item) =>
      isEmployeePortal && employeeOverrides[item.id]
        ? { ...item, ...employeeOverrides[item.id] }
        : item
    );
  }, [isEmployeePortal, rbac, store.persona.role]);
  const activeModuleAuthorized = isWorkspaceModuleAuthorized(
    store.activeModule,
    rbac.canAccessModule,
    rbac.principal?.role ?? store.persona.role
  );

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_PREF_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
        setCmdQuery('');
        setCmdSelectedIdx(0);
      } else if (e.key === 'Escape' && mobileNavOpen) {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const commandResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const moduleEntries = visibleNavItems.map((item) => ({
      id: `mod-${item.id}`,
      group: 'Modules',
      title: item.label,
      subtitle: MODULE_TITLES[item.id],
      action: () => {
        store.setActiveModule(item.id);
        setCmdOpen(false);
      },
    }));

    const quickEntries = [
      {
        id: 'act-landing',
        group: 'Quick Actions',
        title: 'View VetanOS Landing Page',
        subtitle: 'Return to interactive sky-tear landing experience',
        action: () => {
          store.setView('landing');
          setCmdOpen(false);
        },
      },
      {
        id: 'act-signout',
        group: 'Account',
        title: 'Sign Out of VetanOS',
        subtitle: 'End your authenticated Firebase session',
        action: () => {
          setCmdOpen(false);
          onSignOut();
        },
      },
    ];

    const all = [...moduleEntries, ...quickEntries];
    if (!q) return all;
    return all.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [cmdQuery, onSignOut, store, visibleNavItems]);

  useEffect(() => {
    setCmdSelectedIdx(0);
  }, [cmdQuery, cmdOpen]);

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="h-full flex flex-col justify-between bg-white">
      <div>
        {/* Brand lockup — editorial white box + sharp controls */}
        <div
          className={`h-[60px] border-b border-[#e6e7ea] flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => store.setView('landing')}
            title="VetanOS — Return to Landing Page"
            className="inline-flex items-center gap-2.5 text-[#14161c] cursor-pointer whitespace-nowrap"
          >
            <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M3 17C3 9.268 9.268 3 17 3" stroke="#14161c" strokeWidth="2.6" strokeLinecap="square" />
              <path d="M8.5 17C8.5 12.305 12.305 8.5 17 8.5" stroke="#14161c" strokeWidth="2.1" strokeLinecap="square" />
            </svg>
            {!collapsed && (
              <span className="text-[20px] font-medium tracking-[-0.03em] leading-none">VetanOS</span>
            )}
          </button>

          {!collapsed && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => store.setView('landing')}
                title="View Landing Page"
                aria-label="View Landing Page"
                className="w-8 h-8 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] flex items-center justify-center text-[#7b7f8a] cursor-pointer transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="hidden lg:flex w-8 h-8 border border-[#e6e7ea] hover:border-[#14161c] hover:text-[#14161c] items-center justify-center text-[#7b7f8a] cursor-pointer transition-colors"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Tenant Banner */}
        {!collapsed ? (
          <div className="px-4 py-3.5 border-b border-[#e6e7ea] bg-[#fafbfc]">
            <div className="text-[11px] uppercase tracking-[0.1em] text-[#7b7f8a] mb-0.5">
              Provisioned Tenant
            </div>
            <div className="text-[14px] font-medium text-[#14161c] truncate">
              {store.persona.tenantName}
            </div>
            <div className="text-[12px] text-[#7b7f8a] tabular-nums truncate">
              Tenant ID: {store.tenantId}
            </div>
          </div>
        ) : (
          <div className="py-2.5 border-b border-[#e6e7ea] flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="w-9 h-9 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] flex items-center justify-center text-[#7b7f8a] cursor-pointer transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Navigation Links (grouped by section & filtered by centralized RBAC module access) */}
        <nav aria-label="HRMS modules" className="py-2 space-y-2">
          {visibleNavItems.map((item, idx) => {
            const Icon = item.icon;
            const active = store.activeModule === item.id;
            const prevSection = idx > 0 ? visibleNavItems[idx - 1].section : null;
            const showSectionHeader = !collapsed && item.section !== prevSection;

            return (
              <React.Fragment key={item.id}>
                {showSectionHeader && (
                  <div className="px-4 pt-2 pb-1 text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#7b7f8a]">
                    {item.section}
                  </div>
                )}
                <button
                  type="button"
                  title={collapsed ? item.label : undefined}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    store.setActiveModule(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`relative w-full h-[40px] ${
                    collapsed ? 'px-0 justify-center' : 'px-4 justify-between'
                  } flex items-center text-[14px] whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#f2f7fe] text-[#14161c] font-medium'
                      : 'text-[#7b7f8a] hover:bg-[#f7f8fa] hover:text-[#14161c]'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-0 bottom-0 w-[3px] bg-[#2b8bf2]"
                    />
                  )}
                  <span className="inline-flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#2b8bf2]' : 'text-[#7b7f8a]'}`} />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </span>
                </button>
              </React.Fragment>
            );
          })}
        </nav>
      </div>

      {/* Bottom Identity + Utility Footer */}
      {!collapsed ? (
        <div className="border-t border-[#e6e7ea] bg-[#fafbfc]/60 p-3.5 space-y-2.5">
          <div className="flex items-center gap-2.5 px-1 min-w-0">
            <span
              aria-hidden="true"
              className="w-8 h-8 rounded-full border border-[#cce2fc] bg-[#eef5fd] text-[#1f78dc] text-[11.5px] font-medium flex items-center justify-center shrink-0 select-none"
            >
              {store.persona.name
                .trim()
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((p) => p[0])
                .join('')
                .toUpperCase() || 'VT'}
            </span>
            <div className="min-w-0">
              <div className="text-[13.5px] font-medium text-[#14161c] truncate">
                {store.persona.name}
              </div>
              <div className="text-[12px] text-[#7b7f8a] truncate">{store.persona.roleLabel}</div>
              {store.isLiveAuthenticated && (
                <div className="text-[11px] text-[#2b8bf2] truncate mt-0.5">
                  {store.persona.email}
                </div>
              )}
            </div>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={onSignOut}
              className="w-full h-[36px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[12.5px] font-medium text-[#14161c] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="border-t border-[#e6e7ea] py-3 flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onSignOut}
            title={`Sign Out (${store.persona.email})`}
            aria-label="Sign Out"
            className="w-9 h-9 border border-[#e6e7ea] hover:border-[#2b8bf2] hover:text-[#2b8bf2] text-[#14161c] flex items-center justify-center cursor-pointer transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#bdbdbd] p-[6px] workspace-shell-frame">
      <div className="max-w-[1480px] mx-auto bg-white min-h-[calc(100vh-12px)] flex border border-[#e6e7ea] workspace-shell-frame">
        {/* Desktop Sidebar */}
        <aside
          className={`hidden lg:block shrink-0 border-r border-[#e6e7ea] transition-[width] duration-200 halden-ease no-print ${
            sidebarCollapsed ? 'w-[64px]' : 'w-[248px]'
          }`}
        >
          {renderSidebarContent(sidebarCollapsed)}
        </aside>

        {/* Mobile Sidebar Drawer */}
        <AnimatePresence>
          {mobileNavOpen && (
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Workspace navigation"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 z-50 lg:hidden bg-[#14161c]/45 flex no-print"
              onClick={(e) => {
                if (e.target === e.currentTarget) setMobileNavOpen(false);
              }}
            >
              <motion.div
                initial={{ x: -264 }}
                animate={{ x: 0 }}
                exit={{ x: -264 }}
                transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                className="w-[264px] h-full bg-white border-r border-[#e6e7ea] shadow-xl"
              >
                {renderSidebarContent(false)}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Workspace Area */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* Top Bar */}
          <header className="h-[60px] px-4 md:px-6 border-b border-[#e6e7ea] flex items-center justify-between gap-4 bg-white sticky top-0 z-20 no-print">
            {/* Left: Mobile toggle + Breadcrumb */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                aria-label="Open navigation menu"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden w-9 h-9 bg-[#2b8bf2] text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Menu className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-2 text-[13.5px] min-w-0">
                <span className="hidden sm:inline text-[#7b7f8a] whitespace-nowrap">
                  {store.persona.tenantName}
                </span>
                <span className="hidden sm:inline text-[#e6e7ea]">/</span>
                <span className="font-medium text-[#14161c] truncate">
                  {MODULE_TITLES[store.activeModule]}
                </span>
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              {/* Command Palette Trigger */}
              <button
                type="button"
                onClick={() => {
                  setCmdOpen(true);
                  setCmdQuery('');
                }}
                className="hidden md:inline-flex items-center gap-2 h-[36px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[13px] text-[#7b7f8a] hover:text-[#14161c] cursor-pointer whitespace-nowrap transition-colors"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Quick jump</span>
                <span className="ml-2 text-[11px] font-medium text-[#14161c] inline-flex items-center gap-0.5">
                  <Command className="w-3 h-3" />K
                </span>
              </button>

              {/* Role Display: Live Auth enforces fixed provisioned role */}
              <div className="flex items-center gap-2">
                <div
                  title={`Authenticated role: ${store.persona.role} · Tenant: ${store.tenantId}`}
                  className="h-[36px] px-3 border border-[#cce2fc] bg-[#f2f7fe] text-[#14161c] text-[12.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2b8bf2] shrink-0" />
                  <span className="hidden sm:inline">{store.persona.roleLabel}</span>
                  <span className="sm:hidden">{store.persona.role}</span>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="h-[36px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[#14161c] text-[12.5px] font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Sign Out</span>
                </button>
              </div>
            </div>
          </header>

          {/* Active Module Content (RBAC module-access guard) */}
          <main className="flex-1 p-5 md:p-8 bg-white workspace-main-content">
            {activeModuleAuthorized ? (
              <motion.div
                key={store.activeModule}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
              >
                {children}
              </motion.div>
            ) : (
              <div
                role="alert"
                className="max-w-[640px] border border-[#f5c2c7] bg-[#fff5f5] p-6 space-y-3"
              >
                <div className="flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <h2 className="text-[16px] font-medium text-[#14161c] m-0">
                      Access Denied — Module Not Authorized
                    </h2>
                    <p className="text-[13.5px] text-[#4b5563] m-0 leading-relaxed">
                      Your assigned role ({store.persona.roleLabel}) does not have permission to
                      access {MODULE_TITLES[store.activeModule]} in this session.
                    </p>
                  </div>
                </div>
                {visibleNavItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => store.setActiveModule(visibleNavItems[0].id)}
                    className="h-[36px] px-4 bg-[#14161c] hover:bg-[#2c303a] text-white text-[13px] font-medium cursor-pointer transition-colors"
                  >
                    Return to {visibleNavItems[0].label}
                  </button>
                )}
              </div>
            )}
          </main>
        </div>
      </div>

      {/* ================= ⌘K COMMAND PALETTE ================= */}
      <ModalDialog
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        ariaLabel="Quick jump command palette"
        maxWidthClass="max-w-[540px]"
        alignTop
        hideHeader
      >
        <div className="flex items-center gap-3 px-4 h-[52px] border-b border-[#e6e7ea]">
          <Search className="w-4 h-4 text-[#7b7f8a] shrink-0" />
          <input
            type="text"
            autoFocus
            value={cmdQuery}
            onChange={(e) => setCmdQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setCmdSelectedIdx((prev) =>
                  commandResults.length > 0 ? (prev + 1) % commandResults.length : 0
                );
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setCmdSelectedIdx((prev) =>
                  commandResults.length > 0
                    ? (prev - 1 + commandResults.length) % commandResults.length
                    : 0
                );
              } else if (e.key === 'Enter' && commandResults[cmdSelectedIdx]) {
                e.preventDefault();
                commandResults[cmdSelectedIdx].action();
              }
            }}
            placeholder="Jump to module, employee, or payroll action..."
            className="flex-1 text-[14.5px] text-[#14161c] placeholder:text-[#7b7f8a] focus:outline-none"
          />
          <button
            type="button"
            aria-label="Close command palette"
            onClick={() => setCmdOpen(false)}
            className="text-[#7b7f8a] hover:text-[#14161c] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="max-h-[340px] overflow-y-auto divide-y divide-[#e6e7ea]">
          {commandResults.length === 0 ? (
            <div className="p-6 text-center text-[14px] text-[#7b7f8a]">
              No matching modules or employees found.
            </div>
          ) : (
            commandResults.map((res, idx) => (
              <button
                key={res.id}
                type="button"
                onMouseEnter={() => setCmdSelectedIdx(idx)}
                onClick={res.action}
                className={`w-full px-4 py-3 text-left flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                  idx === cmdSelectedIdx ? 'bg-[#f2f7fe]' : 'hover:bg-[#f5f8fd]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[14px] font-medium text-[#14161c] truncate">{res.title}</div>
                  <div className="text-[12.5px] text-[#7b7f8a] truncate">{res.subtitle}</div>
                </div>
                <span className="text-[11.5px] text-[#7b7f8a] shrink-0">{res.group}</span>
              </button>
            ))
          )}
        </div>
      </ModalDialog>

      {/* ================= TOASTS ================= */}
      <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-[360px] no-print">
        <AnimatePresence>
          {store.toasts.map((t) => (
            <motion.div
              key={t.id}
              role="status"
              initial={{ opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
              className="bg-[#14161c] text-white px-4 py-3 border border-[#2c303a] shadow-[0_14px_34px_rgba(20,22,28,0.28)] flex items-start justify-between gap-3"
            >
              <div>
                <div className="text-[13.5px] font-medium leading-snug">{t.title}</div>
                {t.detail && <div className="text-[12px] text-white/70 mt-0.5">{t.detail}</div>}
              </div>
              <button
                type="button"
                onClick={() => store.dismissToast(t.id)}
                className="text-white/60 hover:text-white cursor-pointer"
                aria-label="Dismiss notification"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}
