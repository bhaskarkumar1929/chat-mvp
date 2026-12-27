import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCallSession } from '@/calls/CallProvider';
import { callPhaseLabel } from '@/calls/labels';
import { flipCamera, hangupCall, toggleCamera, toggleMute } from '@/calls/session';
import { VideoView } from '@/calls/VideoView';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

export default function CallScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const call = useCallSession();
  const params = useLocalSearchParams<{ callId: string }>();
  const callId = Array.isArray(params.callId) ? params.callId[0] : params.callId;

  useEffect(() => {
    if (call.phase === 'idle' || call.phase === 'ended' || (call.callId && callId && call.callId !== callId)) {
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/');
      }
    }
  }, [call.callId, call.phase, callId, router]);

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <VideoView stream={call.remoteStream} style={styles.remote} />
      <VideoView stream={call.cameraOff ? null : call.localStream} muted mirror style={styles.local} />
      <View style={[styles.topBar, { paddingTop: insets.top + Spacing.two }]}>
        <ThemedText style={styles.status}>{callPhaseLabel(call.phase, call.peerName)}</ThemedText>
        {call.error ? <ThemedText style={styles.error}>{call.error}</ThemedText> : null}
      </View>
      <View style={[styles.controls, { paddingBottom: insets.bottom + Spacing.three }]}>
        <Pressable style={styles.control} onPress={toggleMute}>
          <ThemedText style={styles.controlLabel}>{call.muted ? 'Unmute' : 'Mute'}</ThemedText>
        </Pressable>
        <Pressable style={styles.control} onPress={toggleCamera}>
          <ThemedText style={styles.controlLabel}>{call.cameraOff ? 'Camera on' : 'Camera off'}</ThemedText>
        </Pressable>
        <Pressable
          style={styles.control}
          onPress={() => {
            void flipCamera();
          }}>
          <ThemedText style={styles.controlLabel}>Flip</ThemedText>
        </Pressable>
        <Pressable
          style={[styles.control, styles.hangup]}
          onPress={() => {
            hangupCall();
            if (router.canGoBack()) {
              router.back();
            }
          }}>
          <ThemedText style={styles.controlLabel}>End</ThemedText>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  remote: {
    ...StyleSheet.absoluteFill,
  },
  local: {
    position: 'absolute',
    top: 72,
    right: 16,
    width: 112,
    height: 160,
    borderRadius: 12,
    overflow: 'hidden',
  },
  topBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  status: {
    color: '#fff',
    fontWeight: '700',
  },
  error: {
    color: '#ffb4b4',
    marginTop: Spacing.one,
  },
  controls: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    paddingHorizontal: Spacing.two,
  },
  control: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderRadius: 24,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  hangup: {
    backgroundColor: '#ea0038',
  },
  controlLabel: {
    color: '#fff',
    fontWeight: '700',
  },
});
