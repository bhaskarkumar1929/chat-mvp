import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import type { ConversationDto } from '@chat-mvp/shared';

import { getConversation } from '@/api/conversations';
import { listMessages, sendMessage } from '@/api/messages';
import { useSession } from '@/auth/session-provider';
import {
  appendInboundMessage,
  createClientId,
  markOptimisticFailed,
  mergeOlderPage,
  prependOptimistic,
  receiptLabel,
  reconcileOptimistic,
  replaceWithLatestPage,
  type LocalMessage,
} from '@/chat/history';
import { sendSocketMessage } from '@/socket/client';
import { subscribeMessageAck, subscribeMessageNew } from '@/socket/handlers';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const PAGE_SIZE = 20;

export default function ChatScreen() {
  const theme = useTheme();
  const session = useSession();
  const params = useLocalSearchParams<{ conversationId: string }>();
  const conversationId = Array.isArray(params.conversationId) ? params.conversationId[0] : params.conversationId;

  const [conversation, setConversation] = useState<ConversationDto | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!conversationId) {
      return;
    }

    let cancelled = false;
    Promise.all([getConversation(conversationId), listMessages(conversationId, { limit: PAGE_SIZE })])
      .then(([conversationResult, history]) => {
        if (cancelled) {
          return;
        }
        setConversation(conversationResult.conversation);
        setMessages(replaceWithLatestPage(history.items));
        setNextBefore(history.nextBefore);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Unable to load chat');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  useEffect(() => {
    if (!conversationId) {
      return;
    }

    const unsubscribeAck = subscribeMessageAck((ack) => {
      if (ack.message.conversationId !== conversationId) {
        return;
      }
      setMessages((current) => reconcileOptimistic(current, ack.clientId, ack.message));
    });
    const unsubscribeNew = subscribeMessageNew((payload) => {
      if (payload.message.conversationId !== conversationId) {
        return;
      }
      setMessages((current) => appendInboundMessage(current, payload.message));
    });

    return () => {
      unsubscribeAck();
      unsubscribeNew();
    };
  }, [conversationId]);

  async function loadOlder() {
    if (!conversationId || !nextBefore || loadingOlder) {
      return;
    }
    setLoadingOlder(true);
    try {
      const history = await listMessages(conversationId, { limit: PAGE_SIZE, before: nextBefore });
      setMessages((current) => mergeOlderPage(current, history.items));
      setNextBefore(history.nextBefore);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load older messages');
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleSend() {
    const body = draft.trim();
    if (!conversationId || !body || !session.user) {
      return;
    }

    const clientId = createClientId();
    const optimistic: LocalMessage = {
      id: clientId,
      clientId,
      conversationId,
      senderId: session.user.id,
      type: 'text',
      body,
      createdAt: new Date().toISOString(),
      status: 'sent',
      pending: true,
    };

    setDraft('');
    setMessages((current) => prependOptimistic(current, optimistic));

    try {
      const ack = await sendSocketMessage({ conversationId, clientId, body });
      setMessages((current) => reconcileOptimistic(current, clientId, ack.message));
    } catch {
      try {
        const result = await sendMessage(conversationId, clientId, body);
        setMessages((current) => reconcileOptimistic(current, clientId, result.message));
      } catch {
        setMessages((current) => markOptimisticFailed(current, clientId));
      }
    }
  }

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen options={{ title: conversation?.peer.displayName ?? 'Chat' }} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? <ActivityIndicator style={styles.loader} /> : null}
        {error ? (
          <ThemedText themeColor="textSecondary" style={styles.error}>
            {error}
          </ThemedText>
        ) : null}

        <FlatList
          inverted
          data={messages}
          keyExtractor={(item) => item.clientId}
          contentContainerStyle={styles.list}
          onEndReached={() => {
            void loadOlder();
          }}
          onEndReachedThreshold={0.2}
          ListFooterComponent={loadingOlder ? <ActivityIndicator /> : undefined}
          renderItem={({ item }) => {
            const mine = item.senderId === session.user?.id;
            return (
              <View style={[styles.bubbleRow, mine ? styles.mineRow : styles.theirRow]}>
                <ThemedView type={mine ? 'backgroundSelected' : 'backgroundElement'} style={styles.bubble}>
                  <ThemedText>{item.body}</ThemedText>
                  {mine ? (
                    <ThemedText type="small" themeColor="textSecondary">
                      {receiptLabel(item.status, item.pending, item.failed)}
                    </ThemedText>
                  ) : null}
                </ThemedView>
              </View>
            );
          }}
        />

        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Message"
            placeholderTextColor={theme.textSecondary}
            style={[styles.input, { color: theme.text, borderColor: theme.backgroundSelected }]}
            onSubmitEditing={() => {
              void handleSend();
            }}
          />
          <Pressable onPress={() => void handleSend()}>
            <ThemedView type="backgroundSelected" style={styles.send}>
              <ThemedText type="smallBold">Send</ThemedText>
            </ThemedView>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  loader: {
    marginTop: Spacing.three,
  },
  error: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  list: {
    padding: Spacing.three,
    gap: Spacing.two,
  },
  bubbleRow: {
    flexDirection: 'row',
  },
  mineRow: {
    justifyContent: 'flex-end',
  },
  theirRow: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '80%',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.three,
    gap: Spacing.one,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontSize: 16,
  },
  send: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.two,
  },
});
