import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  BULK_IMPORT_HEADERS,
  BulkImportCanonicalField,
  BulkImportResponse,
  DateFormatHint,
  ParsedWorkbookResult,
  ValidatedImportRow,
  callBulkImportEmployees,
  downloadBulkImportErrorReport,
  downloadBulkImportTemplate,
  parseEmployeeExcelBuffer,
  validateMappedEmployeeRows,
} from '../../services/employeeBulkImportService';
import { callListEmployees, type EmployeeDirectoryDto } from '../../services/employeeMasterService';
import { Button, ConfirmDialog, SectionHeader, StatusLabel } from '../ui';

export function EmployeeBulkImportPanel() {
  const [existingEmployees, setExistingEmployees] = useState<
    Array<{ employeeId: string; workEmail: string }>
  >([]);
  const [fileName, setFileName] = useState<string>('');
  const [parsed, setParsed] = useState<ParsedWorkbookResult | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<BulkImportCanonicalField, string>>>({});
  const [dateFormatHint, setDateFormatHint] = useState<DateFormatHint>('AUTO');
  const [filterMode, setFilterMode] = useState<'all' | 'valid' | 'errors'>('all');
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<BulkImportResponse | null>(null);

  useEffect(() => {
    void callListEmployees({ pageSize: 200 })
      .then((res) => {
        setExistingEmployees(
          res.employees.map((e: EmployeeDirectoryDto) => ({
            employeeId: e.employeeId,
            workEmail: e.workEmail,
          }))
        );
      })
      .catch(() => {
        // Server still enforces duplicate checks even if preview list is unavailable
      });
  }, []);

  const validatedRows: ValidatedImportRow[] = useMemo(() => {
    if (!parsed) return [];
    return validateMappedEmployeeRows(parsed.rawRows, mapping, existingEmployees, {
      date1904: parsed.date1904,
      dateFormatHint,
    });
  }, [parsed, mapping, existingEmployees, dateFormatHint]);

  const validRows = useMemo(() => validatedRows.filter((r) => r.isValid), [validatedRows]);
  const invalidRows = useMemo(() => validatedRows.filter((r) => !r.isValid), [validatedRows]);

  const displayedRows = useMemo(() => {
    if (filterMode === 'valid') return validRows;
    if (filterMode === 'errors') return invalidRows;
    return validatedRows;
  }, [filterMode, validRows, invalidRows, validatedRows]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setParseError(null);
    setResult(null);
    if (!file) return;

    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      setParsed(null);
      setParseError('Only .xlsx Excel workbooks are supported. Please download and use the VetanOS template.');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const parsedResult = parseEmployeeExcelBuffer(buffer);
      setFileName(file.name);
      setParsed(parsedResult);
      setMapping(parsedResult.suggestedMapping);
    } catch (err) {
      setParsed(null);
      setParseError(err instanceof Error ? err.message : 'Unable to parse Excel workbook.');
    }
  };

  const handleCommitImport = async () => {
    if (!parsed || validRows.length === 0 || importing) return;
    setImporting(true);
    setParseError(null);
    try {
      const res = await callBulkImportEmployees({
        fileName: fileName || 'employee_import.xlsx',
        fileChecksum: parsed.fileChecksum,
        rows: validatedRows,
      });
      setResult(res);
      setConfirmOpen(false);
      if (res.successCount > 0) {
        const refreshed = await callListEmployees({ pageSize: 200 }).catch(() => null);
        if (refreshed) {
          setExistingEmployees(
            refreshed.employees.map((e: EmployeeDirectoryDto) => ({
              employeeId: e.employeeId,
              workEmail: e.workEmail,
            }))
          );
        }
      }
    } catch (err) {
      setConfirmOpen(false);
      setParseError(err instanceof Error ? err.message : 'Bulk import failed on server.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Employee Excel Bulk Upload"
        badge="Tenant-Isolated"
        subtitle="Import employees via .xlsx with column mapping, row validation, and audit logging"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => downloadBulkImportTemplate(true)}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Template (10 Sample Rows)</span>
            </Button>
          </div>
        }
      />

      <div className="border border-[#e6e7ea] bg-[#fafbfc] p-4 flex items-start gap-3 text-[12.5px] text-[#5c606b]">
        <ShieldCheck className="w-4 h-4 text-[#2b8bf2] shrink-0 mt-0.5" />
        <div>
          <strong className="text-[#14161c]">Security &amp; Tenant Isolation:</strong> Tenant ID is
          derived strictly from your authenticated session on the server. Passwords, PAN, Aadhaar,
          and bank details are prohibited in bulk uploads and rejected automatically.
        </div>
      </div>

      {/* Upload Box */}
      <div className="border border-dashed border-[#cfd4dc] bg-white p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 bg-[#eef5ff] text-[#2b8bf2] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[14px] font-medium text-[#14161c]">
              {fileName ? `Loaded: ${fileName}` : 'Upload Employee_Import (.xlsx) workbook'}
            </div>
            <div className="text-[12.5px] text-[#7b7f8a]">
              Max 500 rows per batch. Duplicate file checksums are safely blocked.
            </div>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 h-[38px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13px] font-medium cursor-pointer shrink-0">
          <Upload className="w-4 h-4" />
          <span>Choose .xlsx File</span>
          <input
            type="file"
            accept=".xlsx"
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />
        </label>
      </div>

      {parseError && (
        <div
          role="alert"
          className="border border-[#f5c2c7] bg-[#fff5f5] p-3.5 text-[13px] text-[#991b1b] flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{parseError}</span>
        </div>
      )}

      {result && (
        <div className="border border-[#bbf7d0] bg-[#f0fdf4] p-4 text-[13px] text-[#166534] space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {result.duplicateBatch
                ? 'Duplicate Upload Prevented'
                : `Bulk Import ${result.status}`}
            </span>
          </div>
          <div>
            Batch ID: <span className="font-mono">{result.batchId ?? 'N/A'}</span> · Total:{' '}
            {result.totalRows} · Imported: {result.successCount} · Failed: {result.failedCount}
          </div>
          {result.message && <div>{result.message}</div>}
        </div>
      )}

      {/* Column Mapping */}
      {parsed && (
        <div className="border border-[#e6e7ea] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14.5px] font-semibold text-[#14161c] m-0">
                Column Mapping ({parsed.sheetName})
              </h3>
              <p className="text-[12.5px] text-[#7b7f8a] m-0">
                Verify or adjust how spreadsheet columns map to VetanOS employee fields.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <StatusLabel tone="ok">{validRows.length} Valid</StatusLabel>
              {invalidRows.length > 0 && (
                <StatusLabel tone="danger">{invalidRows.length} Invalid</StatusLabel>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {BULK_IMPORT_HEADERS.map((field) => (
              <div key={field}>
                <label className="block text-[11.5px] font-medium text-[#5c606b] mb-1">
                  {field}
                </label>
                <select
                  value={mapping[field] ?? ''}
                  onChange={(e) =>
                    setMapping((prev) => ({
                      ...prev,
                      [field]: e.target.value || undefined,
                    }))
                  }
                  className="w-full h-[34px] px-2.5 border border-[#e6e7ea] bg-white text-[12.5px] text-[#14161c]"
                >
                  <option value="">-- Unmapped --</option>
                  {parsed.rawHeaders.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
                {field === 'joiningDate' && (
                  <div className="mt-1.5 space-y-1">
                    <div className="text-[11px] text-[#7b7f8a]">
                      Accepts Excel serials, Date cells, YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY
                    </div>
                    <select
                      aria-label="Joining date format"
                      value={dateFormatHint}
                      onChange={(e) => setDateFormatHint(e.target.value as DateFormatHint)}
                      className="w-full h-[28px] px-2 border border-[#e6e7ea] bg-[#fafbfc] text-[11.5px] text-[#5c606b]"
                    >
                      <option value="AUTO">Date format: Auto (ISO / Excel / Unambiguous)</option>
                      <option value="DD/MM/YYYY">Date format: DD/MM/YYYY</option>
                      <option value="MM/DD/YYYY">Date format: MM/DD/YYYY</option>
                    </select>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Preview Table */}
      {parsed && (
        <div className="border border-[#e6e7ea] bg-white">
          <div className="p-4 border-b border-[#e6e7ea] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFilterMode('all')}
                className={`px-3 py-1 text-[12px] font-medium border cursor-pointer ${
                  filterMode === 'all'
                    ? 'border-[#2b8bf2] bg-[#eef5ff] text-[#2b8bf2]'
                    : 'border-[#e6e7ea] text-[#5c606b]'
                }`}
              >
                All ({validatedRows.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('valid')}
                className={`px-3 py-1 text-[12px] font-medium border cursor-pointer ${
                  filterMode === 'valid'
                    ? 'border-[#15803d] bg-[#f0fdf4] text-[#15803d]'
                    : 'border-[#e6e7ea] text-[#5c606b]'
                }`}
              >
                Valid ({validRows.length})
              </button>
              <button
                type="button"
                onClick={() => setFilterMode('errors')}
                className={`px-3 py-1 text-[12px] font-medium border cursor-pointer ${
                  filterMode === 'errors'
                    ? 'border-[#dc2626] bg-[#fff5f5] text-[#dc2626]'
                    : 'border-[#e6e7ea] text-[#5c606b]'
                }`}
              >
                Errors ({invalidRows.length})
              </button>
            </div>

            <div className="flex items-center gap-2">
              {invalidRows.length > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => downloadBulkImportErrorReport(validatedRows)}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Error Report</span>
                </Button>
              )}
              <Button
                variant="primary"
                size="sm"
                disabled={validRows.length === 0 || importing}
                onClick={() => setConfirmOpen(true)}
              >
                {importing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                <span>Commit {validRows.length} Valid Employees</span>
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[380px]">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead className="bg-[#fafbfc] border-b border-[#e6e7ea] text-[#7b7f8a] sticky top-0">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Row</th>
                  <th className="py-2.5 px-3 font-medium">Code</th>
                  <th className="py-2.5 px-3 font-medium">Name</th>
                  <th className="py-2.5 px-3 font-medium">Work Email</th>
                  <th className="py-2.5 px-3 font-medium">Dept / Role</th>
                  <th className="py-2.5 px-3 font-medium">Manager</th>
                  <th className="py-2.5 px-3 font-medium">Joining</th>
                  <th className="py-2.5 px-3 font-medium">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e6e7ea]">
                {displayedRows.map((r) => (
                  <tr key={`${r.rowNumber}-${r.employeeCode}`} className={r.isValid ? '' : 'bg-[#fff8f8]'}>
                    <td className="py-2.5 px-3 tabular-nums text-[#7b7f8a]">{r.rowNumber}</td>
                    <td className="py-2.5 px-3 font-mono text-[#14161c]">{r.employeeCode || '—'}</td>
                    <td className="py-2.5 px-3 text-[#14161c]">
                      {`${r.firstName} ${r.lastName}`.trim() || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[#5c606b]">{r.workEmail || '—'}</td>
                    <td className="py-2.5 px-3 text-[#5c606b]">
                      {r.department} / {r.designation}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#7b7f8a]">
                      {r.managerEmployeeCode || '—'}
                    </td>
                    <td className="py-2.5 px-3 tabular-nums text-[#5c606b]">
                      {r.joiningDate || '—'}
                    </td>
                    <td className="py-2.5 px-3">
                      {r.isValid ? (
                        <StatusLabel tone="ok">Valid</StatusLabel>
                      ) : (
                        <span className="text-[#b91c1c] text-[12px]">{r.errors.join('; ')}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm Employee Bulk Import"
        message={`You are about to import ${validRows.length} validated employee record(s) into your tenant (${invalidRows.length} invalid row(s) will be skipped and logged). This action is recorded in the tenant audit log.`}
        confirmLabel={importing ? 'Importing...' : 'Confirm & Import'}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => void handleCommitImport()}
      />
    </div>
  );
}
