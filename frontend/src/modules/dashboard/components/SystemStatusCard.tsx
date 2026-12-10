import { RefreshCw } from 'lucide-react';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { useHealthStatus } from '../hooks/useHealthStatus';

export function SystemStatusCard() {
  const { data, isLoading, isError, error, refetch, isFetching } = useHealthStatus();

  if (isLoading) {
    return <LoadingState label="Checking backend connectivity..." />;
  }

  if (isError || !data) {
    return (
      <ErrorState
        title="Backend Connectivity Check Failed"
        message={error instanceof Error ? error.message : 'Unable to reach /api/v1/health'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <Card
      title="System & API Foundation Status"
      subtitle="Live connectivity check via /api/v1/health"
      actions={
        <Button
          size="sm"
          variant="outline"
          isLoading={isFetching}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
          onClick={() => void refetch()}
        >
          Refresh
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
          <div className="text-xs font-medium text-[#5C5F66]">API Status</div>
          <div className="mt-1">
            <Badge tone={data.status === 'healthy' ? 'success' : 'warning'}>
              {data.status.toUpperCase()}
            </Badge>
          </div>
        </div>

        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
          <div className="text-xs font-medium text-[#5C5F66]">PostgreSQL Pool</div>
          <div className="mt-1 flex items-center gap-2">
            <Badge tone={data.database.status === 'connected' ? 'success' : 'danger'}>
              {data.database.status.toUpperCase()}
            </Badge>
            <span className="text-xs text-[#5C5F66]">{data.database.latencyMs} ms</span>
          </div>
        </div>

        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
          <div className="text-xs font-medium text-[#5C5F66]">Service</div>
          <div className="mt-1 truncate text-sm font-bold text-[#1E1F22]">{data.service}</div>
        </div>

        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
          <div className="text-xs font-medium text-[#5C5F66]">Server Uptime</div>
          <div className="mt-1 text-sm font-bold text-[#1E1F22]">{data.uptimeSeconds}s</div>
        </div>
      </div>
    </Card>
  );
}
