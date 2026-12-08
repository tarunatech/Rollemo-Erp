import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { Button } from '@/components/ui/Button';

export function RouteErrorBoundary() {
  const error = useRouteError();

  let message = 'An unexpected routing or rendering error occurred.';
  if (isRouteErrorResponse(error)) {
    message = `${error.status} — ${error.statusText}`;
  } else if (error instanceof Error) {
    message = error.message;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F5] p-6 text-center">
      <div className="max-w-md rounded-lg border border-[#E5E2DA] bg-white p-6 shadow-sm">
        <h1 className="text-lg font-bold text-[#1E1F22]">Something went wrong</h1>
        <p className="mt-2 text-sm text-[#5C5F66]">{message}</p>
        <div className="mt-5 flex justify-center">
          <Button onClick={() => window.location.assign('/')}>Return to Dashboard</Button>
        </div>
      </div>
    </div>
  );
}
