import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { enableDeviceTokenStore } from '@/auth/secure-token-store';
import {
  getSessionSnapshot,
  restoreSession,
  subscribeSession,
  type SessionSnapshot,
} from '@/auth/session';
import { connectChatSocket, disconnectChatSocket } from '@/socket/client';

const SessionContext = createContext<SessionSnapshot>({ status: 'loading', user: null });

enableDeviceTokenStore();

export function SessionProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(getSessionSnapshot);

  useEffect(() => {
    const unsubscribe = subscribeSession(() => {
      const next = getSessionSnapshot();
      setSnapshot(next);
      if (next.status === 'signedIn') {
        connectChatSocket();
      } else if (next.status === 'signedOut') {
        disconnectChatSocket();
      }
    });
    void restoreSession();
    return () => {
      unsubscribe();
      disconnectChatSocket();
    };
  }, []);

  const value = useMemo(() => snapshot, [snapshot]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionSnapshot {
  return useContext(SessionContext);
}
