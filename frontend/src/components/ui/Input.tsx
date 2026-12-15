import type { InputHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export function Input({ label, error, hint, id, className, required, ...props }: InputProps) {
  const inputId = id ?? props.name;
  const hasAsterisk = Boolean(label && /\*\s*$/.test(label));
  const isRequired = Boolean(required || hasAsterisk);
  const displayLabel = label ? label.replace(/\s*\*\s*$/, '') : undefined;

  return (
    <div className="flex flex-col gap-1">
      {displayLabel && (
        <label htmlFor={inputId} className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          {displayLabel}
          {isRequired && (
            <span className="ml-0.5 text-rose-600" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <input
        id={inputId}
        required={required}
        aria-required={isRequired || undefined}
        aria-invalid={Boolean(error) || undefined}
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
