import { Inbox } from 'lucide-react';
import type { ReactNode } from 'react';

interface EmptyStateProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-[#E5E2DA] bg-white p-10 text-center">
      <Inbox className="h-8 w-8 text-[#8E929B]" />
      <div className="space-y-1">
        <h3 className="text-sm font-bold text-[#1E1F22]">{title}</h3>
        {description && <p className="max-w-sm text-xs text-[#5C5F66]">{description}</p>}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
