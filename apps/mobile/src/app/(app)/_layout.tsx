import { Redirect, Stack } from 'expo-router';
import { ActivityIndicator, StyleSheet } from 'react-native';

import { useSession } from '@/auth/session-provider';
import { ThemedView } from '@/components/themed-view';

export default function AppLayout() {
  const session = useSession();

  if (session.status === 'loading') {
    return (
      <ThemedView style={styles.center}>
        <ActivityIndicator />
      </ThemedView>
    );
  }

  if (session.status !== 'signedIn') {
    return <Redirect href="/login" />;
  }

  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: 'Chats' }} />
      <Stack.Screen name="users" options={{ title: 'New chat' }} />
      <Stack.Screen name="settings" options={{ title: 'Languages' }} />
      <Stack.Screen name="chat/[conversationId]" options={{ title: 'Chat' }} />
      <Stack.Screen name="call/[callId]" options={{ title: 'Call', headerShown: false }} />
    </Stack>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
