import { Building2, FileSearch, Hash, RefreshCw, Shield, Sliders, Users } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

interface SettingsNavItem {
  label: string;
  to: string;
  icon: typeof Sliders;
  permissions: string[];
  matchPrefix?: boolean;
}

const SETTINGS_NAV_ITEMS: SettingsNavItem[] = [
  {
    label: 'Control Center',
    to: ROUTES.SETTINGS,
    icon: Sliders,
    permissions: ['admin.settings.view', 'settings.system.read', 'settings.security.read'],
  },
  {
    label: 'Organization',
    to: ROUTES.SETTINGS_ORGANIZATION,
    icon: Building2,
    permissions: ['admin.organization.view', 'settings.system.read'],
  },
  {
    label: 'Numbering',
    to: ROUTES.SETTINGS_DOCUMENT_NUMBERING,
    icon: Hash,
    permissions: ['admin.document_sequences.view', 'admin.settings.view', 'settings.system.read'],
  },
  {
    label: 'Users',
    to: ROUTES.SETTINGS_USERS,
    icon: Users,
    permissions: ['admin.users.view', 'settings.users.read'],
    matchPrefix: true,
  },
  {
    label: 'Roles & Permissions',
    to: ROUTES.SETTINGS_ROLES,
    icon: Shield,
    permissions: ['admin.roles.view', 'settings.roles.read'],
    matchPrefix: true,
  },
  {
    label: 'RBAC Catalog Sync',
    to: ROUTES.SETTINGS_RBAC_SYNC,
    icon: RefreshCw,
    permissions: ['settings.rbac.sync', 'settings.permissions.read'],
  },
  {
    label: 'Audit Ledger',
    to: ROUTES.SETTINGS_AUDIT_LEDGER,
    icon: FileSearch,
    permissions: [
      'admin.audit_logs.view',
      'settings.audit.read',
      'settings.audit_sensitive.read',
      'settings.security_events.read',
    ],
  },
];

export function SettingsSubNav() {
  const location = useLocation();
  const user = useAuthStore((s) => s.user);

  const visibleItems = SETTINGS_NAV_ITEMS.filter((item) =>
    hasAnyPermission(user, item.permissions),
  );

  return (
    <nav
      aria-label="System Settings Sections"
      className="flex flex-wrap gap-1.5 rounded-lg border border-[#E5E2DA] bg-white p-1.5"
    >
      {visibleItems.map((item) => {
        const Icon = item.icon;
        const active = item.matchPrefix
          ? location.pathname.startsWith(item.to)
          : location.pathname === item.to;
        return (
          <Link
            key={item.to}
            to={item.to}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              active
                ? 'bg-[#1E1F22] text-[#F5B800]'
                : 'text-[#5C5F66] hover:bg-[#F5F4F0] hover:text-[#1E1F22]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
