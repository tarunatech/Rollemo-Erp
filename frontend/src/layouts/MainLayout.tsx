import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { LoadingState } from '@/components/feedback/LoadingState';
import { Sidebar } from './components/Sidebar';
import { Topbar } from './components/Topbar';

export function MainLayout() {
  return (
    <div className="flex min-h-screen bg-[#FAF9F5] text-[#1E1F22]">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 p-4 lg:p-6">
          <Suspense fallback={<LoadingState />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
