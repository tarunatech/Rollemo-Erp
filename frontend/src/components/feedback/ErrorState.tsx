import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/Button';

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'Unable to load data',
  message,
  onRetry,
}: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-rose-200 bg-rose-50/60 p-8 text-center">
      <AlertTriangle className="h-8 w-8 text-rose-600" />
      <div className="space-y-1">
        <h3 className="text-sm font-bold text-[#1E1F22]">{title}</h3>
        <p className="max-w-md text-xs text-[#5C5F66]">{message}</p>
      </div>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
