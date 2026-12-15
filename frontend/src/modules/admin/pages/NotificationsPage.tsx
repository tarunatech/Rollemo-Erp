import { Bell, Check, CheckCheck } from 'lucide-react';
import { useState } from 'react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import {
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
  useNotificationsQuery,
} from '@/modules/admin/hooks/useAdmin';

export function NotificationsPage() {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { data, isLoading, isError, error, refetch } = useNotificationsQuery({
    page: 1,
    limit: 50,
    unreadOnly: unreadOnly || undefined,
  });

  const markReadMutation = useMarkNotificationReadMutation();
  const markAllReadMutation = useMarkAllNotificationsReadMutation();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notification Centre"
        description="Administrative and security alerts persisted for your account."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Notifications' },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant={unreadOnly ? 'primary' : 'outline'}
              size="sm"
              onClick={() => setUnreadOnly((v) => !v)}
            >
              {unreadOnly ? 'Showing Unread' : 'Unread Only'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<CheckCheck className="h-4 w-4" />}
              isLoading={markAllReadMutation.isPending}
              onClick={() => void markAllReadMutation.mutateAsync()}
            >
              Mark All Read
            </Button>
          </div>
        }
      />

      <Card title="All Notifications" actions={<Bell className="h-4 w-4 text-[#5C5F66]" />}>
        {isLoading ? (
          <LoadingState label="Loading notifications..." />
        ) : isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : 'Failed to load notifications'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No notifications"
            description="You are all caught up with administrative and security notifications."
          />
        ) : (
          <div className="divide-y divide-[#E5E2DA]">
            {data.data.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col justify-between gap-3 py-3 sm:flex-row sm:items-center ${
                  item.isRead ? 'opacity-75' : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge tone={item.category === 'SECURITY' ? 'danger' : 'gold'}>
                      {item.category}
                    </Badge>
                    <span className="text-sm font-semibold text-[#1E1F22]">{item.title}</span>
                    {!item.isRead && (
                      <span className="h-2 w-2 rounded-full bg-[#F5B800]" aria-label="Unread" />
                    )}
                  </div>
                  <p className="text-xs text-[#5C5F66]">{item.message}</p>
                  <p className="text-[11px] text-[#8E929B]">
                    {new Date(item.createdAt).toLocaleString()}
                  </p>
                </div>

                {!item.isRead && (
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Check className="h-3.5 w-3.5" />}
                    isLoading={markReadMutation.isPending}
                    onClick={() => void markReadMutation.mutateAsync(item.id)}
                  >
                    Mark Read
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
