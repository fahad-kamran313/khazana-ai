import { Suspense, lazy, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { KhazanaMark } from '../components/ui/KhazanaLogo';
import { AuthPage } from '../features/auth/AuthPage';
import { useAuthStore } from '../lib/auth';
import { resetSession } from '../lib/session';
import { useAppStore } from '../store/useAppStore';

// The map is the heavy part, so the sign-in page loads without it.
const App = lazy(() => import('./App'));

function Loading() {
  return (
    <div role="status" aria-label="Loading" className="flex h-full items-center justify-center">
      <KhazanaMark className="h-10 w-10" />
    </div>
  );
}

/** Live data needs an account. The offline demo does not. */
export function Root() {
  const { ready, user } = useAuthStore();
  const dataMode = useAppStore((s) => s.dataMode);
  const client = useQueryClient();
  const previousUid = useRef<string | null>(null);
  const uid = user?.uid ?? null;

  // Leave nothing behind for the next person when an account signs out or changes.
  useEffect(() => {
    if (previousUid.current && previousUid.current !== uid) {
      resetSession();
      useAppStore.getState().clearUserData();
      client.clear();
    }
    previousUid.current = uid;
  }, [uid, client]);

  if (dataMode === 'live' && !ready) return <Loading />;
  if (dataMode === 'live' && !user) return <AuthPage />;
  return (
    <Suspense fallback={<Loading />}>
      <App key={uid ?? 'demo'} />
    </Suspense>
  );
}
