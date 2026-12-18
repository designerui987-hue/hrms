import React from 'react';
import { ArrowLeft, Sparkles } from 'lucide-react';
import { Button } from './Button';

export interface ComingSoonStateProps {
  title: string;
  section: string;
  description: string;
  plannedCapabilities: readonly string[];
  onBackToDashboard: () => void;
}

export function ComingSoonState({
  title,
  section,
  description,
  plannedCapabilities,
  onBackToDashboard,
}: ComingSoonStateProps) {
  return (
    <div className="rounded-[12px] border border-[#e6e7ea] bg-white p-6 sm:p-8 shadow-[var(--shadow-card)] space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#e6e7ea] pb-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[6px] bg-[#eef5fe] text-[#1f78dc] text-[11px] font-semibold uppercase tracking-[0.06em]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{section} · Coming Soon</span>
          </div>
          <h2 className="text-[22px] font-medium tracking-[-0.02em] text-[#14161c] m-0">
            {title}
          </h2>
          <p className="text-[13.5px] text-[#5b6270] m-0 max-w-[62ch] leading-relaxed">
            {description}
          </p>
        </div>

        <Button variant="secondary" size="sm" onClick={onBackToDashboard}>
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Dashboard</span>
        </Button>
      </div>

      <div className="space-y-2.5">
        <div className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#7b7f8a]">
          Planned Stage Roadmap
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {plannedCapabilities.map((item) => (
            <div
              key={item}
              className="rounded-[8px] border border-[#e6e7ea] bg-[#f8fafc] px-3.5 py-2.5 text-[13px] text-[#14161c]"
            >
              {item}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
