import React from 'react';
import { getInitials } from './EmployeeIdentity';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

export interface AvatarProps {
  name: string;
  size?: AvatarSize;
  status?: 'online' | 'away' | 'offline';
  className?: string;
}

const SIZE_CLASSES: Record<AvatarSize, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-[11.5px]',
  md: 'w-10 h-10 text-[13px]',
  lg: 'w-12 h-12 text-[15px]',
};

const STATUS_DOT: Record<'online' | 'away' | 'offline', string> = {
  online: 'bg-[#16a34a]',
  away: 'bg-[#d97706]',
  offline: 'bg-[#9ca3af]',
};

export function Avatar({ name, size = 'sm', status, className = '' }: AvatarProps) {
  return (
    <span className={`relative inline-flex shrink-0 ${className}`}>
      <span
        aria-hidden="true"
        className={`${SIZE_CLASSES[size]} rounded-full bg-[#eef5fe] border border-[#cde2fc] text-[#1f78dc] font-semibold inline-flex items-center justify-center select-none`}
      >
        {getInitials(name)}
      </span>
      {status && (
        <span
          aria-label={`Status: ${status}`}
          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-white ${STATUS_DOT[status]}`}
        />
      )}
    </span>
  );
}
