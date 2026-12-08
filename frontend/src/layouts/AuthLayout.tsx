import { Outlet } from 'react-router-dom';

export function AuthLayout() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FAF9F5] p-6">
      <div className="w-full max-w-md rounded-lg border border-[#E5E2DA] bg-white p-6 shadow-sm">
        <Outlet />
      </div>
    </div>
  );
}
