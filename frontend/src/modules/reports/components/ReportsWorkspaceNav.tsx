import { Link, useLocation } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Badge } from '@/components/ui';
import { cn } from '@/utils/cn';
import type { ReportCategoryCatalogItem } from '../types/reports.types';

export interface ReportsWorkspaceNavProps {
  categories: ReportCategoryCatalogItem[];
}

export function ReportsWorkspaceNav({ categories }: ReportsWorkspaceNavProps) {
  const location = useLocation();
  const isOverview = location.pathname === ROUTES.REPORTS;

  return (
    <nav
      aria-label="Reports categories"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E5E2DA] bg-white p-2"
    >
      <Link
        to={ROUTES.REPORTS}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
          isOverview
            ? 'bg-[#1E1F22] text-white'
            : 'text-[#5C5F66] hover:bg-[#F5F4F0] hover:text-[#1E1F22]',
        )}
      >
        Executive Hub
      </Link>

      {categories
        .filter((cat) => cat.category !== 'executive')
        .map((cat) => {
          const path = ROUTES.reportsCategory(cat.category);
          const active = location.pathname === path;
          return (
            <Link
              key={cat.category}
              to={path}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
                active
                  ? 'bg-[#F5B800] text-[#1E1F22]'
                  : 'text-[#5C5F66] hover:bg-[#F5F4F0] hover:text-[#1E1F22]',
              )}
            >
              <span>{cat.title.replace(/ Reports$/, '')}</span>
              {cat.availabilityStatus === 'SOURCE_MODULE_NOT_IMPLEMENTED' && (
                <Badge tone="neutral" className="text-[10px] px-1 py-0">
                  Pending
                </Badge>
              )}
            </Link>
          );
        })}
    </nav>
  );
}
