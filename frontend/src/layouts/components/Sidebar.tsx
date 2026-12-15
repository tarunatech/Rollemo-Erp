import { X } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { MODULE_NAVIGATION, type NavGroup } from '@/app/config/navigation';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { useUiStore } from '@/store/ui.store';
import { cn } from '@/utils/cn';

const NAV_GROUPS: readonly NavGroup[] = [
  'Commercial',
  'Engineering',
  'Production',
  'Supply Chain',
  'Quality',
  'Delivery & Finance',
  'Enablement',
];

export function Sidebar() {
  const { sidebarCollapsed, mobileSidebarOpen, setMobileSidebarOpen } = useUiStore();
  const user = useAuthStore((s) => s.user);

  const renderLinks = () => (
    <nav
      className="no-scrollbar flex-1 space-y-5 overflow-y-auto px-3 py-4"
      aria-label="Primary Navigation"
    >
      {NAV_GROUPS.map((group) => {
        const items = MODULE_NAVIGATION.filter((item) => {
          if (item.group !== group) return false;
          if (item.permissions && item.permissions.length > 0) {
            return hasAnyPermission(user, item.permissions);
          }
          return !item.permission || hasPermission(user, item.permission);
        });
        if (items.length === 0) return null;

        return (
          <div key={group} className="space-y-1">
            {!sidebarCollapsed && (
              <p className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-[#8E929B]">
                {group}
              </p>
            )}
            {items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.id}
                  to={item.path}
                  onClick={() => setMobileSidebarOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-[#F5B800] text-[#1E1F22] font-semibold'
                        : 'text-[#D1D5DB] hover:bg-[#2A2C30] hover:text-white',
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </NavLink>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <>
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-[#2A2C30] bg-[#1E1F22] text-white transition-all duration-200 lg:sticky lg:top-0 lg:bottom-auto lg:left-auto lg:h-screen lg:shrink-0',
          sidebarCollapsed ? 'lg:w-16' : 'lg:w-64',
          mobileSidebarOpen ? 'translate-x-0 w-64' : '-translate-x-full lg:translate-x-0',
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-[#2A2C30] px-4">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <svg
              viewBox="0 0 32 32"
              className="h-7 w-7 shrink-0"
              aria-hidden="true"
            >
              <polygon points="16,2 28,9 28,23 16,30 4,23 4,9" fill="#F5B800" />
              <polygon points="16,2 28,9 16,16 4,9" fill="#FFD24C" />
              <polygon points="16,16 28,9 28,23 16,30" fill="#D9A300" />
            </svg>
            {!sidebarCollapsed && (
              <div className="leading-tight">
                <div className="text-sm font-extrabold tracking-wide text-white">ROLLAMO</div>
                <div className="text-[10px] font-medium tracking-widest text-[#F5B800]">
                  ENGINEERING ERP
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            className="rounded p-1 text-[#9CA3AF] hover:bg-[#2A2C30] hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {renderLinks()}

        {!sidebarCollapsed && (
          <div className="border-t border-[#2A2C30] px-4 py-3 text-[11px] text-[#9CA3AF]">
            ISO 9001:2015 Certified
          </div>
        )}
      </aside>
    </>
  );
}
