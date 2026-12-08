import type { InputHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Input({ label, error, hint, id, className, ...props }: InputProps) {
  const inputId = id ?? props.name;

  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label htmlFor={inputId} className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={cn(
          'h-9 w-full rounded-md border bg-white px-3 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
          error ? 'border-rose-500' : 'border-[#E5E2DA]',
          className,
        )}
        {...props}
      />
      {error && <span className="text-xs text-rose-600">{error}</span>}
      {!error && hint && <span className="text-xs text-[#5C5F66]">{hint}</span>}
    </div>
  );
}
