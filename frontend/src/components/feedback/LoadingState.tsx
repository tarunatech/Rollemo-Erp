interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Loading module...' }: LoadingStateProps) {
  return (
    <div className="flex min-h-[220px] flex-col items-center justify-center gap-3 rounded-lg border border-[#E5E2DA] bg-white p-8 text-center">
      <div className="h-7 w-7 animate-spin rounded-full border-3 border-[#E5E2DA] border-t-[#F5B800]" />
      <p className="text-sm font-medium text-[#5C5F66]">{label}</p>
    </div>
  );
}
