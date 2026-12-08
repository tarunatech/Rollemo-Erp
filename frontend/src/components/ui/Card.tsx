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
    <section className={cn('rounded-lg border border-[#E5E2DA] bg-white shadow-xs', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-4 border-b border-[#E5E2DA] px-5 py-3.5">
          <div>
            {title && <h2 className="text-sm font-bold text-[#1E1F22]">{title}</h2>}
            {subtitle && <p className="text-xs text-[#5C5F66]">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
