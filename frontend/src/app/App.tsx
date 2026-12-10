import { useEffect } from 'react';
import { RouterProvider } from 'react-router-dom';
import { authService } from '@/modules/auth/services/auth.service';
import { useAuthStore } from '@/store/auth.store';
import { AppProviders } from './providers/AppProviders';
import { router } from './router';

function AuthBootstrap() {
  useEffect(() => {
    if (useAuthStore.getState().status === 'unknown') {
      void authService.initializeSession();
    }
  }, []);

  return null;
}

export function App() {
  return (
    <AppProviders>
      <AuthBootstrap />
      <RouterProvider router={router} />
    </AppProviders>
  );
}

export default App;
