import type { LucideIcon } from 'lucide-react';
import { LayoutDashboard, ShieldCheck } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';

export type NavGroup =
  | 'Commercial'
  | 'Engineering'
  | 'Production'
  | 'Supply Chain'
  | 'Quality'
  | 'Delivery & Finance'
  | 'Enablement';

export interface ModuleNavItem {
  id: string;
  label: string;
  path: string;
  group: NavGroup;
  icon: LucideIcon;
  permission?: string;
}

/**
 * Centralized module navigation registry.
 * UI visibility checks via `permission` are UX hints only; backend APIs enforce RBAC authoritatively.
 */
export const MODULE_NAVIGATION: readonly ModuleNavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    path: ROUTES.DASHBOARD,
    group: 'Commercial',
    icon: LayoutDashboard,
  },
  {
    id: 'sessions',
    label: 'Active Sessions',
    path: ROUTES.SESSIONS,
    group: 'Enablement',
    icon: ShieldCheck,
  },
];
