import { Link, useLocation } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

export function MrpNavTabs() {
  const { pathname } = useLocation();
  const user = useAuthStore((s) => s.user);

  const tabs = [
    {
      label: 'Overview',
      to: ROUTES.MRP,
      show: hasAnyPermission(user, ['mrp.plans.read', 'mrp.shortages.read']),
      match: (p: string) => p === ROUTES.MRP,
    },
    {
      label: 'MRP Plans',
      to: ROUTES.MRP_PLANS,
      show: hasPermission(user, 'mrp.plans.read'),
      match: (p: string) =>
        p.startsWith(ROUTES.MRP_PLANS) && !p.startsWith(ROUTES.MRP_PLAN_CREATE),
    },
    {
      label: 'Run New Plan',
      to: ROUTES.MRP_PLAN_CREATE,
      show: hasPermission(user, 'mrp.plans.run'),
      match: (p: string) => p === ROUTES.MRP_PLAN_CREATE,
    },
    {
      label: 'Material Shortages',
      to: ROUTES.MRP_SHORTAGES,
      show: hasAnyPermission(user, ['mrp.shortages.read', 'mrp.plans.read']),
      match: (p: string) => p.startsWith(ROUTES.MRP_SHORTAGES),
    },
  ].filter((t) => t.show);

  return (
    <nav
      aria-label="MRP workspace sections"
      className="flex flex-wrap gap-1.5 rounded-lg border border-[#E5E2DA] bg-[#FAF9F5] p-1.5"
    >
      {tabs.map((tab) => {
        const active = tab.match(pathname);
        return (
          <Link
            key={tab.to}
            to={tab.to}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              active
                ? 'bg-[#004B57] text-white shadow-sm'
                : 'text-[#5C5F66] hover:bg-[#EEECE6] hover:text-[#1E1F22]'
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
