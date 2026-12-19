import {
  AlertOctagon,
  Award,
  BarChart2,
  CheckSquare,
  ClipboardCheck,
  Gauge,
  GitPullRequest,
  LayoutDashboard,
  RefreshCcw,
  ShieldAlert,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

export function QualityWorkspaceNav() {
  const user = useAuthStore((s) => s.user);
  const { pathname } = useLocation();

  const items = [
    {
      label: 'QC Dashboard',
      to: ROUTES.QUALITY,
      icon: LayoutDashboard,
      show: hasAnyPermission(user, ['quality.dashboard.read', 'quality.inspections.read']),
      active: pathname === ROUTES.QUALITY,
    },
    {
      label: 'Phase Handover Queue',
      to: ROUTES.QUALITY_HANDOVERS,
      icon: GitPullRequest,
      show: hasAnyPermission(user, ['quality.inspections.read', 'production.orders.read']),
      active: pathname.startsWith(ROUTES.QUALITY_HANDOVERS),
    },
    {
      label: 'Inspections',
      to: ROUTES.QUALITY_INSPECTIONS,
      icon: ClipboardCheck,
      show: hasAnyPermission(user, ['quality.inspections.read']),
      active: pathname.startsWith(ROUTES.QUALITY_INSPECTIONS),
    },
    {
      label: 'Gates & Plans',
      to: ROUTES.QUALITY_GATES,
      icon: CheckSquare,
      show: hasAnyPermission(user, ['quality.gates.read', 'quality.gates.manage', 'quality.inspections.read']),
      active: pathname.startsWith(ROUTES.QUALITY_GATES),
    },
    {
      label: 'Rework & Reinspection',
      to: ROUTES.QUALITY_REWORK,
      icon: RefreshCcw,
      show: hasAnyPermission(user, ['quality.rework.manage', 'quality.inspections.read']),
      active: pathname.startsWith(ROUTES.QUALITY_REWORK),
    },
    {
      label: 'NCR & 5-Why',
      to: ROUTES.QUALITY_NCRS,
      icon: AlertOctagon,
      show: hasAnyPermission(user, ['quality.ncr.read', 'quality.inspections.read']),
      active: pathname.startsWith(ROUTES.QUALITY_NCRS),
    },
    {
      label: 'CAPA',
      to: ROUTES.QUALITY_CAPA,
      icon: ShieldAlert,
      show: hasAnyPermission(user, ['quality.capa.manage', 'quality.ncr.read']),
      active: pathname.startsWith(ROUTES.QUALITY_CAPA),
    },
    {
      label: 'Calibration',
      to: ROUTES.QUALITY_CALIBRATION,
      icon: Gauge,
      show: hasAnyPermission(user, ['quality.calibration.read', 'quality.calibration.manage']),
      active: pathname.startsWith(ROUTES.QUALITY_CALIBRATION),
    },
    {
      label: 'Certificates (COC)',
      to: ROUTES.QUALITY_CERTIFICATES,
      icon: Award,
      show: hasAnyPermission(user, ['quality.certificates.read', 'quality.inspections.read']),
      active: pathname.startsWith(ROUTES.QUALITY_CERTIFICATES),
    },
    {
      label: 'Vendor & QC Reports',
      to: ROUTES.QUALITY_REPORTS,
      icon: BarChart2,
      show: hasAnyPermission(user, ['quality.reports.read', 'quality.ncr.read', 'reports.quality.read']),
      active: pathname.startsWith(ROUTES.QUALITY_REPORTS),
    },
  ].filter((item) => item.show);

  if (items.length === 0) return null;

  return (
    <nav
      aria-label="Quality Management sections"
      className="mb-5 flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-[#FAF9F5] p-1.5"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            className={
              item.active
                ? 'inline-flex items-center gap-1.5 rounded-md bg-[#1E1F22] px-3 py-1.5 text-xs font-semibold text-[#F5B800] shadow-xs'
                : 'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[#5C5F66] hover:bg-white hover:text-[#1E1F22]'
            }
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
