import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';

export interface BreadcrumbItem {
  label: string;
  to?: string;
}

interface BreadcrumbsProps {
  items: readonly BreadcrumbItem[];
}

export function Breadcrumbs({ items }: BreadcrumbsProps) {
  return (
    <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs text-[#5C5F66]">
      {items.map((item, idx) => {
        const isLast = idx === items.length - 1;
        return (
          <span key={`${item.label}-${idx}`} className="inline-flex items-center gap-1.5">
            {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-[#8E929B]" />}
            {item.to && !isLast ? (
              <Link to={item.to} className="hover:text-[#1E1F22] hover:underline">
                {item.label}
              </Link>
            ) : (
              <span className={isLast ? 'font-semibold text-[#1E1F22]' : ''}>{item.label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
