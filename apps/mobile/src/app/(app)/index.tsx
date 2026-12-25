import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ConversationDto } from '@chat-mvp/shared';

import { listConversations } from '@/api/conversations';
import { logout } from '@/auth/session';
import { useSession } from '@/auth/session-provider';
import { subscribeMessageNew, subscribePresence } from '@/socket/handlers';
import { subscribeCatchUp } from '@/state/messages';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';

export default function InboxScreen() {
  const router = useRouter();
  const session = useSession();
  const [items, setItems] = useState<ConversationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await listConversations();
      setItems(result.items);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load chats');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useEffect(() => {
    const unsubscribeNew = subscribeMessageNew(() => {
      void load();
    });
    const unsubscribePresence = subscribePresence((payload) => {
      setItems((current) =>
        current.map((item) => (item.peer.id === payload.userId ? { ...item, presence: payload } : item)),
      );
    });
    const unsubscribeCatchUp = subscribeCatchUp((payload) => {
      if (payload.conversations.length === 0 && payload.messages.length === 0) {
        return;
      }
      void load();
    });
    return () => {
      unsubscribeNew();
      unsubscribePresence();
      unsubscribeCatchUp();
    };
  }, [load]);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['bottom']}>
        <View style={styles.toolbar}>
          <ThemedText themeColor="textSecondary">{session.user?.displayName}</ThemedText>
          <View style={styles.toolbarActions}>
            <Pressable onPress={() => router.push('/settings')}>
              <ThemedText type="linkPrimary">Languages</ThemedText>
            </Pressable>
            <Pressable onPress={() => router.push('/users')}>
              <ThemedText type="linkPrimary">New chat</ThemedText>
            </Pressable>
            <Pressable onPress={() => void logout()}>
              <ThemedText type="linkPrimary">Log out</ThemedText>
            </Pressable>
          </View>
        </View>

        {loading ? <ActivityIndicator /> : null}
        {error ? <ThemedText themeColor="textSecondary">{error}</ThemedText> : null}

        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            loading ? undefined : <ThemedText themeColor="textSecondary">No conversations yet. Start a new chat.</ThemedText>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() =>
                router.push({ pathname: '/chat/[conversationId]', params: { conversationId: item.id } })
              }>
              <ThemedView type="backgroundElement" style={styles.row}>
                <View style={styles.rowHeader}>
                  <ThemedText type="smallBold">{item.peer.displayName}</ThemedText>
                  {item.unreadCount > 0 ? <ThemedText type="small">{item.unreadCount}</ThemedText> : null}
                </View>
                <ThemedText themeColor="textSecondary" numberOfLines={1}>
                  {item.lastMessage?.body ?? 'No messages yet'}
                </ThemedText>
              </ThemedView>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  toolbar: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  toolbarActions: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  list: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  row: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
    gap: Spacing.one,
  },
  rowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
});
