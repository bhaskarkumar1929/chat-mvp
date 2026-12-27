import { useRouter } from 'expo-router';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';

import { useSession } from '@/auth/session-provider';
import {
  acceptIncomingCall,
  dismissEndedCall,
  getCallSnapshot,
  rejectIncomingCall,
  startCallSignaling,
  stopCallSignaling,
  subscribeCallSession,
  type CallSnapshot,
} from '@/calls/session';
import { callEndedLabel } from '@/calls/labels';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

const CallContext = createContext<CallSnapshot>(getCallSnapshot());

export function CallProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const router = useRouter();
  const [call, setCall] = useState<CallSnapshot>(getCallSnapshot);
  const openedCallId = useRef<string | null>(null);

  useEffect(() => subscribeCallSession(setCall), []);

  useEffect(() => {
    if (session.status === 'signedIn') {
      return startCallSignaling();
    }
    stopCallSignaling();
    return undefined;
  }, [session.status]);

  useEffect(() => {
    if (!call.callId || call.phase === 'idle' || call.phase === 'ended' || call.phase === 'incoming') {
      if (call.phase === 'idle' || call.phase === 'ended') {
        openedCallId.current = null;
      }
      return;
    }
    if (openedCallId.current === call.callId) {
      return;
    }
    openedCallId.current = call.callId;
    router.push({ pathname: '/call/[callId]', params: { callId: call.callId } } as never);
  }, [call.callId, call.phase, router]);

  const value = useMemo(() => call, [call]);

  return (
    <CallContext.Provider value={value}>
      {children}
      <Modal visible={call.phase === 'incoming'} animationType="slide" onRequestClose={rejectIncomingCall}>
        <View style={styles.incoming}>
          <ThemedText type="subtitle" style={styles.incomingTitle}>
            {call.peerName}
          </ThemedText>
          <ThemedText style={styles.incomingSubtitle}>Incoming video call</ThemedText>
          <View style={styles.incomingActions}>
            <Pressable style={[styles.roundButton, styles.decline]} onPress={rejectIncomingCall}>
              <ThemedText style={styles.roundLabel}>Decline</ThemedText>
            </Pressable>
            <Pressable
              style={[styles.roundButton, styles.accept]}
              onPress={() => {
                void acceptIncomingCall();
              }}>
              <ThemedText style={styles.roundLabel}>Accept</ThemedText>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Modal visible={call.phase === 'ended'} transparent animationType="fade" onRequestClose={dismissEndedCall}>
        <View style={styles.endedBackdrop}>
          <View style={styles.endedCard}>
            <ThemedText type="smallBold">{call.error ?? callEndedLabel(call.endedReason)}</ThemedText>
            <Pressable onPress={dismissEndedCall}>
              <ThemedText type="linkPrimary">OK</ThemedText>
            </Pressable>
          </View>
        </View>
      </Modal>
    </CallContext.Provider>
  );
}

export function useCallSession(): CallSnapshot {
  return useContext(CallContext);
}

const styles = StyleSheet.create({
  incoming: {
    flex: 1,
    backgroundColor: '#0b141a',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  incomingTitle: {
    color: '#fff',
  },
  incomingSubtitle: {
    color: '#d1d7db',
  },
  incomingActions: {
    flexDirection: 'row',
    gap: Spacing.five,
    marginTop: Spacing.five,
  },
  roundButton: {
    minWidth: 96,
    borderRadius: 28,
    paddingVertical: Spacing.three,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
  },
  decline: {
    backgroundColor: '#ea0038',
  },
  accept: {
    backgroundColor: '#00a884',
  },
  roundLabel: {
    color: '#fff',
    fontWeight: '700',
  },
  endedBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  endedCard: {
    backgroundColor: '#fff',
    borderRadius: Spacing.three,
    padding: Spacing.four,
    gap: Spacing.three,
    minWidth: 220,
    alignItems: 'center',
  },
});
