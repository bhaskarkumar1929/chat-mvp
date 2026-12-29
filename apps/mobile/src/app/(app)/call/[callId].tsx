import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LANGUAGES, languageEnglishName } from '@chat-mvp/shared';

import { useSession } from '@/auth/session-provider';
import { useCallSession } from '@/calls/CallProvider';
import { callPhaseLabel } from '@/calls/labels';
import { flipCamera, hangupCall, setCallLanguage, toggleCamera, toggleMute } from '@/calls/session';
import { VideoView } from '@/calls/VideoView';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

function leaveCallScreen(
  router: ReturnType<typeof useRouter>,
  conversationId: string | null,
) {
  if (conversationId) {
    router.replace({ pathname: '/chat/[conversationId]', params: { conversationId } });
    return;
  }
  router.replace('/');
}

export default function CallScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const call = useCallSession();
  const session = useSession();
  const selectedLanguage =
    call.translationState === 'idle' ? (session.user?.activeLanguage ?? call.translationLanguage) : call.translationLanguage;
  const params = useLocalSearchParams<{ callId: string }>();
  const callId = Array.isArray(params.callId) ? params.callId[0] : params.callId;
  const [languageOpen, setLanguageOpen] = useState(false);
  const [languageError, setLanguageError] = useState<string | null>(null);
  const [savingLanguage, setSavingLanguage] = useState(false);

  useEffect(() => {
    if (call.phase === 'idle' || call.phase === 'ended' || (call.callId && callId && call.callId !== callId)) {
      leaveCallScreen(router, call.conversationId);
    }
  }, [call.callId, call.conversationId, call.phase, callId, router]);

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerShown: false }} />
      <VideoView stream={call.remoteStream} muted={call.muteOriginalAudio} style={styles.remote} />
      <VideoView stream={call.cameraOff ? null : call.localStream} muted mirror style={styles.local} />
      <View style={[styles.topBar, { paddingTop: insets.top + Spacing.two }]}>
        <ThemedText style={styles.status}>{callPhaseLabel(call.phase, call.peerName)}</ThemedText>
        {call.translationMessage ? <ThemedText style={styles.translation}>{call.translationMessage}</ThemedText> : null}
        {call.error ? <ThemedText style={styles.error}>{call.error}</ThemedText> : null}
        {languageError ? <ThemedText style={styles.error}>{languageError}</ThemedText> : null}
      </View>
      {languageOpen ? (
        <View style={[styles.languagePanel, { top: insets.top + 72 }]}>
          <ScrollView>
            {LANGUAGES.map((language) => (
              <Pressable
                key={language.code}
                disabled={savingLanguage}
                onPress={() => {
                  setSavingLanguage(true);
                  setLanguageError(null);
                  void setCallLanguage(language.code)
                    .then(() => setLanguageOpen(false))
                    .catch((error: unknown) => {
                      setLanguageError(error instanceof Error ? error.message : 'Unable to change language');
                    })
                    .finally(() => setSavingLanguage(false));
                }}>
                <ThemedText style={styles.languageOption}>
                  {language.englishName}
                  {selectedLanguage === language.code ? ' · Selected' : ''}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      ) : null}
      <View style={[styles.controls, { paddingBottom: insets.bottom + Spacing.three }]}>
        <Pressable style={styles.control} onPress={toggleMute}>
          <ThemedText style={styles.controlLabel}>{call.muted ? 'Unmute' : 'Mute'}</ThemedText>
        </Pressable>
        <Pressable style={styles.control} onPress={() => setLanguageOpen((open) => !open)}>
          <ThemedText style={styles.controlLabel}>{languageEnglishName(selectedLanguage)}</ThemedText>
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
            leaveCallScreen(router, call.conversationId);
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
  translation: {
    color: '#d1d7db',
    marginTop: Spacing.one,
    textAlign: 'center',
  },
  languagePanel: {
    position: 'absolute',
    right: 16,
    width: 220,
    maxHeight: 280,
    backgroundColor: 'rgba(0,0,0,0.82)',
    borderRadius: 12,
    padding: Spacing.two,
  },
  languageOption: {
    color: '#fff',
    paddingVertical: Spacing.one,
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
