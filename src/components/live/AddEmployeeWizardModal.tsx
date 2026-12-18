import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Loader2, Mail, ShieldCheck } from 'lucide-react';
import type { RoleCode } from '../../data/vetanosSeed';
import {
  EMPLOYMENT_STATUSES,
  EMPLOYMENT_TYPES,
  type EmploymentStatus,
  type EmploymentType,
} from '../../services/employeeMasterService';
import {
  createEmptyWizardDraft,
  validateEmployeeWizardStep,
  type EmployeeWizardDraft,
  type WorkMode,
} from '../../services/employeeStage2Utils';
import { Button, Input, ModalDialog, Select, StatusLabel } from '../ui';

interface AddEmployeeWizardModalProps {
  open: boolean;
  onClose: () => void;
  assignableRoles: readonly RoleCode[];
  canInvite: boolean;
  canViewCompensation: boolean;
  existingEmployees: ReadonlyArray<{ employeeId: string; workEmail: string }>;
  isDemoPreview?: boolean;
  onSubmitWizard: (draft: EmployeeWizardDraft) => Promise<void>;
}

const STEP_LABELS: Array<{ step: 1 | 2 | 3 | 4 | 5; title: string }> = [
  { step: 1, title: '1. Personal' },
  { step: 2, title: '2. Employment' },
  { step: 3, title: '3. Compensation' },
  { step: 4, title: '4. Access' },
  { step: 5, title: '5. Review' },
];

export function AddEmployeeWizardModal({
  open,
  onClose,
  assignableRoles,
  canInvite,
  canViewCompensation,
  existingEmployees,
  isDemoPreview = false,
  onSubmitWizard,
}: AddEmployeeWizardModalProps) {
  const defaultRole = (assignableRoles.includes('EMPLOYEE')
    ? 'EMPLOYEE'
    : assignableRoles[0] ?? 'EMPLOYEE') as RoleCode;

  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [draft, setDraft] = useState<EmployeeWizardDraft>(() => createEmptyWizardDraft(defaultRole));
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showStepErrors, setShowStepErrors] = useState(false);

  const validation = useMemo(
    () => validateEmployeeWizardStep(step, draft, existingEmployees),
    [step, draft, existingEmployees]
  );

  const update = <K extends keyof EmployeeWizardDraft>(key: K, value: EmployeeWizardDraft[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleNext = () => {
    if (!validation.isValid) {
      setShowStepErrors(true);
      return;
    }
    setShowStepErrors(false);
    setStep((prev) => (prev < 5 ? ((prev + 1) as 1 | 2 | 3 | 4 | 5) : prev));
  };

  const handleBack = () => {
    setShowStepErrors(false);
    setStep((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3 | 4 | 5) : prev));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalCheck = validateEmployeeWizardStep(5, draft, existingEmployees);
    if (!finalCheck.isValid) {
      setShowStepErrors(true);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await onSubmitWizard(draft);
      setDraft(createEmptyWizardDraft(defaultRole));
      setStep(1);
      setShowStepErrors(false);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to create employee record.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Add Employee Wizard"
      subtitle={
        isDemoPreview
          ? 'DEMO DATA · Local mock employee creation (no Supabase writes)'
          : 'Complete employee onboarding & optional VetanOS account invitation'
      }
      maxWidthClass="max-w-[740px]"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Stepper */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[#e6e7ea]">
          {STEP_LABELS.map((item) => {
            const active = item.step === step;
            const completed = item.step < step;
            return (
              <button
                key={item.step}
                type="button"
                onClick={() => {
                  if (item.step <= step) {
                    setShowStepErrors(false);
                    setStep(item.step);
                  }
                }}
                className={`px-3 py-2 rounded-[6px] text-[12px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#eef5fe] text-[#1f78dc]'
                    : completed
                      ? 'text-[#16a34a] hover:bg-[#f0fdf4]'
                      : 'text-[#7b7f8a]'
                }`}
              >
                {item.title}
              </button>
            );
          })}
        </div>

        {submitError && (
          <div
            role="alert"
            className="border border-[#f5c2c7] bg-[#fff5f5] p-3 text-[12.5px] text-[#991b1b] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
        )}

        {validation.warnings.length > 0 && (
          <div className="border border-[#fde68a] bg-[#fffbeb] p-3 text-[12.5px] text-[#92400e] space-y-1">
            {validation.warnings.map((w) => (
              <div key={w} className="flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        )}

        {/* Step 1: Personal */}
        {step === 1 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label="First Name"
              required
              value={draft.firstName}
              onChange={(e) => update('firstName', e.target.value)}
              error={showStepErrors ? validation.errors.firstName : undefined}
            />
            <Input
              label="Middle Name"
              value={draft.middleName}
              onChange={(e) => update('middleName', e.target.value)}
            />
            <Input
              label="Last Name"
              required
              value={draft.lastName}
              onChange={(e) => update('lastName', e.target.value)}
              error={showStepErrors ? validation.errors.lastName : undefined}
            />
            <Input
              label="Preferred Name"
              value={draft.preferredName}
              onChange={(e) => update('preferredName', e.target.value)}
            />
            <Input
              label="Work Email"
              type="email"
              required
              value={draft.workEmail}
              onChange={(e) => update('workEmail', e.target.value)}
              error={showStepErrors ? validation.errors.workEmail : undefined}
            />
            <Input
              label="Personal Email"
              type="email"
              value={draft.personalEmail}
              onChange={(e) => update('personalEmail', e.target.value)}
              error={showStepErrors ? validation.errors.personalEmail : undefined}
            />
            <Input
              label="Date of Birth"
              type="date"
              value={draft.dateOfBirth}
              onChange={(e) => update('dateOfBirth', e.target.value)}
            />
            <Select
              label="Gender (Optional)"
              value={draft.gender}
              onChange={(e) => update('gender', e.target.value)}
            >
              <option value="">Prefer not to specify</option>
              <option value="FEMALE">Female</option>
              <option value="MALE">Male</option>
              <option value="NON_BINARY">Non-binary</option>
            </Select>
            <Input
              label="Phone"
              value={draft.phone}
              onChange={(e) => update('phone', e.target.value)}
            />
            <Input
              label="Emergency Contact"
              value={draft.emergencyContact}
              onChange={(e) => update('emergencyContact', e.target.value)}
            />
            <Input
              label="Residential Address"
              className="sm:col-span-2"
              value={draft.address}
              onChange={(e) => update('address', e.target.value)}
            />
          </div>
        )}

        {/* Step 2: Employment */}
        {step === 2 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Input
              label="Employee ID (optional)"
              placeholder="Auto-generated if blank"
              value={draft.employeeId}
              onChange={(e) => update('employeeId', e.target.value)}
              error={showStepErrors ? validation.errors.employeeId : undefined}
            />
            <Input
              label="Department"
              required
              value={draft.department}
              onChange={(e) => update('department', e.target.value)}
              error={showStepErrors ? validation.errors.department : undefined}
            />
            <Input
              label="Designation"
              required
              value={draft.designation}
              onChange={(e) => update('designation', e.target.value)}
              error={showStepErrors ? validation.errors.designation : undefined}
            />
            <Select
              label="Employment Type"
              value={draft.employmentType}
              onChange={(e) => update('employmentType', e.target.value as EmploymentType)}
            >
              {EMPLOYMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
            <Select
              label="Employment Status"
              value={draft.employmentStatus}
              onChange={(e) => update('employmentStatus', e.target.value as EmploymentStatus)}
            >
              {EMPLOYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
            <Input
              label="Joining Date"
              type="date"
              required
              value={draft.joiningDate}
              onChange={(e) => update('joiningDate', e.target.value)}
              error={showStepErrors ? validation.errors.joiningDate : undefined}
            />
            <Input
              label="Probation End Date"
              type="date"
              value={draft.probationEndDate}
              onChange={(e) => update('probationEndDate', e.target.value)}
            />
            <Input
              label="Work Location"
              required
              value={draft.workLocation}
              onChange={(e) => update('workLocation', e.target.value)}
              error={showStepErrors ? validation.errors.workLocation : undefined}
            />
            <Select
              label="Work Mode"
              value={draft.workMode}
              onChange={(e) => update('workMode', e.target.value as WorkMode)}
            >
              <option value="HYBRID">Hybrid</option>
              <option value="OFFICE">In-Office</option>
              <option value="REMOTE">Remote</option>
            </Select>
            <Input
              label="Reporting Manager ID"
              placeholder="e.g. EMP-1001"
              value={draft.managerId}
              onChange={(e) => update('managerId', e.target.value)}
            />
            <Input
              label="Shift"
              value={draft.shift}
              onChange={(e) => update('shift', e.target.value)}
            />
            <Input
              label="Legal Entity"
              value={draft.legalEntity}
              onChange={(e) => update('legalEntity', e.target.value)}
            />
          </div>
        )}

        {/* Step 3: Compensation overview */}
        {step === 3 && (
          <div className="space-y-4">
            {!canViewCompensation ? (
              <div className="border border-[#e6e7ea] bg-[#fafbfc] p-4 text-[13px] text-[#5b6270]">
                Compensation configuration is restricted to authorized HR and Payroll roles.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <Select
                    label="Currency"
                    value={draft.currency}
                    onChange={(e) => update('currency', e.target.value)}
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                  </Select>
                  <Input
                    label="Annual Compensation (Display Only)"
                    placeholder="e.g. 1800000"
                    value={draft.annualCtcDisplay}
                    onChange={(e) => update('annualCtcDisplay', e.target.value)}
                    error={showStepErrors ? validation.errors.annualCtcDisplay : undefined}
                  />
                  <Input
                    label="Effective Date"
                    type="date"
                    value={draft.compensationEffectiveDate}
                    onChange={(e) => update('compensationEffectiveDate', e.target.value)}
                  />
                </div>
                <p className="text-[12px] text-[#7b7f8a] m-0">
                  Note: Display overview only. Salary structures and statutory configurations are
                  managed separately under Payroll.
                </p>
              </>
            )}
          </div>
        )}

        {/* Step 4: Access & onboarding */}
        {step === 4 && (
          <div className="space-y-4">
            {!canInvite || assignableRoles.length === 0 ? (
              <div className="border border-[#e6e7ea] bg-[#fafbfc] p-4 text-[13px] text-[#5b6270]">
                Your role does not include user account provisioning permissions. Only the employee
                master record will be created.
              </div>
            ) : (
              <>
                <label className="flex items-center gap-2.5 text-[13.5px] font-medium text-[#14161c] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.createLoginAccount}
                    onChange={(e) => update('createLoginAccount', e.target.checked)}
                  />
                  <span>Create VetanOS login account &amp; send email invitation</span>
                </label>

                {draft.createLoginAccount && (
                  <div className="space-y-3 border border-[#e6e7ea] rounded-[8px] p-4 bg-[#fafbfc]">
                    <Select
                      label="Assigned Application Role"
                      value={draft.inviteRole}
                      onChange={(e) => update('inviteRole', e.target.value as RoleCode)}
                    >
                      {assignableRoles.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </Select>
                    <div className="text-[12.5px] text-[#14161c] flex items-center gap-2">
                      <Mail className="w-4 h-4 text-[#2b8bf2] shrink-0" />
                      <span>
                        Invitation destination: <strong>{draft.workEmail || '—'}</strong>
                      </span>
                    </div>
                    <div className="text-[12px] text-[#5b6270] flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#16a34a] shrink-0 mt-0.5" />
                      <span>
                        No temporary password is created or shown. The employee verifies their email
                        and sets their own 12+ character password via the secure invitation link.
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Step 5: Review & submit */}
        {step === 5 && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-[#e6e7ea] rounded-[8px] p-4 bg-[#fafbfc] text-[13px]">
              <div>
                <div className="text-[11px] uppercase text-[#7b7f8a]">Employee</div>
                <div className="font-medium text-[#14161c]">
                  {[draft.firstName, draft.middleName, draft.lastName].filter(Boolean).join(' ')}
                </div>
                <div className="text-[#5b6270]">{draft.workEmail}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#7b7f8a]">Role &amp; Department</div>
                <div className="font-medium text-[#14161c]">
                  {draft.designation} · {draft.department}
                </div>
                <div className="text-[#5b6270]">
                  {draft.joiningDate} · {draft.workLocation} ({draft.workMode})
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#7b7f8a]">VetanOS Login</div>
                <div className="mt-1">
                  {draft.createLoginAccount && canInvite ? (
                    <StatusLabel tone="ok">INVITE ({draft.inviteRole})</StatusLabel>
                  ) : (
                    <StatusLabel tone="muted">RECORD ONLY</StatusLabel>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#7b7f8a]">Reporting Manager</div>
                <div className="font-medium text-[#14161c]">{draft.managerId || 'Unassigned'}</div>
              </div>
            </div>
          </div>
        )}

        {/* Footer navigation */}
        <div className="flex items-center justify-between gap-3 border-t border-[#e6e7ea] pt-4">
          <div>
            {step > 1 && (
              <Button type="button" variant="secondary" size="sm" onClick={handleBack}>
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            {step < 5 ? (
              <Button type="button" variant="primary" size="sm" onClick={handleNext}>
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Button>
            ) : (
              <Button type="submit" variant="primary" size="sm" disabled={submitting}>
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>{isDemoPreview ? 'Save Demo Employee' : 'Create Employee'}</span>
              </Button>
            )}
          </div>
        </div>
      </form>
    </ModalDialog>
  );
}
