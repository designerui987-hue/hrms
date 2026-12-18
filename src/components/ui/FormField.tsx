import React from 'react';

interface BaseFieldProps {
  label?: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  className?: string;
}

export interface InputProps
  extends BaseFieldProps,
    Omit<React.InputHTMLAttributes<HTMLInputElement>, 'className'> {}

export function Input({
  label,
  hint,
  error,
  required,
  className = '',
  id,
  ...props
}: InputProps) {
  return (
    <label htmlFor={id} className={`block space-y-1.5 ${className}`}>
      {label && (
        <span className="block text-[12px] font-medium text-[#14161c]">
          {label}
          {required && <span className="text-[#dc2626] ml-0.5">*</span>}
        </span>
      )}
      <input
        id={id}
        required={required}
        className={`w-full h-[38px] px-3 rounded-[8px] border bg-white text-[13px] text-[#14161c] placeholder:text-[#9ca3af] transition-colors focus:outline-none ${
          error
            ? 'border-[#dc2626] focus:border-[#dc2626]'
            : 'border-[#e6e7ea] focus:border-[#2b8bf2]'
        }`}
        {...props}
      />
      {error ? (
        <span className="block text-[11.5px] text-[#dc2626]">{error}</span>
      ) : hint ? (
        <span className="block text-[11.5px] text-[#7b7f8a]">{hint}</span>
      ) : null}
    </label>
  );
}

export interface SelectProps
  extends BaseFieldProps,
    Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'className'> {}

export function Select({
  label,
  hint,
  error,
  required,
  className = '',
  id,
  children,
  ...props
}: SelectProps) {
  return (
    <label htmlFor={id} className={`block space-y-1.5 ${className}`}>
      {label && (
        <span className="block text-[12px] font-medium text-[#14161c]">
          {label}
          {required && <span className="text-[#dc2626] ml-0.5">*</span>}
        </span>
      )}
      <select
        id={id}
        required={required}
        className={`w-full h-[38px] px-3 rounded-[8px] border bg-white text-[13px] text-[#14161c] transition-colors focus:outline-none ${
          error
            ? 'border-[#dc2626] focus:border-[#dc2626]'
            : 'border-[#e6e7ea] focus:border-[#2b8bf2]'
        }`}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <span className="block text-[11.5px] text-[#dc2626]">{error}</span>
      ) : hint ? (
        <span className="block text-[11.5px] text-[#7b7f8a]">{hint}</span>
      ) : null}
    </label>
  );
}

export interface TextareaProps
  extends BaseFieldProps,
    Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'> {}

export function Textarea({
  label,
  hint,
  error,
  required,
  className = '',
  id,
  ...props
}: TextareaProps) {
  return (
    <label htmlFor={id} className={`block space-y-1.5 ${className}`}>
      {label && (
        <span className="block text-[12px] font-medium text-[#14161c]">
          {label}
          {required && <span className="text-[#dc2626] ml-0.5">*</span>}
        </span>
      )}
      <textarea
        id={id}
        required={required}
        className={`w-full min-h-[88px] p-3 rounded-[8px] border bg-white text-[13px] text-[#14161c] placeholder:text-[#9ca3af] transition-colors focus:outline-none ${
          error
            ? 'border-[#dc2626] focus:border-[#dc2626]'
            : 'border-[#e6e7ea] focus:border-[#2b8bf2]'
        }`}
        {...props}
      />
      {error ? (
        <span className="block text-[11.5px] text-[#dc2626]">{error}</span>
      ) : hint ? (
        <span className="block text-[11.5px] text-[#7b7f8a]">{hint}</span>
      ) : null}
    </label>
  );
}
