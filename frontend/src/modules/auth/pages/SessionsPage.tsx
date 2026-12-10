import { Laptop, LogOut, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import {
  useLogoutAllMutation,
  useRevokeSessionMutation,
  useSessionsQuery,
} from '@/modules/auth/hooks/useAuth';
import type { SessionSummary } from '@/types/api.types';

function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return date.toLocaleString();
}

export default function SessionsPage() {
  const navigate = useNavigate();
  const { data: sessions, isLoading, isError, error, refetch, isFetching } = useSessionsQuery();
  const revokeMutation = useRevokeSessionMutation();
  const logoutAllMutation = useLogoutAllMutation();
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);

  const handleRevokeSession = async (session: SessionSummary) => {
    await revokeMutation.mutateAsync({
      sessionId: session.id,
      isCurrent: session.isCurrent,
    });
    if (session.isCurrent) {
      navigate(ROUTES.LOGIN, { replace: true });
    }
  };

  const handleLogoutAll = async () => {
    await logoutAllMutation.mutateAsync();
    navigate(ROUTES.LOGIN, { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Active Sessions"
        description="Review active browser sessions signed into your ERP account and revoke unrecognized devices."
        breadcrumbs={[{ label: 'Settings' }, { label: 'Active Sessions' }]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refetch()}
              isLoading={isFetching}
            >
              Refresh
            </Button>
            {!confirmLogoutAll ? (
              <Button
                variant="danger"
                size="sm"
                leftIcon={<LogOut className="h-3.5 w-3.5" />}
                onClick={() => setConfirmLogoutAll(true)}
              >
                Log Out All Devices
              </Button>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  isLoading={logoutAllMutation.isPending}
                  onClick={() => void handleLogoutAll()}
                >
                  Confirm Log Out All
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmLogoutAll(false)}
                  disabled={logoutAllMutation.isPending}
                >
                  Cancel
                </Button>
              </div>
            )}
          </div>
        }
      />

      {isLoading && <LoadingState label="Loading active sessions..." />}

      {isError && (
        <ErrorState
          title="Unable to load active sessions"
          message={error instanceof Error ? error.message : 'Failed to fetch sessions'}
          onRetry={() => void refetch()}
        />
      )}

      {!isLoading && !isError && (!sessions || sessions.length === 0) && (
        <EmptyState
          title="No active sessions found"
          description="Only active authenticated sessions for your account appear here."
        />
      )}

      {!isLoading && !isError && sessions && sessions.length > 0 && (
        <Card
          title="Authenticated Sessions"
          subtitle={`${sessions.length} active ${sessions.length === 1 ? 'session' : 'sessions'}`}
        >
          <div className="divide-y divide-[#E5E2DA]">
            {sessions.map((session) => (
              <div
                key={session.id}
                className="flex flex-col justify-between gap-4 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Laptop className="h-4 w-4 text-[#5C5F66]" />
                    <span className="text-sm font-semibold text-[#1E1F22]">
                      {session.userAgent || 'Unknown browser or device'}
                    </span>
                    <Badge tone={session.status === 'ACTIVE' ? 'success' : 'neutral'}>
                      {session.status}
                    </Badge>
                    {session.isCurrent && <Badge tone="gold">Current Session</Badge>}
                  </div>

                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#5C5F66]">
                    <span>IP: {session.ipAddress ?? 'Unavailable'}</span>
                    <span>Created: {formatTimestamp(session.createdAt)}</span>
                    <span>Last active: {formatTimestamp(session.lastUsedAt)}</span>
                    <span>Expires: {formatTimestamp(session.expiresAt)}</span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Button
                    variant={session.isCurrent ? 'danger' : 'outline'}
                    size="sm"
                    leftIcon={
                      session.isCurrent ? (
                        <ShieldAlert className="h-3.5 w-3.5" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )
                    }
                    isLoading={
                      revokeMutation.isPending &&
                      revokeMutation.variables?.sessionId === session.id
                    }
                    onClick={() => void handleRevokeSession(session)}
                  >
                    {session.isCurrent ? 'Revoke & Sign Out' : 'Revoke Session'}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
