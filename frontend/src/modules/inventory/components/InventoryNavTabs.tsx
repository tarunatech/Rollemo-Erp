import { Link, useLocation } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

export function InventoryNavTabs() {
  const { pathname } = useLocation();
  const user = useAuthStore((s) => s.user);

  const tabs = [
    {
      label: 'Overview',
      to: ROUTES.INVENTORY,
      show: hasAnyPermission(user, ['inventory.stock.read', 'inventory.items.read', 'inventory.lots.read']),
      match: (p: string) => p === ROUTES.INVENTORY,
    },
    {
      label: 'Items & UOM',
      to: ROUTES.INVENTORY_ITEMS,
      show: hasAnyPermission(user, ['inventory.items.read', 'inventory.stock.read']),
      match: (p: string) => p.startsWith(ROUTES.INVENTORY_ITEMS),
    },
    {
      label: 'Lots & Holds',
      to: ROUTES.INVENTORY_LOTS,
      show: hasAnyPermission(user, ['inventory.lots.read', 'inventory.stock.read']),
      match: (p: string) => p.startsWith(ROUTES.INVENTORY_LOTS),
    },
    {
      label: 'Receipts (IRN)',
      to: ROUTES.INVENTORY_RECEIPTS,
      show: hasAnyPermission(user, ['inventory.receipts.read']),
      match: (p: string) => p.startsWith(ROUTES.INVENTORY_RECEIPTS),
    },
    {
      label: 'Reservations (IRV)',
      to: ROUTES.INVENTORY_RESERVATIONS,
      show: hasAnyPermission(user, ['inventory.reservations.read', 'inventory.stock.read']),
      match: (p: string) => p.startsWith(ROUTES.INVENTORY_RESERVATIONS),
    },
    {
      label: 'Issues (ISS)',
      to: ROUTES.INVENTORY_ISSUES,
      show: hasAnyPermission(user, ['inventory.issues.read', 'inventory.stock.read']),
      match: (p: string) => p.startsWith(ROUTES.INVENTORY_ISSUES),
    },
    {
      label: 'Returns & Adjustments',
      to: ROUTES.INVENTORY_RETURNS_ADJUSTMENTS,
      show: hasAnyPermission(user, [
        'inventory.returns.read',
        'inventory.supplier_returns.read',
        'inventory.adjustments.read',
      ]),
      match: (p: string) => p.startsWith(ROUTES.INVENTORY_RETURNS_ADJUSTMENTS),
    },
    {
      label: 'Stock Ledger (ITX)',
      to: ROUTES.INVENTORY_LEDGER,
      show: hasAnyPermission(user, ['inventory.ledger.read', 'inventory.stock.read']),
      match: (p: string) => p.startsWith(ROUTES.INVENTORY_LEDGER),
    },
    {
      label: 'Reports (16)',
      to: ROUTES.INVENTORY_REPORTS,
      show: hasAnyPermission(user, ['reports.inventory.read']),
      match: (p: string) => p.startsWith(ROUTES.INVENTORY_REPORTS),
    },
  ].filter((t) => t.show);

  return (
    <nav
      aria-label="Inventory workspace sections"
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
                ? 'bg-[#1E1F22] text-white shadow-sm'
                : 'text-[#5C5F66] hover:bg-[#ECE9DF] hover:text-[#1E1F22]'
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
