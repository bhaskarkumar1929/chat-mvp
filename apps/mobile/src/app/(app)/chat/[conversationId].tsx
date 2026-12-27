import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ConversationDto, PresenceDto } from '@chat-mvp/shared';

import { getConversation } from '@/api/conversations';
import { editMessage, listMessages, sendMessage } from '@/api/messages';
import { useSession } from '@/auth/session-provider';
import {
  appendInboundMessage,
  applyConversationRead,
  applyMessageEdit,
  applyMessageStatus,
  createClientId,
  inboundMessageIds,
  markOptimisticFailed,
  mergeCatchUpMessages,
  mergeOlderPage,
  prependOptimistic,
  reconcileOptimistic,
  replaceWithLatestPage,
  type LocalMessage,
} from '@/chat/history';
import { Composer } from '@/components/composer';
import { MessageBubble } from '@/components/message-bubble';
import { PresenceLabel } from '@/components/presence-label';
import { TypingIndicator } from '@/components/typing-indicator';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { emitConversationRead, emitDelivered, emitMessageEdit, sendSocketMessage } from '@/socket/client';
import {
  subscribeConversationRead,
  subscribeMessageAck,
  subscribeMessageNew,
  subscribeMessageStatus,
  subscribeMessageUpdated,
  subscribePresence,
  subscribeTyping,
} from '@/socket/handlers';
import { setOpenConversationId, subscribeCatchUp } from '@/state/messages';
import { dequeuePendingSend, enqueuePendingSend } from '@/sync/storage';
import { startOutgoingCall } from '@/calls/session';

const PAGE_SIZE = 20;

export default function ChatScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const session = useSession();
  const router = useRouter();
  const params = useLocalSearchParams<{ conversationId: string }>();
  const conversationId = Array.isArray(params.conversationId) ? params.conversationId[0] : params.conversationId;
  const listRef = useRef<FlatList<LocalMessage>>(null);

  const [conversation, setConversation] = useState<ConversationDto | null>(null);
  const [presence, setPresence] = useState<PresenceDto | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [editing, setEditing] = useState<LocalMessage | null>(null);
  const [editDraft, setEditDraft] = useState('');

  function scrollToLatest() {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) => {
      const overlap = Math.max(0, Dimensions.get('window').height - event.endCoordinates.screenY);
      setKeyboardHeight(overlap || event.endCoordinates.height);
      scrollToLatest();
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      setKeyboardHeight(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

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
        setMessages((current) => mergeCatchUpMessages(current, history.items));
        setNextBefore(history.nextBefore);
        setError(null);

        const userId = session.user?.id;
        if (userId) {
          const inboundIds = inboundMessageIds(latest, userId);
          if (inboundIds.length > 0) {
            emitDelivered({ conversationId, messageIds: inboundIds });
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
      setMessages((current) => applyMessageStatus(current, payload.messageId, payload.status, payload.clientId));
    });
    const unsubscribeRead = subscribeConversationRead((payload) => {
      if (payload.conversationId !== conversationId || !session.user?.id) {
        return;
      }
      setMessages((current) =>
        applyConversationRead(current, payload.lastReadMessageId, payload.readerId, session.user!.id),
      );
    });
    const unsubscribeUpdated = subscribeMessageUpdated((payload) => {
      if (payload.message.conversationId !== conversationId) {
        return;
      }
      setMessages((current) => applyMessageEdit(current, payload.message));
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
      unsubscribeRead();
      unsubscribeUpdated();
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
      originalText: body,
      sourceLanguage: session.user.activeLanguage,
      translatedText: null,
      displayLanguage: session.user.activeLanguage,
      createdAt: new Date().toISOString(),
      editedAt: null,
      status: 'sent',
      pending: true,
    };

    setMessages((current) => prependOptimistic(current, optimistic));
    scrollToLatest();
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

  async function saveEdit() {
    if (!conversationId || !editing) {
      return;
    }
    const body = editDraft.trim();
    if (!body) {
      return;
    }
    const messageId = editing.id;
    setEditing(null);
    setMessages((current) =>
      applyMessageEdit(current, { ...editing, body, editedAt: new Date().toISOString() }),
    );
    try {
      const result = await editMessage(conversationId, messageId, body);
      setMessages((current) => applyMessageEdit(current, result.message));
    } catch (editError) {
      emitMessageEdit({ conversationId, messageId, body });
      setError(editError instanceof Error ? editError.message : 'Unable to edit message');
    }
  }

  return (
    <ThemedView style={styles.container}>
      <Stack.Screen
        options={{
          title: conversation?.peer.displayName ?? 'Chat',
          headerTitleAlign: 'center',
          headerTitle: () => (
            <View style={styles.headerTitle}>
              <ThemedText type="smallBold">{conversation?.peer.displayName ?? 'Chat'}</ThemedText>
              <PresenceLabel presence={presence} numberOfLines={1} />
            </View>
          ),
          headerRight: () => (
            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  if (!conversationId || !conversation) {
                    return;
                  }
                  setError(null);
                  void startOutgoingCall(conversationId, conversation.peer.displayName).catch((callError: unknown) => {
                    setError(callError instanceof Error ? callError.message : 'Unable to start video call');
                  });
                }}
                hitSlop={8}>
                <ThemedText type="linkPrimary">Video</ThemedText>
              </Pressable>
              <Pressable onPress={() => router.push('/settings')} hitSlop={8}>
                <ThemedText type="linkPrimary">Languages</ThemedText>
              </Pressable>
            </View>
          ),
        }}
      />
      <View style={[styles.flex, { paddingBottom: keyboardHeight }]}>
        {loading ? <ActivityIndicator style={styles.loader} /> : null}
        {error ? (
          <ThemedText themeColor="textSecondary" style={styles.error}>
            {error}
          </ThemedText>
        ) : null}

        <FlatList
          ref={listRef}
          style={styles.flex}
          inverted
          data={messages}
          keyExtractor={(item) => item.clientId}
          contentContainerStyle={styles.list}
          contentInsetAdjustmentBehavior="never"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          onEndReached={() => {
            void loadOlder();
          }}
          onEndReachedThreshold={0.2}
          ListFooterComponent={loadingOlder ? <ActivityIndicator /> : undefined}
          renderItem={({ item }) => (
            <MessageBubble
              message={item}
              mine={item.senderId === session.user?.id}
              onEdit={() => {
                if (item.pending || item.failed) {
                  return;
                }
                setEditing(item);
                setEditDraft(item.body);
              }}
            />
          )}
        />

        <TypingIndicator visible={peerTyping} name={conversation?.peer.displayName} />
        {conversationId ? (
          <View style={{ paddingBottom: keyboardHeight > 0 ? 0 : insets.bottom }}>
            <Composer conversationId={conversationId} onSend={handleSend} onFocus={scrollToLatest} />
          </View>
        ) : null}
      </View>

      <Modal visible={Boolean(editing)} transparent animationType="fade" onRequestClose={() => setEditing(null)}>
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ThemedView style={styles.modalCard}>
            <ThemedText type="smallBold">Edit message</ThemedText>
            <TextInput
              value={editDraft}
              onChangeText={setEditDraft}
              multiline
              style={[styles.editInput, { color: theme.text, borderColor: theme.backgroundSelected }]}
            />
            <View style={styles.modalActions}>
              <Pressable onPress={() => setEditing(null)}>
                <ThemedText type="linkPrimary">Cancel</ThemedText>
              </Pressable>
              <Pressable onPress={() => void saveEdit()}>
                <ThemedText type="linkPrimary">Save</ThemedText>
              </Pressable>
            </View>
          </ThemedView>
        </KeyboardAvoidingView>
      </Modal>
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
    paddingRight: Spacing.six,
    gap: Spacing.two,
  },
  headerTitle: {
    alignItems: 'center',
    minWidth: 120,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingRight: Spacing.two,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  modalCard: {
    borderRadius: Spacing.three,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  editInput: {
    minHeight: 80,
    borderWidth: 1,
    borderRadius: Spacing.two,
    padding: Spacing.two,
    fontSize: 16,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.three,
  },
});
