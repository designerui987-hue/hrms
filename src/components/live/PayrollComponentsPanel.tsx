import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Power, Search } from 'lucide-react';
import {
  SalaryComponentRecord,
  callManageSalaryComponents,
  formatInr,
} from '../../services/payrollCoreService';
import { Button, EmptyState, ModalDialog, SectionHeader, StatusLabel } from '../ui';

interface PayrollComponentsPanelProps {
  canManage: boolean;
}

export function PayrollComponentsPanel({ canManage }: PayrollComponentsPanelProps) {
  const [components, setComponents] = useState<SalaryComponentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'EARNING' | 'DEDUCTION'>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [code, setCode] = useState('BASIC');
  const [name, setName] = useState('Basic Salary');
  const [category, setCategory] = useState<'EARNING' | 'DEDUCTION'>('EARNING');
  const [calcType, setCalcType] = useState<'FIXED' | 'PERCENTAGE'>('FIXED');
  const [defaultValue, setDefaultValue] = useState('40000');
  const [calcBasis, setCalcBasis] = useState('Monthly fixed');
  const [description, setDescription] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toISOString().slice(0, 10));

  const loadComponents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await callManageSalaryComponents({ action: 'LIST' });
      setComponents(res.components ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load salary components.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadComponents();
  }, [loadComponents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return components.filter((c) => {
      if (categoryFilter !== 'ALL' && c.category !== categoryFilter) return false;
      if (!q) return true;
      return c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q);
    });
  }, [components, search, categoryFilter]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !canManage) return;
    setSaving(true);
    setError(null);
    try {
      await callManageSalaryComponents({
        action: 'UPSERT',
        code: code.trim().toUpperCase(),
        name: name.trim(),
        category,
        calculationType: calcType,
        defaultValue: Number(defaultValue || 0),
        calculationBasis: calcBasis.trim() || undefined,
        description: description.trim() || undefined,
        effectiveFrom,
      });
      setModalOpen(false);
      await loadComponents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save salary component.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (comp: SalaryComponentRecord) => {
    if (!canManage || saving) return;
    setSaving(true);
    try {
      await callManageSalaryComponents({
        action: 'TOGGLE_STATUS',
        componentId: comp.component_id,
        isActive: !comp.is_active,
      });
      await loadComponents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update component status.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Configurable Salary Components"
        badge={`${components.length} Components`}
        subtitle="Employer-configured earnings and deductions (no statutory PF/ESIC/PT/TDS formulas)"
        actions={
          canManage ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setCode('');
                setName('');
                setCategory('EARNING');
                setCalcType('FIXED');
                setDefaultValue('0');
                setCalcBasis('Monthly fixed');
                setDescription('');
                setModalOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Component</span>
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#7b7f8a] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by component code or name..."
            className="w-full h-[36px] pl-9 pr-3 border border-[#e6e7ea] text-[13px]"
          />
        </div>
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'ALL' | 'EARNING' | 'DEDUCTION')}
          className="h-[36px] px-3 border border-[#e6e7ea] bg-white text-[13px]"
        >
          <option value="ALL">All Categories</option>
          <option value="EARNING">Earnings Only</option>
          <option value="DEDUCTION">Deductions Only</option>
        </select>
      </div>

      {error && (
        <div role="alert" className="border border-[#f5c2c7] bg-[#fff5f5] p-3 text-[13px] text-[#991b1b]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="border border-[#e6e7ea] p-6 flex items-center gap-2 text-[13px] text-[#7b7f8a]">
          <Loader2 className="w-4 h-4 animate-spin text-[#2b8bf2]" />
          <span>Loading salary components...</span>
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          message="No salary components configured yet."
          description="Add employer-configured earnings (Basic, HRA, Conveyance, Special Allowance) or deductions (Loan/Advance Recovery)."
          actionLabel={canManage ? 'Add Component' : undefined}
          onAction={canManage ? () => setModalOpen(true) : undefined}
        />
      ) : (
        <div className="border border-[#e6e7ea] overflow-x-auto bg-white">
          <table className="w-full border-collapse text-left min-w-[720px] text-[13px]">
            <thead className="bg-[#fafbfc] border-b border-[#e6e7ea] text-[12px] text-[#7b7f8a]">
              <tr>
                <th className="py-2.5 px-4 font-medium">Code</th>
                <th className="py-2.5 px-4 font-medium">Name</th>
                <th className="py-2.5 px-4 font-medium">Category</th>
                <th className="py-2.5 px-4 font-medium">Basis</th>
                <th className="py-2.5 px-4 font-medium text-right">Default Value</th>
                <th className="py-2.5 px-4 font-medium">Effective From</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                {canManage && <th className="py-2.5 px-4 font-medium text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e6e7ea]">
              {filtered.map((c) => (
                <tr key={c.component_id}>
                  <td className="py-2.5 px-4 font-mono text-[#14161c]">{c.code}</td>
                  <td className="py-2.5 px-4 text-[#14161c]">
                    <div className="font-medium">{c.name}</div>
                    {c.description && <div className="text-[11.5px] text-[#7b7f8a]">{c.description}</div>}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusLabel tone={c.category === 'EARNING' ? 'ok' : 'warn'}>
                      {c.category}
                    </StatusLabel>
                  </td>
                  <td className="py-2.5 px-4 text-[#5c606b]">
                    {c.calculation_type} {c.calculation_basis ? `· ${c.calculation_basis}` : ''}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums font-medium">
                    {c.calculation_type === 'PERCENTAGE' ? `${c.default_value}%` : formatInr(c.default_value)}
                  </td>
                  <td className="py-2.5 px-4 tabular-nums text-[#5c606b]">{c.effective_from}</td>
                  <td className="py-2.5 px-4">
                    <StatusLabel tone={c.is_active ? 'ok' : 'muted'}>
                      {c.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </StatusLabel>
                  </td>
                  {canManage && (
                    <td className="py-2.5 px-4 text-right">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => void handleToggle(c)}
                      >
                        <Power className="w-3.5 h-3.5" />
                        <span>{c.is_active ? 'Deactivate' : 'Activate'}</span>
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Configure Salary Component"
        subtitle="Create or update an employer-configured earning or deduction component."
      >
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1">Code</label>
              <input
                type="text"
                required
                placeholder="e.g. BASIC, HRA, CONV"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] text-[13px] font-mono"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Name</label>
              <input
                type="text"
                required
                placeholder="e.g. House Rent Allowance"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] text-[13px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as 'EARNING' | 'DEDUCTION')}
                className="w-full h-[36px] px-2.5 border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="EARNING">Earning</option>
                <option value="DEDUCTION">Deduction</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Calculation Type</label>
              <select
                value={calcType}
                onChange={(e) => setCalcType(e.target.value as 'FIXED' | 'PERCENTAGE')}
                className="w-full h-[36px] px-2.5 border border-[#e6e7ea] bg-white text-[13px]"
              >
                <option value="FIXED">Fixed (INR)</option>
                <option value="PERCENTAGE">Percentage (% of Basic)</option>
              </select>
            </div>
            <div>
              <label className="block text-[12px] font-medium mb-1">Default Value</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={defaultValue}
                onChange={(e) => setDefaultValue(e.target.value)}
                className="w-full h-[36px] px-3 border border-[#e6e7ea] text-[13px] tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium mb-1">Calculation Basis</label>
              <input
                type="text"
                value={calcBasis}
                onChange={(e) => setCalcBasis(e.target.value)}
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

          <div>
            <label className="block text-[12px] font-medium mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description"
              className="w-full h-[36px] px-3 border border-[#e6e7ea] text-[13px]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              {saving ? 'Saving...' : 'Save Component'}
            </Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
