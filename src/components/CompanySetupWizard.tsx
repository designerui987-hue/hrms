import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  KeyRound,
  Loader2,
  MailCheck,
  ShieldCheck,
} from 'lucide-react';
import {
  callBootstrapCompanyInstallation,
  formatInstallationError,
  type BootstrapCompanyResponse,
  type InstallationStatusResponse,
} from '../services/installationService';

interface CompanySetupWizardProps {
  installationStatus: InstallationStatusResponse | null;
  onRefreshStatus: () => Promise<void>;
  onBackToLogin: () => void;
}

export function CompanySetupWizard({
  installationStatus,
  onRefreshStatus,
  onBackToLogin,
}: CompanySetupWizardProps) {
  const [companyName, setCompanyName] = useState(installationStatus?.companyName ?? '');
  const [officialEmail, setOfficialEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [address, setAddress] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [workweek, setWorkweek] = useState('MON_FRI');
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState(4);

  const [adminFullName, setAdminFullName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminEmployeeId, setAdminEmployeeId] = useState('');
  const [bootstrapCode, setBootstrapCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BootstrapCompanyResponse | null>(null);

  const isConfigured = installationStatus?.configured === true;
  const isPending =
    installationStatus?.status === 'BOOTSTRAP_PENDING' || result?.status === 'BOOTSTRAP_PENDING';
  const isRecovery = installationStatus?.status === 'RECOVERY_REQUIRED';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const codeSnapshot = bootstrapCode;
    setBootstrapCode('');

    try {
      const res = await callBootstrapCompanyInstallation({
        bootstrapCode: codeSnapshot,
        companyName: companyName.trim(),
        officialEmail: officialEmail.trim(),
        contactPhone: contactPhone.trim() || undefined,
        address: address.trim() || undefined,
        timezone,
        workweek,
        fiscalYearStartMonth,
        adminFullName: adminFullName.trim(),
        adminEmail: adminEmail.trim(),
        adminEmployeeId: adminEmployeeId.trim() || undefined,
      });
      setResult(res);
      await onRefreshStatus();
    } catch (err) {
      setError(formatInstallationError(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (isConfigured) {
    return (
      <div className="max-w-[540px] mx-auto bg-white border border-[#e6e7ea] p-8 space-y-5">
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 text-[#15803d] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-[18px] font-medium text-[#14161c] m-0">
              Installation Already Configured
            </h2>
            <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-1.5 leading-relaxed">
              {installationStatus?.companyName || 'This VetanOS installation'} is already active.
              First-time company setup is permanently disabled.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onBackToLogin}
          className="h-[40px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Proceed to Sign In</span>
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-[680px] mx-auto bg-white border border-[#e6e7ea] p-6 sm:p-8 space-y-6">
      <div className="flex items-start justify-between gap-4 border-b border-[#e6e7ea] pb-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.06em] text-[#2b8bf2] font-medium">
            Single-Company Installation · {installationStatus?.status ?? 'NOT_CONFIGURED'}
          </div>
          <h1 className="text-[22px] font-normal text-[#14161c] m-0 mt-1">
            VetanOS Company Setup Wizard
          </h1>
          <p className="text-[13px] text-[#7b7f8a] m-0 mt-1">
            Configure your company workspace and invite the first Tenant Administrator.
          </p>
        </div>
        <button
          type="button"
          onClick={onBackToLogin}
          className="h-[34px] px-3 border border-[#e6e7ea] hover:border-[#14161c] text-[12.5px] text-[#14161c] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Sign In</span>
        </button>
      </div>

      {isRecovery && (
        <div className="border border-[#fde68a] bg-[#fffbeb] p-4 flex items-start gap-3 text-[13px] text-[#92400e]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>Recovery Mode Active:</strong> A previous bootstrap attempt did not finish
            delivering the administrator invitation. Re-submit with your installer bootstrap code
            and the same company details to resume safely without duplicating records.
          </div>
        </div>
      )}

      {isPending && (
        <div className="border border-[#bbf7d0] bg-[#f0fdf4] p-4 space-y-2 text-[13px] text-[#166534]">
          <div className="flex items-center gap-2 font-medium">
            <MailCheck className="w-4 h-4 shrink-0" />
            <span>First Tenant Administrator Invitation Sent</span>
          </div>
          <p className="m-0 leading-relaxed">
            {result?.message ||
              'Check the administrator inbox to verify the official email address, set a 12+ character password, and complete activation.'}
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-4 flex items-start gap-2.5 text-[13px] text-[#991b1b]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-4">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[#14161c]">
            <Building2 className="w-4 h-4 text-[#2b8bf2]" />
            <span>1. Company Details</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-[12px] font-medium text-[#14161c]">Company Name *</span>
              <input
                type="text"
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g., Acme Technologies Pvt. Ltd."
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c]">Official Company Email *</span>
              <input
                type="email"
                required
                value={officialEmail}
                onChange={(e) => setOfficialEmail(e.target.value)}
                placeholder="hr@company.com"
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c]">Contact Phone</span>
              <input
                type="text"
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+91 80 4000 0000"
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </label>
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-[12px] font-medium text-[#14161c]">Registered Office Address</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Bengaluru, Karnataka, India"
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c]">Timezone</span>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                <option value="UTC">UTC</option>
                <option value="Asia/Singapore">Asia/Singapore</option>
                <option value="Europe/London">Europe/London</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c]">Workweek</span>
              <select
                value={workweek}
                onChange={(e) => setWorkweek(e.target.value)}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="MON_FRI">Monday – Friday</option>
                <option value="MON_SAT">Monday – Saturday</option>
                <option value="MON_ALT_SAT">Monday – Alternate Saturday</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c]">Fiscal Year Start</span>
              <select
                value={fiscalYearStartMonth}
                onChange={(e) => setFiscalYearStartMonth(Number(e.target.value))}
                className="w-full h-[38px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value={4}>April (India FY)</option>
                <option value={1}>January (Calendar FY)</option>
              </select>
            </label>
          </div>
        </div>

        <div className="space-y-4 border-t border-[#e6e7ea] pt-5">
          <div className="flex items-center gap-2 text-[13px] font-medium text-[#14161c]">
            <ShieldCheck className="w-4 h-4 text-[#2b8bf2]" />
            <span>2. First Tenant Administrator (Role: TENANT_ADMIN)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c]">Full Name *</span>
              <input
                type="text"
                required
                value={adminFullName}
                onChange={(e) => setAdminFullName(e.target.value)}
                placeholder="Priya Nair"
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c]">Work Email *</span>
              <input
                type="email"
                required
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@company.com"
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c]">
                Employee ID (optional — auto-generated if blank)
              </span>
              <input
                type="text"
                value={adminEmployeeId}
                onChange={(e) => setAdminEmployeeId(e.target.value)}
                placeholder="ADM-0001"
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[#14161c] inline-flex items-center gap-1">
                <KeyRound className="w-3.5 h-3.5 text-[#7b7f8a]" />
                <span>Installer Bootstrap Code *</span>
              </span>
              <input
                type="password"
                required
                autoComplete="off"
                value={bootstrapCode}
                onChange={(e) => setBootstrapCode(e.target.value)}
                placeholder="One-time server bootstrap code"
                className="w-full h-[38px] px-3 border border-[#e6e7ea] text-[13px] focus:border-[#2b8bf2] focus:outline-none"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[#e6e7ea] pt-4">
          <button
            type="submit"
            disabled={submitting}
            className="h-[42px] px-5 bg-[#2b8bf2] hover:bg-[#1f78dc] disabled:opacity-60 text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>{isRecovery ? 'Retry Bootstrap & Send Invite' : 'Initialize Company & Invite Admin'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
