import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

export interface CardProps {
  title?: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Card({ title, subtitle, actions, children, className }: CardProps) {
  return (
    <section
      className={cn('min-w-0 rounded-lg border border-[#E5E2DA] bg-white shadow-xs', className)}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DA] px-5 py-3.5">
          <div className="min-w-0 flex-1 basis-full sm:basis-60">
            {title && <h2 className="break-words text-sm font-bold text-[#1E1F22]">{title}</h2>}
            {subtitle && <p className="break-words text-xs text-[#5C5F66]">{subtitle}</p>}
          </div>
          {actions && <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="min-w-0 p-5">{children}</div>
    </section>
  );
}
