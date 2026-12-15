import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2, Users } from 'lucide-react';
import type { SalaryStructureDoc } from '../../../functions/src/payroll/types';
import {
  SalaryStructureTemplateRecord,
  TemplateComponentLine,
  callManageSalaryTemplates,
  computeStructureBreakdown,
  formatInr,
} from '../../services/payrollCoreService';
import { Button, Card, EmptyState, ModalDialog, SectionHeader, StatusLabel } from '../ui';

interface PayrollTemplatesPanelProps {
  canManage: boolean;
  assignedStructures: SalaryStructureDoc[];
  onAssignTemplate?: (template: SalaryStructureTemplateRecord) => void;
}

const DEFAULT_LINES: TemplateComponentLine[] = [
  { code: 'BASIC', name: 'Basic Salary', category: 'EARNING', calculationType: 'FIXED', value: 40000 },
  { code: 'HRA', name: 'House Rent Allowance', category: 'EARNING', calculationType: 'PERCENTAGE', value: 40 },
  { code: 'CONV', name: 'Conveyance Allowance', category: 'EARNING', calculationType: 'FIXED', value: 3000 },
  { code: 'ADV_REC', name: 'Salary Advance Recovery', category: 'DEDUCTION', calculationType: 'FIXED', value: 0 },
];

export function PayrollTemplatesPanel({
  canManage,
  assignedStructures,
  onAssignTemplate,
}: PayrollTemplatesPanelProps) {
  const [templates, setTemplates] = useState<SalaryStructureTemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [code, setCode] = useState('STD-ENG-L1');
  const [name, setName] = useState('Standard Engineering L1');
  const [description, setDescription] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [lines, setLines] = useState<TemplateComponentLine[]>(DEFAULT_LINES);

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await callManageSalaryTemplates({ action: 'LIST' });
      setTemplates(res.templates ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load salary structure templates.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const preview = useMemo(() => computeStructureBreakdown(lines), [lines]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || saving) return;
    setSaving(true);
    setError(null);
    try {
      await callManageSalaryTemplates({
        action: 'UPSERT',
        code: code.trim().toUpperCase(),
        name: name.trim(),
        description: description.trim() || undefined,
        effectiveFrom,
        components: lines,
      });
      setModalOpen(false);
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save salary structure.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Salary Structure Templates"
        badge={`${templates.length} Structures`}
        subtitle="Configure reusable earnings & deduction structures with live gross/net estimates"
        actions={
          canManage ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setCode('');
                setName('');
                setDescription('');
                setLines(DEFAULT_LINES);
                setModalOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Salary Structure</span>
            </Button>
          ) : undefined
        }
      />

      {error && (
        <div role="alert" className="border border-[#f5c2c7] bg-[#fff5f5] p-3 text-[13px] text-[#991b1b]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="border border-[#e6e7ea] p-6 flex items-center gap-2 text-[13px] text-[#7b7f8a]">
          <Loader2 className="w-4 h-4 animate-spin text-[#2b8bf2]" />
          <span>Loading salary structures...</span>
        </div>
      ) : templates.length === 0 ? (
        <EmptyState
          message="No salary structure templates created yet."
          description="Create a salary structure with configured earnings and deductions, then assign it to employees."
          actionLabel={canManage ? 'Create Salary Structure' : undefined}
          onAction={canManage ? () => setModalOpen(true) : undefined}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {templates.map((tpl) => {
            const assignedCount = assignedStructures.length;
            return (
              <Card key={tpl.template_id} padding="md" className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[15px] font-semibold text-[#14161c]">{tpl.name}</div>
                    <div className="text-[12px] font-mono text-[#7b7f8a]">
                      {tpl.code} · Effective {tpl.effective_from}
                    </div>
                  </div>
                  <StatusLabel tone={tpl.is_active ? 'ok' : 'muted'}>
                    {tpl.is_active ? 'ACTIVE' : 'INACTIVE'}
                  </StatusLabel>
                </div>

                {tpl.description && (
                  <p className="text-[12.5px] text-[#5c606b] m-0">{tpl.description}</p>
                )}

                <div className="grid grid-cols-3 gap-2 p-3 bg-[#fafbfc] border border-[#e6e7ea] text-[12px]">
                  <div>
                    <div className="text-[#7b7f8a]">Configured Gross</div>
                    <div className="font-semibold text-[#14161c] tabular-nums">
                      {formatInr(tpl.estimated_gross)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#7b7f8a]">Fixed Deductions</div>
                    <div className="font-semibold text-[#dc2626] tabular-nums">
                      -{formatInr(tpl.total_deductions)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#7b7f8a]">Estimated Net</div>
                    <div className="font-semibold text-[#15803d] tabular-nums">
                      {formatInr(tpl.estimated_net)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[12px] text-[#7b7f8a] inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>{assignedCount} active employee assignments in tenant</span>
                  </span>
                  {canManage && onAssignTemplate && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => onAssignTemplate(tpl)}
                    >
                      Assign to Employee
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create / Edit Salary Structure"
        subtitle="Add configured earnings and fixed/percentage deductions. Statutory rules remain disabled."
        maxWidthClass="max-w-[680px]"
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1">Structure Code</label>
              <input
                type="text"
                required
                placeholder="STD-ENG-L1"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] text-[13px] font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Structure Name</label>
              <input
                type="text"
                required
                placeholder="Standard Engineering L1"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] text-[13px]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Effective From</label>
              <input
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] text-[13px]"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-semibold text-[#14161c]">Component Lines</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      code: 'SPECIAL',
                      name: 'Special Allowance',
                      category: 'EARNING',
                      calculationType: 'FIXED',
                      value: 0,
                    },
                  ])
                }
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Line</span>
              </Button>
            </div>

            <div className="space-y-2 max-h-[240px] overflow-y-auto pr-1">
              {lines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    type="text"
                    value={line.code}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, code: e.target.value.toUpperCase() } : l))
                      )
                    }
                    placeholder="CODE"
                    className="col-span-2 h-[32px] px-2 border border-[#e6e7ea] text-[12px] font-mono"
                  />
                  <input
                    type="text"
                    value={line.name}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, name: e.target.value } : l))
                      )
                    }
                    placeholder="Component Name"
                    className="col-span-4 h-[32px] px-2 border border-[#e6e7ea] text-[12px]"
                  />
                  <select
                    value={line.category}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx ? { ...l, category: e.target.value as 'EARNING' | 'DEDUCTION' } : l
                        )
                      )
                    }
                    className="col-span-2 h-[32px] px-1.5 border border-[#e6e7ea] bg-white text-[12px]"
                  >
                    <option value="EARNING">Earning</option>
                    <option value="DEDUCTION">Deduction</option>
                  </select>
                  <select
                    value={line.calculationType}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, calculationType: e.target.value as 'FIXED' | 'PERCENTAGE' }
                            : l
                        )
                      )
                    }
                    className="col-span-2 h-[32px] px-1.5 border border-[#e6e7ea] bg-white text-[12px]"
                  >
                    <option value="FIXED">INR</option>
                    <option value="PERCENTAGE">% Basic</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.value}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, value: Number(e.target.value || 0) } : l))
                      )
                    }
                    className="col-span-1 h-[32px] px-1.5 border border-[#e6e7ea] text-[12px] tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    className="col-span-1 text-[#7b7f8a] hover:text-[#dc2626] flex justify-center cursor-pointer"
                    aria-label="Remove component line"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="p-3 bg-[#fafbfc] border border-[#e6e7ea] flex flex-wrap justify-between gap-4 text-[12.5px]">
            <span>Earnings: <strong>{formatInr(preview.totalEarnings)}</strong></span>
            <span>Deductions: <strong className="text-[#dc2626]">-{formatInr(preview.totalDeductions)}</strong></span>
            <span>Estimated Net: <strong className="text-[#15803d]">{formatInr(preview.estimatedNet)}</strong></span>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              {saving ? 'Saving...' : 'Save Structure'}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
