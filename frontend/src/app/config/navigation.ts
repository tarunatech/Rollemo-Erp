import type { LucideIcon } from 'lucide-react';
import { LayoutDashboard } from 'lucide-react';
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
 * Future ERP modules register their route entry here without modifying Sidebar or Router logic.
 */
export const MODULE_NAVIGATION: readonly ModuleNavItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    path: ROUTES.DASHBOARD,
    group: 'Commercial',
    icon: LayoutDashboard,
  },
];
