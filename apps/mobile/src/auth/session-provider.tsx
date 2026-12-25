import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { enableDeviceTokenStore } from '@/auth/secure-token-store';
import {
  getSessionSnapshot,
  restoreSession,
  subscribeSession,
  type SessionSnapshot,
} from '@/auth/session';

const SessionContext = createContext<SessionSnapshot>({ status: 'loading', user: null });

enableDeviceTokenStore();

export function SessionProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(getSessionSnapshot);

  useEffect(() => {
    const unsubscribe = subscribeSession(() => {
      setSnapshot(getSessionSnapshot());
    });
    void restoreSession();
    return unsubscribe;
  }, []);

  const value = useMemo(() => snapshot, [snapshot]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionSnapshot {
  return useContext(SessionContext);
}
