import type {
  ConversationReadBroadcastPayload,
  MessageAckPayload,
  MessageNewPayload,
  MessageStatusPayload,
  MessageUpdatedPayload,
  PresenceDto,
  TypingUpdatePayload,
} from '@chat-mvp/shared';

import { connectChatSocket, emitDelivered } from '@/socket/client';

type AckListener = (payload: MessageAckPayload) => void;
type NewListener = (payload: MessageNewPayload) => void;
type StatusListener = (payload: MessageStatusPayload) => void;
type ReadListener = (payload: ConversationReadBroadcastPayload) => void;
type TypingListener = (payload: TypingUpdatePayload) => void;
type PresenceListener = (payload: PresenceDto) => void;
type UpdatedListener = (payload: MessageUpdatedPayload) => void;

export function subscribeMessageAck(listener: AckListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('message:ack', listener);
  return () => {
    socket.off('message:ack', listener);
  };
}

export function subscribeMessageNew(listener: NewListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('message:new', listener);
  return () => {
    socket.off('message:new', listener);
  };
}

export function subscribeMessageStatus(listener: StatusListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('message:status', listener);
  return () => {
    socket.off('message:status', listener);
  };
}

export function subscribeConversationRead(listener: ReadListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('conversation:read', listener);
  return () => {
    socket.off('conversation:read', listener);
  };
}

export function subscribeTyping(listener: TypingListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('typing:update', listener);
  return () => {
    socket.off('typing:update', listener);
  };
}

export function subscribePresence(listener: PresenceListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('presence:update', listener);
  return () => {
    socket.off('presence:update', listener);
  };
}

export function subscribeMessageUpdated(listener: UpdatedListener): () => void {
  const socket = connectChatSocket();
  if (!socket) {
    return () => undefined;
  }
  socket.on('message:updated', listener);
  return () => {
    socket.off('message:updated', listener);
  };
}

export function startInboundDeliveryAcks(userId: string): () => void {
  return subscribeMessageNew((payload) => {
    if (payload.message.senderId === userId) {
      return;
    }
    emitDelivered({
      conversationId: payload.message.conversationId,
      messageIds: [payload.message.id],
    });
  });
}
