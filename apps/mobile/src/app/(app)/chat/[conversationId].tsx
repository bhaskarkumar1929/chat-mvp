import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import type { ConversationDto, PresenceDto } from '@chat-mvp/shared';

import { getConversation } from '@/api/conversations';
import { listMessages, sendMessage } from '@/api/messages';
import { useSession } from '@/auth/session-provider';
import {
  appendInboundMessage,
  applyMessageStatus,
  createClientId,
  markOptimisticFailed,
  mergeCatchUpMessages,
  mergeOlderPage,
  prependOptimistic,
  reconcileOptimistic,
  replaceWithLatestPage,
  undeliveredInboundIds,
  type LocalMessage,
} from '@/chat/history';
import { Composer } from '@/components/composer';
import { MessageBubble } from '@/components/message-bubble';
import { PresenceLabel } from '@/components/presence-label';
import { TypingIndicator } from '@/components/typing-indicator';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { emitConversationRead, emitDelivered, sendSocketMessage } from '@/socket/client';
import {
  subscribeMessageAck,
  subscribeMessageNew,
  subscribeMessageStatus,
  subscribePresence,
  subscribeTyping,
} from '@/socket/handlers';
import { setOpenConversationId, subscribeCatchUp } from '@/state/messages';
import { dequeuePendingSend, enqueuePendingSend } from '@/sync/storage';

const PAGE_SIZE = 20;

export default function ChatScreen() {
  const session = useSession();
  const params = useLocalSearchParams<{ conversationId: string }>();
  const conversationId = Array.isArray(params.conversationId) ? params.conversationId[0] : params.conversationId;

  const [conversation, setConversation] = useState<ConversationDto | null>(null);
  const [presence, setPresence] = useState<PresenceDto | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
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
        setPresence(conversationResult.conversation.presence);
        const latest = replaceWithLatestPage(history.items);
        setMessages(latest);
        setNextBefore(history.nextBefore);
        setError(null);

        const userId = session.user?.id;
        if (userId) {
          const undelivered = undeliveredInboundIds(latest, userId);
          if (undelivered.length > 0) {
            emitDelivered({ conversationId, messageIds: undelivered });
          }
        }
        const newest = latest[0];
        if (newest) {
          emitConversationRead({ conversationId, lastReadMessageId: newest.id });
        }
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

    setOpenConversationId(conversationId);
    return () => {
      cancelled = true;
      setOpenConversationId(null);
    };
  }, [conversationId, session.user?.id]);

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
      if (payload.message.senderId !== session.user?.id) {
        emitDelivered({ conversationId, messageIds: [payload.message.id] });
        emitConversationRead({ conversationId, lastReadMessageId: payload.message.id });
      }
    });
    const unsubscribeStatus = subscribeMessageStatus((payload) => {
      if (payload.conversationId !== conversationId) {
        return;
      }
      setMessages((current) => applyMessageStatus(current, payload.messageId, payload.status));
    });
    const unsubscribeTyping = subscribeTyping((payload) => {
      if (payload.conversationId !== conversationId || payload.userId === session.user?.id) {
        return;
      }
      setPeerTyping(payload.isTyping);
    });
    const unsubscribePresence = subscribePresence((payload) => {
      if (payload.userId !== conversation?.peer.id) {
        return;
      }
      setPresence(payload);
    });
    const unsubscribeCatchUp = subscribeCatchUp((payload) => {
      const inbound = payload.messages.filter((message) => message.conversationId === conversationId);
      if (inbound.length === 0) {
        return;
      }
      setMessages((current) => mergeCatchUpMessages(current, inbound));
    });

    return () => {
      unsubscribeAck();
      unsubscribeNew();
      unsubscribeStatus();
      unsubscribeTyping();
      unsubscribePresence();
      unsubscribeCatchUp();
    };
  }, [conversation?.peer.id, conversationId, session.user?.id]);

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

  async function handleSend(body: string) {
    if (!conversationId || !session.user) {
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

    setMessages((current) => prependOptimistic(current, optimistic));
    await enqueuePendingSend({ conversationId, clientId, body });

    try {
      const ack = await sendSocketMessage({ conversationId, clientId, body });
      await dequeuePendingSend(clientId);
      setMessages((current) => reconcileOptimistic(current, clientId, ack.message));
    } catch {
      try {
        const result = await sendMessage(conversationId, clientId, body);
        await dequeuePendingSend(clientId);
        setMessages((current) => reconcileOptimistic(current, clientId, result.message));
      } catch {
        setMessages((current) => markOptimisticFailed(current, clientId));
      }
    }
  }

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen
        options={{
          title: conversation?.peer.displayName ?? 'Chat',
          headerTitle: () => (
            <View style={styles.headerTitle}>
              <ThemedText type="smallBold">{conversation?.peer.displayName ?? 'Chat'}</ThemedText>
              <PresenceLabel presence={presence} />
            </View>
          ),
        }}
      />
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
          renderItem={({ item }) => <MessageBubble message={item} mine={item.senderId === session.user?.id} />}
        />

        <TypingIndicator visible={peerTyping} name={conversation?.peer.displayName} />
        {conversationId ? <Composer conversationId={conversationId} onSend={handleSend} /> : null}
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
  headerTitle: {
    alignItems: 'center',
  },
});
