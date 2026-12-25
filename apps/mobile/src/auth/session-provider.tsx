import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { enableDeviceTokenStore } from '@/auth/secure-token-store';
import {
  getSessionSnapshot,
  restoreSession,
  subscribeSession,
  type SessionSnapshot,
} from '@/auth/session';
import { connectChatSocket, disconnectChatSocket } from '@/socket/client';
import { startInboundDeliveryAcks } from '@/socket/handlers';
import { startCatchUpOnConnect } from '@/sync/catchUp';
import { clearSyncState } from '@/sync/storage';

const SessionContext = createContext<SessionSnapshot>({ status: 'loading', user: null });

enableDeviceTokenStore();

export function SessionProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<SessionSnapshot>(getSessionSnapshot);

  useEffect(() => {
    let stopDeliveryAcks: (() => void) | undefined;
    let stopCatchUp: (() => void) | undefined;
    const unsubscribe = subscribeSession(() => {
      const next = getSessionSnapshot();
      setSnapshot(next);
      stopDeliveryAcks?.();
      stopDeliveryAcks = undefined;
      stopCatchUp?.();
      stopCatchUp = undefined;
      if (next.status === 'signedIn' && next.user) {
        connectChatSocket();
        stopDeliveryAcks = startInboundDeliveryAcks(next.user.id);
        stopCatchUp = startCatchUpOnConnect(next.user.id);
      } else if (next.status === 'signedOut') {
        disconnectChatSocket();
        void clearSyncState();
      }
    });
    void restoreSession();
    return () => {
      unsubscribe();
      stopDeliveryAcks?.();
      stopCatchUp?.();
      disconnectChatSocket();
    };
  }, []);

  const value = useMemo(() => snapshot, [snapshot]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionSnapshot {
  return useContext(SessionContext);
}
