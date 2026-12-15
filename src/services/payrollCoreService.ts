import { invokeSupabaseFunction } from '../lib/supabase';
import type { PayslipDoc } from '../../functions/src/payroll/types';
import { roundCurrency } from '../../functions/src/payroll/types';

export interface SalaryComponentRecord {
  component_id: string;
  tenant_id: string;
  code: string;
  name: string;
  category: 'EARNING' | 'DEDUCTION';
  calculation_type: 'FIXED' | 'PERCENTAGE';
  default_value: number;
  calculation_basis: string | null;
  description: string | null;
  is_active: boolean;
  effective_from: string;
  effective_to: string | null;
  updated_at: string;
}

export interface TemplateComponentLine {
  code: string;
  name: string;
  category: 'EARNING' | 'DEDUCTION';
  calculationType: 'FIXED' | 'PERCENTAGE';
  value: number;
  computedAmount?: number;
}

export interface SalaryStructureTemplateRecord {
  template_id: string;
  tenant_id: string;
  code: string;
  name: string;
  description: string | null;
  components: TemplateComponentLine[];
  total_earnings: number;
  total_deductions: number;
  estimated_gross: number;
  estimated_net: number;
  effective_from: string;
  is_active: boolean;
  updated_at: string;
}

export interface PayrollExceptionItem {
  employeeId: string;
  displayName: string;
  department: string;
  designation: string;
  reason: string;
}

export interface PayrollActivityItem {
  id: string;
  run_id: string;
  action: string;
  actor_email: string | null;
  actor_role: string;
  previous_stage: string | null;
  next_stage: string;
  comment: string | null;
  created_at: string;
}

export interface PayrollDashboardSummary {
  currentMonth: string;
  totalActiveEmployees: number;
  eligibleEmployeesCount: number;
  payrollRunsCount: number;
  draftRunsCount: number;
  pendingApprovalCount: number;
  approvedRunsCount: number;
  exceptionsCount: number;
  monthlyPayrollAmount: number;
  exceptions: PayrollExceptionItem[];
  recentActivity: PayrollActivityItem[];
}

export function computeStructureBreakdown(rawLines: TemplateComponentLine[]): {
  lines: Array<TemplateComponentLine & { computedAmount: number }>;
  totalEarnings: number;
  totalDeductions: number;
  estimatedGross: number;
  estimatedNet: number;
} {
  const basicLine = rawLines.find((l) => l.code === 'BASIC' && l.calculationType === 'FIXED');
  const basicAmount = basicLine ? roundCurrency(Math.max(0, Number(basicLine.value ?? 0))) : 0;

  let totalEarnings = 0;
  let totalDeductions = 0;

  const lines = rawLines.map((l) => {
    const val = roundCurrency(Math.max(0, Number(l.value ?? 0)));
    const computedAmount =
      l.calculationType === 'PERCENTAGE'
        ? roundCurrency((basicAmount * val) / 100)
        : roundCurrency(val);
    if (l.category === 'EARNING') {
      totalEarnings = roundCurrency(totalEarnings + computedAmount);
    } else {
      totalDeductions = roundCurrency(totalDeductions + computedAmount);
    }
    return { ...l, value: val, computedAmount };
  });

  const estimatedGross = roundCurrency(totalEarnings);
  const estimatedNet = roundCurrency(Math.max(0, estimatedGross - totalDeductions));

  return { lines, totalEarnings, totalDeductions, estimatedGross, estimatedNet };
}

export async function callManageSalaryComponents(
  payload:
    | { action: 'LIST' }
    | { action: 'TOGGLE_STATUS'; componentId: string; isActive: boolean }
    | {
        action: 'UPSERT';
        componentId?: string;
        code: string;
        name: string;
        category: 'EARNING' | 'DEDUCTION';
        calculationType: 'FIXED' | 'PERCENTAGE';
        defaultValue: number;
        calculationBasis?: string;
        description?: string;
        effectiveFrom: string;
        effectiveTo?: string;
        isActive?: boolean;
      }
): Promise<{ components?: SalaryComponentRecord[]; component?: SalaryComponentRecord }> {
  return invokeSupabaseFunction<
    Record<string, unknown>,
    { components?: SalaryComponentRecord[]; component?: SalaryComponentRecord }
  >('manageSalaryComponents', payload as Record<string, unknown>);
}

export async function callManageSalaryTemplates(
  payload:
    | { action: 'LIST' }
    | { action: 'TOGGLE_STATUS'; templateId: string; isActive: boolean }
    | {
        action: 'UPSERT';
        templateId?: string;
        code: string;
        name: string;
        description?: string;
        effectiveFrom: string;
        components: TemplateComponentLine[];
        isActive?: boolean;
      }
): Promise<{ templates?: SalaryStructureTemplateRecord[]; template?: SalaryStructureTemplateRecord }> {
  return invokeSupabaseFunction<
    Record<string, unknown>,
    { templates?: SalaryStructureTemplateRecord[]; template?: SalaryStructureTemplateRecord }
  >('manageSalaryTemplates', payload as Record<string, unknown>);
}

export async function callGetPayrollDashboard(periodCode?: string): Promise<PayrollDashboardSummary> {
  return invokeSupabaseFunction<Record<string, unknown>, PayrollDashboardSummary>(
    'getPayrollDashboard',
    periodCode ? { periodCode } : {}
  );
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(amount ?? 0));
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/\//g, '&#x2F;');
}

export function buildPrintablePayslipHtml(
  payslip: PayslipDoc,
  tenantLabel: string,
  employeeName?: string
): string {
  const safeTenant = escapeHtml(tenantLabel);
  const safePeriodCode = escapeHtml(payslip.periodCode);
  const safeStage = escapeHtml(payslip.stage);
  const safeEmpId = escapeHtml(payslip.employeeId);
  const safeEmpName = escapeHtml(employeeName || payslip.employeeId);
  const safePeriodStart = escapeHtml(payslip.periodStart);
  const safePeriodEnd = escapeHtml(payslip.periodEnd);
  const safeStructureId = escapeHtml(payslip.salaryStructureId);
  const safeStructureVersion = escapeHtml(payslip.salaryStructureVersion);
  const safePayslipId = escapeHtml(payslip.payslipId);

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Payslip ${safePeriodCode} - ${safeEmpId}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; color: #14161c; padding: 32px; max-width: 760px; margin: 0 auto; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .muted { color: #6b7280; font-size: 12px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 20px 0; padding: 14px; border: 1px solid #e5e7eb; background: #fafbfc; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
    th, td { padding: 10px 12px; border-bottom: 1px solid #e5e7eb; text-align: left; }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    .total { font-weight: 700; background: #f3f4f6; }
    .notice { margin-top: 20px; padding: 12px; border: 1px solid #fde68a; background: #fffbeb; font-size: 12px; color: #92400e; }
    @media print { button { display: none; } }
  </style>
</head>
<body>
  <div style="display:flex;justify-content:space-between;align-items:flex-start;">
    <div>
      <h1>${safeTenant} — Employee Payslip</h1>
      <div class="muted">Pay Period: ${safePeriodCode} · Status: ${safeStage}</div>
    </div>
    <button onclick="window.print()" style="padding:8px 14px;background:#2b8bf2;color:#fff;border:none;cursor:pointer;">Print / Save PDF</button>
  </div>
  <div class="grid">
    <div><strong>Employee ID:</strong> ${safeEmpId}</div>
    <div><strong>Employee Name:</strong> ${safeEmpName}</div>
    <div><strong>Pay Period:</strong> ${safePeriodStart} to ${safePeriodEnd}</div>
    <div><strong>Structure ID:</strong> ${safeStructureId}</div>
    <div><strong>Structure Version:</strong> v${safeStructureVersion}</div>
    <div><strong>Payslip ID:</strong> ${safePayslipId}</div>
  </div>
  <table>
    <thead><tr><th>Configured Component</th><th class="num">Amount (INR)</th></tr></thead>
    <tbody>
      <tr><td>Basic Salary</td><td class="num">${escapeHtml(formatInr(payslip.basicMonthly))}</td></tr>
      <tr><td>Allowances</td><td class="num">${escapeHtml(formatInr(payslip.allowancesMonthly))}</td></tr>
      <tr><td>Other Earnings</td><td class="num">${escapeHtml(formatInr(payslip.otherEarningsMonthly))}</td></tr>
      <tr class="total"><td>Gross Earnings</td><td class="num">${escapeHtml(formatInr(payslip.grossMonthly))}</td></tr>
      <tr><td>Fixed Configured Deductions</td><td class="num">-${escapeHtml(formatInr(payslip.fixedDeductionsMonthly))}</td></tr>
      <tr class="total"><td>Estimated Net Pay</td><td class="num">${escapeHtml(formatInr(payslip.netPay))}</td></tr>
    </tbody>
  </table>
  <div class="notice">
    <strong>Statutory Note:</strong> Calculated strictly from employer-configured salary components.
    Statutory deductions (PF, ESIC, Professional Tax, TDS) are pending approved financial/legal specification.
  </div>
</body>
</html>`;
}

export function openPrintablePayslipPdf(
  payslip: PayslipDoc,
  tenantLabel: string,
  employeeName?: string
): void {
  const win = window.open('', '_blank', 'width=860,height=720');
  if (!win) return;
  const html = buildPrintablePayslipHtml(payslip, tenantLabel, employeeName);
  win.document.write(html);
  win.document.close();
}
