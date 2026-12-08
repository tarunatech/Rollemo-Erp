import { PageHeader } from '@/components/common';
import { Card } from '@/components/ui';
import { useUiStore } from '@/store/ui.store';
import { SystemStatusCard } from '../components/SystemStatusCard';

export default function DashboardPage() {
  const { activePlant, currency } = useUiStore();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Rollamo Engineering ERP"
        description="Modular architecture foundation optimized for low-bandwidth (~4 Mbps) plant operations."
        breadcrumbs={[{ label: 'ERP' }, { label: 'Dashboard' }]}
      />

      <SystemStatusCard />

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Active Session Context" subtitle="Client-side UI state (Zustand)">
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-[#5C5F66]">Operating Plant</dt>
              <dd className="font-semibold text-[#1E1F22]">{activePlant}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#5C5F66]">Display Currency</dt>
              <dd className="font-semibold text-[#1E1F22]">{currency}</dd>
            </div>
          </dl>
        </Card>

        <Card title="Architecture Readiness" subtitle="Progressive module onboarding">
          <p className="text-sm text-[#5C5F66]">
            New ERP modules can be added under <code className="rounded bg-[#F5F4F0] px-1 py-0.5 text-xs">src/modules/&lt;name&gt;/</code>,
            registered in <code className="rounded bg-[#F5F4F0] px-1 py-0.5 text-xs">src/app/config/navigation.ts</code>,
            and lazy-loaded via <code className="rounded bg-[#F5F4F0] px-1 py-0.5 text-xs">React.lazy()</code> in the centralized router.
          </p>
        </Card>
      </div>
    </div>
  );
}
