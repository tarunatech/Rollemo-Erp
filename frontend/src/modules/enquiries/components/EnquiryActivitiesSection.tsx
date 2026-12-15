import { Clock } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Select } from '@/components/ui';
import { useEnquiryActivitiesQuery } from '../hooks/useEnquiries';
import type { CommercialActivityType, SortOrder } from '../types/enquiries.types';
import { getSafeEnquiryErrorMessage } from '../utils/enquiryApiError';
import { formatActivityTypeLabel, formatEnquiryTimestamp } from '../utils/enquiryFormat';

const ACTIVITY_TYPES: readonly CommercialActivityType[] = [
  'STATUS_CHANGE',
  'NOTE',
  'CALL',
  'EMAIL',
  'MEETING',
];

export function EnquiryActivitiesSection({ enquiryId }: { enquiryId: string }) {
  const [page, setPage] = useState(1);
  const [activityType, setActivityType] = useState<CommercialActivityType | ''>('');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');

  const { data, isLoading, isError, error, refetch } = useEnquiryActivitiesQuery(enquiryId, {
    page,
    limit: 20,
    activityType: activityType || undefined,
    sortOrder,
  });

  const activities = data?.data ?? [];
  const meta = data?.meta;

  return (
    <Card
      title="Commercial Activity Timeline"
      subtitle="Recorded lifecycle transitions, assignments, and field updates from the server"
    >
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          aria-label="Filter activities by type"
          value={activityType}
          onChange={(e) => {
            setActivityType(e.target.value as CommercialActivityType | '');
            setPage(1);
          }}
          options={[
            { value: '', label: 'All Activity Types' },
            ...ACTIVITY_TYPES.map((type) => ({
              value: type,
              label: formatActivityTypeLabel(type),
            })),
          ]}
        />
        <Select
          aria-label="Sort activities"
          value={sortOrder}
          onChange={(e) => {
            setSortOrder(e.target.value as SortOrder);
            setPage(1);
          }}
          options={[
            { value: 'desc', label: 'Newest First' },
            { value: 'asc', label: 'Oldest First' },
          ]}
        />
      </div>

      {isLoading ? (
        <LoadingState label="Loading activity timeline..." />
      ) : isError ? (
        <ErrorState
          message={getSafeEnquiryErrorMessage(error, 'Failed to load enquiry activities')}
          onRetry={() => void refetch()}
        />
      ) : activities.length === 0 ? (
        <EmptyState
          title="No matching activity entries"
          description="Commercial status transitions and updates recorded by the server appear here."
        />
      ) : (
        <div className="space-y-3">
          <div className="divide-y divide-[#E5E2DA] rounded-md border border-[#E5E2DA]">
            {activities.map((item) => (
              <div key={item.id} className="space-y-1 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={item.activityType === 'STATUS_CHANGE' ? 'gold' : 'neutral'}>
                      {formatActivityTypeLabel(item.activityType)}
                    </Badge>
                    <span className="text-sm font-semibold text-[#1E1F22]">{item.summary}</span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs text-[#5C5F66]">
                    <Clock className="h-3.5 w-3.5" />
                    {formatEnquiryTimestamp(item.occurredAt)}
                  </span>
                </div>
                {item.details && <p className="text-xs text-[#5C5F66]">{item.details}</p>}
                {item.createdByEmail && (
                  <p className="text-[11px] text-[#8E929B]">Actor: {item.createdByEmail}</p>
                )}
              </div>
            ))}
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#5C5F66]">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} entries)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={meta.page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
