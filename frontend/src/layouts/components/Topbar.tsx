import { Bell, LogOut, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useUnreadNotificationCountQuery } from '@/modules/admin/hooks/useAdmin';
import { useLogoutMutation } from '@/modules/auth/hooks/useAuth';
import { useAuthStore } from '@/store/auth.store';
import { useUiStore, type CurrencyCode } from '@/store/ui.store';

export function Topbar() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logoutMutation = useLogoutMutation();
  const {
    sidebarCollapsed,
    toggleSidebar,
    setMobileSidebarOpen,
    currency,
    setCurrency,
  } = useUiStore();

  const { data: unreadData } = useUnreadNotificationCountQuery(Boolean(user));
  const unreadCount = unreadData?.unreadCount ?? 0;

  const handleLogout = async () => {
    await logoutMutation.mutateAsync();
    navigate(ROUTES.LOGIN, { replace: true });
  };

  return (
    <header className="flex h-14 min-w-0 shrink-0 items-center justify-between gap-2 border-b border-[#E5E2DA] bg-white px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          className="rounded-md p-1.5 text-[#1E1F22] hover:bg-[#F5F4F0] lg:hidden"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={toggleSidebar}
          className="hidden rounded-md p-1.5 text-[#5C5F66] hover:bg-[#F5F4F0] hover:text-[#1E1F22] lg:inline-flex"
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
        </button>

        <Badge tone="gold">v1 Foundation</Badge>
      </div>

      <div className="flex min-w-0 shrink-0 items-center gap-2.5 sm:gap-3">
        <select
          aria-label="Currency"
          value={currency}
          onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
          className="hidden h-8 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-2 text-xs font-semibold text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800] md:block"
        >
          <option value="INR">INR (₹)</option>
          <option value="USD">USD ($)</option>
        </select>

        {user && (
          <div className="flex min-w-0 items-center gap-2 border-l border-[#E5E2DA] pl-2.5">
            <div className="hidden max-w-[200px] text-right leading-tight lg:block">
              <div className="truncate text-xs font-semibold text-[#1E1F22]">{user.email}</div>
              <div className="truncate text-[10px] font-medium text-[#5C5F66]">
                {user.roles.map((r) => r.name).join(', ') || 'Authenticated User'}
              </div>
            </div>

            <Link
              to={ROUTES.ADMIN_NOTIFICATIONS}
              title="Notification Centre"
              aria-label="Notifications"
              className="relative inline-flex h-8 items-center rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-2 text-xs font-medium text-[#1E1F22] hover:bg-[#F5F4F0]"
            >
              <Bell className="h-3.5 w-3.5" />
              {unreadCount > 0 && (
                <span className="ml-1 inline-flex min-w-4 items-center justify-center rounded-full bg-[#F5B800] px-1 text-[10px] font-bold text-[#1E1F22]">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            <Link
              to={ROUTES.SESSIONS}
              title="Active Sessions"
              className="inline-flex h-8 items-center rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-2 text-xs font-medium text-[#1E1F22] hover:bg-[#F5F4F0]"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
            </Link>

            <Button
              variant="outline"
              size="sm"
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
              isLoading={logoutMutation.isPending}
              onClick={() => void handleLogout()}
            >
              <span className="hidden sm:inline">Sign Out</span>
            </Button>
          </div>
        )}
      </div>
    </header>
  );
}
