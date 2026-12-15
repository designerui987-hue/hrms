import type { PayrollRunStage } from '../../functions/src/rbac';
import type {
  CalculatePayrollRunInput,
  CalculatePayrollRunResult,
  ExportPayrollRunInput,
  ListPayrollRunsInput,
  ListPayrollRunsResult,
  ListPayslipsInput,
  ListPayslipsResult,
  ListSalaryStructuresInput,
  ListSalaryStructuresResult,
  LockPayrollRunInput,
  PayrollCompensationScope,
  PayrollRunDoc,
  PayslipDoc,
  PreparePayrollRunInput,
  ReviewPayrollRunInput,
  SalaryStructureDoc,
  SubmitPayrollForReviewInput,
  UpsertSalaryStructureInput,
} from '../../functions/src/payroll/types';
import {
  PAYROLL_CURRENCY,
  VALID_PAYROLL_STAGES,
  isValidPayrollDate,
  isValidPeriodCode,
  roundCurrency,
} from '../../functions/src/payroll/types';
import { invokeSupabaseFunction } from '../lib/supabase';

export {
  PAYROLL_CURRENCY,
  VALID_PAYROLL_STAGES,
  isValidPayrollDate,
  isValidPeriodCode,
  roundCurrency,
};

export type {
  CalculatePayrollRunInput,
  CalculatePayrollRunResult,
  ExportPayrollRunInput,
  ListPayrollRunsInput,
  ListPayrollRunsResult,
  ListPayslipsInput,
  ListPayslipsResult,
  ListSalaryStructuresInput,
  ListSalaryStructuresResult,
  LockPayrollRunInput,
  PayrollCompensationScope,
  PayrollRunDoc,
  PayrollRunStage,
  PayslipDoc,
  PreparePayrollRunInput,
  ReviewPayrollRunInput,
  SalaryStructureDoc,
  SubmitPayrollForReviewInput,
  UpsertSalaryStructureInput,
};

export interface LivePayrollBackendError {
  unavailable: boolean;
  code: string;
  message: string;
}

export function classifyPayrollCallableError(
  error: unknown,
  functionName: string
): LivePayrollBackendError {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  const rawMessage = error instanceof Error ? error.message : '';

  if (
    code === 'functions/not-found' ||
    code === 'functions/unavailable' ||
    code === 'functions/deadline-exceeded' ||
    rawMessage.toLowerCase().includes('cors') ||
    rawMessage.toLowerCase().includes('failed to fetch')
  ) {
    return {
      unavailable: true,
      code: code || 'functions/unavailable',
      message: `Live payroll service (${functionName}) is not reachable right now. Ensure Cloud Functions are deployed and try again.`,
    };
  }

  return {
    unavailable: false,
    code: code || 'unknown',
    message: rawMessage || `Payroll operation (${functionName}) failed.`,
  };
}

export function formatPayrollInr(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export async function callUpsertSalaryStructure(
  input: UpsertSalaryStructureInput
): Promise<SalaryStructureDoc> {
  return invokeSupabaseFunction<UpsertSalaryStructureInput, SalaryStructureDoc>(
    'upsertSalaryStructure',
    input
  );
}

export async function callListSalaryStructures(
  input: ListSalaryStructuresInput = {}
): Promise<ListSalaryStructuresResult> {
  return invokeSupabaseFunction<ListSalaryStructuresInput, ListSalaryStructuresResult>(
    'listSalaryStructures',
    input
  );
}

export async function callPreparePayrollRun(
  input: PreparePayrollRunInput
): Promise<PayrollRunDoc> {
  return invokeSupabaseFunction<PreparePayrollRunInput, PayrollRunDoc>('preparePayrollRun', input);
}

export async function callCalculatePayrollRun(
  input: CalculatePayrollRunInput
): Promise<CalculatePayrollRunResult> {
  return invokeSupabaseFunction<CalculatePayrollRunInput, CalculatePayrollRunResult>(
    'calculatePayrollRun',
    input
  );
}

export async function callSubmitPayrollForReview(
  input: SubmitPayrollForReviewInput
): Promise<PayrollRunDoc> {
  return invokeSupabaseFunction<SubmitPayrollForReviewInput, PayrollRunDoc>(
    'submitPayrollForReview',
    input
  );
}

export async function callReviewPayrollRun(
  input: ReviewPayrollRunInput
): Promise<PayrollRunDoc> {
  return invokeSupabaseFunction<ReviewPayrollRunInput, PayrollRunDoc>('reviewPayrollRun', input);
}

export async function callLockPayrollRun(input: LockPayrollRunInput): Promise<PayrollRunDoc> {
  return invokeSupabaseFunction<LockPayrollRunInput, PayrollRunDoc>('lockPayrollRun', input);
}

export async function callExportPayrollRun(input: ExportPayrollRunInput): Promise<PayrollRunDoc> {
  return invokeSupabaseFunction<ExportPayrollRunInput, PayrollRunDoc>('exportPayrollRun', input);
}

export async function callListPayrollRuns(
  input: ListPayrollRunsInput = {}
): Promise<ListPayrollRunsResult> {
  return invokeSupabaseFunction<ListPayrollRunsInput, ListPayrollRunsResult>(
    'listPayrollRuns',
    input
  );
}

export async function callListPayslips(
  input: ListPayslipsInput = {}
): Promise<ListPayslipsResult> {
  return invokeSupabaseFunction<ListPayslipsInput, ListPayslipsResult>('listPayslips', input);
}
