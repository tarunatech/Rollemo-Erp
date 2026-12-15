import type { SelectHTMLAttributes } from 'react';
import { cn } from '@/utils/cn';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  options: readonly SelectOption[];
}

export function Select({ label, error, options, id, className, required, ...props }: SelectProps) {
  const selectId = id ?? props.name;
  const hasAsterisk = Boolean(label && /\*\s*$/.test(label));
  const isRequired = Boolean(required || hasAsterisk);
  const displayLabel = label ? label.replace(/\s*\*\s*$/, '') : undefined;

  return (
    <div className="flex flex-col gap-1">
      {displayLabel && (
        <label htmlFor={selectId} className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          {displayLabel}
          {isRequired && (
            <span className="ml-0.5 text-rose-600" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}
      <select
        id={selectId}
        required={required}
        aria-required={isRequired || undefined}
        aria-invalid={Boolean(error) || undefined}
        className={cn(
          'h-9 w-full rounded-md border bg-white px-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
          error ? 'border-rose-500' : 'border-[#E5E2DA]',
          className,
        )}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && <span className="text-xs text-rose-600">{error}</span>}
    </div>
  );
}
